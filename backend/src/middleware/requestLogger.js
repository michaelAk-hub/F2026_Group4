// Writes one line for every request to the reservation and payment routes (task 7.4):
//   POST /api/payments 200 12.4 ms account=65f1...
// morgan does not log request bodies, so no card data can end up here.
const morgan = require('morgan');
const { logger } = require('../utils/logger');

// The logged-in account, when there is one (requireAuth has set req.user by the time the line is written)
morgan.token('account', (req) => (req.user && req.user.accountId) || '-');

const FORMAT = ':method :url :status :response-time ms account=:account';

// morgan writes through the application logger, so the lines go to the same place as the events
const stream = { write: (line) => logger.info(line.trim()) };

module.exports = morgan(FORMAT, { stream });
