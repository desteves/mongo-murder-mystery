const { createTokenProvider, AtlasAuthError } = require('./atlas-mcp-auth');

const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const make = (responses, extra = {}) => {
  const calls = [];
  let time = 1_000_000;
  const provider = createTokenProvider({
    clientId: 'id',
    clientSecret: 'secret',
    now: () => time,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next;
    },
    ...extra,
  });
  return { provider, calls, advance: (ms) => { time += ms; } };
};

describe('Atlas MCP token provider', () => {
  test('sends client credentials as HTTP Basic with the client_credentials grant', async () => {
    const { provider, calls } = make([reply(200, { access_token: 't1', expires_in: 3600 })]);
    expect(await provider.getToken()).toBe('t1');
    expect(calls[0].url).toBe('https://cloud.mongodb.com/api/oauth/token');
    expect(calls[0].init.headers.Authorization).toBe(`Basic ${Buffer.from('id:secret').toString('base64')}`);
    expect(calls[0].init.body).toBe('grant_type=client_credentials');
  });

  test('reuses the token until a minute before it expires, then fetches a new one', async () => {
    const { provider, calls, advance } = make([
      reply(200, { access_token: 't1', expires_in: 3600 }),
      reply(200, { access_token: 't2', expires_in: 3600 }),
    ]);
    expect(await provider.getToken()).toBe('t1');
    advance(3500_000);
    expect(await provider.getToken()).toBe('t1');
    expect(calls).toHaveLength(1);
    advance(50_000); // 3550 s: inside the 60 s margin
    expect(await provider.getToken()).toBe('t2');
    expect(calls).toHaveLength(2);
  });

  test('concurrent callers share one request', async () => {
    const { provider, calls } = make([reply(200, { access_token: 't1', expires_in: 3600 })]);
    const tokens = await Promise.all([provider.getToken(), provider.getToken(), provider.getToken()]);
    expect(tokens).toEqual(['t1', 't1', 't1']);
    expect(calls).toHaveLength(1);
  });

  test('invalidate forces a fresh token', async () => {
    const { provider } = make([reply(200, { access_token: 't1', expires_in: 3600 }), reply(200, { access_token: 't2', expires_in: 3600 })]);
    await provider.getToken();
    provider.invalidate();
    expect(await provider.getToken()).toBe('t2');
  });

  test('the token limit, bad credentials and an unreachable endpoint have distinct codes', async () => {
    const limit = make([reply(403, { error: 'access_denied', error_description: 'Access Token limit reached.' })]);
    await expect(limit.provider.getToken()).rejects.toMatchObject({ code: 'ATLAS_TOKEN_LIMIT' });

    const bad = make([reply(401, { error: 'invalid_client' })]);
    await expect(bad.provider.getToken()).rejects.toMatchObject({ code: 'ATLAS_AUTH_FAILED' });

    const down = make([new TypeError('fetch failed')]);
    await expect(down.provider.getToken()).rejects.toMatchObject({ code: 'ATLAS_AUTH_UNAVAILABLE' });

    const server = make([reply(502, {})]);
    await expect(server.provider.getToken()).rejects.toMatchObject({ code: 'ATLAS_AUTH_UNAVAILABLE' });
  });

  test('a failed request is not cached: the next call tries again', async () => {
    const { provider, calls } = make([reply(502, {}), reply(200, { access_token: 't1', expires_in: 3600 })]);
    await expect(provider.getToken()).rejects.toBeInstanceOf(AtlasAuthError);
    expect(await provider.getToken()).toBe('t1');
    expect(calls).toHaveLength(2);
  });

  test('missing credentials fail without calling Atlas, and never echo the secret', async () => {
    const provider = createTokenProvider({ clientId: '', clientSecret: '', fetchImpl: async () => { throw new Error('should not be called'); } });
    await expect(provider.getToken()).rejects.toMatchObject({ code: 'ATLAS_AUTH_FAILED' });
    const { provider: p2 } = make([reply(401, { error: 'invalid_client' })]);
    await expect(p2.getToken()).rejects.not.toThrow(/secret/);
  });
});
