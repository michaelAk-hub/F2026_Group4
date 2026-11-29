// Tests for the reports API GET /api/reports?range=daily|weekly|monthly (Member 5, Week 7, RQ20).
// Run with: npm test
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters';

const request = require('supertest');
const app = require('../src/app');
const ParkingSpot = require('../src/models/parkingSpot');
const Sensor = require('../src/models/sensor');
const Payment = require('../src/models/payment');
const Reservation = require('../src/models/reservation');
const Violation = require('../src/models/violation');
const { checkViolations } = require('../src/services/violationService');
const { buildPeriods, cyprusTime, cyprusDay } = require('../src/controllers/reportsController');
const { seedAdmin } = require('../scripts/seed-admin');
const { startTestDB, clearTestDB, stopTestDB } = require('./setup');

const HOUR = 60 * 60 * 1000;
const CARD = { cardName: 'Test Driver', cardNumber: '4242 4242 4242 4242', expiry: '12/30', cvv: '123' };
const auth = (token) => ({ Authorization: 'Bearer ' + token });
const oid = (id) => new Payment.base.Types.ObjectId(String(id));

async function login(email, password) {
  return (await request(app).post('/api/auth/login').send({ email, password })).body.token;
}
async function driver(email) {
  await request(app).post('/api/auth/register').send({ name: 'Test Driver', email, password: 'secret123', carNumber: 'KAB 123' });
  return login(email, 'secret123');
}
async function admin() {
  await seedAdmin('admin@parking.com', 'Admin12345');
  return login('admin@parking.com', 'Admin12345');
}

// The moment when a clock in Cyprus shows "hour":"minute", "daysAgo" days before today (0 = today).
// The report counts days in Cyprus time, so the tests do the same on any computer (CI runs on UTC).
function dayAt(daysAgo, hour, minute = 0) {
  const today = cyprusDay(new Date());
  return cyprusTime(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate() - daysAgo, hour, minute);
}
// A calendar day (only year, month and day count), as buildPeriods expects it
const calendarDay = (year, month, day) => new Date(Date.UTC(year, month - 1, day));

// Reserve "spot" for "hours" hours with the real APIs of Members 3 and 4, pay if "pay" is true,
// then move the reservation to start at "startAt" and the payment to "paidAt"
// (the database sets the times itself, so they are changed directly).
let nextHour = 1;
async function booking(token, spot, { startAt, paidAt, hours = 2, pay = true }) {
  const start = Date.now() + nextHour++ * 30 * HOUR; // far apart, so no two bookings overlap
  const res = await request(app).post('/api/reservations').set(auth(token)).send({
    spotId: spot.id, startTime: new Date(start).toISOString(), endTime: new Date(start + hours * HOUR).toISOString(),
  });
  expect(res.status).toBe(201);
  const created = res.body.reservation;
  if (pay) {
    expect((await request(app).post('/api/payments').set(auth(token)).send({ reservationId: created.id, ...CARD })).status).toBe(200);
    await request(app).post(`/api/reservations/${created.id}/confirm`).set(auth(token));
  }
  await Reservation.collection.updateOne({ _id: oid(created.id) }, {
    $set: { reservationStartTime: startAt, reservationEndTime: new Date(startAt.getTime() + hours * HOUR) },
  });
  if (pay && paidAt) await Payment.collection.updateOne({ _id: oid(created.paymentId) }, { $set: { updatedAt: paidAt } });
  return created;
}

const report = (token, query) => request(app).get('/api/reports').query(query).set(auth(token));
const period = (body, label) => body.periods.find((p) => p.label === label);
const labelOf = (moment) => buildPeriods('daily', 1, cyprusDay(moment))[0].label;

