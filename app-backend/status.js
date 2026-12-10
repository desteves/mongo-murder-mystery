// Status page data: probes each moving part and keeps the last known result. Refreshed lazily at most once per hour
// (Cloud Run scales to zero, so an in-process timer cannot be trusted): a request that finds the stored result older
// than STATUS_INTERVAL_MS serves it and refreshes in the background. The result is shared across instances via
// mmm_AI.status (best effort; memory is the fallback).
const connectDB = require('./database');
const connectAIDB = require('./database-ai');
const { getLlmConfig } = require('./llm');
const logger = require('./logger');

const INTERVAL_MS = parseInt(process.env.STATUS_INTERVAL_MS || String(60 * 60 * 1000), 10);
const CHECK_TIMEOUT_MS = 8000;
const FRONTEND_URL = process.env.STATUS_FRONTEND_URL || 'https://mongomurdermystery.com/healthz';

const withTimeout = (promise, ms = CHECK_TIMEOUT_MS) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), ms).unref())
]);

// Each check resolves to { state: 'up' | 'degraded' | 'down', detail? }; a throw means down.
const defaultChecks = () => [
  { id: 'web', name: 'Web app', run: async () => {
    const res = await fetch(FRONTEND_URL, { signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    return res.ok ? { state: 'up' } : { state: 'down', detail: `HTTP ${res.status}` };
  } },
  { id: 'api', name: 'API and game database', run: async () => {
    const db = await connectDB();
    await db.admin().ping();
    return { state: 'up' };
  } },
  { id: 'ai-db', name: 'AI Track database', run: async () => {
    const { db } = await connectAIDB();
    await db.command({ ping: 1 });
    return { state: 'up' };
  } },
  { id: 'mcp', name: 'MongoDB MCP server', run: async () => {
    const { initSession } = require('./agent');
    await initSession(AbortSignal.timeout(CHECK_TIMEOUT_MS));
    return { state: 'up' };
  } },
  { id: 'llm', name: 'AI model gateway', run: async () => {
    const cfg = getLlmConfig();
    if (cfg.missing.length) return { state: 'down', detail: 'not configured' };
    const res = await fetch(`${cfg.baseURL}/models`, {
      headers: { ...cfg.headers, Authorization: `Bearer ${cfg.apiKey}` },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
    });
    if (res.status >= 500) return { state: 'down', detail: `HTTP ${res.status}` };
    if (res.status === 401 || res.status === 403) return { state: 'degraded', detail: 'credentials rejected' };
    return { state: 'up' }; // 2xx, or 404/405 when the gateway has no model listing: it answered
  } }
];

const ORDER = { up: 0, degraded: 1, down: 2 };

async function runChecks(checks = defaultChecks()) {
  const services = await Promise.all(checks.map(async (c) => {
    const started = Date.now();
    let out;
    try {
      out = await withTimeout(c.run());
    } catch (err) {
      logger.warn({ check: c.id, error: err.message }, 'Status check failed');
      out = { state: 'down', detail: err.message === 'timed out' ? 'timed out' : 'check failed' }; // no internals leak
    }
    return { id: c.id, name: c.name, state: out.state, ...(out.detail ? { detail: out.detail } : {}), latencyMs: Date.now() - started };
  }));
  const overall = services.reduce((w, s) => (ORDER[s.state] > ORDER[w] ? s.state : w), 'up');
  return { overall, checkedAt: new Date().toISOString(), intervalMs: INTERVAL_MS, services };
}

let latest = null;
let inflight = null;

async function loadStored() {
  try {
    const { db } = await connectAIDB();
    const doc = await db.collection('status').findOne({ _id: 'latest' }, { projection: { _id: 0 } });
    return doc && doc.checkedAt ? doc : null;
  } catch { return null; }
}

async function persist(result) {
  try {
    const { db } = await connectAIDB();
    await db.collection('status').replaceOne({ _id: 'latest' }, result, { upsert: true });
  } catch (err) {
    logger.warn({ error: err.message }, 'Could not persist status (kept in memory)');
  }
}

function refresh() {
  if (!inflight) {
    inflight = runChecks()
      .then(async (r) => { latest = r; await persist(r); return r; })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

const isStale = (r) => !r || Date.now() - Date.parse(r.checkedAt) >= INTERVAL_MS;

async function getStatus() {
  if (!latest || isStale(latest)) latest = (await loadStored()) || latest;
  if (!latest) return refresh(); // first ever call: the caller waits for real data
  if (isStale(latest)) refresh().catch((err) => logger.error({ error: err.message }, 'Status refresh failed'));
  return latest;
}

const _reset = () => { latest = null; inflight = null; };

module.exports = { getStatus, runChecks, _reset };
