const OpenAI = require('openai');
const { GoogleAuth } = require('google-auth-library');
const logger = require('./logger');
const { storeConversation, getRecentContext } = require('./memory');
const { events, truncate, newId } = require('./agui');
const { checkToolCall, boundCall, filterListCollections, ALLOWED_TOOLS } = require('./mcp-guard');
const { getSharedTokenProvider } = require('./atlas-mcp-auth');

const MCP_SERVER_URL = process.env.MCP_SERVER_URL || 'http://localhost:3001/mcp';
const MCP_ID_TOKEN_AUDIENCE = process.env.MCP_ID_TOKEN_AUDIENCE || MCP_SERVER_URL;
const MCP_CONNECTION_STRING = process.env.MDB_MCP_CONNECTION_STRING || process.env.MCP_CONNECTION_STRING;
const MCP_DATABASE = process.env.MCP_DATABASE || 'mmm_AI';
// "self-hosted": the private mmm-mcp Cloud Run service (Google ID token, `connect` with a connection string).
// "atlas": MongoDB's Atlas Managed MCP server (OAuth client credentials). See docs/RUNBOOK.md.
const MCP_MODE = process.env.MCP_MODE === 'atlas' ? 'atlas' : 'self-hosted';
const ATLAS_MCP_PROTOCOL = '2025-11-25';
const ATLAS_PROJECT_ID = process.env.ATLAS_PROJECT_ID;
const ATLAS_CLUSTER_NAME = process.env.ATLAS_CLUSTER_NAME;
const { getLlmConfig } = require('./llm');
const llm = getLlmConfig();
const OPENAI_MODEL = llm.model;
const openaiApiKey = llm.apiKey;

if (!openaiApiKey) {
  // Fail fast during boot when the agent is invoked
  logger.warn({ missing: llm.missing, provider: llm.provider }, 'LLM API key is missing. Agent endpoint will reject requests.');
}

if (MCP_MODE !== 'atlas' && !MCP_CONNECTION_STRING) {
  logger.warn('MCP connection string is missing. Set MDB_MCP_CONNECTION_STRING.');
}

const openaiClient = openaiApiKey
  ? new OpenAI({ apiKey: openaiApiKey, baseURL: llm.baseURL, defaultHeaders: llm.headers })
  : null;

const baseMcpHeaders = {
  'Accept': 'application/json, text/event-stream',
  'Content-Type': 'application/json'
};

const auth = new GoogleAuth();
let mcpAuthClientPromise = null;

const shouldUseIdToken = () => {
  if (!MCP_ID_TOKEN_AUDIENCE) return false;
  return !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(MCP_ID_TOKEN_AUDIENCE);
};

// google-auth-library >= 10 returns a web `Headers` object, which has no own enumerable properties: spreading it
// (`{ ...headers }`) silently yields {} and the Authorization header is never sent (MCP then answers 403).
const toPlainHeaders = (headers) =>
  (typeof Headers !== 'undefined' && headers instanceof Headers ? Object.fromEntries(headers.entries()) : { ...headers });

async function getMcpAuthHeaders(signal) {
  if (MCP_MODE === 'atlas') {
    const token = await getSharedTokenProvider().getToken(signal);
    return { Authorization: `Bearer ${token}`, 'MCP-Protocol-Version': ATLAS_MCP_PROTOCOL };
  }
  if (!MCP_SERVER_URL || !shouldUseIdToken()) return {};
  if (!mcpAuthClientPromise) {
    mcpAuthClientPromise = auth.getIdTokenClient(MCP_ID_TOKEN_AUDIENCE);
  }
  try {
    const client = await mcpAuthClientPromise;
    return toPlainHeaders(await client.getRequestHeaders());
  } catch (err) {
    throw new Error(`Failed to obtain MCP ID token: ${err.message}`);
  }
}