describe('Reports API', () => {
  let spots;

  beforeAll(startTestDB);
  afterAll(stopTestDB);
  beforeEach(async () => {
    spots = [];
    for (let i = 1; i <= 3; i++) {
      const spot = await ParkingSpot.create({ spotLocation: `Lot A - Spot 0${i}` });
      await Sensor.create({ parkingSpotID: spot._id, sensorAvailability: 'Available', sensorLastSeen: new Date() });
      spots.push(spot);
    }
  });
  afterEach(clearTestDB);

  test('TC-MK70: only an administrator can open the reports (RQ20, RQ24)', async () => {
    const driverToken = await driver('maria@example.com');
    const adminToken = await admin();

    expect((await request(app).get('/api/reports?range=daily')).status).toBe(401);
    const asDriver = await report(driverToken, { range: 'daily' });
    expect(asDriver.status).toBe(403);
    expect(asDriver.body.periods).toBeUndefined(); // no report data for a driver
    expect((await report(adminToken, { range: 'daily' })).status).toBe(200);
  });

  test('TC-MK71: a wrong range, number of periods or end date gives 400 with a clear message (RQ20, RQ27)', async () => {
    const token = await admin();
    const cases = [
      [{}, 'Range must be daily, weekly or monthly.'],
      [{ range: 'yearly' }, 'Range must be daily, weekly or monthly.'],
      [{ range: 'constructor' }, 'Range must be daily, weekly or monthly.'],
      [{ range: ['weekly', 'daily'] }, 'Range must be daily, weekly or monthly.'], // ?range=weekly&range=daily
      [{ range: 'daily', periods: ['1', '2'] }, 'Periods must be a whole number from 1 to 31 for a daily report.'],
      [{ range: 'daily', end: ['2026-11-01', '2026-11-02'] }, 'End must be a real date written as YYYY-MM-DD.'],
      [{ range: 'daily', periods: '0' }, 'Periods must be a whole number from 1 to 31 for a daily report.'],
      [{ range: 'weekly', periods: '27' }, 'Periods must be a whole number from 1 to 26 for a weekly report.'],
      [{ range: 'monthly', periods: '2.5' }, 'Periods must be a whole number from 1 to 12 for a monthly report.'],
      [{ range: 'daily', end: '29/11/2026' }, 'End must be a real date written as YYYY-MM-DD.'],
      [{ range: 'daily', end: '2026-02-30' }, 'End must be a real date written as YYYY-MM-DD.'],
    ];
    for (const [query, message] of cases) {
      const res = await report(token, query);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ message });
    }
  });

  test('TC-MK72: daily, weekly and monthly reports have the right periods, oldest first, ending with today (RQ20)', async () => {
    const token = await admin();
    const today = labelOf(new Date());

    const daily = (await report(token, { range: 'daily' })).body;
    expect(daily.range).toBe('daily');
    expect(daily.periods).toHaveLength(7); // default: the last 7 days
    expect(daily.periods[6].label).toBe(today);
    expect(daily.periods[0].label).toBe(labelOf(dayAt(6, 0)));

    const weekly = (await report(token, { range: 'weekly' })).body;
    expect(weekly.periods).toHaveLength(8);
    for (const p of weekly.periods) expect(cyprusDay(new Date(p.start)).getUTCDay()).toBe(1); // every week starts on Monday

    const monthly = (await report(token, { range: 'monthly', periods: 3, end: '2026-11-15' })).body;
    expect(monthly.periods.map((p) => p.label)).toEqual(['2026-09', '2026-10', '2026-11']);

    // the periods follow each other without gaps, from "from" to "to"
    for (const body of [daily, weekly, monthly]) {
      expect(body.periods[0].start).toBe(body.from);
      expect(body.periods[body.periods.length - 1].end).toBe(body.to);
      body.periods.slice(1).forEach((p, i) => expect(p.start).toBe(body.periods[i].end));
    }
  });

  test('TC-MK73: days, weeks and months start at 00:00 Cyprus time, also across the clock change and the new year (RQ20)', () => {
    // 25 Oct 2026: the clocks in Cyprus go back one hour, so that day has 25 hours
    const days = buildPeriods('daily', 2, calendarDay(2026, 10, 25));
    expect(days.map((p) => p.label)).toEqual(['2026-10-24', '2026-10-25']);
    expect(days.map((p) => (p.end - p.start) / HOUR)).toEqual([24, 25]);
    expect(days[0].start.toISOString()).toBe('2026-10-23T21:00:00.000Z'); // 00:00 summer time (UTC+3)
    expect(days[1].end.toISOString()).toBe('2026-10-25T22:00:00.000Z'); // 00:00 winter time (UTC+2)

    // Sunday 29 Nov 2026 belongs to the week that started on Monday 23 Nov
    const weeks = buildPeriods('weekly', 2, calendarDay(2026, 11, 29));
    expect(weeks.map((p) => p.label)).toEqual(['2026-11-16', '2026-11-23']);
    expect(weeks[1].start).toEqual(cyprusTime(2026, 11, 23));

    // a monthly report across the new year
    const months = buildPeriods('monthly', 3, calendarDay(2027, 1, 31));
    expect(months.map((p) => p.label)).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(months[2].end.toISOString()).toBe('2027-01-31T22:00:00.000Z'); // 00:00 on 1 Feb in Cyprus

    // a payment at 01:00 in Cyprus is still 23:00 of the day before in UTC: it belongs to the Cyprus day
    expect(cyprusDay(cyprusTime(2026, 11, 29, 1)).getUTCDate()).toBe(29);
  });

  test('TC-MK74: the revenue of each day counts only paid payments, refunds are separate (RQ20)', async () => {
    const adminToken = await admin();
    const token = await driver('maria@example.com');
    await booking(token, spots[0], { startAt: dayAt(0, 9), paidAt: dayAt(0, 8) }); // 4.00 today
    await booking(token, spots[1], { startAt: dayAt(2, 9), paidAt: dayAt(2, 8) }); // 4.00, 2 days ago
    await booking(token, spots[2], { startAt: dayAt(2, 12), paidAt: dayAt(2, 11), hours: 3 }); // 6.00, 2 days ago
    await booking(token, spots[0], { startAt: dayAt(10, 9), paidAt: dayAt(10, 8) }); // older than 7 days
    await booking(token, spots[1], { startAt: dayAt(1, 9), pay: false }); // never paid

    // a paid reservation that the driver cancels (Member 4): a refund, not revenue
    const cancelled = await booking(token, spots[2], { startAt: dayAt(-3, 9), paidAt: dayAt(1, 8) });
    expect((await request(app).delete(`/api/reservations/${cancelled.id}`).set(auth(token))).status).toBe(200);
    await Payment.collection.updateOne({ _id: oid(cancelled.paymentId) }, { $set: { refundedAt: dayAt(1, 10) } });

    const body = (await report(adminToken, { range: 'daily' })).body;
    expect(body.currency).toBe('EUR');
    expect(period(body, labelOf(dayAt(0, 9))).revenue).toEqual({ amount: 4, payments: 1 });
    expect(period(body, labelOf(dayAt(2, 9))).revenue).toEqual({ amount: 10, payments: 2 });
    expect(period(body, labelOf(dayAt(1, 9))).revenue).toEqual({ amount: 0, payments: 0 });
    expect(period(body, labelOf(dayAt(1, 9))).refunds).toEqual({ amount: 4, payments: 1 });
    expect(body.totals.revenue).toEqual({ amount: 14, payments: 3 }); // 10 days ago is not in the report
    expect(body.totals.refunds).toEqual({ amount: 4, payments: 1 });
  });

  test('TC-MK75: usage counts paid reservations on the day they start, with booked hours, cancellations and top spots (RQ20)', async () => {
    const adminToken = await admin();
    const token = await driver('maria@example.com');
    await booking(token, spots[0], { startAt: dayAt(1, 9), hours: 2 });
    await booking(token, spots[0], { startAt: dayAt(1, 14), hours: 1.5 });
    await booking(token, spots[1], { startAt: dayAt(1, 18), hours: 3 });
    await booking(token, spots[2], { startAt: dayAt(3, 10), hours: 2, pay: false }); // unpaid: not usage
    const cancelled = await booking(token, spots[2], { startAt: dayAt(-2, 10), hours: 1 });
    await request(app).delete(`/api/reservations/${cancelled.id}`).set(auth(token));
    await Reservation.collection.updateOne({ _id: oid(cancelled.id) }, { $set: { reservationStartTime: dayAt(3, 10) } });

    const body = (await report(adminToken, { range: 'daily' })).body;
    expect(period(body, labelOf(dayAt(1, 9))).usage).toEqual({ reservations: 3, hours: 6.5, cancelled: 0 });
    expect(period(body, labelOf(dayAt(3, 9))).usage).toEqual({ reservations: 0, hours: 0, cancelled: 1 });
    expect(body.totals.usage).toEqual({
      reservations: 3,
      hours: 6.5,
      cancelled: 1,
      topSpots: [
        { spot: 'Lot A - Spot 01', reservations: 2 },
        { spot: 'Lot A - Spot 02', reservations: 1 },
      ],
    });
  });

  test('TC-MK76: violations detected by the sensors are counted per day, by status and by type (RQ14, RQ19, RQ20)', async () => {
    const adminToken = await admin();
    // the real detection of Member 4: a car on a spot without a reservation, 2 days ago
    const detected = await checkViolations(spots[0]._id, dayAt(2, 9));
    expect(detected.created).toBe(true);
    // the administrator resolves it with the violations API of Member 4
    const resolve = await request(app).put(`/api/violations/${detected.violation._id}`).set(auth(adminToken)).send({ status: 'Resolved', note: 'Driver paid on site' });
    expect(resolve.status).toBe(200);
    await checkViolations(spots[0]._id, dayAt(2, 15)); // a new open one on the same spot
    await Violation.create({ parkingSpotID: spots[1]._id, violationType: 'Unpaid reservation', violationDate: dayAt(0, 8), violationStatus: 'Dismissed' });
    await Violation.create({ parkingSpotID: spots[2]._id, violationType: 'Unreserved parking', violationDate: dayAt(40, 8) }); // too old

    const body = (await report(adminToken, { range: 'daily' })).body;
    expect(period(body, labelOf(dayAt(2, 9))).violations).toEqual({ total: 2, unresolved: 1, resolved: 1, dismissed: 0 });
    expect(period(body, labelOf(dayAt(0, 9))).violations).toEqual({ total: 1, unresolved: 0, resolved: 0, dismissed: 1 });
    expect(body.totals.violations).toEqual({
      total: 3,
      unresolved: 1,
      resolved: 1,
      dismissed: 1,
      byType: [
        { type: 'Unreserved parking', count: 2 },
        { type: 'Unpaid reservation', count: 1 },
      ],
    });
  });

  test('TC-MK77: the totals match the same seeded data in the daily, weekly and monthly reports (RQ20)', async () => {
    const adminToken = await admin();
    const token = await driver('maria@example.com');
    await booking(token, spots[0], { startAt: dayAt(0, 9), paidAt: dayAt(0, 8) });
    await booking(token, spots[1], { startAt: dayAt(1, 9), paidAt: dayAt(1, 8), hours: 3 });
    await checkViolations(spots[2]._id, dayAt(1, 12));

    const totals = [];
    for (const range of ['daily', 'weekly', 'monthly']) {
      const body = (await report(adminToken, { range })).body;
      // the totals are the sum of the periods
      const sum = body.periods.reduce((s, p) => s + p.revenue.amount, 0);
      expect(body.totals.revenue.amount).toBe(sum);
      totals.push(body.totals);
    }
    for (const t of totals) {
      expect(t.revenue).toEqual({ amount: 10, payments: 2 });
      expect(t.usage).toMatchObject({ reservations: 2, hours: 5, cancelled: 0 });
      expect(t.violations).toMatchObject({ total: 1, unresolved: 1 });
    }
  });

  test('TC-MK78: a payment at 23:59 on the last day of a month is in that month, one at 00:00 in the next (RQ20)', async () => {
    const adminToken = await admin();
    await Payment.collection.insertMany([
      { paymentStatus: 'Complete', paymentAmount: 4, updatedAt: cyprusTime(2026, 10, 31, 23, 59, 59) },
      { paymentStatus: 'Complete', paymentAmount: 6, updatedAt: cyprusTime(2026, 11, 1, 0, 0, 0) },
      { paymentStatus: 'Incomplete', paymentAmount: 8, updatedAt: cyprusTime(2026, 11, 1, 9) }, // not paid
    ]);
    const body = (await report(adminToken, { range: 'monthly', periods: 2, end: '2026-11-30' })).body;
    expect(period(body, '2026-10').revenue).toEqual({ amount: 4, payments: 1 });
    expect(period(body, '2026-11').revenue).toEqual({ amount: 6, payments: 1 });

    const days = (await report(adminToken, { range: 'daily', periods: 2, end: '2026-11-01' })).body;
    expect(period(days, '2026-10-31').revenue.amount).toBe(4);
    expect(period(days, '2026-11-01').revenue.amount).toBe(6);
  });

  test('TC-MK79: an empty system gives zeros, and amounts are rounded to cents (RQ20)', async () => {
    const adminToken = await admin();
    const empty = (await report(adminToken, { range: 'weekly', periods: 4 })).body;
    expect(empty.periods).toHaveLength(4);
    for (const p of empty.periods) {
      expect(p.revenue).toEqual({ amount: 0, payments: 0 });
      expect(p.usage).toEqual({ reservations: 0, hours: 0, cancelled: 0 });
      expect(p.violations).toEqual({ total: 0, unresolved: 0, resolved: 0, dismissed: 0 });
    }
    expect(empty.totals.usage.topSpots).toEqual([]);
    expect(empty.totals.violations.byType).toEqual([]);

    await Payment.collection.insertMany([
      { paymentStatus: 'Complete', paymentAmount: 0.1, updatedAt: dayAt(0, 1) },
      { paymentStatus: 'Complete', paymentAmount: 0.2, updatedAt: dayAt(0, 2) },
    ]);
    const body = (await report(adminToken, { range: 'daily', periods: 1 })).body;
    expect(body.periods[0].revenue.amount).toBe(0.3); // not 0.30000000000000004
  });

  test('TC-MK80: the report contains only totals, never personal or card data (RQ20, RQ11, GDPR)', async () => {
    const adminToken = await admin();
    const token = await driver('maria@example.com');
    await booking(token, spots[0], { startAt: dayAt(0, 9), paidAt: dayAt(0, 8) });
    await checkViolations(spots[1]._id, dayAt(0, 10));

    const res = await report(adminToken, { range: 'daily' });
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/4242|cardLast4|receipt|maria@example\.com|Test Driver|KAB|userId|password/i);
    expect(Object.keys(res.body).sort()).toEqual(['currency', 'from', 'generatedAt', 'periods', 'range', 'timeZone', 'to', 'totals']);
  });
});
