import { test, expect } from '@playwright/test';

// The AI panel talks AG-UI to POST /agent/run: events streamed as SSE. The backend is faked here with canned streams.
const sse = (...events) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const stream = (body) => ({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream; charset=utf-8' }, body });

const OK = sse(
  { type: 'RUN_STARTED', threadId: 't', runId: 'r' },
  { type: 'STATE_SNAPSHOT', snapshot: { queries: [] } },
  { type: 'STEP_STARTED', stepName: 'model-turn-1' },
  { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
  { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'Let me look.' },
  { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
  { type: 'TOOL_CALL_START', toolCallId: 'tc1', toolCallName: 'mcp_call', parentMessageId: 'm1' },
  { type: 'TOOL_CALL_ARGS', toolCallId: 'tc1', delta: '{"tool":"find","collection":"person","filter":{"name":"Ann"}}' },
  { type: 'TOOL_CALL_END', toolCallId: 'tc1' },
  { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/queries/-', value: { tool: 'find', collection: 'person', filter: { name: 'Ann' }, isError: false } }] },
  { type: 'TOOL_CALL_RESULT', messageId: 'r1', toolCallId: 'tc1', content: '[{"name":"Ann"}]', role: 'tool' },
  { type: 'STEP_FINISHED', stepName: 'model-turn-1' },
  { type: 'TEXT_MESSAGE_START', messageId: 'm2', role: 'assistant' },
  { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm2', delta: 'Ann is a **witness** to the crime.' },
  { type: 'TEXT_MESSAGE_END', messageId: 'm2' },
  { type: 'RUN_FINISHED', threadId: 't', runId: 'r', result: { reply: 'Ann is a **witness** to the crime.' } },
);

async function ask(page, question) {
  await page.goto('/ai');
  const box = page.getByLabel('Your question for the sidekick');
  await box.fill(question);
  await box.press('Enter');
}

test.describe('AI panel streams over AG-UI', () => {
  test('shows the finding and the evidence from the stream, and sends only the question', async ({ page }) => {
    let sent;
    await page.route('**/agent/run', (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      sent = route.request().postDataJSON();
      return route.fulfill(stream(OK));
    });
    await ask(page, 'Who is Ann?');

    await expect(page.locator('.entry-a .answer')).toContainText('Ann is a witness to the crime.');
    await expect(page.locator('.entry-a .answer strong')).toHaveText('witness'); // markdown rendered
    await expect(page.locator('.how > summary')).toContainText('1 query');
    await expect(page.locator('.how .query')).toHaveText('db.person.find({"name":"Ann"})');
    await expect(page.locator('.thinking')).toHaveCount(0); // done
    await expect(page.locator('.entry-a')).not.toHaveAttribute('aria-busy', 'true');

    expect(sent.messages).toHaveLength(1);
    expect(sent.messages[0]).toMatchObject({ role: 'user', content: 'Who is Ann?' });
    expect(sent.threadId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect(sent.tools ?? []).toHaveLength(0);
  });

  test('a rate limit before the stream shows plain wording and Try again', async ({ page }) => {
    await page.route('**/agent/run', (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      return route.fulfill({ status: 429, headers: { ...CORS, 'content-type': 'application/json' }, body: '{"err":"Too many agent requests."}' });
    });
    await ask(page, 'Who is Ann?');
    await expect(page.getByRole('alert')).toContainText('going a little fast');
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByLabel('Your question for the sidekick')).toHaveValue('Who is Ann?'); // nothing to retype
  });

  test('a step-limit RUN_ERROR is an error with Try again, not a finding', async ({ page }) => {
    await page.route('**/agent/run', (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      return route.fulfill(stream(sse(
        { type: 'RUN_STARTED', threadId: 't', runId: 'r' },
        { type: 'RUN_ERROR', message: 'Agent reached step limit without a final answer.', code: 'STEP_LIMIT' },
      )));
    });
    await ask(page, 'Everything about everyone');
    await expect(page.getByRole('alert')).toContainText('too many steps');
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  test('a stream that ends early is reported, not shown as an answer', async ({ page }) => {
    await page.route('**/agent/run', (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      return route.fulfill(stream(sse(
        { type: 'RUN_STARTED', threadId: 't', runId: 'r' },
        { type: 'TEXT_MESSAGE_START', messageId: 'm', role: 'assistant' },
        { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'half an ans' },
      )));
    });
    await ask(page, 'Who is Ann?');
    await expect(page.getByRole('alert')).toContainText('connection dropped');
    await expect(page.locator('.entry-a .answer')).toHaveCount(0);
  });
});
