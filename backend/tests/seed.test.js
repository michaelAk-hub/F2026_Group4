// Tests for the final demo data (task 9.4): scripts/seed.js
// An empty database must become a working demo with one command. Run with: npm test
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters';

const request = require('supertest');
const app = require('../src/app');
const Account = require('../src/models/Account');
const User = require('../src/models/User');
const Administrator = require('../src/models/administrator');
const ParkingSpot = require('../src/models/parkingSpot');
const Sensor = require('../src/models/sensor');
const Reservation = require('../src/models/reservation');
const Payment = require('../src/models/payment');
const Violation = require('../src/models/violation');
const Notification = require('../src/models/notification');
const { PRICE_PER_HOUR: controllerPrice } = require('../src/controllers/reservationController');
const { seedDemo, DEMO_ADMIN, DEMO_DRIVER, PRICE_PER_HOUR, MIN_SPOTS } = require('../scripts/seed');
const { startTestDB, clearTestDB, stopTestDB } = require('./setup');

const HOUR = 60 * 60 * 1000;
const auth = (token) => ({ Authorization: 'Bearer ' + token });
const CARD = { cardName: 'Demo Driver', cardNumber: '4242 4242 4242 4242', expiry: '12/45', cvv: '123' };

const login = async ({ email, password }) => {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return res.body.token;
};

// How many documents each collection has
async function counts() {
  return {
    spots: await ParkingSpot.countDocuments(),
    sensors: await Sensor.countDocuments(),
    administrators: await Administrator.countDocuments(),
    users: await User.countDocuments(),
    accounts: await Account.countDocuments(),
    reservations: await Reservation.countDocuments(),
    payments: await Payment.countDocuments(),
    violations: await Violation.countDocuments(),
    notifications: await Notification.countDocuments(),
  };
}

