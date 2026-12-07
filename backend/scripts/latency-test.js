// Sensor-to-screen latency test (task 8.4, RQ22).
//
// RQ22 says: the map must show a sensor change within 5 seconds.
// This script measures it the same way the map receives it:
//   1. it opens the live stream of the map (GET /api/spots/stream), like the browser does,
//   2. it sends a sensor message to Mosquitto, like the ESP32 does,
//   3. it starts a stopwatch and stops it when the stream says that the spot changed.
// It does this several times, and then prints the results (and a table you can paste into docs/performance.md).
//
// Before you run it:
//   - MongoDB, Mosquitto and the API (npm start) must be running, and the spots must exist (node scripts/seed-sensors.js)
//   - STOP the sensor simulator, so that no other messages disturb the measurement
// Run:  node scripts/latency-test.js            (20 samples)
//       node scripts/latency-test.js 50         (50 samples)
//       node scripts/latency-test.js --spot=<id of a spot>
//
// Side effect: a spot that becomes "occupied" without a paid reservation creates a violation (task 6.4).
// Resolve or dismiss those violations after the test.

const LIMIT_MS = 5000; // RQ22: the limit
const TIMEOUT_MS = 10000; // give up waiting for one change after this time
const PAUSE_MS = 2000; // pause between two samples
const DEFAULT_SAMPLES = 20;

// What the map shows after a sensor message: "free" -> empty, "occupied" -> occupied (RQ26)
const STATE_AFTER = { free: 'empty', occupied: 'occupied' };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Gives the result of the promise, or null if it takes longer than ms (and cleans up the timer)
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// One message of the stream looks like:   event: update\ndata: {"spots":[...]}
// Gives { event, data }, or null for lines that are only a comment (ping) or "retry:"
function parseSseBlock(block) {
  let event = 'message';
  const data = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trim());
  }
  if (data.length === 0) return null;
  try {
    return { event, data: JSON.parse(data.join('\n')) };
  } catch {
    return null;
  }
}

// Opens the stream and calls onEvent for every message. close() stops it.
// "done" is a promise that fails if the stream fails (or is closed).
function openStream(url, onEvent) {
  const controller = new AbortController();
  const done = (async () => {
    const res = await fetch(url, { headers: { Accept: 'text/event-stream' }, signal: controller.signal });
    if (!res.ok) throw new Error(`The stream answered ${res.status}`);

    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of res.body) {
      // a message can arrive in pieces: collect the text and cut it at every blank line
      buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
      let end;
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const parsed = parseSseBlock(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
        if (parsed) onEvent(parsed);
      }
    }
  })();
  done.catch(() => {}); // the caller reads the result; this only avoids a warning when nobody is listening yet
  return { close: () => controller.abort(), done };
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

// Picks the spot to test: the one asked for, or the first spot that is not reserved
function chooseSpot(spots, wantedId) {
  if (wantedId) {
    const spot = spots.find((s) => s.id === wantedId);
    if (!spot) throw new Error(`There is no spot with id ${wantedId}`);
    if (spot.status === 'reserved') throw new Error('That spot is reserved: its status would not change. Choose another spot.');
    return spot;
  }
  const spot = ['empty', 'unknown', 'occupied'].map((state) => spots.find((s) => s.status === state)).find(Boolean);
  if (!spot) throw new Error('No spot to test. Run: node scripts/seed-sensors.js');
  return spot;
}

// Min / average / 95th percentile / max of the times that were measured
function summarize(results, limitMs = LIMIT_MS) {
  const times = results.filter((r) => r.ms !== null).map((r) => r.ms).sort((a, b) => a - b);
  const timeouts = results.length - times.length;
  const percentile = (p) => (times.length ? times[Math.max(0, Math.ceil(p * times.length) - 1)] : null);
  const max = times.length ? times[times.length - 1] : null;
  return {
    samples: results.length,
    answered: times.length,
    timeouts,
    min: times.length ? times[0] : null,
    avg: times.length ? times.reduce((a, b) => a + b, 0) / times.length : null,
    p95: percentile(0.95),
    max,
    limit: limitMs,
    pass: results.length > 0 && timeouts === 0 && max <= limitMs,
  };
}

