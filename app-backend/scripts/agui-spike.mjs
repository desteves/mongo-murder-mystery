// Spike for the frontend (not part of CI): runs the OFFICIAL @ag-ui/client against a throwaway local server that streams canned AG-UI runs
// built with our own agui.js. No LLM, MCP or database needed. It answers the questions the frontend wrapper depends on:
//   - which subscriber callbacks fire, and in what shape, for a full run (text, tool call, state delta)
//   - how an HTTP error (401, 429, 400) before the stream looks to the caller
//   - what a dropped connection and a client abort look like
//
//   cd app-backend && npm i --no-save @ag-ui/client && node scripts/agui-spike.mjs
import http from 'node:http';
import { createRequire } from 'node:module';
import { HttpAgent } from '@ag-ui/client';

const require = createRequire(import.meta.url);
const { events: ev, sse } = require('../agui.js');

const KEY = 'spike-key';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- the throwaway server ----------
const server = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw || '{}');
  const send = (e) => res.write(sse(e));
  const head = () => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' });
  };
  const json = (status, payload) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  };

  if (req.url === '/unauth' || req.headers['x-api-key'] !== KEY) return json(401, { error: 'Invalid API key' });
  if (req.url === '/limited') return json(429, { err: 'Too many agent requests. Please slow down and retry in a minute.' });
  if (req.url === '/bad') return json(400, { err: 'Invalid threadId' });

  const { threadId, runId } = body;
  head();
  send(ev.runStarted(threadId, runId));

  if (req.url === '/drop') { // the connection dies without a terminal event
    await wait(30);
    return res.destroy();
  }
  if (req.url === '/slow') { // a long run, for the abort test
    send(ev.stateSnapshot({ queries: [] }));
    for (let i = 0; i < 50; i += 1) { await wait(100); if (res.destroyed) return; res.write(': keep-alive\n\n'); }
    return res.end();
  }

  // /ok: a complete run like the real agent's
  send(ev.stateSnapshot({ queries: [] }));
  send(ev.stepStarted('model-turn-1'));
  send(ev.textStart('m1')); send(ev.textContent('m1', 'Let me check.')); send(ev.textEnd('m1'));
  send(ev.toolStart('tc1', 'mcp_call', 'm1'));
  send(ev.toolArgs('tc1', '{"tool":"find",')); send(ev.toolArgs('tc1', '"collection":"person"}'));
  send(ev.toolEnd('tc1'));
  send(ev.stateDelta([{ op: 'add', path: '/queries/-', value: { tool: 'find', collection: 'person', isError: false } }]));
  send(ev.toolResult('r1', 'tc1', '[{"name":"Ann"}]'));
  send(ev.stepFinished('model-turn-1'));
  send(ev.stepStarted('model-turn-2'));
  send(ev.textStart('m2')); send(ev.textContent('m2', 'Ann is ')); send(ev.textContent('m2', 'a witness.')); send(ev.textEnd('m2'));
  send(ev.stepFinished('model-turn-2'));
  send(ev.runFinished(threadId, runId, { reply: 'Ann is a witness.' }));
  res.end();
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---------- one scenario ----------
const SUBSCRIBER_CALLBACKS = [
  'onRunStartedEvent', 'onRunFinishedEvent', 'onRunErrorEvent', 'onRunFailed', 'onRunFinalized',
  'onTextMessageStartEvent', 'onTextMessageContentEvent', 'onTextMessageEndEvent',
  'onToolCallStartEvent', 'onToolCallArgsEvent', 'onToolCallEndEvent', 'onToolCallResultEvent',
  'onStateSnapshotEvent', 'onStateDeltaEvent', 'onStateChanged', 'onMessagesChanged', 'onNewMessage', 'onNewToolCall',
  'onStepStartedEvent', 'onStepFinishedEvent',
];

async function scenario(name, path, { key = KEY, abortAfterMs } = {}) {
  console.log(`\n===== ${name} =====`);
  const agent = new HttpAgent({ url: `${base}${path}`, headers: { 'x-api-key': key }, threadId: 'spike-thread' });
  agent.messages = [{ id: 'u1', role: 'user', content: 'who is the suspect?' }];

  const fired = [];
  const subscriber = {};
  for (const cb of SUBSCRIBER_CALLBACKS) {
    subscriber[cb] = (params) => {
      fired.push(cb);
      if (cb === 'onToolCallEndEvent') console.log('  onToolCallEndEvent ->', { toolCallName: params.toolCallName, toolCallArgs: params.toolCallArgs });
      if (cb === 'onTextMessageContentEvent') console.log('  onTextMessageContentEvent ->', { delta: params.event?.delta, buffer: params.textMessageBuffer });
      if (cb === 'onStateChanged') console.log('  onStateChanged ->', JSON.stringify(params.state));
      if (cb === 'onRunErrorEvent') console.log('  onRunErrorEvent ->', JSON.stringify(params.event));
      if (cb === 'onRunFailed') console.log('  onRunFailed ->', params.error?.name, params.error?.message);
    };
  }

  if (abortAfterMs) setTimeout(() => { console.log('  (aborting the run)'); agent.abortRun?.(); }, abortAfterMs);

  try {
    const result = await agent.runAgent({ runId: `run-${Date.now()}` }, subscriber);
    console.log('  runAgent RESOLVED, keys:', Object.keys(result ?? {}), 'result =', JSON.stringify(result?.result));
  } catch (error) {
    console.log('  runAgent THREW:', error?.name, '|', error?.message);
    console.log('  error props:', Object.getOwnPropertyNames(error ?? {}).join(', '), '| status =', error?.status ?? error?.response?.status);
  }
  console.log('  callbacks fired:', [...new Set(fired)].join(', '));
  console.log('  agent.state:', JSON.stringify(agent.state));
  console.log('  agent.messages:', JSON.stringify(agent.messages.map((m) => ({ role: m.role, content: m.content?.slice?.(0, 60), toolCalls: m.toolCalls?.map((t) => t.function?.name) }))));
}

await scenario('FULL RUN (text, tool call, state delta)', '/ok');
await scenario('401: wrong API key', '/ok', { key: 'wrong' });
await scenario('429: rate limited', '/limited');
await scenario('400: bad input', '/bad');
await scenario('DROPPED connection, no terminal event', '/drop');
await scenario('CLIENT ABORT mid-run', '/slow', { abortAfterMs: 400 });

server.close();
console.log('\nDone.');
process.exit(0);
