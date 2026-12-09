const http = require('http');

// Mock the OpenAI client so no real LLM calls are made
const mockCreate = jest.fn();
jest.mock('openai', () => {
  return jest.fn().mockImplementation(() => ({
    chat: { completions: { create: mockCreate } }
  }));
});

// Avoid touching the AI database (memory is only used with a sessionId anyway)
jest.mock('./memory', () => ({
  storeConversation: jest.fn(),
  getRecentContext: jest.fn(() => [])
}));

describe('runAgentStream MCP tool dispatch', () => {
  let server;
  let runAgentStream;
  const mcpRequests = []; // every tools/call the fake MCP server receives
  let connectRefused = false; // makes the fake `connect` tool answer with an error, like a bad connection string

  beforeAll((done) => {
    // Fake MCP server: answers initialize with a session id and records tool calls
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const msg = JSON.parse(body);
        res.setHeader('Content-Type', 'application/json');
        if (msg.method === 'initialize') {
          res.setHeader('mcp-session-id', 'test-mcp-session');
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }));
          return;
        }
        if (msg.method === 'tools/call') {
          mcpRequests.push({
            tool: msg.params.name,
            args: msg.params.arguments,
            sessionHeader: req.headers['mcp-session-id']
          });
          // MCP server v3: `connect` hands back a connectionId that every data tool must send
          const result = msg.params.name === 'connect' && connectRefused
            ? { isError: true, content: [{ type: 'text', text: 'You need to connect to a MongoDB instance' }] }
            : msg.params.name === 'connect'
            ? { content: [{ type: 'text', text: 'Your connectionId is "conn-123"' }], structuredContent: { connectionId: 'conn-123' } }
            : { content: [{ type: 'text', text: '[]' }] };
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
          return;
        }
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }));
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      process.env.MCP_SERVER_URL = `http://127.0.0.1:${port}/mcp`;
      process.env.MCP_ID_TOKEN_AUDIENCE = process.env.MCP_SERVER_URL; // localhost -> no Google auth
      process.env.MDB_MCP_CONNECTION_STRING = 'mongodb://127.0.0.1:27017/mmm_AI';
      process.env.OPENAI_API_KEY = 'test-openai-key';
      runAgentStream = require('./agent').runAgentStream; // env is read at require time
      done();
    });
  });

  afterAll((done) => {
    server.close(done);
  });

  test('executes a model-requested find tool call against the MCP session', async () => {
    // Turn 1: model asks for a find; turn 2: model gives its final answer
    mockCreate
      .mockResolvedValueOnce({
        choices: [{
          message: {
            content: null,
            tool_calls: [{
              id: 'tc1',
              type: 'function',
              function: {
                name: 'mcp_call',
                arguments: JSON.stringify({ tool: 'find', collection: 'person', filter: {} })
              }
            }]
          }
        }]
      })
      .mockResolvedValueOnce({
        choices: [{ message: { content: 'final answer' } }]
      });

    const events = [];
    const { reply, queries } = await runAgentStream({ prompt: 'who is the suspect?', threadId: null, emit: (e) => events.push(e) });

    expect(reply).toBe('final answer');
    // the UI shows what the agent ran
    expect(queries).toEqual([expect.objectContaining({ tool: 'find', collection: 'person', isError: false })]);
    // ...and the stream announces it as evidence
    expect(events.find((e) => e.type === 'STATE_DELTA').delta[0].value).toMatchObject({ tool: 'find', collection: 'person' });

    // The find tool call must reach the MCP server, bound to the established session
    const findCall = mcpRequests.find((r) => r.tool === 'find');
    expect(findCall).toBeDefined();
    expect(findCall.sessionHeader).toBe('test-mcp-session');
    // ...and must carry the connectionId that `connect` returned (v3 rejects data tools without it)
    expect(findCall.args.connectionId).toBe('conn-123');

    // The tool result fed back to the model must be a success, not an internal failure
    const secondCallMessages = mockCreate.mock.calls[1][0].messages;
    const toolMessage = secondCallMessages.find((m) => m.role === 'tool');
    expect(toolMessage).toBeDefined();
    expect(JSON.stringify(toolMessage.content)).not.toContain('MCP call failed');
  });

  test('a refused MCP connect fails the run with the reason, before any data tool is called', async () => {
    connectRefused = true;
    mcpRequests.length = 0;
    try {
      await expect(runAgentStream({ prompt: 'who is the suspect?', threadId: null, emit: () => {} })).rejects.toThrow(
        /MCP connect failed: You need to connect/
      );
      expect(mcpRequests.some((r) => r.tool === 'find')).toBe(false);
    } finally {
      connectRefused = false;
    }
  });
});
