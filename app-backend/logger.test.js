const pino = require('pino');
const { REDACT } = require('./logger');

// Same shape pino-http logs: { req: { headers }, res: { headers } }.
function logLine(payload) {
  const lines = [];
  const log = pino({ redact: REDACT }, { write: (line) => lines.push(line) });
  log.info(payload, 'request completed');
  return lines.join('');
}

describe('request log redaction', () => {
  test('the API key, authorization and cookies never appear in a log line', () => {
    const line = logLine({
      req: { method: 'POST', url: '/agent/run', headers: { 'x-api-key': 'SECRET-KEY', authorization: 'Bearer SECRET-TOKEN', cookie: 'sid=SECRET-COOKIE', host: 'x' } },
      res: { statusCode: 200, headers: { 'set-cookie': 'sid=SECRET-SET', 'content-type': 'text/event-stream' } },
    });
    expect(line).not.toMatch(/SECRET/);
    expect(line).toContain('[redacted]');
  });

  test('other headers and fields are kept', () => {
    const line = logLine({ req: { method: 'GET', url: '/eval', headers: { host: 'example.test', 'x-api-key': 'k' } }, res: { statusCode: 200, headers: { 'content-type': 'application/json' } } });
    expect(line).toContain('example.test');
    expect(line).toContain('/eval');
    expect(line).toContain('application/json');
  });
});
