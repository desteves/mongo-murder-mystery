// AG-UI (https://github.com/ag-ui-protocol/ag-ui, spec 1.0) event helpers for the agent's HTTP + SSE endpoint.
//
// Hand-rolled on purpose: a handful of event shapes do not justify putting the ESM-first @ag-ui/encoder and its protobuf
// dependency into the production image. Compliance is proven in the tests, which validate every emitted event against the
// official zod schemas from @ag-ui/core (a devDependency).

const crypto = require('crypto');

const newId = () => crypto.randomUUID();

// Drop undefined fields so events carry only what the protocol defines (JSON.stringify drops them too, but tests compare objects).
const clean = (event) => Object.fromEntries(Object.entries(event).filter(([, value]) => value !== undefined));

const TERMINAL = new Set(['RUN_FINISHED', 'RUN_ERROR']);

const events = {
  runStarted: (threadId, runId, parentRunId) => clean({ type: 'RUN_STARTED', threadId, runId, parentRunId }),
  runFinished: (threadId, runId, result) => clean({ type: 'RUN_FINISHED', threadId, runId, result }),
  runError: (message, code) => clean({ type: 'RUN_ERROR', message, code }),
  stepStarted: (stepName) => ({ type: 'STEP_STARTED', stepName }),
  stepFinished: (stepName) => ({ type: 'STEP_FINISHED', stepName }),
  textStart: (messageId, role = 'assistant') => ({ type: 'TEXT_MESSAGE_START', messageId, role }),
  textContent: (messageId, delta) => ({ type: 'TEXT_MESSAGE_CONTENT', messageId, delta }),
  textEnd: (messageId) => ({ type: 'TEXT_MESSAGE_END', messageId }),
  toolStart: (toolCallId, toolCallName, parentMessageId) => clean({ type: 'TOOL_CALL_START', toolCallId, toolCallName, parentMessageId }),
  toolArgs: (toolCallId, delta) => ({ type: 'TOOL_CALL_ARGS', toolCallId, delta }),
  toolEnd: (toolCallId) => ({ type: 'TOOL_CALL_END', toolCallId }),
  toolResult: (messageId, toolCallId, content) => ({ type: 'TOOL_CALL_RESULT', messageId, toolCallId, content, role: 'tool' }),
  stateSnapshot: (snapshot) => ({ type: 'STATE_SNAPSHOT', snapshot }),
  stateDelta: (delta) => ({ type: 'STATE_DELTA', delta }),
};

/** One SSE frame for an event: `data: {json}` and a blank line, LF only. JSON.stringify never emits a raw newline. */
const sse = (event) => `data: ${JSON.stringify(event)}\n\n`;

/** An SSE comment line; clients ignore it, proxies see traffic. */
const sseComment = (text = 'keep-alive') => `: ${text}\n\n`;

/** Long tool output is cut for the stream (the model still receives it whole). */
function truncate(text, max = 4000) {
  const value = typeof text === 'string' ? text : JSON.stringify(text);
  if (value.length <= max) return value;
  return `${value.slice(0, max)}…[truncated ${value.length - max} characters]`;
}

/**
 * The single choke point every event passes through. It enforces the lifecycle rules of the protocol so a bug elsewhere
 * cannot produce an invalid stream: RUN_STARTED first, exactly one terminal event, nothing after it, no empty deltas.
 * `write(event)` does the actual output. Returns { emit, state }.
 */
function createEmitter(write) {
  const state = { started: false, terminal: false, count: 0 };

  function emit(event) {
    if (state.terminal) return false; // nothing may follow RUN_FINISHED or RUN_ERROR
    if (event.type === 'RUN_STARTED') {
      if (state.started) return false;
      state.started = true;
    } else if (!state.started) {
      throw new Error(`AG-UI stream must start with RUN_STARTED, got ${event.type}`);
    }
    if ((event.type === 'TEXT_MESSAGE_CONTENT' || event.type === 'TOOL_CALL_ARGS') && !event.delta) return false; // non-empty deltas only
    if (TERMINAL.has(event.type)) state.terminal = true;
    write(event);
    state.count += 1;
    return true;
  }

  return { emit, state };
}

module.exports = { events, sse, sseComment, truncate, createEmitter, newId };