describe('Final demo data (seed)', () => {
  beforeAll(async () => {
    await startTestDB();
    await Violation.init(); // builds the "one open violation per spot" index
  });
  afterAll(stopTestDB);
  afterEach(clearTestDB);

  test('TC-G161: an empty database gets spots, sensors, both demo accounts, a history and violations', async () => {
    const summary = await seedDemo();

    expect(await counts()).toEqual({
      spots: 20, sensors: 20, administrators: 1, users: 1, accounts: 2,
      reservations: 13, payments: 13, violations: 4, notifications: 1,
    });
    expect(summary).toMatchObject({ admin: 'created', driver: 'created', history: 'created', violations: 'created' });
    expect(summary.spots).toEqual({ total: 20, created: 20 });
    expect(await ParkingSpot.exists({ spotLocation: 'Lot A - Spot 20' })).toBeTruthy();
  });

  test('TC-G162: running the seed again creates nothing twice', async () => {
    await seedDemo();
    const before = await counts();

    const second = await seedDemo();

    expect(await counts()).toEqual(before);
    expect(second).toMatchObject({ admin: 'updated', driver: 'existing', history: 'skipped', violations: 'skipped' });
    expect(second.spots.created).toBe(0);
  });

  test('TC-G163: asking for more spots later adds only the new spots and sensors', async () => {
    await seedDemo();

    await seedDemo({ spots: 30 });

    const after = await counts();
    expect(after.spots).toBe(30);
    expect(after.sensors).toBe(30);
    expect(after.reservations).toBe(13);
    expect(after.violations).toBe(4);
  });

  test('TC-G164: the demo administrator and the demo driver can log in', async () => {
    await seedDemo();

    const adminToken = await login(DEMO_ADMIN);
    const driverToken = await login(DEMO_DRIVER);
    expect(adminToken).toBeDefined();
    expect(driverToken).toBeDefined();
    expect((await request(app).get('/api/violations').set(auth(adminToken))).status).toBe(200); // an administrator
    expect((await request(app).get('/api/violations').set(auth(driverToken))).status).toBe(403); // a driver
    expect((await request(app).post('/api/auth/login').send({ email: DEMO_ADMIN.email, password: 'wrong-password1' })).status).toBe(401);
  });

  test('TC-G165: the map shows all 20 spots, "unknown" until the sensor simulator runs (RQ05)', async () => {
    await seedDemo();

    const res = await request(app).get('/api/spots');

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(20);
    expect(res.body.counts).toEqual({ empty: 0, occupied: 0, reserved: 0, unknown: 20 });
  });

  test('TC-G166: the demo driver has a history of 13 reservations and 13 payments, one of them refunded (RQ13)', async () => {
    await seedDemo();
    const token = await login(DEMO_DRIVER);

    const reservations = (await request(app).get('/api/reservations/mine').set(auth(token))).body.reservations;
    const payments = (await request(app).get('/api/payments/mine').set(auth(token))).body.payments;

    expect(reservations).toHaveLength(13);
    expect(reservations.filter((r) => r.reservationStatus === 'Paid')).toHaveLength(12);
    expect(reservations.filter((r) => r.reservationStatus === 'Cancelled')).toHaveLength(1);
    expect(payments).toHaveLength(13);
    expect(payments.filter((p) => p.paymentStatus === 'Complete')).toHaveLength(12);
    expect(payments.filter((p) => p.paymentStatus === 'Refunded')).toHaveLength(1);
  });

  test('TC-G167: every demo reservation is in the past, and every amount is hours x the hourly price', async () => {
    await seedDemo();

    const reservations = await Reservation.find().populate('paymentID');

    for (const r of reservations) {
      expect(r.reservationEndTime.getTime()).toBeLessThan(Date.now());
      const hours = (r.reservationEndTime - r.reservationStartTime) / HOUR;
      expect(r.paymentID.paymentAmount).toBe(hours * PRICE_PER_HOUR);
    }
  });

  test('TC-G168: the administrator reports have data: 12 paid payments (50 euro), 1 refund (4 euro), 4 violations (RQ20)', async () => {
    await seedDemo();
    const token = await login(DEMO_ADMIN);

    const res = await request(app).get('/api/reports?range=weekly&periods=8').set(auth(token));

    expect(res.status).toBe(200);
    expect(res.body.totals.revenue).toMatchObject({ amount: 50, payments: 12 });
    expect(res.body.totals.refunds).toMatchObject({ amount: 4, payments: 1 });
    expect(res.body.totals.violations).toMatchObject({ total: 4, unresolved: 2, resolved: 1, dismissed: 1 });
  });

  test('TC-G169: the administrator sees 2 open violations (Spot 19 and Spot 20) and 4 in total (RQ19)', async () => {
    await seedDemo();
    const token = await login(DEMO_ADMIN);

    const open = (await request(app).get('/api/violations').set(auth(token))).body.violations;
    const all = (await request(app).get('/api/violations?status=all').set(auth(token))).body.violations;

    expect(open.map((v) => v.spotLocation).sort()).toEqual(['Lot A - Spot 19', 'Lot A - Spot 20']);
    expect(all).toHaveLength(4);
    const driver = await User.findOne();
    expect(open.find((v) => v.type === 'Unpaid reservation').userId).toBe(String(driver._id));
    expect(open.find((v) => v.type === 'Unreserved parking').userId).toBeUndefined();
  });

  test('TC-G170: the demo driver has one stored notification, about the open unpaid violation (RQ15)', async () => {
    await seedDemo();

    const notifications = await Notification.find();
    const driver = await User.findOne();
    const violation = await Violation.findOne({ violationType: 'Unpaid reservation', violationStatus: 'Unresolved' });

    expect(notifications).toHaveLength(1);
    expect(String(notifications[0].userID)).toBe(String(driver._id));
    expect(String(notifications[0].violationID)).toBe(String(violation._id));
    expect(notifications[0].notificationMessage).toContain('Lot A - Spot 19');
  });

  test('TC-G171: the demo works on the seeded data: reserve, pay and confirm a spot', async () => {
    await seedDemo();
    const token = await login(DEMO_DRIVER);
    const spot = await ParkingSpot.findOne({ spotLocation: 'Lot A - Spot 01' });
    const start = new Date(Date.now() + HOUR);

    const reserved = await request(app).post('/api/reservations').set(auth(token)).send({
      spotId: spot.id, startTime: start.toISOString(), endTime: new Date(start.getTime() + 2 * HOUR).toISOString(),
    });
    expect(reserved.status).toBe(201);

    const paid = await request(app).post('/api/payments').set(auth(token)).send({ reservationId: reserved.body.reservation.id, ...CARD });
    expect(paid.status).toBe(200);

    const confirmed = await request(app).post(`/api/reservations/${reserved.body.reservation.id}/confirm`).set(auth(token));
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.reservation.status).toBe('Paid');
  });

  test('TC-G172: --reset without --yes is refused and deletes nothing; with --yes it starts again from zero', async () => {
    await seedDemo();
    const oldDriver = await User.findOne();

    await expect(seedDemo({ reset: true })).rejects.toThrow('DELETES ALL DATA');
    expect((await counts()).spots).toBe(20);
    expect(String((await User.findOne())._id)).toBe(String(oldDriver._id));

    await seedDemo({ reset: true, confirmReset: true });

    expect(await counts()).toMatchObject({ spots: 20, reservations: 13, violations: 4 });
    expect(String((await User.findOne())._id)).not.toBe(String(oldDriver._id)); // everything was made again
  });

  test('TC-G173: a wrong number of spots is refused, and the smallest allowed database works', async () => {
    for (const spots of [MIN_SPOTS - 1, 0, -5, 501, 2.5, '20']) {
      await expect(seedDemo({ spots })).rejects.toThrow('whole number');
    }
    expect(await ParkingSpot.countDocuments()).toBe(0); // nothing was created by the refused calls

    await seedDemo({ spots: MIN_SPOTS });

    expect(await counts()).toMatchObject({ spots: 4, violations: 4, reservations: 13 });
  });

  test('TC-G174: the hourly price in the seed is the same as in the reservation code', () => {
    expect(PRICE_PER_HOUR).toBe(controllerPrice);
  });
});
