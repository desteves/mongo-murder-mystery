import test from 'node:test';
import assert from 'node:assert/strict';
import { runAgentStream, AgentRunError, messageFor, queriesFromState, describeToolCall } from './aguiRun.js';

// A fake of the official HttpAgent: runAgent replays a script against the subscriber the way the library would.
function fakeAgent(script, { throws } = {}) {
  const agent = {
    messages: [],
    aborted: false,
    abortRun() { agent.aborted = true; },
    async runAgent(params, subscriber) {
      agent.params = params;
      for (const [name, arg] of script) {
        if (agent.aborted) return;
        await subscriber[name]?.(arg);
      }
      if (throws) throw throws;
    },
  };
  return agent;
}
const run = (agent, extra = {}) =>
  runAgentStream({ threadId: 't1', prompt: 'who?', url: 'http://x/agent/run', apiKey: 'k', createAgent: async () => agent, ...extra });

const FULL = [
  ['onTextMessageStartEvent', {}],
  ['onTextMessageContentEvent', { event: { delta: 'Let me check.' } }],
  ['onToolCallStartEvent', {}],
  ['onToolCallEndEvent', { toolCallName: 'mcp_call', toolCallArgs: { tool: 'find', collection: 'person' } }],
  ['onStateChanged', { state: { queries: [{ tool: 'find', collection: 'person', filter: { name: 'Ann' }, isError: false }] } }],
  ['onToolCallResultEvent', {}],
  ['onTextMessageStartEvent', {}],
  ['onTextMessageContentEvent', { event: { delta: 'Ann is ' } }],
  ['onTextMessageContentEvent', { event: { delta: 'a witness.' } }],
  ['onRunFinishedEvent', { event: { result: { reply: 'Ann is a witness.' } } }],
];

test('a full run resolves the reply and the evidence, and streams text, status and queries', async () => {
  const agent = fakeAgent(FULL);
  const texts = [];
  const statuses = [];
  const queryLists = [];
  const result = await run(agent, { onText: (t) => texts.push(t), onStatus: (s) => statuses.push(s), onQueries: (q) => queryLists.push(q) });
  assert.equal(result.reply, 'Ann is a witness.');
  assert.deepEqual(result.queries, [{ shell: 'db.person.find({"name":"Ann"})', isError: false }]);
  assert.deepEqual(statuses, ['Searching person…', 'Reading the results…']);
  assert.equal(queryLists.length, 1);
  assert.equal(texts.at(-1), 'Ann is a witness.');
});

test('text said before a tool call is cleared: it was thinking aloud, not the finding', async () => {
  const texts = [];
  await run(fakeAgent(FULL), { onText: (t) => texts.push(t) });
  assert.ok(texts.includes('Let me check.'));
  const afterThinking = texts.slice(texts.indexOf('Let me check.') + 1);
  assert.equal(afterThinking[0], ''); // cleared when the tool call began
});

test('only the user prompt is sent, with the thread id and a fresh run id', async () => {
  const agent = fakeAgent(FULL);
  await run(agent);
  assert.equal(agent.messages.length, 1);
  assert.deepEqual({ role: agent.messages[0].role, content: agent.messages[0].content }, { role: 'user', content: 'who?' });
  assert.match(agent.params.runId, /\S+/);
});

test('falls back to the streamed text when the result carries no reply', async () => {
  const agent = fakeAgent([
    ['onTextMessageContentEvent', { event: { delta: 'Done.' } }],
    ['onRunFinishedEvent', { event: {} }],
  ]);
  assert.equal((await run(agent)).reply, 'Done.');
});

test('RUN_ERROR codes become AgentRunError with fixed wording and the evidence found so far', async () => {
  const agent = fakeAgent([
    ['onStateChanged', { state: { queries: [{ tool: 'count', collection: 'crime', filter: {} }] } }],
    ['onRunErrorEvent', { event: { code: 'STEP_LIMIT', message: 'server text' } }],
  ]);
  await assert.rejects(run(agent), (e) => {
    assert.ok(e instanceof AgentRunError);
    assert.equal(e.code, 'STEP_LIMIT');
    assert.equal(e.message, messageFor('STEP_LIMIT'));
    assert.equal(e.queries.length, 1);
    return true;
  });
});

test('an unknown RUN_ERROR code falls back to the server message', async () => {
  const agent = fakeAgent([['onRunErrorEvent', { event: { code: 'WEIRD', message: 'Custom text' } }]]);
  await assert.rejects(run(agent), (e) => e.code === 'WEIRD' && e.message === 'Custom text');
});

test('HTTP errors before the stream map by status', async () => {
  for (const [status, code] of [[401, 'HTTP_401'], [429, 'HTTP_429'], [400, 'HTTP_400'], [503, 'HTTP_503'], [404, 'HTTP_404']]) {
    const agent = fakeAgent([], { throws: Object.assign(new Error('x'), { status, payload: { err: 'server says' } }) });
    await assert.rejects(run(agent), (e) => e.code === code && e.status === status);
  }
  const agent = fakeAgent([], { throws: Object.assign(new Error('x'), { status: 418, payload: { err: 'teapot' } }) });
  await assert.rejects(run(agent), (e) => e.message === 'teapot');
});

test('a dropped connection is NETWORK', async () => {
  const agent = fakeAgent([], { throws: new TypeError('terminated') });
  await assert.rejects(run(agent), (e) => e.code === 'NETWORK');
});

test('a stream that ends without RUN_FINISHED is TRUNCATED', async () => {
  const agent = fakeAgent([['onTextMessageContentEvent', { event: { delta: 'half an ans' } }]]);
  await assert.rejects(run(agent), (e) => e.code === 'TRUNCATED');
});

test('aborting stops the agent and rejects with ABORTED, keeping the evidence so far', async () => {
  const controller = new AbortController();
  const agent = fakeAgent([
    ['onStateChanged', { state: { queries: [{ tool: 'find', collection: 'person', filter: {} }] } }],
    ['onToolCallResultEvent', {}],
  ]);
  const promise = run(agent, { signal: controller.signal, onStatus: () => controller.abort() });
  await assert.rejects(promise, (e) => e.code === 'ABORTED' && e.queries.length === 1);
  assert.equal(agent.aborted, true);
});

test('an already-aborted signal never starts a run', async () => {
  const controller = new AbortController();
  controller.abort();
  let created = false;
  await assert.rejects(
    runAgentStream({ threadId: 't', prompt: 'p', signal: controller.signal, createAgent: async () => { created = true; } }),
    (e) => e.code === 'ABORTED',
  );
  assert.equal(created, false);
});

test('the client reporting its own abort as a RUN_ERROR is still ABORTED', async () => {
  const agent = fakeAgent([['onRunErrorEvent', { event: { code: 'abort', message: 'aborted' } }]]);
  await assert.rejects(run(agent), (e) => e.code === 'ABORTED');
});

test('queriesFromState caps the list and tolerates junk', () => {
  assert.deepEqual(queriesFromState(null), []);
  assert.deepEqual(queriesFromState({ queries: 'x' }), []);
  const many = Array.from({ length: 15 }, () => ({ tool: 'list-collections' }));
  assert.equal(queriesFromState({ queries: many }).length, 10);
});

test('describeToolCall gives a short line', () => {
  assert.equal(describeToolCall('mcp_call', { tool: 'find', collection: 'person' }), 'Searching person…');
  assert.equal(describeToolCall('mcp_call', { tool: 'count', collection: 'crime' }), 'Counting in crime…');
  assert.equal(describeToolCall('mcp_call', {}), 'Checking the case files…');
  assert.equal(describeToolCall(undefined, undefined), 'Working…');
});
