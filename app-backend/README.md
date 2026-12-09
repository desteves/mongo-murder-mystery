# Backend

## Agent endpoint (`POST /agent/run`, AG-UI)

- Env required:
  - `OPENAI_API_KEY`
  - `MDB_MCP_CONNECTION_STRING` (read-only Atlas connection string)
  - `MCP_SERVER_URL` (e.g., `http://localhost:3001/mcp`; if pointing to a secured Cloud Run URL, the backend will fetch an ID token automatically)
  - `MCP_ID_TOKEN_AUDIENCE` (optional; defaults to `MCP_SERVER_URL` for ID token audience override)
- Perf knobs:
  - `MONGODB_MAX_POOL` (default 20), `MONGODB_MIN_POOL` (default 2), `MONGODB_SERVER_SELECTION_TIMEOUT_MS` (default 5000), `MONGODB_SOCKET_TIMEOUT_MS` (default 20000)
- Rate limited: 10 requests/minute by default.
- Custom port: set `PORT` (defaults to `8080`).

### Quick test

1) Start the backend:
```bash
export OPENAI_API_KEY=sk-...
export MDB_MCP_CONNECTION_STRING="mongodb+srv://.../mmm"
export MCP_SERVER_URL="http://localhost:3001/mcp"
PORT=3000 npm start   # change the port if needed
```

2) Call the agent (streams AG-UI events; add your `x-api-key`):
```bash
curl -N http://localhost:3000/agent/run \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_INTERNAL_API_KEY" \
  -d '{"threadId":"demo-thread","runId":"run-1","messages":[{"id":"m1","role":"user","content":"List the collections in the murder mystery database"}],"tools":[],"context":[],"state":{},"forwardedProps":{}}'
```
Pre-stream errors are plain JSON; failures after the stream opens are a `RUN_ERROR` event with a `code`:
- 400: invalid RunAgentInput (ids, missing/too long prompt, `resume`)
- 401: missing or wrong API key
- 429: rate limit exceeded
- 503: missing envs (OPENAI_API_KEY, MDB_MCP_CONNECTION_STRING, MCP_SERVER_URL)
- in-stream `RUN_ERROR` codes: `STEP_LIMIT`, `RUN_TIMEOUT`, `MCP_SESSION_LOST`, `ABORTED`, `AGENT_ERROR`
