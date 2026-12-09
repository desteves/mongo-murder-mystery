const pino = require('pino');

// pino-http logs every request's headers. The shared API key (and any credential or cookie) must never reach the logs.
const REDACT = {
  paths: [
    'req.headers["x-api-key"]',
    'req.headers.authorization',
    'req.headers.cookie',
    'res.headers["set-cookie"]',
  ],
  censor: '[redacted]',
};

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  redact: REDACT,
  transport: process.env.NODE_ENV !== 'production' ? {
    target: 'pino-pretty',
    options: {
      colorize: true,
      translateTime: 'HH:MM:ss Z',
      ignore: 'pid,hostname'
    }
  } : undefined,
  formatters: {
    level: (label) => {
      return { level: label };
    }
  }
});

module.exports = logger;
module.exports.REDACT = REDACT;

