const { logger } = require('../utils/logger');

// When the URL does not exist
function notFound(req, res) {
  res.status(404).json({ message: 'Route not found: ' + req.originalUrl });
}

// Catches all errors and sends a simple JSON message.
// The frontend (api.js) shows the "message" field to the user.
// A response NEVER contains a stack trace or an internal error text (task 7.4, RQ31).
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  // The body is not valid JSON (express.json sets err.type)
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'The request body is not valid JSON.' });
  }

  // The body is bigger than the limit
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'The request body is too large.' });
  }

  // Another mistake in the request that the body parser found (e.g. an unsupported encoding)
  if (err.expose && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ message: 'The request could not be read.' });
  }

  // Wrong or missing data (e.g. no email)
  if (err.name === 'ValidationError' && err.errors) {
    const messages = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({ message: messages.join(' '), details: messages });
  }

  // A value of the wrong type, e.g. an id that is not an id
  if (err.name === 'CastError') {
    return res.status(400).json({ message: 'The request contains an invalid value.' });
  }

  // Email already used (MongoDB duplicate error)
  if (err.code === 11000) {
    return res.status(409).json({ message: 'This email is already registered.' });
  }

  // Anything else is OUR problem: the details go to the log, the driver gets a simple message
  logger.error('Unhandled error', { method: req.method, url: req.originalUrl, error: err.message, stack: err.stack });
  res.status(500).json({ message: 'Something went wrong. Please try again.' });
}

module.exports = { notFound, errorHandler };