async function initSession(signal) {
  const authHeaders = await getMcpAuthHeaders(signal);
  logger.info({ url: MCP_SERVER_URL }, 'Initializing MCP session');
  const res = await fetch(MCP_SERVER_URL, {
    method: 'POST',
    signal,
    headers: {
      ...baseMcpHeaders,
      ...authHeaders
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'init-1',
      method: 'initialize',
      params: {
        clientInfo: { name: 'mmm-agent', version: '1.0.0' },
        protocolVersion: '2024-11-05',
        capabilities: {}
      }
    })
  });

  if (!res.ok) {
    logger.error({ status: res.status, statusText: res.statusText }, 'MCP init failed');
    throw new Error(`MCP init failed: ${res.status} ${res.statusText}`);
  }

  const sessionId = res.headers.get('mcp-session-id');
  if (!sessionId) {
    throw new Error('MCP session could not be established (missing mcp-session-id header).');
  }
  return sessionId;
}

// Last line of defence: whatever calls callMcp, only the connect step and the four read tools ever leave the backend, so a bug
// upstream cannot reach a write, Atlas admin or other-database tool on the (project-wide) managed server.
const CONNECT_TOOLS = new Set(['connect', 'remote-atlas-connect']);

async function callMcp(sessionId, toolName, args, signal) {
  if (!CONNECT_TOOLS.has(toolName) && !ALLOWED_TOOLS.has(toolName)) {
    throw new Error(`MCP tool not permitted: ${toolName}`);
  }
  if (toolName === 'remote-atlas-connect' && (args?.clusterName !== ATLAS_CLUSTER_NAME || args?.projectId !== ATLAS_PROJECT_ID)) {
    throw new Error('MCP cluster not permitted: only the configured Atlas project and cluster may be used.');
  }
  if (ALLOWED_TOOLS.has(toolName) && args?.database !== undefined && args.database !== MCP_DATABASE) {
    throw new Error(`MCP database not permitted: ${args.database}`);
  }
  const authHeaders = await getMcpAuthHeaders(signal);
  const res = await fetch(MCP_SERVER_URL, {
    method: 'POST',
    signal,
    headers: {
      ...baseMcpHeaders,
      ...authHeaders,
      'mcp-session-id': sessionId
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: `call-${Date.now()}`,
      method: 'tools/call',
      params: {
        name: toolName,
        arguments: args || {}
      }
    })
  });

  if (!res.ok) {
    const text = await res.text();
    // MCP HTTP transport may return event-stream chunks; surface raw text for debugging
    throw new Error(`MCP call failed (${toolName}): ${res.status} ${res.statusText} ${text}`);
  }

  const jsonText = await res.text();
  // console.log('[agent] MCP raw response', jsonText.slice(0, 500));
  let json;
  try {
    json = JSON.parse(jsonText);
  } catch (err) {
    // try to decode event-stream style payloads
    const blocks = jsonText.split('\n\n').map(b => b.trim()).filter(Boolean);
    let parsed = null;
    for (const block of blocks) {
      const dataLine = block.split('\n').find(l => l.startsWith('data:'));
      if (dataLine && dataLine.length > 5) { // "data:" prefix
        const candidate = dataLine.slice(5).trim();
        try {
          parsed = JSON.parse(candidate);
          break;
        } catch (e) {
          continue;
        }
      }
    }
    if (!parsed) {
      throw new Error(`MCP response not JSON (${toolName}): ${jsonText.slice(0, 200)}`);
    }
    json = parsed;
  }
  if (json.error) {
    throw new Error(`MCP error (${toolName}): ${json.error.message || 'unknown'}`);
  }
  return json.result || json;
}