// The measuring itself. "publish(topic, text)" sends the MQTT message (it is passed in, so it can be tested).
async function runLatencyTest({ apiUrl, publish, spotId, samples = DEFAULT_SAMPLES, pauseMs = PAUSE_MS, timeoutMs = TIMEOUT_MS, limitMs = LIMIT_MS, log = () => {} }) {
  const spot = chooseSpot((await getJson(`${apiUrl}/spots`)).spots, spotId);
  log(`Testing spot ${spot.location} (${spot.id}), it shows "${spot.status}" now.`);

  let current = spot.status; // what the map shows for this spot
  let waiting = null; // the change we are waiting for: { state, startedAt, resolve }
  let gotSnapshot;
  const snapshot = new Promise((resolve) => { gotSnapshot = resolve; });

  const stream = openStream(`${apiUrl}/spots/stream`, ({ event, data }) => {
    const mine = (data.spots || []).find((s) => s.id === spot.id);
    if (event === 'snapshot') {
      if (mine) current = mine.status;
      gotSnapshot(true);
    } else if (event === 'update' && mine) {
      current = mine.status;
      if (waiting && mine.status === waiting.state) {
        const { resolve, startedAt } = waiting;
        waiting = null;
        resolve(performance.now() - startedAt); // stop the stopwatch
      }
    }
  });

  try {
    // wait until the stream is open (the first message is the snapshot of all spots)
    const opened = await Promise.race([withTimeout(snapshot, timeoutMs), stream.done.then(() => null)]);
    if (!opened) throw new Error('The live stream did not send its first message.');

    const results = [];
    for (let i = 1; i <= samples; i++) {
      // always send the opposite of what the map shows, so that every message is a real change
      const status = current === 'occupied' ? 'free' : 'occupied';
      const state = STATE_AFTER[status];

      const change = new Promise((resolve) => {
        waiting = { state, startedAt: performance.now(), resolve }; // start the stopwatch...
      });
      await publish(`parking/spots/${spot.id}/status`, JSON.stringify({ status, parkingSpotID: spot.id, timestamp: new Date().toISOString() })); // ...and send the message
      const ms = await withTimeout(change, timeoutMs);
      waiting = null;

      results.push({ n: i, sent: status, expected: state, ms });
      log(ms === null ? `  ${i}/${samples}: sent "${status}", the map did NOT show "${state}" within ${timeoutMs} ms` : `  ${i}/${samples}: sent "${status}", the map showed "${state}" after ${Math.round(ms)} ms`);

      if (i < samples) await sleep(pauseMs);
    }
    return { spot, results, summary: summarize(results, limitMs) };
  } finally {
    stream.close();
  }
}

// The results as text, with a Markdown table for docs/performance.md
function formatReport(spot, results, summary) {
  const ms = (value) => (value === null ? '-' : `${Math.round(value)} ms`);
  const lines = [
    '',
    `Sensor-to-screen latency, spot ${spot.location}, ${summary.samples} samples`,
    '',
    '| Sample | Sent | Map shows | Time |',
    '|---|---|---|---|',
    ...results.map((r) => `| ${r.n} | ${r.sent} | ${r.expected} | ${r.ms === null ? 'NO ANSWER' : ms(r.ms)} |`),
    '',
    '| Minimum | Average | 95th percentile | Maximum | No answer | Limit | Result |',
    '|---|---|---|---|---|---|---|',
    `| ${ms(summary.min)} | ${ms(summary.avg)} | ${ms(summary.p95)} | ${ms(summary.max)} | ${summary.timeouts} | ${summary.limit} ms | ${summary.pass ? 'PASS' : 'FAIL'} |`,
    '',
  ];
  return lines.join('\n');
}

async function main() {
  let client;
  try {
    const mqtt = require('mqtt');
    const { loadConfig } = require('../src/config/env');
    const config = loadConfig(); // stops with a clear message if the .env is wrong

    const args = process.argv.slice(2);
    const samples = Number(args.find((a) => /^\d+$/.test(a))) || DEFAULT_SAMPLES;
    const spotArg = args.find((a) => a.startsWith('--spot='));
    const spotId = spotArg ? spotArg.slice('--spot='.length) : undefined;
    const apiUrl = process.env.API_URL || `http://localhost:${config.port}/api`;

    console.log(`Make sure the sensor simulator is STOPPED. API: ${apiUrl}   Mosquitto: ${config.mqttUrl}`);

    client = mqtt.connect(config.mqttUrl, { clientId: `latency-test-${process.pid}`, reconnectPeriod: 0 });
    const connected = await withTimeout(new Promise((resolve, reject) => {
      client.once('connect', () => resolve(true));
      // mqtt reports a refused connection with an empty message, so we write our own
      client.once('error', (err) => reject(new Error(`Could not connect to Mosquitto at ${config.mqttUrl} (${err.code || err.message || 'no answer'}). Is it running?`)));
    }), 5000);
    if (!connected) throw new Error(`Mosquitto at ${config.mqttUrl} did not answer. Is it running?`);

    const publish = (topic, text) => new Promise((resolve, reject) => {
      client.publish(topic, text, { qos: 1 }, (err) => (err ? reject(err) : resolve()));
    });

    const { spot, results, summary } = await runLatencyTest({ apiUrl, publish, spotId, samples, log: console.log });
    console.log(formatReport(spot, results, summary));
    process.exitCode = summary.pass ? 0 : 1;
  } catch (err) {
    console.error('Latency test failed:', err.message || err.code || err);
    process.exitCode = 1;
  } finally {
    if (client) client.end(true);
  }
}

module.exports = { runLatencyTest, summarize, parseSseBlock, chooseSpot, formatReport };

if (require.main === module) {
  main();
}
