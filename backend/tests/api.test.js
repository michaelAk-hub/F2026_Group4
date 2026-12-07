// API tests for auth, reservations and admin (Member 3, week 8).
// These tests use the API like the website does: register, log in, then send the token.
// Run with: npm test
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters';

const request = require('supertest'); // sends requests to the app without starting a server
const jwt = require('jsonwebtoken'); // to read the token and to make wrong tokens
const bcrypt = require('bcryptjs'); // to save the password hash of the admin account
const mongoose = require('mongoose'); // to make an id that does not exist
const app = require('../src/app'); // our real app
const Account = require('../src/models/Account'); // the login details
const Administrator = require('../src/models/administrator'); // the administrator
const User = require('../src/models/User'); // the driver
const ParkingSpot = require('../src/models/parkingSpot'); // a parking spot
const Reservation = require('../src/models/reservation'); // a reservation
const Payment = require('../src/models/payment'); // the payment of a reservation
const Violation = require('../src/models/violation'); // a parking violation
const { startTestDB, clearTestDB, stopTestDB } = require('./setup'); // temporary database

const HOUR = 60 * 60 * 1000; // one hour in milliseconds

// The same values the register form sends
const FORM = {
  name: 'Maria Driver',
  email: 'maria@example.com',
  password: 'secret123',
  confirmPassword: 'secret123',
  carNumber: 'KAB 123',
};

// A card that works, as the payment form sends it
const CARD = { cardName: 'Maria Driver', cardNumber: '4242 4242 4242 4242', expiry: '12/45', cvv: '123' };

// Registers a driver and logs in, like the website. Returns the token.
async function loginDriver(email = FORM.email) {
  await request(app).post('/api/auth/register').send({ ...FORM, email });
  const res = await request(app).post('/api/auth/login').send({ email, password: FORM.password });
  return res.body.token;
}

// Makes an administrator account and logs in with it. Returns the token.
async function loginAdmin() {
  const admin = await Administrator.create({}); // the administrator
  await Account.create({
    accountEmail: 'admin@parking.com',
    accountPasswordHash: await bcrypt.hash('admin1234', 10), // only the hash is saved
    administratorID: admin._id,
  });
  const res = await request(app).post('/api/auth/login').send({ email: 'admin@parking.com', password: 'admin1234' });
  return res.body.token;
}

// Sends a request with the token (or without one, when token is null)
function send(method, url, token, body) {
  const req = request(app)[method](url);
  if (token) req.set('Authorization', 'Bearer ' + token);
  return req.send(body);
}

// The start and end time of a reservation: starts in "startsIn" ms and lasts 2 hours
function times(startsIn = HOUR) {
  const start = new Date(Date.now() + startsIn);
  const end = new Date(start.getTime() + 2 * HOUR);
  return { startTime: start.toISOString(), endTime: end.toISOString() };
}

