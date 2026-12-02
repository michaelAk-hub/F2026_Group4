const express = require('express');
const cors = require('cors');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const { securityHeaders, apiLimiter, sanitizeInput } = require('./middleware/security');

const app = express();

// On Render the requests come through 1 proxy, so the real IP of the user is in X-Forwarded-For.
// Without this, all users would have the same IP and share one rate limit.
app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

app.use(securityHeaders); // safe HTTP headers (helmet), week 7
app.use(cors()); // allow the frontend to call the API
app.use(express.json({ limit: '10kb' })); // read JSON data sent in requests (max 10 KB, week 7)
app.use(sanitizeInput); // remove keys like "$ne" that MongoDB reads as commands, week 7

// All our endpoints start with /api (max 1000 requests in 15 minutes for each IP, week 7)
app.use('/api', apiLimiter, routes);

// If no route matched -> 404, and any error -> error handler
app.use(notFound);
app.use(errorHandler);

module.exports = app;
