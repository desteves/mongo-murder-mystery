// HTTP-level checks for POST /agent/run through the real Express app: API key, validation, the stream's headers, and that the
// compression middleware leaves the event stream alone. The agent itself is faked, so this needs no LLM and no MCP server.
const request = require('supertest');
const { parseSse, assertAgUiStream } = require('./test-helpers/agui-conformance');

jest.mock('./agent', () => ({
  runAgent: jest.fn(),
  STEP_LIMIT_REPLY: 'Agent reached step limit without a final answer.',
  runAgentStream: jest.fn(async ({ emit }) => {
    emit({ type: 'STATE_SNAPSHOT', snapshot: { queries: [] } });
    emit({ type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' });
    emit({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'x'.repeat(5000) }); // long enough that compression would kick in
    emit({ type: 'TEXT_MESSAGE_END', messageId: 'm1' });
    return { reply: 'x'.repeat(5000) };
  }),
}));

process.env.OPENAI_API_KEY = 'test-openai-key';
process.env.MDB_MCP_CONNECTION_STRING = 'mongodb://127.0.0.1:27017/mmm_AI';
process.env.MCP_SERVER_URL = 'http://127.0.0.1:9/mcp';
delete process.env.GROVE_API_KEY;

const { app } = require('./server.js');

const KEY = process.env.INTERNAL_API_KEY;
const body = (extra = {}) => ({
  threadId: 'thread-http',
  runId: 'run-http',
  messages: [{ id: 'u1', role: 'user', content: 'hello' }],
  tools: [],
  context: [],
  state: {},
  forwardedProps: {},
  ...extra,
});

const collectText = (res, cb) => {
  let data = '';
  res.setEncoding('utf8');
  res.on('data', (chunk) => { data += chunk; });
  res.on('end', () => cb(null, data));
};

describe('POST /agent/run over HTTP', () => {
  test('streams a compliant run, uncompressed, with the SSE headers', async () => {
    const res = await request(app)
      .post('/agent/run')
      .set('x-api-key', KEY)
      .set('Accept', 'text/event-stream')
      .set('Accept-Encoding', 'gzip')
      .send(body())
      .buffer(true)
      .parse(collectText);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
    expect(res.headers['cache-control']).toBe('no-cache, no-transform');
    expect(res.headers['x-accel-buffering']).toBe('no');
    expect(res.headers['content-encoding']).toBeUndefined();

    const summary = assertAgUiStream(parseSse(res.body), { threadId: 'thread-http', runId: 'run-http', terminal: 'RUN_FINISHED' });
    expect(summary.text).toEqual(['x'.repeat(5000)]);
  });

  test('without an API key it is refused before any stream', async () => {
    const res = await request(app).post('/agent/run').send(body());
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/json/);
  });

  test('bad input is a JSON 400, not a stream', async () => {
    const res = await request(app).post('/agent/run').set('x-api-key', KEY).send(body({ threadId: 'bad id' }));
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body).toEqual({ err: 'Invalid threadId' });
  });

  test('malformed JSON is a JSON 400', async () => {
    const res = await request(app).post('/agent/run').set('x-api-key', KEY).set('Content-Type', 'application/json').send('{not json');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ err: 'Invalid JSON in request body' });
  });
});
