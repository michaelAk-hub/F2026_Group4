// A small fake backend for the cross-browser tests - Stefania (Week 9)
// The cross-browser test checks the FRONTEND in Chromium, Firefox and WebKit.
// It does not need MongoDB: this server answers every API call of the pages
// with the same kind of data as the real backend, so all pages can be opened
// and used in every browser.
// (Michalis's end-to-end tests in this folder use the real backend.)
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');

const FRONTEND = path.join(__dirname, '..', '..', 'frontend');
const API_PORT = 3000; // frontend/js/api.js always calls http://localhost:3000/api

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

// 20 spots, like the dashboard tests: 14 empty, 4 occupied, 1 reserved and 1 unknown
const STATUSES = ['empty', 'empty', 'occupied', 'empty', 'reserved', 'empty', 'occupied', 'empty', 'unknown', 'empty',
  'empty', 'occupied', 'empty', 'empty', 'empty', 'occupied', 'empty', 'empty', 'empty', 'empty'];

function makeData() {
  const spots = [];
  for (let i = 0; i < STATUSES.length; i++) {
    const number = String(i + 1).padStart(2, '0');
    spots.push({ id: 'spot' + number, location: 'Lot A - Spot ' + number, status: STATUSES[i], coordinates: '34.6841, 33.0379' });
  }
  return {
    spots,
    me: { id: 'u1', name: 'Eleni Test', email: 'eleni@parking.test', carNumber: 'KXE 482', paymentMethod: 'Visa ending 4242' },
    violations: [
      { id: 'v1', type: 'Unpaid parking', date: '2026-12-01T09:30:00.000Z', status: 'Unresolved', spotLocation: 'Lot A - Spot 03' },
      { id: 'v2', type: 'Unauthorized parking', date: '2026-12-02T15:10:00.000Z', status: 'Unresolved', spotLocation: 'Lot A - Spot 12' },
    ],
    calls: [], // every API call, so a test can check what the page sent
  };
}

function countsOf(spots) {
  const counts = { empty: 0, occupied: 0, reserved: 0, unknown: 0 };
  for (const spot of spots) counts[spot.status]++;
  return counts;
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    let text = '';
    req.on('data', (chunk) => { text += chunk; });
    req.on('end', () => {
      try { resolve(text ? JSON.parse(text) : {}); } catch (e) { resolve({}); }
    });
  });
}

// all the API answers
async function handleApi(req, res, data) {
  const url = new URL(req.url, 'http://localhost');
  const route = req.method + ' ' + url.pathname;
  const body = await readBody(req);
  data.calls.push({ route, body });

  const snapshot = { spots: data.spots, counts: countsOf(data.spots), total: data.spots.length };

  if (route === 'GET /api/spots') return sendJson(res, 200, snapshot);

  if (route === 'GET /api/spots/stream') {
    // the live map: one "snapshot" event, then the connection stays open
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' });
    res.write('event: snapshot\ndata: ' + JSON.stringify(snapshot) + '\n\n');
    return;
  }

  if (route === 'POST /api/auth/login') {
    const role = body.email && body.email.startsWith('admin') ? 'admin' : 'driver';
    return sendJson(res, 200, { token: 'test-token', role });
  }
  if (route === 'POST /api/auth/register') return sendJson(res, 201, { message: 'Account created.' });

  if (route === 'POST /api/reservations') {
    return sendJson(res, 201, { message: 'Reservation created. Please pay to confirm it.', reservation: { id: 'r1', paymentId: 'p1' } });
  }
  if (route === 'POST /api/payments') {
    if (String(body.cardNumber).replace(/\D/g, '') === '4000000000000002') {
      return sendJson(res, 402, { message: 'Your card was declined. Please try another card.' });
    }
    return sendJson(res, 200, { message: 'Payment successful.', receipt: { receiptId: 'RCPT-3F9A1C07D2', cardLast4: String(body.cardNumber).slice(-4) } });
  }
  if (route === 'POST /api/reservations/r1/confirm') {
    return sendJson(res, 200, { message: 'Reservation confirmed.', reservation: { status: 'Paid' } });
  }
  if (route === 'GET /api/reservations/mine') return sendJson(res, 200, { reservations: [] });
  if (route === 'GET /api/payments/mine') return sendJson(res, 200, { payments: [] });

  if (route === 'GET /api/me') return sendJson(res, 200, { user: data.me });
  if (route === 'PUT /api/me') {
    Object.assign(data.me, body);
    data.me.carNumber = String(data.me.carNumber).toUpperCase();
    return sendJson(res, 200, { message: 'Profile updated.', user: data.me });
  }

  if (route === 'GET /api/violations') return sendJson(res, 200, { violations: data.violations });
  if (req.method === 'PUT' && url.pathname.startsWith('/api/violations/')) {
    const id = decodeURIComponent(url.pathname.split('/').pop());
    data.violations = data.violations.filter((v) => v.id !== id);
    return sendJson(res, 200, { message: body.status === 'Resolved' ? 'Violation resolved.' : 'Violation dismissed.' });
  }

  if (route === 'GET /api/admin/dashboard') {
    return sendJson(res, 200, {
      revenue: { last24h: { amount: 8, payments: 2 }, last7d: { amount: 40, payments: 9 }, last30d: { amount: 120, payments: 30 } },
      refunds: { last30d: { amount: 4, payments: 1 } },
      occupancy: { activeReservations: 1 },
      latestPayments: [{ receiptId: 'RCPT-3F9A1C07D2', spot: 'Lot A - Spot 05', amount: 4, paidAt: '2026-12-02T12:00:00.000Z' }],
    });
  }
  if (route === 'GET /api/sensors') {
    return sendJson(res, 200, { sensors: [{ id: 's1', spotId: 'spot01', spotLocation: 'Lot A - Spot 01', coordinates: '34.6841, 33.0379', availability: 'Available' }] });
  }
  if (route === 'GET /api/reports') {
    // empty periods: the page shows "No data is available for this report period."
    return sendJson(res, 200, { periods: [{ label: 'Mon', usage: { reservations: 0 }, revenue: { amount: 0 }, violations: { total: 0 } }] });
  }

  return sendJson(res, 404, { message: 'Not found in the fake API: ' + route });
}

// the frontend files, like a small web server
function handleFile(req, res) {
  const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/+/, '') || 'login.html';
  const file = path.join(FRONTEND, name);
  if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => resolve(server.address().port));
  });
}

// Starts the fake API on port 3000 and the frontend on a free port.
async function startFakeSystem() {
  const data = makeData();
  const sockets = new Set();

  const api = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      });
      return res.end();
    }
    handleApi(req, res, data);
  });
  api.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

  try {
    await listen(api, API_PORT);
  } catch (error) {
    throw new Error('Port 3000 is in use. Stop the backend (npm start) before running the cross-browser test.');
  }

  const web = http.createServer(handleFile);
  web.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  const webPort = await listen(web, 0);

  return {
    webUrl: 'http://localhost:' + webPort,
    data,
    reset() { Object.assign(data, makeData()); },
    stop() {
      for (const s of sockets) s.destroy(); // the live map keeps a connection open
      return Promise.all([new Promise((r) => api.close(r)), new Promise((r) => web.close(r))]);
    },
  };
}

module.exports = { startFakeSystem };
