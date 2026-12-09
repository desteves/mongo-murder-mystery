// Phase 0 spike (not CI): talks to the Atlas Managed MCP server with client credentials and prints what the design depends on:
// the tool list with their input schemas, and optionally the result of one tool call. Never prints the secret or the token.
//
//   export ATLAS_MCP_CLIENT_ID=... ATLAS_MCP_CLIENT_SECRET=...      (from the Terraform outputs / Secret Manager)
//   node scripts/atlas-mcp-spike.mjs                                 # initialize + tools/list
//   node scripts/atlas-mcp-spike.mjs call remote-atlas-connect '{"...": "..."}'   # then call one tool in the same session
//   node scripts/atlas-mcp-spike.mjs call find '{"database":"mmm_AI","collection":"crime","filter":{},"limit":1}'
import process from 'node:process';

const MCP_URL = process.env.MCP_SERVER_URL || 'https://mcp.mongodb.com';
const TOKEN_URL = process.env.ATLAS_TOKEN_URL || 'https://cloud.mongodb.com/api/oauth/token';
const PROTOCOL = '2025-11-25';
const { ATLAS_MCP_CLIENT_ID: id, ATLAS_MCP_CLIENT_SECRET: secret } = process.env;
if (!id || !secret) {
  console.error('Set ATLAS_MCP_CLIENT_ID and ATLAS_MCP_CLIENT_SECRET.');
  process.exit(1);
}

async function token() {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: 'grant_type=client_credentials',
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`token request failed: HTTP ${response.status} ${body.error || ''} ${body.error_description || ''}`);
  console.log(`token ok (expires_in ${body.expires_in}s, type ${body.token_type})`);
  return body.access_token;
}

// A Streamable HTTP reply is either JSON or an SSE stream carrying the JSON-RPC message.
async function parse(response) {
  const text = await response.text();
  if ((response.headers.get('content-type') || '').includes('text/event-stream')) {
    const data = text.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('');
    return data ? JSON.parse(data) : null;
  }
  return text ? JSON.parse(text) : null;
}

let sessionId;
let counter = 0;
async function rpc(accessToken, method, params, { notification = false } = {}) {
  const message = { jsonrpc: '2.0', method, ...(params ? { params } : {}), ...(notification ? {} : { id: ++counter }) };
  const response = await fetch(MCP_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': PROTOCOL,
      ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
    },
    body: JSON.stringify(message),
  });
  sessionId = response.headers.get('mcp-session-id') || sessionId;
  if (!response.ok && response.status !== 202) {
    throw new Error(`${method}: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`);
  }
  return notification ? null : parse(response);
}

const summarize = (schema = {}) =>
  Object.entries(schema.properties || {})
    .map(([name, spec]) => `${name}${(schema.required || []).includes(name) ? '*' : ''}:${spec.type || (spec.anyOf ? 'any' : '?')}`)
    .join(', ');

const accessToken = await token();
const init = await rpc(accessToken, 'initialize', {
  protocolVersion: PROTOCOL,
  capabilities: {},
  clientInfo: { name: 'mmm-spike', version: '0' },
});
console.log('initialize:', JSON.stringify({ server: init?.result?.serverInfo, protocol: init?.result?.protocolVersion }), '| session id returned:', !!sessionId);
await rpc(accessToken, 'notifications/initialized', undefined, { notification: true });

const list = await rpc(accessToken, 'tools/list', {});
const tools = list?.result?.tools || [];
console.log(`\n${tools.length} tools (* = required argument):`);
for (const tool of tools) console.log(`  ${tool.name}(${summarize(tool.inputSchema)})`);

const [, , verb, name, args] = process.argv;
const call = (tool, toolArgs) => rpc(accessToken, 'tools/call', { name: tool, arguments: toolArgs });
const show = (label, result) => console.log(`\n${label}:\n${JSON.stringify(result?.result ?? result, null, 2).slice(0, 1500)}`);
if (verb === 'probe') {
  // probe [clusterName]: list clusters, connect, then read the game data and try the solution collection (the server allows it; the backend guard must not).
  const projectId = process.env.ATLAS_PROJECT_ID;
  if (!projectId) throw new Error('Set ATLAS_PROJECT_ID.');
  const clusters = await call('atlas-list-clusters', { projectId });
  show('atlas-list-clusters', clusters);
  const text = JSON.stringify(clusters?.result ?? '');
  const clusterName = name || (text.match(/Cluster Name[^A-Za-z0-9]*([A-Za-z0-9_-]+)/i) || [])[1];
  if (!clusterName) throw new Error('Could not read a cluster name: rerun as  probe <clusterName>');
  const connected = await call('remote-atlas-connect', { projectId, clusterName });
  show(`remote-atlas-connect ${clusterName}`, connected);
  const connectionId = connected?.result?.structuredContent?.connectionId;
  console.log('\nconnectionId found:', !!connectionId, connectionId ? `(length ${connectionId.length})` : '');
  if (connectionId) {
    show('list-collections mmm_AI', await call('list-collections', { connectionId, database: 'mmm_AI' }));
    show('find mmm_AI.crime', await call('find', { connectionId, database: 'mmm_AI', collection: 'crime', filter: {}, limit: 1 }));
    show('count mmm.solution (server-side reachability, must be blocked by our guard)', await call('count', { connectionId, database: 'mmm', collection: 'solution' }));
  }
} else if (verb === 'call' && name) {
  const result = await rpc(accessToken, 'tools/call', { name, arguments: args ? JSON.parse(args) : {} });
  console.log(`\ncall ${name}:`);
  console.log(JSON.stringify(result?.result ?? result, null, 2).slice(0, 4000));
}
