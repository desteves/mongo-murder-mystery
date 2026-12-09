// One agent run over AG-UI (https://github.com/ag-ui-protocol/ag-ui): POST /agent/run, events streamed back over SSE.
// The official @ag-ui/client does the transport and event parsing; this wrapper turns its subscriber callbacks into the few things the
// panel needs (live text, the tool call in progress, the evidence list) and maps every failure to a code plus a plain message.
//
// The client library is loaded with a dynamic import so only the AI panel pays for it (its own chunk, see vite.config.js).
import { toShell } from './shell.js';

export const MAX_EVIDENCE = 10; // the server caps the evidence list too

const newId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;

/** A failed run. `code` is stable: HTTP_<status>, STEP_LIMIT, RUN_TIMEOUT, MCP_SESSION_LOST, AGENT_ERROR, NETWORK, TRUNCATED, ABORTED. */
export class AgentRunError extends Error {
  constructor(code, message, { status, queries } = {}) {
    super(message);
    this.name = 'AgentRunError';
    this.code = code;
    this.status = status;
    this.queries = queries || [];
  }
}

const MESSAGES = {
  STEP_LIMIT: "I couldn't finish that one: it needed too many steps. Try again, or ask something narrower.",
  RUN_TIMEOUT: 'That took too long. Try again, or ask something narrower.',
  MCP_SESSION_LOST: 'The data connection was reset. Please try again.',
  AGENT_ERROR: 'The agent could not finish this request. Try again in a moment.',
  NETWORK: 'Unable to reach the server. Please check your internet connection.',
  TRUNCATED: 'The connection dropped before the answer was complete. Try again.',
  HTTP_400: 'That question could not be sent. Try rewording it.',
  HTTP_401: 'Authentication failed. Please refresh the page.',
  HTTP_429: 'You are going a little fast. Wait about a minute and try again.',
  HTTP_503: 'The agent is temporarily unavailable. Please try again later.',
};

/** The message a person sees for a code. A server-sent message is used only for codes that have no fixed wording. */
export function messageFor(code, serverMessage) {
  return MESSAGES[code] || serverMessage || 'Something went wrong. Please try again.';
}

/** Evidence entries from the stream's state ({ queries: [...] }) as the shell lines the panel lists. */
export function queriesFromState(state) {
  const list = Array.isArray(state?.queries) ? state.queries : [];
  return list.slice(0, MAX_EVIDENCE).map((q) => ({ shell: toShell(q), isError: !!q.isError }));
}

/** A short, human line for a tool call in progress, e.g. "Searching person…". */
export function describeToolCall(name, args) {
  const call = args && typeof args === 'object' ? args : {};
  const target = typeof call.collection === 'string' ? call.collection : null;
  switch (call.tool) {
    case 'find':
      return target ? `Searching ${target}…` : 'Searching…';
    case 'count':
      return target ? `Counting in ${target}…` : 'Counting…';
    case 'aggregate':
      return target ? `Analysing ${target}…` : 'Analysing…';
    case 'list-collections':
      return 'Listing the collections…';
    default:
      return name ? 'Checking the case files…' : 'Working…';
  }
}

async function defaultCreateAgent({ url, apiKey, threadId }) {
  const { HttpAgent } = await import('@ag-ui/client');
  return new HttpAgent({ url, headers: { 'x-api-key': apiKey }, threadId });
}

/** Starts loading the client library early so the first question does not wait for it. */
export function warmAgentClient() {
  return import('@ag-ui/client').catch(() => null);
}

function toRunError(error, signal) {
  if (error instanceof AgentRunError) return error;
  if (signal?.aborted) return new AgentRunError('ABORTED', 'Stopped.');
  const status = error?.status ?? error?.response?.status;
  if (Number.isInteger(status)) {
    const code = `HTTP_${status}`;
    const serverMessage = error?.payload?.err || error?.payload?.error;
    return new AgentRunError(code, messageFor(code, serverMessage), { status });
  }
  // fetch failures (offline, dropped connection mid-stream) surface as a TypeError
  return new AgentRunError('NETWORK', messageFor('NETWORK'));
}

/**
 * Runs the agent once. Resolves { reply, queries } or throws an AgentRunError.
 *
 *   threadId   the conversation (the server's memory key); runId is made here
 *   prompt     the player's question: the only message sent, the server ignores any other
 *   signal     an AbortSignal; aborting rejects with code ABORTED
 *   onText     (text) the answer so far; restarts from '' when the agent starts a tool call (that text was thinking aloud)
 *   onStatus   (line) what the agent is doing right now, e.g. "Searching person…"
 *   onQueries  ([{shell, isError}]) the evidence list as it grows
 *   createAgent  injectable factory for tests
 */
export async function runAgentStream({
  threadId,
  prompt,
  signal,
  url,
  apiKey,
  onText = () => {},
  onStatus = () => {},
  onQueries = () => {},
  createAgent = defaultCreateAgent,
}) {
  if (signal?.aborted) throw new AgentRunError('ABORTED', 'Stopped.');

  const state = { text: '', queries: [], reply: null, finished: false, error: null };
  const agent = await createAgent({ url, apiKey, threadId });
  agent.messages = [{ id: newId(), role: 'user', content: prompt }];

  const onAbort = () => agent.abortRun?.();
  signal?.addEventListener('abort', onAbort, { once: true });

  const subscriber = {
    onTextMessageStartEvent: () => {
      state.text = '';
      onText('');
    },
    onTextMessageContentEvent: ({ event }) => {
      state.text += event?.delta ?? '';
      onText(state.text);
    },
    onToolCallStartEvent: () => {
      // Anything said before a tool call was the agent thinking aloud, not the finding: the finding is the last message.
      if (state.text) {
        state.text = '';
        onText('');
      }
    },
    onToolCallEndEvent: ({ toolCallName, toolCallArgs }) => onStatus(describeToolCall(toolCallName, toolCallArgs)),
    onToolCallResultEvent: () => onStatus('Reading the results…'),
    onStateChanged: ({ state: next }) => {
      state.queries = queriesFromState(next);
      onQueries(state.queries);
    },
    onRunFinishedEvent: ({ event }) => {
      state.finished = true;
      const reply = event?.result?.reply;
      state.reply = typeof reply === 'string' && reply.trim() ? reply : state.text;
    },
    onRunErrorEvent: ({ event }) => {
      state.error = { code: event?.code || 'AGENT_ERROR', message: event?.message };
    },
  };

  try {
    await agent.runAgent({ runId: newId() }, subscriber);
  } catch (error) {
    throw toRunError(error, signal);
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }

  if (signal?.aborted) throw new AgentRunError('ABORTED', 'Stopped.', { queries: state.queries });
  if (state.error) {
    const code = state.error.code === 'abort' ? 'ABORTED' : state.error.code;
    throw new AgentRunError(code, messageFor(code, state.error.message), { queries: state.queries });
  }
  if (!state.finished || !state.reply) throw new AgentRunError('TRUNCATED', messageFor('TRUNCATED'), { queries: state.queries });
  return { reply: state.reply, queries: state.queries };
}
