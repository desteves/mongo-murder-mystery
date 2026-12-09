// Manual smoke test (not part of CI): talks to POST /agent/run with the OFFICIAL AG-UI client, to confirm a reference client accepts
// our stream. Run it outside the Claude sandbox against a local backend:
//
//   cd app-backend
//   npm i --no-save @ag-ui/client            # not a dependency of the backend
//   PORT=3000 npm start                       # in another terminal, with a real .env
//   API_KEY=<INTERNAL_API_KEY> node scripts/agui-smoke.mjs "Show me the collections"
//
// It prints every event type as it arrives, then a summary. It is also the spike for the frontend: it shows the subscriber
// callbacks the client really offers, and what an HTTP error (bad key, 429) looks like to a caller.
import { HttpAgent } from '@ag-ui/client';
import { randomUUID } from 'node:crypto';

const url = process.env.URL || 'http://localhost:3000/agent/run';
const prompt = process.argv[2] || 'Show me the collections';

const agent = new HttpAgent({
  url,
  headers: { 'x-api-key': process.env.API_KEY || '' },
  threadId: `smoke-${Date.now()}`,
});
agent.messages = [{ id: randomUUID(), role: 'user', content: prompt }];

const seen = [];
try {
  const result = await agent.runAgent(
    { runId: randomUUID() },
    {
      onEvent: ({ event }) => {
        seen.push(event.type);
        console.log('event', event.type);
      },
      onTextMessageContentEvent: ({ event }) => process.stdout.write(`  text: ${event.delta}\n`),
      onToolCallEndEvent: ({ event, toolCallName, toolCallArgs }) => console.log('  tool call', toolCallName ?? event.toolCallId, JSON.stringify(toolCallArgs)),
      onStateChanged: ({ state }) => console.log('  state', JSON.stringify(state)),
      onRunFailed: ({ error }) => console.log('  run failed:', error?.message ?? error),
      onRunErrorEvent: ({ event }) => console.log('  RUN_ERROR', event.code, event.message),
    },
  );
  console.log('\nresult keys:', Object.keys(result ?? {}));
  console.log('final state:', JSON.stringify(agent.state));
  console.log('messages:', agent.messages.map((m) => `${m.role}:${(m.content ?? '').slice(0, 60)}`));
} catch (error) {
  console.log('runAgent threw:', error?.message ?? error);
  console.log('(for a non-200 response this shows how the client reports HTTP errors: map it to the UI messages)');
}
console.log('\nevent types seen:', [...new Set(seen)].join(', '));
