const { events, sse, sseComment, truncate, createEmitter } = require('./agui');
const { EventSchemas } = require('@ag-ui/core/schemas');

describe('AG-UI event factories', () => {
  const samples = {
    runStarted: events.runStarted('t', 'r'),
    runStartedParent: events.runStarted('t', 'r', 'p'),
    runFinished: events.runFinished('t', 'r', { reply: 'hi' }),
    runError: events.runError('boom', 'CODE'),
    stepStarted: events.stepStarted('model-turn-1'),
    stepFinished: events.stepFinished('model-turn-1'),
    textStart: events.textStart('m1'),
    textContent: events.textContent('m1', 'hello'),
    textEnd: events.textEnd('m1'),
    toolStart: events.toolStart('c1', 'mcp_call', 'm1'),
    toolStartNoParent: events.toolStart('c1', 'mcp_call'),
    toolArgs: events.toolArgs('c1', '{"tool":"find"}'),
    toolEnd: events.toolEnd('c1'),
    toolResult: events.toolResult('m2', 'c1', '[]'),
    stateSnapshot: events.stateSnapshot({ queries: [] }),
    stateDelta: events.stateDelta([{ op: 'add', path: '/queries/-', value: { tool: 'find' } }]),
  };

  test.each(Object.entries(samples))('%s passes the official schema', (_name, event) => {
    const parsed = EventSchemas.safeParse(event);
    expect(parsed.success).toBe(true);
  });

  test('optional fields are omitted, never null or undefined', () => {
    expect(events.runStarted('t', 'r')).toEqual({ type: 'RUN_STARTED', threadId: 't', runId: 'r' });
    expect(Object.keys(events.toolStart('c', 'n'))).not.toContain('parentMessageId');
    expect(events.runError('x')).toEqual({ type: 'RUN_ERROR', message: 'x' });
  });
});

describe('SSE framing', () => {
  test('one event per data line, blank-line terminated, LF only', () => {
    const frame = sse(events.textContent('m', 'line one\nline two'));
    expect(frame).toMatch(/^data: \{.*\}\n\n$/);
    expect(frame.slice(0, -2)).not.toContain('\n'); // a newline inside the text is escaped in the JSON
    expect(frame).not.toContain('\r');
  });

  test('comments are valid SSE comment lines', () => {
    expect(sseComment()).toBe(': keep-alive\n\n');
  });
});

describe('truncate', () => {
  test('leaves short text alone and marks the cut on long text', () => {
    expect(truncate('abc', 10)).toBe('abc');
    expect(truncate('x'.repeat(20), 10)).toBe(`${'x'.repeat(10)}…[truncated 10 characters]`);
    expect(truncate({ a: 1 }, 100)).toBe('{"a":1}');
  });
});

describe('createEmitter lifecycle guard', () => {
  const make = () => {
    const written = [];
    return { written, ...createEmitter((e) => written.push(e)) };
  };

  test('refuses anything before RUN_STARTED', () => {
    const { emit } = make();
    expect(() => emit(events.textStart('m'))).toThrow(/RUN_STARTED/);
  });

  test('ignores a second RUN_STARTED', () => {
    const { emit, written } = make();
    expect(emit(events.runStarted('t', 'r'))).toBe(true);
    expect(emit(events.runStarted('t', 'r'))).toBe(false);
    expect(written).toHaveLength(1);
  });

  test('nothing follows the terminal event, and only one terminal event is possible', () => {
    const { emit, written, state } = make();
    emit(events.runStarted('t', 'r'));
    expect(emit(events.runError('x', 'C'))).toBe(true);
    expect(emit(events.runFinished('t', 'r'))).toBe(false);
    expect(emit(events.textStart('m'))).toBe(false);
    expect(written.map((e) => e.type)).toEqual(['RUN_STARTED', 'RUN_ERROR']);
    expect(state.terminal).toBe(true);
  });

  test('drops empty deltas', () => {
    const { emit, written } = make();
    emit(events.runStarted('t', 'r'));
    expect(emit(events.textContent('m', ''))).toBe(false);
    expect(emit(events.toolArgs('c', ''))).toBe(false);
    expect(written).toHaveLength(1);
  });
});
