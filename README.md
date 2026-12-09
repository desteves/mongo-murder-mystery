# [MongoDB Murder Mystery](https://mongomurdermystery.com)

## Can you find out whodunnit?

![Description of image](./app-frontend/murdermystery/src/assets/mdb-search.png)

Uh Oh! There's been a murder in MongoDB City, and the detective needs your help.  The MongoDB Murder Mystery is designed to be both a self-directed lesson to learn MongoDB concepts and commands and a fun game for experienced MongoDB users to solve an intriguing crime.

If you just want to solve the mystery, go to [mongomurdermystery.com](https://mongomurdermystery.com). If you're new to MongoDB, you may want to start at our [walkthrough](https://mongomurdermystery.com/walkthrough). It won't teach you everything about MongoDB, but it should teach you all that you need to solve the mystery.

## For AI agents and contributors

[AGENTS.md](AGENTS.md) has the code map, commands and rules; the site publishes [llms.txt](https://mongomurdermystery.com/llms.txt). See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## What else is here?

All the code to run the https://mongomurdermystery.com site can be found in this repo.


### Asciitechture Diagram

```sh
                               ┌────────────────────────────────┐
                               │          Web Browser           │
                               │        (Vite + Vue UI)         │
                               │--------------------------------│
                               │  • Query shell ( /eval )       │
                               │  • Agent chat   ( /agent/run ) │
                               └───────────────┬────────────────┘
                                               │   HTTPS (JSON)
                         ┌─────────────────────┴──────────────────────┐
                         │             Backend API Server             │
                         │                  (Node.js)                 │
                         │────────────────────────────────────────────│
                         │                                            │
                         │   /eval                                    │
                         │     • Validates user queries               │
                         │     • Uses MongoDB Driver                  │
                         │                                            │
                         │   /agent/run  (AG-UI, SSE)                 │
                         │     • Runs the Murder Mystery AI agent     │
                         │     • Uses mcp_call only                   │
                         │     • Executes validated read-only tools   │
                         │                                            │
                         └───────────────┬────────────────────────────┘
                                         │
                               ┌─────────┴─────────┐
                               │                   │
                     ┌─────────▼──────────┐   ┌────▼───────────────────┐
                     │  Private Endpoint  │   │   MCP Tools Interface  │
                     │ (Direct Driver API)│   │ (Controlled DB Access) │
                     │────────────────────│   │────────────────────────│
                     │ • Used by /eval    │   │ • Used by /agent/run   │
                     │ • Internal only    │   │ • Safe read-only ops   │
                     │ • No public access │   │ • No direct writes     │
                     │ • Custom User+Role │   │ • Private Endpoint     │
                     └─────────┬──────────┘   └───────────┬────────────┘
                               └──────────────┬───────────┘
                                              │
                                              ▼
                   ┌──────────────────────────────────────────────────┐
                   │                    MongoDB Atlas                 │
                   │              Murder Mystery Collections          │
                   │──────────────────────────────────────────────────│
                   │  • gymCheckin (read only)                        │
                   │  • person     (read only)                        │
                   │  • crime      (read only)                        │
                   │  • socialEventCheckin  (read only)               │
                   │  • solution   (update only)                      │
                   └──────────────────────────────────────────────────┘
```



### Front-end

The front-end is a Vite.js application. It has mostly static content and a MongoDB Shell-like prompt so the users can write their own queries and send them to the backend when they click "RUN". To run the front-end locally,

```bash
cd app-frontend/murdermystery
docker build --build-arg API_BASE_URL=http://localhost:3000 -t fe .
docker run -p 8080:8080 fe
```

### Back-end

The back-end is a Node.js application. It accepts GET requests on the  `/eval` endpoint with a `query` parameter. This is an URI-encoded mongodb query. It gets parsed and send to MongoDB Atlas. The results are returned as a `JSON` response. MongoDB Atlas runs on a free-forever small instance. To run the back-end locally,

```bash
cd app-backend
docker build -t mmm-api .
docker run -p 3000:8080 --env-file .env mmm-api
```

### **NEW** 🤖✨ Agent endpoint (`/agent/run`)

The backend exposes `POST /agent/run`, which speaks [AG-UI](https://github.com/ag-ui-protocol/ag-ui) (HTTP + SSE): send a `RunAgentInput`, receive a stream of events (`RUN_STARTED`, `TEXT_MESSAGE_*`, `TOOL_CALL_*`, `STATE_*`, then `RUN_FINISHED` or `RUN_ERROR`) while the AI Agent (OpenRouter/OpenAI) queries the Atlas MCP server. Only the last user message is read.

Example:
```bash
curl -N http://localhost:3000/agent/run \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_INTERNAL_API_KEY" \
  -d '{"threadId":"demo-thread","runId":"run-1","messages":[{"id":"m1","role":"user","content":"List the collections in the murder mystery database"}],"tools":[],"context":[],"state":{},"forwardedProps":{}}'
```
The final event is `RUN_FINISHED` with `result.reply`; the queries the agent ran arrive as `STATE_DELTA` events.

Environment (see `app-backend/README.md` for full details):
- `OPENAI_API_KEY` (for the model) and optionally `OPENAI_MODEL`
- `MCP_SERVER_URL` (e.g., `http://localhost:3001/mcp`)
- `MDB_MCP_CONNECTION_STRING` (read-only Atlas connection string)

### MCP service

A dedicated MCP service lives in `app-mcp`. It exposes the MCP HTTP transport used by the Agent to talk to the murder mystery database. See `app-mcp/README.md` for how to run it (locally or on Cloud Run), including required env vars like `MONGODB_URI`.

## Inspiration

This murder mystery was inspired by the [SQL Murder Mystery](https://github.com/NUKnightLab/sql-mysteries).

## Copyright and License

- [MIT License](./LICENSE)