describe('API tests (week 8)', () => {
  beforeAll(startTestDB);
  afterEach(clearTestDB);
  afterAll(stopTestDB);

  // ---------- Auth ----------

  test('TC-G148: register, log in and open the profile with the token of the login (RQ01, RQ03, RQ23)', async () => {
    const register = await request(app).post('/api/auth/register').send(FORM);
    expect(register.status).toBe(201);
    expect(JSON.stringify(register.body)).not.toContain('secret123'); // the password is never sent back
    expect(JSON.stringify(register.body)).not.toContain('PasswordHash'); // and not its hash

    const login = await request(app).post('/api/auth/login').send({ email: FORM.email, password: FORM.password });
    expect(login.status).toBe(200);

    const me = await send('get', '/api/me', login.body.token);
    expect(me.status).toBe(200);
    expect(me.body.user.name).toBe('Maria Driver'); // the profile of the driver who logged in
    expect(me.body.user.email).toBe('maria@example.com');
    expect(me.body.user.carNumber).toBe('KAB 123');
  });

  test('TC-G149: login works with capital letters and spaces in the email (RQ03)', async () => {
    await request(app).post('/api/auth/register').send(FORM);

    const res = await request(app).post('/api/auth/login').send({ email: '  MARIA@Example.COM ', password: 'secret123' });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeDefined();
  });

  test('TC-G150: the token has the role and the account, lasts 1 hour and has no password (RQ24, RQ25)', async () => {
    await request(app).post('/api/auth/register').send(FORM);
    const login = await request(app).post('/api/auth/login').send({ email: FORM.email, password: FORM.password });

    const data = jwt.verify(login.body.token, process.env.JWT_SECRET); // what is inside the token
    const account = await Account.findOne({ accountEmail: FORM.email });

    expect(data.role).toBe('driver');
    expect(data.accountId).toBe(String(account._id));
    expect(data.exp - data.iat).toBe(60 * 60); // 3600 seconds = 1 hour
    expect(JSON.stringify(data)).not.toContain('secret123');
  });

  test('TC-G151: an old token, a token with another secret and a header without "Bearer" all get 401 (RQ24, RQ25)', async () => {
    const token = await loginDriver();
    const { accountId } = jwt.verify(token, process.env.JWT_SECRET);

    // a token that expired one minute ago
    const old = jwt.sign({ accountId, role: 'driver', exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET);
    const oldRes = await send('get', '/api/me', old);
    expect(oldRes.status).toBe(401);
    expect(oldRes.body.message).toBe('Login expired, please log in again.');

    // a token that someone made with another secret
    const fake = jwt.sign({ accountId, role: 'admin' }, 'another-secret-that-is-at-least-32-chars');
    expect((await send('get', '/api/admin/dashboard', fake)).status).toBe(401);

    // the token without the word "Bearer"
    const noBearer = await request(app).get('/api/me').set('Authorization', token);
    expect(noBearer.status).toBe(401);
    expect(noBearer.body.message).toBe('Please log in.');
  });

  test('TC-G152: register with a password that is a number returns 400 and saves nothing (RQ01, RQ27)', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...FORM, password: 12345678, confirmPassword: 12345678 });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Password needs 8+ characters and a number.');
    expect(await User.countDocuments()).toBe(0);
    expect(await Account.countDocuments()).toBe(0);
  });

  // ---------- Reservations ----------

  test('TC-G153: the whole driver journey: map, reserve, pay, confirm and see it in My Reservations (RQ05, RQ08, RQ09, RQ10, RQ11, RQ13)', async () => {
    const spot = await ParkingSpot.create({ spotLocation: 'Lot A - Spot 05' });
    const token = await loginDriver();

    // 1. the map shows the spot
    const map = await request(app).get('/api/spots');
    expect(map.status).toBe(200);
    expect(map.body.spots.map((s) => s.id)).toContain(spot.id);

    // 2. reserve it for 2 hours, starting in 1 hour
    const reserve = await send('post', '/api/reservations', token, { spotId: spot.id, ...times() });
    expect(reserve.status).toBe(201);
    expect(reserve.body.reservation.status).toBe('Unpaid');
    expect(reserve.body.reservation.amount).toBe(4); // 2 hours x 2 euro
    const id = reserve.body.reservation.id;

    // 3. pay
    const pay = await send('post', '/api/payments', token, { reservationId: id, ...CARD });
    expect(pay.status).toBe(200);
    expect(pay.body.receipt.cardLast4).toBe('4242');

    // 4. confirm
    const confirm = await send('post', `/api/reservations/${id}/confirm`, token);
    expect(confirm.status).toBe(200);
    expect(confirm.body.reservation.status).toBe('Paid');

    // 5. My Reservations shows it as Paid
    const mine = await send('get', '/api/reservations/mine', token);
    expect(mine.status).toBe(200);
    expect(mine.body.reservations).toHaveLength(1);
    expect(mine.body.reservations[0].reservationStatus).toBe('Paid');
    expect(mine.body.reservations[0].parkingSpotID.spotLocation).toBe('Lot A - Spot 05');
  });

  test('TC-G154: a driver token of an account that does not exist cannot reserve (403) and nothing is saved (RQ08, RQ24)', async () => {
    const spot = await ParkingSpot.create({ spotLocation: 'Lot A - Spot 05' });
    // a correct token, but the account was deleted (or never existed)
    const token = jwt.sign({ accountId: new mongoose.Types.ObjectId(), role: 'driver' }, process.env.JWT_SECRET);

    const res = await send('post', '/api/reservations', token, { spotId: spot.id, ...times() });

    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Only drivers can reserve a spot.');
    expect(await Reservation.countDocuments()).toBe(0);
    expect(await Payment.countDocuments()).toBe(0);
  });

  test('TC-G155: confirm with an id that is not an id, or of a cancelled reservation, is refused (RQ09, RQ36)', async () => {
    const spot = await ParkingSpot.create({ spotLocation: 'Lot A - Spot 05' });
    const token = await loginDriver();

    // an id that is not a MongoDB id
    const wrongId = await send('post', '/api/reservations/abc/confirm', token);
    expect(wrongId.status).toBe(404);
    expect(wrongId.body.message).toBe('Reservation not found.');

    // an unpaid reservation that the driver cancelled is removed, so it is not found any more
    const unpaid = await send('post', '/api/reservations', token, { spotId: spot.id, ...times(HOUR) });
    const unpaidId = unpaid.body.reservation.id;
    expect((await send('delete', `/api/reservations/${unpaidId}`, token)).status).toBe(200);
    expect((await send('post', `/api/reservations/${unpaidId}/confirm`, token)).status).toBe(404);

    // a paid reservation that the driver cancelled stays as "Cancelled" and cannot be confirmed again
    const paid = await send('post', '/api/reservations', token, { spotId: spot.id, ...times(5 * HOUR) });
    const paidId = paid.body.reservation.id;
    expect((await send('post', '/api/payments', token, { reservationId: paidId, ...CARD })).status).toBe(200);
    expect((await send('delete', `/api/reservations/${paidId}`, token)).status).toBe(200);
    const cancelled = await send('post', `/api/reservations/${paidId}/confirm`, token);
    expect(cancelled.status).toBe(409);
    expect(cancelled.body.message).toBe('This reservation was cancelled.');
  });

  test('TC-G156: if saving the reservation fails, the payment is removed too and the driver gets a simple 500 (RQ10, RQ31)', async () => {
    const spot = await ParkingSpot.create({ spotLocation: 'Lot A - Spot 05' });
    const token = await loginDriver();
    // the database fails one time when the reservation is saved
    const spy = jest.spyOn(Reservation, 'create').mockRejectedValueOnce(new Error('database down'));

    const res = await send('post', '/api/reservations', token, { spotId: spot.id, ...times() });

    spy.mockRestore(); // the next tests use the real create again
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Something went wrong. Please try again.');
    expect(JSON.stringify(res.body)).not.toContain('database down'); // no internal error text
    expect(await Payment.countDocuments()).toBe(0); // no payment without a reservation
  });

  test('TC-G157: a driver sees only their own reservations (RQ13)', async () => {
    const spot = await ParkingSpot.create({ spotLocation: 'Lot A - Spot 05' });
    const maria = await loginDriver('maria@example.com');
    const nikos = await loginDriver('nikos@example.com');

    await send('post', '/api/reservations', maria, { spotId: spot.id, ...times(HOUR) }); // Maria: in 1 hour
    await send('post', '/api/reservations', nikos, { spotId: spot.id, ...times(5 * HOUR) }); // Nikos: in 5 hours

    const mariaList = await send('get', '/api/reservations/mine', maria);
    const nikosList = await send('get', '/api/reservations/mine', nikos);

    expect(mariaList.body.reservations).toHaveLength(1);
    expect(nikosList.body.reservations).toHaveLength(1);
    expect(mariaList.body.reservations[0]._id).not.toBe(nikosList.body.reservations[0]._id);
  });

  // ---------- Admin ----------

  test('TC-G158: every admin route returns 401 without a token and 403 for a driver (RQ24)', async () => {
    const driver = await loginDriver();
    const id = new mongoose.Types.ObjectId(); // any id, the role is checked first
    const adminRoutes = [
      ['get', '/api/admin/dashboard'],
      ['get', '/api/reports?range=daily'],
      ['get', '/api/sensors'],
      ['post', '/api/sensors'],
      ['put', `/api/sensors/${id}`],
      ['delete', `/api/sensors/${id}`],
      ['get', '/api/violations'],
      ['put', `/api/violations/${id}`],
    ];

    for (const [method, url] of adminRoutes) {
      const noToken = await send(method, url, null); // not logged in
      expect(noToken.status).toBe(401);

      const asDriver = await send(method, url, driver); // logged in, but as a driver
      expect(asDriver.status).toBe(403);
    }
  });

  test('TC-G159: every driver route returns 403 for an administrator (RQ24)', async () => {
    const admin = await loginAdmin();
    const id = new mongoose.Types.ObjectId();
    const driverRoutes = [
      ['get', '/api/me'],
      ['put', '/api/me'],
      ['get', '/api/reservations/mine'],
      ['get', '/api/payments/mine'],
      ['post', '/api/reservations'],
      ['post', `/api/reservations/${id}/confirm`],
      ['delete', `/api/reservations/${id}`],
      ['post', '/api/payments'],
    ];

    for (const [method, url] of driverRoutes) {
      const asAdmin = await send(method, url, admin); // logged in, but as an administrator
      expect(asAdmin.status).toBe(403);
    }
  });

  test('TC-G160: the administrator logs in, adds a sensor, opens the dashboard and resolves a violation (RQ16, RQ17, RQ18, RQ19)', async () => {
    const spot = await ParkingSpot.create({ spotLocation: 'Lot A - Spot 05' });
    const violation = await Violation.create({ violationType: 'Unreserved parking', violationDate: new Date(), parkingSpotID: spot._id });
    const admin = await loginAdmin();

    // add a sensor to the spot
    const sensor = await send('post', '/api/sensors', admin, { spotId: spot.id });
    expect(sensor.status).toBe(201);
    const sensors = await send('get', '/api/sensors', admin);
    expect(sensors.status).toBe(200);
    expect(sensors.body.sensors).toHaveLength(1);

    // the dashboard opens
    expect((await send('get', '/api/admin/dashboard', admin)).status).toBe(200);

    // the open violation is in the list and can be resolved
    const list = await send('get', '/api/violations', admin);
    expect(list.status).toBe(200);
    expect(list.body.violations.map((v) => String(v.id))).toContain(String(violation._id));

    const close = await send('put', `/api/violations/${violation._id}`, admin, { status: 'Resolved', note: 'Driver paid at the desk.' });
    expect(close.status).toBe(200);
    const saved = await Violation.findById(violation._id);
    expect(saved.violationStatus).toBe('Resolved');
    expect(saved.administratorID).toBeDefined(); // we know which administrator closed it
  });
});
