// Starts the WHOLE Smart Parking system for the end-to-end tests (Member 5, week 8).
// Nothing is mocked inside the system: the real backend (backend/src/server.js) runs as its own
// process, the real frontend pages are opened in a real Chromium browser, and the "sensors" send
// real MQTT messages through a real MQTT broker, exactly like scripts/sensor-simulator.js does.
//
// What this file starts, in order:
//   1. MongoDB        - an empty database in memory (mongodb-memory-server), deleted at the end
//   2. MQTT broker    - Aedes, a small broker written in Node, instead of Mosquitto
//   3. Backend        - node backend/src/server.js with test settings (port 3000, like api.js expects)
//   4. Seed data      - the team's own scripts: seed-admin.js (1 admin) and seed-sensors.js (5 spots)
//   5. Sensors        - every spot's sensor says "online" and "free" over MQTT
//   6. Frontend       - a tiny static web server for the frontend folder
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const mqtt = require('mqtt');
const { Aedes } = require('aedes');
const { MongoMemoryServer } = require('mongodb-memory-server');

const ROOT = path.join(__dirname, '..', '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.join(ROOT, 'frontend');

// frontend/js/api.js always calls http://localhost:3000/api, so the backend must use port 3000
const API_PORT = 3000;
const API = `http://localhost:${API_PORT}/api`;

// The test administrator. Made up for the tests only, it only exists in the memory database.
const ADMIN = { email: 'e2e.admin@parking.test', password: 'E2eAdmin2026' };

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// A free port chosen by the operating system
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

// Fails early with a clear message if something else already uses port 3000
function checkPortIsFree(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', () => reject(new Error(
      `Port ${port} is already in use. Stop the program that uses it (for example the backend started with npm start) and try again.`)));
    server.listen(port, () => server.close(resolve));
  });
}

// Serves the frontend folder, like Live Server or Vercel would. Only files inside the folder.
function startWebServer(port) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.normalize(path.join(FRONTEND, urlPath === '/' ? 'login.html' : urlPath));
    if (!file.startsWith(FRONTEND + path.sep) || file.includes(`${path.sep}node_modules${path.sep}`)) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(file, (err, body) => {
      if (err) {
        res.writeHead(404).end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': CONTENT_TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(body);
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

// Runs one of the team's backend scripts (for example scripts/seed-admin.js) and waits for it
function runScript(script, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { cwd: BACKEND, env, stdio: 'pipe' });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    child.on('close', (code) => (code === 0 ? resolve(output) : reject(new Error(`${script} failed:\n${output}`))));
  });
}

async function waitFor(check, what, timeoutMs = 20000) {
  const until = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < until) {
    try {
      if (await check()) return;
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${what}${lastError ? `: ${lastError.message}` : ''}`);
}

// Small helper for the API calls the tests make themselves (the browser uses the real pages)
async function api(method, urlPath, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(API + urlPath, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

// options.webPort: a fixed port for the frontend (the demo uses 5500), otherwise a free one
// options.spots: how many parking spots seed-sensors.js creates (default 5)
async function startStack(options = {}) {
  await checkPortIsFree(API_PORT);
  if (options.webPort) await checkPortIsFree(options.webPort);

  // 1. database
  const mongo = await MongoMemoryServer.create();

  // 2. MQTT broker
  const broker = await Aedes.createBroker();
  const mqttServer = net.createServer(broker.handle);
  const mqttPort = await freePort();
  await new Promise((resolve) => mqttServer.listen(mqttPort, '127.0.0.1', resolve));
  const mqttUrl = `mqtt://127.0.0.1:${mqttPort}`;

  // 3. backend, with its own random secret. High rate limits: the tests log in many times.
  const env = {
    ...process.env,
    PORT: String(API_PORT),
    MONGODB_URI: mongo.getUri('smart-parking-e2e'),
    JWT_SECRET: crypto.randomBytes(32).toString('hex'),
    MQTT_URL: mqttUrl,
    NODE_ENV: 'development', // like a real run, so the application log is really written
    API_RATE_LIMIT: '100000',
    LOGIN_RATE_LIMIT: '1000',
  };
  const server = spawn(process.execPath, ['src/server.js'], { cwd: BACKEND, env, stdio: 'pipe' });
  let serverOutput = '';
  server.stdout.on('data', (d) => { serverOutput += d; });
  server.stderr.on('data', (d) => { serverOutput += d; });
  const serverExit = new Promise((resolve) => server.on('exit', resolve));

  const stack = {
    API,
    ADMIN,
    mqttUrl,
    webUrl: null,
    spots: [], // [{ id, location }] in the order Spot 01 .. Spot 05
    serverOutput: () => serverOutput,
    api,
    // A sensor message, the same topics and payloads as scripts/sensor-simulator.js:
    //   'online' / 'offline'  -> parking/spots/<id>/availability
    //   'free' / 'occupied'   -> parking/spots/<id>/status  (JSON)
    async sensor(spotId, value) {
      if (value === 'online' || value === 'offline') {
        await stack.sensorClient.publishAsync(`parking/spots/${spotId}/availability`, value, { qos: 1 });
      } else {
        await stack.sensorClient.publishAsync(`parking/spots/${spotId}/status`,
          JSON.stringify({ status: value, timestamp: new Date().toISOString() }), { qos: 1 });
      }
    },
    async stop() {
      if (stack.sensorClient) await stack.sensorClient.endAsync().catch(() => {});
      if (stack.web) await new Promise((r) => stack.web.close(r));
      if (server.exitCode === null) {
        server.kill('SIGTERM');
        await serverExit;
      }
      await new Promise((r) => broker.close(r));
      await new Promise((r) => mqttServer.close(r));
      await mongo.stop();
    },
  };

  try {
    await waitFor(async () => {
      if (server.exitCode !== null) throw new Error(`the backend stopped:\n${serverOutput}`);
      return (await api('GET', '/health')).status === 200;
    }, 'the backend to start');
    await waitFor(() => serverOutput.includes('MQTT connected'), 'the backend to connect to MQTT');

    // 4. seed data with the team's own scripts
    await runScript('scripts/seed-admin.js', [ADMIN.email, ADMIN.password], env);
    await runScript('scripts/seed-sensors.js', [String(options.spots || 5)], env);

    const login = await api('POST', '/auth/login', { body: ADMIN });
    const sensors = await api('GET', '/sensors', { token: login.data.token });
    stack.spots = sensors.data.sensors
      .map((s) => ({ id: s.spotId, location: s.spotLocation, sensorId: s.id }))
      .sort((a, b) => a.location.localeCompare(b.location));

    // 5. the sensors connect: "online" and "free", like the simulator
    stack.sensorClient = await mqtt.connectAsync(mqttUrl, { clientId: 'e2e-sensors' });
    for (const spot of stack.spots) {
      await stack.sensor(spot.id, 'online');
      await stack.sensor(spot.id, 'free');
    }
    await waitFor(async () => {
      const spots = await api('GET', '/spots', { token: login.data.token });
      return spots.status === 200 && spots.data.spots.every((s) => s.status === 'empty');
    }, 'all spots to be empty');

    // 6. frontend
    const webPort = options.webPort || await freePort();
    stack.web = await startWebServer(webPort);
    stack.webUrl = `http://localhost:${webPort}`;
    return stack;
  } catch (err) {
    await stack.stop().catch(() => {});
    throw err;
  }
}

module.exports = { startStack, waitFor, api, API, ADMIN };
