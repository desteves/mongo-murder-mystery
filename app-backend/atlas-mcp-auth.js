// OAuth 2.0 client credentials for the Atlas Managed MCP server (https://mcp.mongodb.com).
// Exchanges the MCP configuration's client id + secret for a one-hour access token at Atlas and caches it, because a service
// account may hold at most 100 active tokens (more gives 403 access_denied): one token per instance, reused until shortly
// before it expires, and concurrent callers share a single in-flight request.

const DEFAULT_TOKEN_URL = 'https://cloud.mongodb.com/api/oauth/token';

class AtlasAuthError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AtlasAuthError';
    this.code = code; // ATLAS_AUTH_FAILED | ATLAS_TOKEN_LIMIT | ATLAS_AUTH_UNAVAILABLE
  }
}

function createTokenProvider({
  clientId,
  clientSecret,
  tokenUrl = DEFAULT_TOKEN_URL,
  fetchImpl = (...args) => fetch(...args),
  now = () => Date.now(),
  skewMs = 60_000,
} = {}) {
  let cached = null; // { token, expiresAt }
  let inflight = null;

  async function request(signal) {
    if (!clientId || !clientSecret) throw new AtlasAuthError('ATLAS_AUTH_FAILED', 'Atlas MCP client credentials are not configured.');
    let response;
    try {
      response = await fetchImpl(tokenUrl, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: 'grant_type=client_credentials',
        signal,
      });
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new AtlasAuthError('ATLAS_AUTH_UNAVAILABLE', `Could not reach the Atlas token endpoint: ${err.message}`);
    }
    const body = await response.json().catch(() => ({}));
    if (response.status === 403 && body.error === 'access_denied') {
      throw new AtlasAuthError('ATLAS_TOKEN_LIMIT', 'Atlas refused a new token: the service account has too many active tokens.');
    }
    if (!response.ok || !body.access_token) {
      const code = response.status === 401 || response.status === 403 ? 'ATLAS_AUTH_FAILED' : 'ATLAS_AUTH_UNAVAILABLE';
      throw new AtlasAuthError(code, `Atlas token request failed: HTTP ${response.status}${body.error ? ` ${body.error}` : ''}`);
    }
    const lifetimeMs = (Number(body.expires_in) || 3600) * 1000;
    cached = { token: body.access_token, expiresAt: now() + lifetimeMs };
    return cached.token;
  }

  return {
    /** A valid token, from the cache while it has more than `skewMs` left. */
    async getToken(signal) {
      if (cached && cached.expiresAt - now() > skewMs) return cached.token;
      if (!inflight) inflight = request(signal).finally(() => { inflight = null; });
      return inflight;
    },
    /** Forget the cached token (call after the MCP server answers 401), so the next call fetches a fresh one. */
    invalidate() {
      cached = null;
    },
  };
}

let shared = null;
/** The process-wide provider, configured from ATLAS_MCP_CLIENT_ID / ATLAS_MCP_CLIENT_SECRET. */
function getSharedTokenProvider() {
  if (!shared) {
    shared = createTokenProvider({
      clientId: process.env.ATLAS_MCP_CLIENT_ID,
      clientSecret: process.env.ATLAS_MCP_CLIENT_SECRET,
      tokenUrl: process.env.ATLAS_TOKEN_URL || DEFAULT_TOKEN_URL,
    });
  }
  return shared;
}

module.exports = { createTokenProvider, getSharedTokenProvider, AtlasAuthError, DEFAULT_TOKEN_URL };
