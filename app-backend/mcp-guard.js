// The agent's data boundary, enforced in code before any call reaches an MCP server.
//
// Why: the Atlas Managed MCP server scopes access to a whole Atlas project, not to one database, so the database-level role that
// used to keep the agent inside `mmm_AI` (and away from `mmm.solution`) no longer exists there. This allowlist is the boundary in
// both modes: one database, the four game collections, read-only pipeline stages, and no operator that reaches another
// collection or runs code. It also keeps other players' conversation history (`agent_memory`) out of the model's reach.

const GAME_COLLECTIONS = new Set(['crime', 'person', 'gymCheckin', 'socialEventCheckin']);

const ALLOWED_TOOLS = new Set(['list-collections', 'find', 'aggregate', 'count']);

// Operators that run JavaScript or write to / join with another collection, anywhere in a filter, projection or pipeline.
const FORBIDDEN_OPERATORS = new Set(['$where', '$function', '$accumulator', '$out', '$merge', '$lookup', '$unionWith', '$graphLookup']);

// Top-level aggregation stages a game question needs. Anything else (e.g. $collStats, $indexStats, $currentOp, $listSessions,
// $listLocalSessions, $documents) is refused.
const ALLOWED_STAGES = new Set([
  '$match', '$project', '$group', '$sort', '$limit', '$skip', '$count', '$unwind', '$addFields', '$set', '$unset', '$sample',
  '$bucket', '$bucketAuto', '$sortByCount', '$replaceRoot', '$replaceWith', '$facet', '$search', '$searchMeta', '$vectorSearch',
]);

const deny = (reason) => ({ ok: false, reason });

function findForbidden(value, depth = 0) {
  if (depth > 40) return 'a structure nested too deeply';
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findForbidden(item, depth + 1);
      if (found) return found;
    }
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_OPERATORS.has(key)) return key;
      const found = findForbidden(child, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function checkPipeline(pipeline) {
  if (!Array.isArray(pipeline)) return deny('The pipeline must be an array of stages.');
  for (const stage of pipeline) {
    const keys = stage && typeof stage === 'object' && !Array.isArray(stage) ? Object.keys(stage) : [];
    if (keys.length !== 1) return deny('Each pipeline stage must be an object with exactly one stage operator.');
    const [name] = keys;
    if (!ALLOWED_STAGES.has(name)) return deny(`Pipeline stage ${name} is not allowed.`);
    if (name === '$facet') {
      for (const sub of Object.values(stage.$facet || {})) {
        const verdict = checkPipeline(sub);
        if (!verdict.ok) return verdict;
      }
    }
  }
  return { ok: true };
}

/**
 * Decides whether one `mcp_call` may be forwarded. `args` are the model's arguments; `database` is the only database the agent may use.
 * Returns { ok: true } or { ok: false, reason } (the reason is safe to show the model).
 */
function checkToolCall(args, { database = 'mmm_AI' } = {}) {
  const { tool, collection, filter, projection, pipeline } = args || {};
  if (!ALLOWED_TOOLS.has(tool)) return deny(`Tool ${tool} is not allowed.`);

  if (args.database !== undefined && args.database !== null && args.database !== database) {
    return deny(`Only the ${database} database is available.`);
  }

  if (tool !== 'list-collections') {
    if (typeof collection !== 'string' || !GAME_COLLECTIONS.has(collection)) {
      return deny(`Only these collections are available: ${[...GAME_COLLECTIONS].join(', ')}.`);
    }
  }

  const forbidden = findForbidden([filter, projection, pipeline]);
  if (forbidden) return deny(`${forbidden} is not allowed.`);

  if (tool === 'aggregate') return checkPipeline(pipeline ?? []);
  return { ok: true };
}

// Result bounds the self-hosted server applied itself (max 100 documents and a byte cap per query). The managed server's own
// bounds are not documented, so they are enforced here: find is limited, aggregate gets a trailing $limit, and both carry a byte cap.
const MAX_DOCUMENTS = 100;
const MAX_RESPONSE_BYTES = 1_000_000;

/** Returns the tool arguments with the result bounds applied. `args` are the already-validated call arguments. */
function boundCall(tool, args, { atlas = false } = {}) {
  const bounded = { ...args };
  if (tool === 'find') {
    const asked = Number.isInteger(args.limit) ? args.limit : MAX_DOCUMENTS;
    bounded.limit = Math.min(Math.max(asked, 1), MAX_DOCUMENTS);
  } else {
    delete bounded.limit; // only find takes a limit
  }
  if (tool === 'aggregate') bounded.pipeline = [...(args.pipeline || []), { $limit: MAX_DOCUMENTS }];
  if (atlas && (tool === 'find' || tool === 'aggregate')) bounded.responseBytesLimit = MAX_RESPONSE_BYTES;
  return bounded;
}

/** list-collections answers with the game collections only (the managed server also lists agent_memory and any other collection). */
function filterListCollections(result) {
  const listed = result?.structuredContent?.collections;
  const names = Array.isArray(listed)
    ? listed.map((c) => (typeof c === 'string' ? c : c?.name)).filter((name) => GAME_COLLECTIONS.has(name))
    : [...GAME_COLLECTIONS];
  return {
    isError: Boolean(result?.isError),
    content: [{ type: 'text', text: `Found ${names.length} collections in the requested database: ${names.join(', ')}.` }],
    structuredContent: { collections: names.map((name) => ({ name })) },
  };
}

module.exports = { filterListCollections, boundCall, MAX_DOCUMENTS, MAX_RESPONSE_BYTES, checkToolCall, GAME_COLLECTIONS, ALLOWED_TOOLS, ALLOWED_STAGES };
