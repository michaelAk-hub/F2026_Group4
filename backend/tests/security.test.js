// Tests for the security of the API (Member 3, week 7): helmet, rate limiting and input sanitising.
// Run with: npm test
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters';

const request = require('supertest'); // sends requests to the app without starting a server
const express = require('express'); // for a small test app in TC-G145
const bcrypt = require('bcryptjs'); // to save a password hash for the test account
const app = require('../src/app'); // our real app
const Account = require('../src/models/Account'); // the login details
const User = require('../src/models/User'); // the driver
const { sanitizeInput, cleanValue } = require('../src/middleware/security'); // the sanitising code
const { startTestDB, clearTestDB, stopTestDB } = require('./setup'); // temporary database

// Makes a driver with an account, so we can log in
async function makeDriver(email, password) {
  const user = await User.create({ userName: 'Test Driver', userCarNumber: 'KAB 123' }); // the driver
  const hash = await bcrypt.hash(password, 10); // only the hash is saved
  await Account.create({ accountEmail: email, accountPasswordHash: hash, userID: user._id }); // the account
}

// Every test uses its own IP address (X-Forwarded-For), so the limits of one test do not affect another
function loginFrom(ip, body) {
  return request(app).post('/api/auth/login').set('X-Forwarded-For', ip).send(body);
}

describe('API security (week 7)', () => {
  beforeAll(startTestDB);
  afterEach(clearTestDB);
  afterAll(stopTestDB);

  test('TC-G139: every answer has the safe headers of helmet and the frontend can still call the API', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://f2026-group4-smart-parking.vercel.app');

    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined(); // nobody sees that we use Express
    expect(res.headers['x-content-type-options']).toBe('nosniff'); // the browser does not guess the file type
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN'); // the API cannot be put inside another site
    expect(res.headers['strict-transport-security']).toContain('max-age='); // HTTPS only
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin'); // the Vercel site can read it
    expect(res.headers['access-control-allow-origin']).toBe('*'); // CORS still works
  });

  test('TC-G140: after 10 wrong logins from one IP the 11th gets 429, but another IP can still log in', async () => {
    await makeDriver('maria@example.com', 'secret123');

    for (let i = 0; i < 10; i++) {
      const wrong = await loginFrom('203.0.113.10', { email: 'maria@example.com', password: 'wrong1234' });
      expect(wrong.status).toBe(401); // the first 10 are normal wrong logins
    }

    // the 11th is blocked, even with the correct password
    const blocked = await loginFrom('203.0.113.10', { email: 'maria@example.com', password: 'secret123' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toBe('Too many failed logins. Please wait 15 minutes and try again.');
    expect(blocked.body.token).toBeUndefined();

    // another user (another IP) is not blocked
    const other = await loginFrom('203.0.113.11', { email: 'maria@example.com', password: 'secret123' });
    expect(other.status).toBe(200);
    expect(other.body.token).toBeDefined();
  });

  test('TC-G141: correct logins are not counted, so a normal user is never blocked', async () => {
    await makeDriver('maria@example.com', 'secret123');

    for (let i = 0; i < 12; i++) {
      const res = await loginFrom('203.0.113.20', { email: 'maria@example.com', password: 'secret123' });
      expect(res.status).toBe(200); // 12 correct logins, more than the limit of 10, all work
    }
  });

  test('TC-G142: a login with MongoDB commands instead of text is refused and gives no token', async () => {
    await makeDriver('maria@example.com', 'secret123');

    // { "$ne": null } means "any value" in MongoDB, so without sanitising it could match any account
    const res = await loginFrom('203.0.113.30', { email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Email and password must be text.');
    expect(res.body.token).toBeUndefined();

    const res2 = await loginFrom('203.0.113.30', { email: { $gt: '' }, password: 'secret123' });
    expect(res2.status).toBe(400);
    expect(res2.body.token).toBeUndefined();
  });

  test('TC-G143: register with an object as email returns 400 and saves nothing', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Maria Driver',
      email: { $gt: '' },
      password: 'secret123',
      carNumber: 'KAB 123',
    });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Email must be text.');
    expect(await User.countDocuments()).toBe(0);
    expect(await Account.countDocuments()).toBe(0);
  });

  test('TC-G144: sanitising removes $ keys, keys with a dot and __proto__, also inside objects and lists', () => {
    // JSON.parse makes a real "__proto__" key, like a request body would
    const dirty = JSON.parse(
      '{"name":"Maria","$where":"1","a.b":2,"__proto__":{"admin":true},' +
      '"car":{"number":"KAB 123","$ne":null},"list":[{"$gt":""},{"ok":1}],"age":30,"paid":false,"note":null}'
    );

    const clean = cleanValue(dirty);

    expect(clean).toEqual({
      name: 'Maria',
      car: { number: 'KAB 123' },
      list: [{}, { ok: 1 }],
      age: 30,
      paid: false,
      note: null,
    });
    expect(Object.keys(clean)).not.toContain('__proto__');
    expect({}.admin).toBeUndefined(); // no object of Node was changed
  });

  test('TC-G145: the query (?status=...) is sanitised too', async () => {
    // a small app with only our middleware and a route that sends back the query it sees
    const small = express();
    small.use(sanitizeInput);
    small.get('/echo', (req, res) => res.json(req.query));

    const res = await request(small).get('/echo?status=Open&$where=1&a.b=2');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'Open' }); // only the normal key stays
  });

  test('TC-G146: broken JSON returns 400 and JSON bigger than 10 KB returns 413, not 500', async () => {
    const broken = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.40')
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(broken.status).toBe(400);
    expect(broken.body.message).toBe('The request body is not valid JSON.');

    const big = await request(app)
      .post('/api/auth/register')
      .send({ name: 'x'.repeat(11 * 1024), email: 'maria@example.com', password: 'secret123', carNumber: 'KAB 123' });
    expect(big.status).toBe(413);
    expect(big.body.message).toBe('The request body is too large.');
    expect(await User.countDocuments()).toBe(0);
  });

  test('TC-G147: the API sends its rate limit (1000 in 15 minutes) and the health check is not limited', async () => {
    const spots = await request(app).get('/api/spots').set('X-Forwarded-For', '203.0.113.50');
    expect(spots.status).toBe(200);
    expect(spots.headers['ratelimit-policy']).toContain('1000'); // the limit for each IP
    expect(spots.headers['ratelimit-policy']).toContain('w=900'); // 900 seconds = 15 minutes

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.headers['ratelimit-policy']).toBeUndefined(); // Render can always check that the server is up
  });
});
