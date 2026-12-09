#!/usr/bin/env bash
# Manual check (not CI): runs the REAL agent locally and talks to POST /agent/run with the official AG-UI client.
# Starts the MCP server and the backend from app-backend/.env, asks one question, prints every event, then stops both.
# Needs a real .env (MDB_MCP_CONNECTION_STRING, MCP_SERVER_URL, an LLM key, INTERNAL_API_KEY) and network access.
#   scripts/agui-live-check.sh "Show me the collections"
#   ATLAS=1 scripts/agui-live-check.sh "..."   # agent -> Atlas Managed MCP (no local MCP server); credentials come from Secret Manager
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENVF="$ROOT/app-backend/.env"
val() { grep -E "^$1=" "$ENVF" | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; } # no `source`: keys may contain $
PROMPT="${1:-Show me the collections}"
ATLAS="${ATLAS:-}"
MCP_URL="$(val MCP_SERVER_URL)"
MCP_PORT="$(echo "$MCP_URL" | sed -E 's|.*:([0-9]+)/.*|\1|')"
[ -n "$ATLAS" ] && MCP_PORT=""
BE_PORT=3055
LOGDIR="$(mktemp -d)"
cleanup() { # stop the servers and their children (npm starts node as a child, which a plain kill would leave running)
  for pid in "${MCP_PID:-}" "${BE_PID:-}"; do [ -n "$pid" ] && { pkill -P "$pid" 2>/dev/null || true; kill "$pid" 2>/dev/null || true; }; done
}
trap cleanup EXIT

for port in $MCP_PORT "$BE_PORT"; do # a leftover server from an earlier run would answer instead of the fresh one
  if curl -s -o /dev/null "http://localhost:$port/" 2>/dev/null || (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
    echo "port $port is already in use (a server from an earlier run?). Stop it first:  lsof -ti :$port | xargs kill"; exit 1
  fi
done
if [ -n "$ATLAS" ]; then
  echo "Atlas Managed MCP, backend on :$BE_PORT (logs in $LOGDIR)"
  GCP_PROJECT="${GCP_PROJECT:-diana-438818}"
  (cd "$ROOT/app-backend" && PORT=$BE_PORT MCP_MODE=atlas MCP_SERVER_URL=https://mcp.mongodb.com \
    ATLAS_PROJECT_ID="${ATLAS_PROJECT_ID:-671822b16da2717cd63d86a5}" ATLAS_CLUSTER_NAME="${ATLAS_CLUSTER_NAME:-atlas}" \
    ATLAS_MCP_CLIENT_ID="$(gcloud secrets versions access latest --secret=mmm-be-atlas-mcp-client-id --project="$GCP_PROJECT")" \
    ATLAS_MCP_CLIENT_SECRET="$(gcloud secrets versions access latest --secret=mmm-be-atlas-mcp-client-secret --project="$GCP_PROJECT")" \
    node index.js >"$LOGDIR/backend.log" 2>&1) &
  BE_PID=$!
else
  echo "MCP on :$MCP_PORT, backend on :$BE_PORT (logs in $LOGDIR)"
  (cd "$ROOT/app-mcp" && MDB_MCP_CONNECTION_STRING="$(val MDB_MCP_CONNECTION_STRING)" PORT="$MCP_PORT" MDB_MCP_HTTP_PORT="$MCP_PORT" MDB_MCP_HTTP_HOST=127.0.0.1 npm start >"$LOGDIR/mcp.log" 2>&1) &
  MCP_PID=$!
  (cd "$ROOT/app-backend" && PORT=$BE_PORT node index.js >"$LOGDIR/backend.log" 2>&1) &
  BE_PID=$!
fi

for i in $(seq 1 40); do curl -sf "http://localhost:$BE_PORT/health" >/dev/null && break; sleep 0.5; done
curl -sf "http://localhost:$BE_PORT/health" >/dev/null || { echo "backend did not start:"; tail -20 "$LOGDIR/backend.log"; exit 1; }
[ -n "$ATLAS" ] || sleep 3 # let the local MCP server finish starting

cd "$ROOT/app-backend"
URL="http://localhost:$BE_PORT/agent/run" API_KEY="$(val INTERNAL_API_KEY)" node scripts/agui-smoke.mjs "$PROMPT" || true

echo; echo "--- last backend log lines ---"; tail -8 "$LOGDIR/backend.log" | cut -c1-200
