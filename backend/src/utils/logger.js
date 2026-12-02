// The application log (task 7.4, RQ29 and RQ31).
// Lines go to the console and to logs/app.log (one JSON object per line). In the tests
// (NODE_ENV=test, which Jest sets) nothing is printed or written, but the functions can still be spied on.
//
// SECURITY: card numbers, CVV, expiry dates and passwords must never be logged. logEvent() removes
// them from everything it is given, as a second line of defence on top of not passing them at all.
const fs = require('fs');
const path = require('path');
const winston = require('winston');

const isTest = process.env.NODE_ENV === 'test';

const transports = [new winston.transports.Console()];
if (!isTest) {
  const folder = path.join(__dirname, '..', '..', 'logs'); // backend/logs (*.log is in .gitignore)
  fs.mkdirSync(folder, { recursive: true });
  transports.push(new winston.transports.File({ filename: path.join(folder, 'app.log') }));
}

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  silent: isTest,
  format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
  transports,
});

// Names that are never logged, in any letter case
const SENSITIVE_KEYS = new Set([
  'cardnumber', 'cvv', 'cvc', 'expiry', 'cardname',
  'password', 'passwordhash', 'accountpasswordhash', 'token', 'authorization',
]);

// Anything that looks like a card number (13 to 19 digits, maybe with spaces or dashes)
const CARD_LIKE = /\b\d(?:[ -]?\d){12,18}\b/g;

// Gives back a cleaned COPY: sensitive keys removed, card-like numbers in text replaced
function sanitize(value, depth = 0) {
  if (typeof value === 'string') return value.replace(CARD_LIKE, '[removed]');
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return value;
  if (typeof value.toHexString === 'function') return value.toHexString(); // a MongoDB id
  if (depth >= 5) return '[too deep]';
  if (Array.isArray(value)) return value.map((item) => sanitize(item, depth + 1));

  const clean = {};
  for (const [key, item] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) continue; // dropped
    clean[key] = sanitize(item, depth + 1);
  }
  return clean;
}

// Writes one event, for example logEvent('payment.approved', { receiptId, amount })
function logEvent(event, details = {}) {
  logger.info(event, sanitize(details));
}

module.exports = { logger, logEvent, sanitize };