async function ensureConnect(sessionId, signal) {
  if (MCP_MODE === 'atlas') {
    // The managed server connects to a cluster of the project with `remote-atlas-connect` and returns a connectionId that every
    // data tool takes (structuredContent.connectionId). Project and cluster are fixed by configuration, never by the model.
    if (!ATLAS_PROJECT_ID || !ATLAS_CLUSTER_NAME) throw new Error('ATLAS_PROJECT_ID and ATLAS_CLUSTER_NAME are required when MCP_MODE=atlas.');
    const connected = await callMcp(sessionId, 'remote-atlas-connect', { projectId: ATLAS_PROJECT_ID, clusterName: ATLAS_CLUSTER_NAME }, signal);
    const connectedText = (connected?.content || []).map((c) => c?.text || '').join(' ');
    if (connected?.isError) throw new Error(`MCP connect failed: ${connectedText.slice(0, 300)}`);
    const id = extractConnectionId(connected);
    if (!id) throw new Error('MCP connect returned no connectionId.');
    return id;
  }
  if (!MCP_CONNECTION_STRING) {
    throw new Error('MDB_MCP_CONNECTION_STRING is not configured.');
  }
  const result = await callMcp(sessionId, 'connect', { connectionString: MCP_CONNECTION_STRING }, signal);
  const text = (result?.content || []).map((c) => c?.text || '').join(' ');
  // A refused connection (bad credentials, network) must fail here, with the server's reason, not later as a confusing
  // "connectionId: expected string" from every data tool.
  if (result?.isError) throw new Error(`MCP connect failed: ${text.slice(0, 300)}`);
  const connectionId = extractConnectionId(result);
  if (!connectionId) logger.warn({ connectResult: text.slice(0, 300) }, 'MCP connect returned no connectionId');
  return connectionId;
}

// MCP server >= 2 returns a connectionId from `connect` and requires it as an argument of every data tool.
// (Older servers return none; callers then simply omit it.)
function extractConnectionId(result) {
  const structured = result?.structuredContent?.connectionId;
  if (typeof structured === 'string' && structured) return structured;
  const text = (result?.content || []).map((c) => c?.text || '').join(' ');
  return text.match(/connectionId is "([^"]+)"/)?.[1];
}

// The tools and the data the agent may use are decided in mcp-guard.js (also enforced for every call below).
const allowedTools = ALLOWED_TOOLS;

function buildToolSchema() {
  return [
    {
      type: 'function',
      function: {
        name: 'mcp_call',
        description: 'Call a MongoDB tool via the MCP server. Only Atlas MCP is allowed.',
        parameters: {
          type: 'object',
          properties: {
            tool: {
              type: 'string',
              enum: Array.from(allowedTools),
              description: 'The MCP tool to invoke.'
            },
            collection: {
              type: 'string',
              description: 'Collection name (needed for find/aggregate/count).'
            },
            filter: {
              type: 'object',
              description: 'Filter document for find/count.'
            },
            projection: {
              type: 'object',
              description: 'Projection document for find.'
            },
            limit: {
              type: 'integer',
              description: 'Limit for find/count (will be bounded server-side).'
            },
            pipeline: {
              type: 'array',
              description: 'Aggregation pipeline stages.',
              items: { type: 'object' }
            },
            database: {
              type: 'string',
              description: `Database name (defaults to ${MCP_DATABASE})`
            }
          },
          required: ['tool']
        }
      }
    }
  ];
}

const STEP_LIMIT_REPLY = 'Agent reached step limit without a final answer.';
const MAX_STEPS = 10;
const SESSION_LOST = /session not found|-32003/i; // the in-memory MCP session vanished (a new MCP revision took over)

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw signal.reason instanceof Error ? signal.reason : Object.assign(new Error('Run aborted'), { code: 'ABORTED' });
  }
}

const contentToText = (content) => {
  if (Array.isArray(content)) return content.map((c) => c?.text).filter(Boolean).join('\n');
  return typeof content === 'string' ? content : '';
};

/**
 * Runs the agent and reports progress through `emit(event)` as AG-UI events (see agui.js): STATE_SNAPSHOT/STATE_DELTA for the queries
 * it ran, STEP_*, TEXT_MESSAGE_* and TOOL_CALL_* for each model turn. It does NOT emit RUN_STARTED or the terminal events: the caller
 * owns the run lifecycle. Resolves { reply, sessionId, queries }; throws on failure (error.code 'STEP_LIMIT' when the agent ran out
 * of steps, with the queries attached). `signal` aborts the model call and the MCP requests.
 */
