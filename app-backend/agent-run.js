// POST /agent/run: the agent over AG-UI (HTTP + SSE). The Express wiring lives in server.js; the handler is built here from plain
// dependencies so it can be tested with fake request and response objects (no ports needed).

const logger = require('./logger');
const { events, sse, sseComment, createEmitter } = require('./agui');
const { runAgentStream, STEP_LIMIT_REPLY } = require('./agent');

const MAX_PROMPT_LENGTH = 512;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/; // threadId becomes the memory session_id: keep it to a safe alphabet
const SESSION_LOST = /session not found|-32003/i;

const isId = (value) => typeof value === 'string' && ID_PATTERN.test(value);

/**
 * Validates a RunAgentInput. Returns { error } for a bad request (the caller answers 400 before any stream opens), or the fields
 * the run needs. Everything else in the input (tools, context, state, forwardedProps and every message but the last) is ignored on
 * purpose: the model only ever sees the server's system prompt, the server's memory for this thread and this one user prompt, so a
 * client cannot inject system, developer or tool content or its own tools.
 */
function parseRunInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Missing RunAgentInput' };
  const { threadId, runId, parentRunId, messages, resume } = body;
  if (!isId(threadId)) return { error: 'Invalid threadId' };
  if (!isId(runId)) return { error: 'Invalid runId' };
  if (parentRunId !== undefined && parentRunId !== null && !isId(parentRunId)) return { error: 'Invalid parentRunId' };
  // A resume would continue a paused run. This agent never pauses, so silently ignoring one could mislead the client.
  if (resume !== undefined && resume !== null) return { error: 'resume is not supported' };
  if (!Array.isArray(messages) || messages.length === 0) return { error: 'Missing messages' };

  const last = messages[messages.length - 1];
  if (!last || last.role !== 'user') return { error: 'The last message must be a user message' };
  let text = last.content;
  if (Array.isArray(text)) {
    text = text.filter((part) => part && part.type === 'text' && typeof part.text === 'string').map((part) => part.text).join('\n');
  }
  if (typeof text !== 'string' || !text.trim()) return { error: 'Missing prompt' };
  if (text.length > MAX_PROMPT_LENGTH) return { error: `Prompt too long (max ${MAX_PROMPT_LENGTH} characters).` };

  return { threadId, runId, parentRunId: parentRunId || undefined, prompt: text.trim() };
}

/** What the stream tells the client when a run fails: a stable code and a message that never leaks internals (those go to the log). */
function describeRunError(err, signal) {
  if (signal?.aborted) {
    const code = signal.reason?.code || 'ABORTED';
    return code === 'RUN_TIMEOUT'
      ? { code, message: 'The run took too long. Please try again, or ask something narrower.' }
      : { code: 'ABORTED', message: 'The run was cancelled.' };
  }
  if (err?.code === 'STEP_LIMIT') return { code: 'STEP_LIMIT', message: STEP_LIMIT_REPLY };
  if (SESSION_LOST.test(err?.message || '')) {
    return { code: 'MCP_SESSION_LOST', message: 'The data connection was reset. Please try again.' };
  }
  return { code: 'AGENT_ERROR', message: 'The agent could not finish this request.' };
}

/**
 * Builds the Express handler. `run` is the agent (runAgentStream by default); `getMissingEnvs` returns the names of unset settings.
 * Rate limiting and the API key are applied before it, in server.js.
 */
function createAgentRunHandler({
  run = runAgentStream,
  getMissingEnvs = () => [],
  budgetMs = parseInt(process.env.AGENT_RUN_BUDGET_MS || '90000', 10),
  heartbeatMs = 15000,
} = {}) {
  return async function agentRunHandler(req, res) {
    const log = req.log || logger;
    const input = parseRunInput(req.body);
    if (input.error) return res.status(400).json({ err: input.error });

    const missing = getMissingEnvs();
    if (missing.length) {
      log.error({ missing }, 'Agent envs missing');
      return res.status(503).json({ err: `Agent unavailable. Missing envs: ${missing.join(', ')}` });
    }

    // From here on the response is a stream: failures are RUN_ERROR events, never a second JSON body.
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform'); // no-transform: proxies must not re-encode the stream
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const write = (text) => {
      if (!res.writableEnded && !res.destroyed) res.write(text);
    };
    const { emit, state } = createEmitter((event) => write(sse(event)));

    const controller = new AbortController();
    const abort = (code, message) => {
      if (!controller.signal.aborted) controller.abort(Object.assign(new Error(message), { code }));
    };
    const heartbeat = setInterval(() => write(sseComment('keep-alive')), heartbeatMs);
    const budget = setTimeout(() => abort('RUN_TIMEOUT', 'Run exceeded its time budget'), budgetMs);
    res.on('close', () => {
      if (!res.writableEnded) abort('ABORTED', 'Client closed the connection');
    });

    const started = Date.now();
    emit(events.runStarted(input.threadId, input.runId, input.parentRunId));
    try {
      const result = await run({
        prompt: input.prompt,
        threadId: input.threadId,
        runId: input.runId,
        parentRunId: input.parentRunId,
        signal: controller.signal,
        emit,
      });
      emit(events.runFinished(input.threadId, input.runId, { reply: result.reply }));
      log.info({ threadId: input.threadId, runId: input.runId, events: state.count, ms: Date.now() - started }, 'Agent run finished');
    } catch (err) {
      const { code, message } = describeRunError(err, controller.signal);
      log.warn({ threadId: input.threadId, runId: input.runId, code, error: err?.message, events: state.count, ms: Date.now() - started }, 'Agent run failed');
      emit(events.runError(message, code));
    } finally {
      clearInterval(heartbeat);
      clearTimeout(budget);
      if (!res.writableEnded) res.end();
    }
  };
}

module.exports = { createAgentRunHandler, parseRunInput, describeRunError, MAX_PROMPT_LENGTH };
