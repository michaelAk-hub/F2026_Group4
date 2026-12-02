// Security middleware for the API (Member 3, week 7): helmet, rate limiting and input sanitising.
const helmet = require('helmet'); // adds safe HTTP headers to every answer
const { rateLimit } = require('express-rate-limit'); // counts the requests of each IP address

// 1) Helmet: safe headers (no "X-Powered-By: Express", nosniff, no iframes, HTTPS only ...)
// The website is on another address (Vercel), so the answers must be allowed for other sites.
const securityHeaders = helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // the frontend on Vercel can still read the API
});

// The JSON answer of both limiters, so the frontend (api.js) can show the "message"
function tooManyMessage(text) {
  return { message: text };
}

// 2a) Rate limit for the whole API: 1000 requests in 15 minutes for each IP address.
// A normal user never gets close, but a script that floods the server is stopped.
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: Number(process.env.API_RATE_LIMIT) || 1000, // can be changed in .env
  standardHeaders: 'draft-8', // send the RateLimit headers, so the client knows how many are left
  legacyHeaders: false, // do not send the old X-RateLimit-* headers
  skip: (req) => req.path === '/health', // the health check of Render is never blocked
  message: tooManyMessage('Too many requests. Please wait a few minutes and try again.'),
});

// 2b) Rate limit for login: 10 WRONG logins in 15 minutes for each IP address.
// This stops someone who tries many passwords (brute force). Correct logins are not counted.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: Number(process.env.LOGIN_RATE_LIMIT) || 10, // can be changed in .env
  skipSuccessfulRequests: true, // a login that works (status below 400) is not counted
  standardHeaders: 'draft-8', // send the RateLimit headers
  legacyHeaders: false, // do not send the old X-RateLimit-* headers
  message: tooManyMessage('Too many failed logins. Please wait 15 minutes and try again.'),
});

// 3) Input sanitising: keys that MongoDB could read as commands are removed.
// Example: { "email": { "$ne": null } } would find ANY account, so "$ne" is removed.
// Keys with a dot ("a.b") and the keys that change all objects (__proto__) are removed too.
const BAD_KEYS = ['__proto__', 'constructor', 'prototype']; // these keys can change every object in Node

function isBadKey(key) {
  return key.startsWith('$') || key.includes('.') || BAD_KEYS.includes(key); // true = remove this key
}

// Removes the bad keys from an object, also inside objects and lists. Returns the clean value.
function cleanValue(value) {
  if (Array.isArray(value)) {
    return value.map(cleanValue); // a list: clean every item
  }
  if (value !== null && typeof value === 'object') {
    const clean = {}; // a new object only with the good keys
    for (const key of Object.keys(value)) {
      if (!isBadKey(key)) {
        clean[key] = cleanValue(value[key]); // keep the key and clean what is inside it
      }
    }
    return clean;
  }
  return value; // text, number, true/false or null stay the same
}

// The middleware: cleans the body and the query (?status=...) of every request
// (the URL parameters like /:id are always plain text, so they cannot hide a command)
function sanitizeInput(req, res, next) {
  if (req.body) {
    req.body = cleanValue(req.body); // the JSON that was sent
  }
  // In Express 5 req.query is read again every time, so we save the clean copy on the request
  const cleanQuery = cleanValue(req.query);
  Object.defineProperty(req, 'query', { value: cleanQuery, writable: true, configurable: true, enumerable: true });
  next(); // go on to the route
}

module.exports = { securityHeaders, apiLimiter, loginLimiter, sanitizeInput, cleanValue };