async function runAgentStream({ prompt, threadId = null, runId = null, parentRunId = null, signal, emit = () => {} }) {
  const userSessionId = threadId;
  if (!openaiClient) {
    throw new Error(`Agent unavailable: ${llm.missing.join(', ') || 'LLM key'} is not configured.`);
  }

  logger.info({ prompt, userSessionId, runId }, 'Starting agent with prompt');
  throwIfAborted(signal);
  const queries = []; // what the agent ran, for the UI ("show me the query"); never includes returned data
  emit(events.stateSnapshot({ queries: [] }));

  const mcp = { sessionId: null, connectionId: undefined };
  const connectMcp = async () => {
    mcp.sessionId = await initSession(signal);
    mcp.connectionId = await ensureConnect(mcp.sessionId, signal);
  };
  await connectMcp();
  const withConn = (args) => (mcp.connectionId ? { connectionId: mcp.connectionId, ...args } : args);
  // One tool call, with a single recovery when the MCP session vanished mid-run (a new MCP revision replaced the old one).
  const callTool = async (tool, args) => {
    try {
      return await callMcp(mcp.sessionId, tool, withConn(args), signal);
    } catch (err) {
      if (signal?.aborted || !SESSION_LOST.test(err.message)) throw err;
      logger.warn({ tool }, 'MCP session lost, reconnecting once');
      await connectMcp();
      return callMcp(mcp.sessionId, tool, withConn(args), signal);
    }
  };

  // Retrieve conversation history if session ID provided
  let conversationHistory = [];
  if (userSessionId) {
    conversationHistory = await getRecentContext(userSessionId, 5);
    logger.info({ userSessionId, historyLength: conversationHistory.length }, 'Retrieved conversation history');
  }

  // Build context summary from conversation history
  let contextSummary = '';
  if (conversationHistory.length > 0) {
    contextSummary = '\n\nRecent conversation context:\n' + conversationHistory.map(turn =>
      `User: ${turn.user_prompt}\nAssistant: ${turn.agent_response}`
    ).join('\n\n');
  }

  const messages = [
    {
      role: 'system',
      content: [
        {
          type: 'text',
          text: [
              "You are an AI assistant for the MongoDB Murder Mystery game.",
              "You have access to the mmm_AI database which contains crime, person, gymCheckin, and socialEventCheckin collections.",
              "You can help users investigate the murder mystery using MongoDB queries and vector search.",

              // What you CAN do
              "You can:",
              "- Query crime, person, gymCheckin, and socialEventCheckin collections in mmm_AI",
              "- Run aggregation pipelines including vector search queries",
              "- Maintain conversation history in agent_memory collection",
              "- Help users find connections between suspects, witnesses, and events",
              "- Use semantic/vector search to find similar or related documents",

              // What you CANNOT do
              "You CANNOT:",
              "- Access the solution collection (it's isolated to prevent cheating)",
              "- Access any database other than mmm_AI",
              "- Solve the entire mystery in one response (guide users step-by-step)",

              // Completion rules
              "When you have enough information, produce a FINAL, concise answer.",
              "Do not call tools repeatedly. If a tool call returns identical results, no new information, or an error, stop and answer with what you have.",

              // Tool-use rules
              "Use only the `mcp_call` function wired to the mmm_AI database.",
              "Available MCP tools: list-collections, find, aggregate, count.",
              "The database contains: crime, person, gymCheckin, socialEventCheckin, agent_memory collections.",
              "Never invent tools, connection strings, query shapes, or data sources.",
              "If any MCP tool call returns an error or unexpected response, stop immediately and inform the user.",

              // Data conventions
              "Dates: all dates in this database are stored as plain numbers in YYYYMMDD form. This is intentional, to make them easy to search and compare.",
              "For example 20241216 means the year 2024, the month of December and the 16th day of the month, and January 15, 2018 is 20180115.",
              "MongoDB does offer a date type, but this game does not use it: never use ISODate, Date objects or date strings in filters; filter and compare dates as numbers (for example { date: 20180115 } or { date: { $gte: 20180101, $lte: 20180131 } }).",
              "When you show a date from a result to the user, explain it in plain words (for example 20180115 is January 15, 2018) the first time it comes up.",

              // Investigation approach
              "Help users discover clues through guided investigation.",
              "Start with the crime on January 15, 2018 in MongoDB City when users begin.",
              "Guide them to witnesses, suspects, and evidence step-by-step.",

              // Context awareness
              contextSummary ? "Use the conversation history below to maintain context and avoid asking the user to repeat information." : ""
            ].filter(Boolean).join(" ") + contextSummary
        }
      ]
    },
    { role: 'user', content: [{ type: 'text', text: prompt }] }
  ];

  const toolDefs = buildToolSchema();
  const toolsUsed = []; // Track which MCP tools were called

  for (let step = 0; step < MAX_STEPS; step++) {
    throwIfAborted(signal);
    const stepName = `model-turn-${step + 1}`;
    emit(events.stepStarted(stepName));
    const response = await openaiClient.chat.completions.create({
      model: OPENAI_MODEL,
      messages,
      tools: toolDefs,
      tool_choice: 'auto',
      ...(llm.reasoningEffort ? { reasoning_effort: llm.reasoningEffort } : {})
    }, signal ? { signal } : undefined);
    const choice = response.choices?.[0];
    const message = choice?.message || {};

    // Always record the assistant turn (with tool_calls if present)
    const assistantTurn = {
      role: 'assistant',
      // null (not []) when the model only called tools: OpenAI/Azure-style gateways reject an empty content array
      content: message.content ?? null,
      ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {})
    };
    messages.push(assistantTurn);

    const emitText = (text) => {
      const messageId = newId();
      emit(events.textStart(messageId, 'assistant'));
      emit(events.textContent(messageId, text));
      emit(events.textEnd(messageId));
      return messageId;
    };

    if (message.tool_calls && message.tool_calls.length > 0) {
      // Text the model wrote before calling tools ("Let me look at the crime report...") is a message of its own.
      const interimText = contentToText(message.content);
      const textMessageId = interimText ? emitText(interimText) : undefined;

      for (const toolCall of message.tool_calls) {
        throwIfAborted(signal);
        const toolCallId = toolCall.id || newId();
        // One balanced TOOL_CALL group per call (START, ARGS, END), then its RESULT. `argsJson` is what the client sees: only the
        // model's own arguments, never the server-injected connectionId.
        const announce = (name, argsJson) => {
          emit(events.toolStart(toolCallId, String(name || 'unknown').slice(0, 64), textMessageId));
          emit(events.toolArgs(toolCallId, argsJson));
          emit(events.toolEnd(toolCallId));
        };
        const report = (content) => emit(events.toolResult(newId(), toolCallId, truncate(content)));

        if (toolCall.function.name !== 'mcp_call') {
          announce(toolCall.function.name, '{}');
          report('Rejected: only mcp_call is permitted.');
          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: [{ type: 'text', text: 'Rejected: only mcp_call is permitted.' }]
          });
          continue;
        }
        let args;
        try {
          args = JSON.parse(toolCall.function.arguments);
        } catch (err) {
          announce('mcp_call', '{}');
          report(`Could not parse arguments: ${err.message}`);
          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: [{ type: 'text', text: `Could not parse arguments: ${err.message}` }]
          });
          continue;
        }

        const { tool, collection, filter, projection, limit, pipeline } = args;
        const shownArgs = JSON.stringify({ tool, database: args.database, collection, filter, projection, limit, pipeline });
        announce('mcp_call', shownArgs.length <= 4000 ? shownArgs : JSON.stringify({ tool, collection }));

        // The data boundary: one database, the game collections, read-only stages (see mcp-guard.js).
        const verdict = checkToolCall(args, { database: MCP_DATABASE });
        if (!verdict.ok) {
          logger.warn({ tool, collection, database: args.database, reason: verdict.reason }, 'Agent tool call refused');
          report(verdict.reason);
          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: [{ type: 'text', text: verdict.reason }]
          });
          continue;
        }

        // Track tool usage for memory
        if (!toolsUsed.includes(tool)) {
          toolsUsed.push(tool);
        }

        try {
          let mcpResult;
          if (tool === 'aggregate') {
            mcpResult = await callTool(tool, boundCall(tool, { database: args.database || MCP_DATABASE, collection, pipeline: pipeline || [] }, { atlas: MCP_MODE === 'atlas' }));
          } else if (tool === 'find') {
            mcpResult = await callTool(tool, boundCall(tool, { database: args.database || MCP_DATABASE, collection, filter: filter || {}, projection: projection || {}, limit }, { atlas: MCP_MODE === 'atlas' }));
          } else if (tool === 'count') {
            mcpResult = await callTool(tool, boundCall(tool, { database: args.database || MCP_DATABASE, collection, query: filter || {}, limit }, { atlas: MCP_MODE === 'atlas' }));
          } else if (tool === 'list-collections') {
            mcpResult = filterListCollections(await callTool(tool, { database: args.database || MCP_DATABASE }));
          } else {
            mcpResult = { content: [{ type: 'text', text: `Unsupported tool ${tool}` }], isError: true };
          }
          const entry = { tool, database: args.database || MCP_DATABASE, collection, filter, projection, limit, pipeline, isError: Boolean(mcpResult?.isError) };
          queries.push(entry);
          // The UI's evidence list grows as queries run (the first 10, like the final result). JSON round trip drops undefined fields.
          if (queries.length <= 10) {
            emit(events.stateDelta([{ op: 'add', path: '/queries/-', value: JSON.parse(JSON.stringify(entry)) }]));
          }
          logger.info({
            step,
            tool,
            collection,
            isError: Boolean(mcpResult?.isError),
            preview: JSON.stringify(mcpResult?.content?.[0]?.text ?? mcpResult).slice(0, 300)
          }, 'MCP tool result');
          report(JSON.stringify(mcpResult));

          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: [
              {
                type: 'text',
                text: JSON.stringify(mcpResult, null, 2)
              }
            ]
          });
        } catch (err) {
          if (signal?.aborted) throw err; // the run was cancelled: do not feed that back to the model
          logger.warn({ tool, error: err.message }, 'MCP call failed');
          report('The data tool call failed.'); // details stay in the logs, not in the stream
          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: [{ type: 'text', text: `MCP call failed: ${err.message}` }]
          });
        }
      }
      emit(events.stepFinished(stepName));
      continue; // loop for another model turn
    }

    // final answer
    let replyText = 'No response';
    if (Array.isArray(message.content)) {
      replyText = message.content.map(c => c.text).join('\n') || 'No response';
    } else if (typeof message.content === 'string') {
      replyText = message.content;
    }
    if (replyText) emitText(replyText);

    // Store conversation in memory if session ID provided (a cancelled run is not worth remembering)
    if (userSessionId && !signal?.aborted) {
      await storeConversation(userSessionId, prompt, replyText, {
        toolsUsed,
        turnCount: step + 1,
        ...(runId ? { runId } : {}),
        ...(parentRunId ? { parentRunId } : {})
      });
    }
    emit(events.stepFinished(stepName));

    return {
      reply: replyText,
      sessionId: userSessionId,
      queries: queries.slice(0, 10)
    };
  }

  // Step limit: store even so, then report it as a failure (the stream turns it into RUN_ERROR STEP_LIMIT).
  if (userSessionId && !signal?.aborted) {
    await storeConversation(userSessionId, prompt, STEP_LIMIT_REPLY, {
      toolsUsed,
      turnCount: MAX_STEPS,
      reachedLimit: true,
      ...(runId ? { runId } : {}),
      ...(parentRunId ? { parentRunId } : {})
    });
  }
  throw Object.assign(new Error(STEP_LIMIT_REPLY), { code: 'STEP_LIMIT', queries: queries.slice(0, 10) });
}

module.exports = {
  runAgentStream,
  STEP_LIMIT_REPLY,
  toPlainHeaders,
  extractConnectionId
};
