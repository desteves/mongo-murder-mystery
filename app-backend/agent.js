const OpenAI = require('openai');
const { GoogleAuth } = require('google-auth-library');
const logger = require('./logger');
const { storeConversation, getRecentContext } = require('./memory');

const MCP_SERVER_URL = process.env.MCP_SERVER_URL || 'http://localhost:3001/mcp';
const MCP_ID_TOKEN_AUDIENCE = process.env.MCP_ID_TOKEN_AUDIENCE || MCP_SERVER_URL;
const MCP_CONNECTION_STRING = process.env.MDB_MCP_CONNECTION_STRING || process.env.MCP_CONNECTION_STRING;
const MCP_DATABASE = process.env.MCP_DATABASE || 'mmm_AI';
const { getLlmConfig } = require('./llm');
const llm = getLlmConfig();
const OPENAI_MODEL = llm.model;
const openaiApiKey = llm.apiKey;

if (!openaiApiKey) {
  // Fail fast during boot when the agent is invoked
  logger.warn({ missing: llm.missing, provider: llm.provider }, 'LLM API key is missing. Agent endpoint will reject requests.');
}

if (!MCP_CONNECTION_STRING) {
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

async function getMcpAuthHeaders() {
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

async function initSession() {
  const authHeaders = await getMcpAuthHeaders();
  logger.info({ url: MCP_SERVER_URL }, 'Initializing MCP session');
  const res = await fetch(MCP_SERVER_URL, {
    method: 'POST',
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

async function callMcp(sessionId, toolName, args) {
  // console.log('[agent] calling MCP tool', toolName, 'args:', args);
  const authHeaders = await getMcpAuthHeaders();
  const res = await fetch(MCP_SERVER_URL, {
    method: 'POST',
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

async function ensureConnect(sessionId) {
  if (!MCP_CONNECTION_STRING) {
    throw new Error('MDB_MCP_CONNECTION_STRING is not configured.');
  }
  const result = await callMcp(sessionId, 'connect', { connectionString: MCP_CONNECTION_STRING });
  return extractConnectionId(result);
}

// MCP server >= 2 returns a connectionId from `connect` and requires it as an argument of every data tool.
// (Older servers return none; callers then simply omit it.)
function extractConnectionId(result) {
  const structured = result?.structuredContent?.connectionId;
  if (typeof structured === 'string' && structured) return structured;
  const text = (result?.content || []).map((c) => c?.text || '').join(' ');
  return text.match(/connectionId is "([^"]+)"/)?.[1];
}

const allowedTools = new Set([
  'list-databases',
  'list-collections',
  'find',
  'aggregate',
  'count'
]);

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

async function runAgent(prompt, userSessionId = null) {
  if (!openaiClient) {
    throw new Error(`Agent unavailable: ${llm.missing.join(', ') || 'LLM key'} is not configured.`);
  }

  logger.info({ prompt, userSessionId }, 'Starting agent with prompt');
  const mcpSessionId = await initSession();
  const queries = []; // what the agent ran, for the UI ("show me the query"); never includes returned data
  const connectionId = await ensureConnect(mcpSessionId);
  const withConn = (args) => (connectionId ? { connectionId, ...args } : args);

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

  for (let step = 0; step < 10; step++) {
    // console.log(`[agent] model turn ${step + 1}, messages so far:`, JSON.stringify(messages, null, 2).slice(0, 1000));
    const response = await openaiClient.chat.completions.create({
      model: OPENAI_MODEL,
      messages,
      tools: toolDefs,
      tool_choice: 'auto',
      ...(llm.reasoningEffort ? { reasoning_effort: llm.reasoningEffort } : {})
    });
    // console.log('[agent] model response raw:', JSON.stringify(response, null, 2).slice(0, 1000));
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

    if (message.tool_calls && message.tool_calls.length > 0) {
      for (const toolCall of message.tool_calls) {
        // console.log('[agent] tool call:', toolCall);
        if (toolCall.function.name !== 'mcp_call') {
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
          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: [{ type: 'text', text: `Could not parse arguments: ${err.message}` }]
          });
          continue;
        }

        const { tool, collection, filter, projection, limit, pipeline } = args;
        if (!allowedTools.has(tool)) {
          // console.log('[agent] tool rejected (not allowed):', tool);
          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: [{ type: 'text', text: `Tool ${tool} is not allowed.` }]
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
            mcpResult = await callMcp(mcpSessionId, tool, withConn({ database: args.database || MCP_DATABASE, collection, pipeline: pipeline || [] }));
          } else if (tool === 'find') {
            mcpResult = await callMcp(mcpSessionId, tool, withConn({ database: args.database || MCP_DATABASE, collection, filter: filter || {}, projection: projection || {}, limit }));
          } else if (tool === 'count') {
            mcpResult = await callMcp(mcpSessionId, tool, withConn({ database: args.database || MCP_DATABASE, collection, query: filter || {}, limit }));
          } else if (tool === 'list-collections' || tool === 'list-databases') {
            mcpResult = await callMcp(mcpSessionId, tool, withConn({ database: args.database || MCP_DATABASE }));
          } else {
            mcpResult = { content: [{ type: 'text', text: `Unsupported tool ${tool}` }], isError: true };
          }
          queries.push({ tool, database: args.database || MCP_DATABASE, collection, filter, projection, limit, pipeline, isError: Boolean(mcpResult?.isError) });
          logger.info({
            step,
            tool,
            collection,
            isError: Boolean(mcpResult?.isError),
            preview: JSON.stringify(mcpResult?.content?.[0]?.text ?? mcpResult).slice(0, 300)
          }, 'MCP tool result');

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
          // console.log('[agent] MCP call failed:', err.message);
          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: [{ type: 'text', text: `MCP call failed: ${err.message}` }]
          });
        }
      }
      continue; // loop for another model turn
    }

    // final answer
    let replyText = 'No response';
    if (Array.isArray(message.content)) {
      replyText = message.content.map(c => c.text).join('\n') || 'No response';
    } else if (typeof message.content === 'string') {
      replyText = message.content;
    }

    // Store conversation in memory if session ID provided
    if (userSessionId) {
      await storeConversation(userSessionId, prompt, replyText, {
        toolsUsed,
        turnCount: step + 1
      });
    }

    return {
      reply: replyText,
      sessionId: userSessionId,
      queries: queries.slice(0, 10)
    };
  }

  // console.log('[agent] reached step limit without final answer');
  const fallbackReply = 'Agent reached step limit without a final answer.';

  // Store even if we hit the limit
  if (userSessionId) {
    await storeConversation(userSessionId, prompt, fallbackReply, {
      toolsUsed,
      turnCount: 10,
      reachedLimit: true
    });
  }

  return { reply: fallbackReply, sessionId: userSessionId, queries: queries.slice(0, 10) };
}

module.exports = {
  runAgent,
  toPlainHeaders,
  extractConnectionId
};
