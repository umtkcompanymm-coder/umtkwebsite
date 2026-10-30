// Simple structured logger for production
const isProd = process.env.NODE_ENV === 'production';

function format(level, msg, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message: msg,
    ...meta,
  };
  if (isProd) {
    return JSON.stringify(entry);
  }
  return `[${entry.timestamp}] ${level.toUpperCase()}: ${msg} ${Object.keys(meta).length ? JSON.stringify(meta) : ''}`;
}

export const logger = {
  info: (msg, meta) => console.log(format('info', msg, meta)),
  warn: (msg, meta) => console.warn(format('warn', msg, meta)),
  error: (msg, meta) => console.error(format('error', msg, meta)),
  debug: (msg, meta) => {
    if (!isProd) console.debug(format('debug', msg, meta));
  },
};
export default logger;
