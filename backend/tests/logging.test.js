// Tests for the logs (task 7.4): every payment is logged, reservation events are logged,
// requests to the reservation and payment routes are logged, and card data is NEVER logged.
// RQ29 (audit log), RQ31. Run with: npm test
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters';

const request = require('supertest');
const app = require('../src/app');
const ParkingSpot = require('../src/models/parkingSpot');
const { logger, sanitize } = require('../src/utils/logger');
const { DECLINED_TEST_CARDS } = require('../src/services/paymentService');
const { startTestDB, clearTestDB, stopTestDB } = require('./setup');

const HOUR = 60 * 60 * 1000;
const auth = (token) => ({ Authorization: 'Bearer ' + token });
const CARD = { cardName: 'Maria Driver', cardNumber: '4242 4242 4242 4242', expiry: '12/45', cvv: '123' };

async function loginDriver() {
  await request(app).post('/api/auth/register').send({
    name: 'Maria Driver', email: 'maria@example.com', password: 'secret123', confirmPassword: 'secret123', carNumber: 'KAB 123',
  });
  const res = await request(app).post('/api/auth/login').send({ email: 'maria@example.com', password: 'secret123' });
  return res.body.token;
}

// A reservation for 2 hours, starting in one hour (the amount is 4)
async function reserve(token, spotId) {
  const start = new Date(Date.now() + HOUR);
  const res = await request(app).post('/api/reservations').set(auth(token)).send({
    spotId, startTime: start.toISOString(), endTime: new Date(start.getTime() + 2 * HOUR).toISOString(),
  });
  return res.body.reservation;
}

const pay = (token, reservationId, card = CARD) => request(app).post('/api/payments').set(auth(token)).send({ reservationId, ...card });
const confirm = (token, id) => request(app).post(`/api/reservations/${id}/confirm`).set(auth(token));
const cancel = (token, id) => request(app).delete(`/api/reservations/${id}`).set(auth(token));

// What was logged as an event, e.g. { name: 'payment.approved', details: {...} }
const events = () => logger.info.mock.calls.filter((call) => call[1] !== undefined).map(([name, details]) => ({ name, details }));
// The request lines written by morgan (plain text)
const requestLines = () => logger.info.mock.calls.filter((call) => call[1] === undefined).map((call) => String(call[0]));
// morgan writes its line when the response has finished: give it a moment
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('Logging', () => {
  let token;
  let spot;

  beforeAll(startTestDB);
  afterAll(stopTestDB);

  beforeEach(async () => {
    token = await loginDriver();
    spot = await ParkingSpot.create({ spotLocation: 'Lot A - Spot 05' });
    jest.spyOn(logger, 'info'); // watch what is logged (the logger itself is silent in the tests)
    jest.spyOn(logger, 'error').mockImplementation(() => {});
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await clearTestDB();
  });

  test('TC-G132: an approved payment is logged with the receipt, the amount and the last 4 digits (RQ29)', async () => {
    const reservation = await reserve(token, spot.id);

    const res = await pay(token, reservation.id);

    expect(res.status).toBe(200);
    const logged = events().filter((e) => e.name === 'payment.approved');
    expect(logged).toHaveLength(1);
    expect(logged[0].details).toMatchObject({
      receiptId: res.body.receipt.receiptId,
      reservationId: reservation.id,
      paymentId: reservation.paymentId,
      amount: 4,
      cardLast4: '4242',
    });
    expect(logged[0].details.accountId).toBeDefined();
  });

  test('TC-G133: a declined payment is logged too, without a receipt', async () => {
    const reservation = await reserve(token, spot.id);

    const res = await pay(token, reservation.id, { ...CARD, cardNumber: DECLINED_TEST_CARDS[0] });

    expect(res.status).toBe(402);
    const logged = events().filter((e) => e.name === 'payment.declined');
    expect(logged).toHaveLength(1);
    expect(logged[0].details.reservationId).toBe(reservation.id);
    expect(logged[0].details.amount).toBe(4);
    expect(logged[0].details.receiptId).toBeUndefined();
  });

  test('TC-G134: nothing that is logged contains a card number, a CVV, an expiry date or the name on the card (PCI-DSS)', async () => {
    const approved = await reserve(token, spot.id);
    await pay(token, approved.id);
    const other = await ParkingSpot.create({ spotLocation: 'Lot A - Spot 06' });
    const declined = await reserve(token, other.id);
    await pay(token, declined.id, { ...CARD, cardNumber: DECLINED_TEST_CARDS[0] });
    await pay(token, declined.id, { ...CARD, cardNumber: '4242 4242 4242 4241' }); // wrong card: 400
    await settle();

    const everything = JSON.stringify([...logger.info.mock.calls, ...logger.error.mock.calls]);
    expect(everything).not.toContain('4242424242424242');
    expect(everything).not.toContain('4242 4242 4242 4242');
    expect(everything).not.toContain('4000000000000002');
    expect(everything).not.toContain('4000 0000 0000 0002');
    expect(everything).not.toContain('Maria Driver');
    expect(everything.toLowerCase()).not.toContain('cvv');
    expect(everything).not.toContain('12/45');
  });

  test('TC-G135: a reservation being created, confirmed and cancelled is logged (RQ29)', async () => {
    const reservation = await reserve(token, spot.id);
    await pay(token, reservation.id);
    await confirm(token, reservation.id);
    await cancel(token, reservation.id);

    const names = events().map((e) => e.name);
    expect(names).toEqual([
      'reservation.created',
      'payment.approved',
      'reservation.confirmed',
      'reservation.cancelled',
      'payment.refunded',
    ]);
    const refund = events().find((e) => e.name === 'payment.refunded');
    expect(refund.details).toMatchObject({ reservationId: reservation.id, amount: 4, cardLast4: '4242' });
    expect(events().find((e) => e.name === 'reservation.cancelled').details.refunded).toBe(true);
  });

  test('TC-G136: every request to the reservation and payment routes gets a log line (RQ31)', async () => {
    const reservation = await reserve(token, spot.id);
    await pay(token, reservation.id);
    await request(app).get('/api/payments/mine').set(auth(token));
    await settle();

    const lines = requestLines();
    expect(lines.some((line) => line.startsWith('POST /api/reservations 201'))).toBe(true);
    expect(lines.some((line) => line.startsWith('POST /api/payments 200'))).toBe(true);
    expect(lines.some((line) => line.startsWith('GET /api/payments/mine 200'))).toBe(true);
    // the line says who made the request, and has no body in it
    const paymentLine = lines.find((line) => line.startsWith('POST /api/payments'));
    expect(paymentLine).toMatch(/account=[0-9a-f]{24}/);
    expect(paymentLine).not.toContain('4242');
  });

  test('TC-G137: requests to other routes are not part of this log', async () => {
    await request(app).get('/api/health');
    await settle();

    expect(requestLines().some((line) => line.includes('/api/health'))).toBe(false);
  });

  test('TC-G138: the log cleaner removes card data and keeps the rest', () => {
    const clean = sanitize({
      receiptId: 'RCPT-1',
      amount: 4,
      cardNumber: '4242 4242 4242 4242',
      CVV: '123',
      nested: { expiry: '12/45', note: 'paid with 4242424242424242 today', ok: true },
    });

    expect(clean).toEqual({ receiptId: 'RCPT-1', amount: 4, nested: { note: 'paid with [removed] today', ok: true } });
  });
});
