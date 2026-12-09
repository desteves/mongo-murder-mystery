// Checks an AG-UI event stream against the protocol: every event must pass the official zod schemas from @ag-ui/core, and the
// lifecycle rules of the spec must hold. (The package ships no conformance suite; this is ours.)
const { EventSchemas } = require('@ag-ui/core/schemas');

/** Splits raw SSE text into events, asserting the framing: `data: {json}` lines, blank-line separated, LF only. */
function parseSse(raw) {
  if (raw.includes('\r')) throw new Error('SSE output must use LF line endings only');
  const frames = raw.split('\n\n').filter((frame) => frame.length > 0);
  const out = [];
  for (const frame of frames) {
    if (frame.startsWith(':')) continue; // a comment (keep-alive)
    if (!frame.startsWith('data: ') || frame.includes('\n')) throw new Error(`Bad SSE frame: ${JSON.stringify(frame).slice(0, 120)}`);
    out.push(JSON.parse(frame.slice(6)));
  }
  return out;
}

/** Applies the only JSON Patch operation this agent produces (add to an array end or an object member). */
function applyPatch(doc, patch) {
  for (const op of patch) {
    if (op.op !== 'add') throw new Error(`Unsupported patch op ${op.op}`);
    const parts = op.path.split('/').slice(1);
    let target = doc;
    for (const part of parts.slice(0, -1)) target = target[part];
    const last = parts[parts.length - 1];
    if (Array.isArray(target)) {
      if (last === '-') target.push(op.value);
      else target.splice(Number(last), 0, op.value);
    } else {
      target[last] = op.value;
    }
  }
  return doc;
}

/**
 * Asserts a full run. `expect` is { threadId, runId, terminal: 'RUN_FINISHED' | 'RUN_ERROR' }. Throws a descriptive error on the
 * first violation; returns a summary useful for further assertions.
 */
function assertAgUiStream(events, expect = {}) {
  const fail = (message) => { throw new Error(`AG-UI conformance: ${message}`); };
  if (!events.length) fail('empty stream');

  events.forEach((event, i) => {
    const parsed = EventSchemas.safeParse(event);
    if (!parsed.success) fail(`event ${i} (${event.type}) fails the official schema: ${parsed.error.issues.map((x) => `${x.path.join('.')} ${x.message}`).join('; ')}`);
  });

  if (events[0].type !== 'RUN_STARTED') fail(`first event is ${events[0].type}, not RUN_STARTED`);
  if (expect.threadId && events[0].threadId !== expect.threadId) fail('RUN_STARTED threadId mismatch');
  if (expect.runId && events[0].runId !== expect.runId) fail('RUN_STARTED runId mismatch');

  const terminals = events.filter((e) => e.type === 'RUN_FINISHED' || e.type === 'RUN_ERROR');
  if (terminals.length !== 1) fail(`expected exactly one terminal event, found ${terminals.length}`);
  if (events[events.length - 1] !== terminals[0]) fail('the terminal event must be last');
  if (expect.terminal && terminals[0].type !== expect.terminal) fail(`terminal is ${terminals[0].type}, expected ${expect.terminal}`);
  if (terminals[0].type === 'RUN_FINISHED') {
    if (terminals[0].threadId !== events[0].threadId || terminals[0].runId !== events[0].runId) fail('RUN_FINISHED ids must match RUN_STARTED');
  }

  const openText = new Map(); // messageId -> chunks
  const doneText = new Set();
  const calls = new Map(); // toolCallId -> { args: '', state: 'open'|'ended'|'resulted' }
  const resultMessageIds = new Set();
  const stepsOpen = [];
  let state = null;
  const summary = { text: [], toolCalls: [], queries: [], reply: undefined };

  for (const e of events) {
    switch (e.type) {
      case 'TEXT_MESSAGE_START':
        if (openText.has(e.messageId) || doneText.has(e.messageId)) fail(`message ${e.messageId} started twice`);
        openText.set(e.messageId, []);
        break;
      case 'TEXT_MESSAGE_CONTENT':
        if (!openText.has(e.messageId)) fail(`content for unopened message ${e.messageId}`);
        if (!e.delta) fail('empty text delta');
        openText.get(e.messageId).push(e.delta);
        break;
      case 'TEXT_MESSAGE_END':
        if (!openText.has(e.messageId)) fail(`end for unopened message ${e.messageId}`);
        if (!openText.get(e.messageId).length) fail(`message ${e.messageId} ended without content`);
        summary.text.push(openText.get(e.messageId).join(''));
        doneText.add(e.messageId);
        openText.delete(e.messageId);
        break;
      case 'TOOL_CALL_START':
        if (calls.has(e.toolCallId)) fail(`tool call ${e.toolCallId} started twice`);
        calls.set(e.toolCallId, { name: e.toolCallName, args: '', state: 'open' });
        break;
      case 'TOOL_CALL_ARGS': {
        const call = calls.get(e.toolCallId);
        if (!call || call.state !== 'open') fail(`args for a tool call that is not open (${e.toolCallId})`);
        if (!e.delta) fail('empty tool args delta');
        call.args += e.delta;
        break;
      }
      case 'TOOL_CALL_END': {
        const call = calls.get(e.toolCallId);
        if (!call || call.state !== 'open') fail(`end for a tool call that is not open (${e.toolCallId})`);
        try { JSON.parse(call.args); } catch { fail(`tool call ${e.toolCallId} arguments are not valid JSON: ${call.args.slice(0, 80)}`); }
        call.state = 'ended';
        break;
      }
      case 'TOOL_CALL_RESULT': {
        const call = calls.get(e.toolCallId);
        if (!call || call.state !== 'ended') fail(`result before the tool call ended (${e.toolCallId})`);
        if (resultMessageIds.has(e.messageId) || doneText.has(e.messageId)) fail(`result messageId ${e.messageId} is not unique`);
        resultMessageIds.add(e.messageId);
        call.state = 'resulted';
        summary.toolCalls.push({ name: call.name, args: JSON.parse(call.args), result: e.content });
        break;
      }
      case 'STEP_STARTED':
        stepsOpen.push(e.stepName);
        break;
      case 'STEP_FINISHED':
        if (stepsOpen.pop() !== e.stepName) fail(`STEP_FINISHED ${e.stepName} does not match the open step`);
        break;
      case 'STATE_SNAPSHOT':
        state = JSON.parse(JSON.stringify(e.snapshot));
        break;
      case 'STATE_DELTA':
        if (state === null) fail('STATE_DELTA before any STATE_SNAPSHOT');
        applyPatch(state, e.delta);
        break;
      case 'RUN_FINISHED':
        summary.reply = e.result?.reply;
        break;
      default:
        break;
    }
  }
  // After RUN_ERROR nothing more is processed, so a run that failed mid-step may legitimately leave groups open.
  if (terminals[0].type === 'RUN_FINISHED') {
    if (openText.size) fail('a text message was left open');
    for (const [id, call] of calls) if (call.state !== 'resulted') fail(`tool call ${id} never got its result`);
    if (stepsOpen.length) fail('a step was left open');
  }
  summary.queries = state?.queries || [];
  return summary;
}

module.exports = { parseSse, assertAgUiStream, applyPatch };
