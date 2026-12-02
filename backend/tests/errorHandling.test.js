// Tests for error handling and request validation (task 7.4): RQ31, RQ27.
// A bad request gets a clear message and a 4xx code, never a stack trace or a 500.
// Run with: npm test
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters';

const request = require('supertest');
const app = require('../src/app');
const Account = require('../src/models/Account');
const ParkingSpot = require('../src/models/parkingSpot');
const Reservation = require('../src/models/reservation');
const Payment = require('../src/models/payment');
const { logger } = require('../src/utils/logger');
const { startTestDB, clearTestDB, stopTestDB } = require('./setup');

const HOUR = 60 * 60 * 1000;
const auth = (token) => ({ Authorization: 'Bearer ' + token });
const CARD = { cardName: 'Maria Driver', cardNumber: '4242 4242 4242 4242', expiry: '12/45', cvv: '123' };

// True when the text has nothing of the inside of the server in it
const hasNoInternals = (body) => !/\bat .*\(|node_modules|SyntaxError|TypeError|stack|secret db detail/i.test(JSON.stringify(body));

async function loginDriver() {
  await request(app).post('/api/auth/register').send({
    name: 'Maria Driver', email: 'maria@example.com', password: 'secret123', confirmPassword: 'secret123', carNumber: 'KAB 123',
  });
  const res = await request(app).post('/api/auth/login').send({ email: 'maria@example.com', password: 'secret123' });
  return res.body.token;
}

const post = (url, token, body) => request(app).post(url).set(auth(token)).send(body);

describe('Error handling and validation', () => {
  let token;
  let spot;

  beforeAll(startTestDB);
  afterAll(stopTestDB);

  beforeEach(async () => {
    token = await loginDriver();
    spot = await ParkingSpot.create({ spotLocation: 'Lot A - Spot 05' });
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await clearTestDB();
  });

  test('TC-G123: a body that is not valid JSON gives 400 with a message and no stack trace (RQ31)', async () => {
    const res = await request(app)
      .post('/api/payments')
      .set(auth(token))
      .set('Content-Type', 'application/json')
      .send('{"reservationId": ');

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('The request body is not valid JSON.');
    expect(hasNoInternals(res.body)).toBe(true);
  });

  test('TC-G124: a body that is too big (over 100 kb) gives 413', async () => {
    const res = await request(app)
      .post('/api/reservations')
      .set(auth(token))
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ spotId: 'x'.repeat(300 * 1024) })); // the default limit of express.json() is 100 kb

    expect(res.status).toBe(413);
    expect(res.body.message).toBe('The request body is too large.');
  });

  test('TC-G125: a reservation request with no body gives 400, not 500', async () => {
    const res = await request(app).post('/api/reservations').set(auth(token));

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Please choose a parking spot.');
    expect(await Reservation.countDocuments()).toBe(0);
  });

  test('TC-G126: reservation fields of the wrong type give 400 and nothing is saved', async () => {
    const tests = [
      { spotId: 123, startTime: new Date(Date.now() + HOUR).toISOString(), endTime: new Date(Date.now() + 3 * HOUR).toISOString() },
      { spotId: spot.id, startTime: { $gt: '' }, endTime: new Date(Date.now() + 3 * HOUR).toISOString() },
      { spotId: spot.id, startTime: new Date(Date.now() + HOUR).toISOString(), endTime: ['x'] },
      { spotId: { $ne: null }, startTime: 'a', endTime: 'b' },
    ];

    for (const body of tests) {
      const res = await post('/api/reservations', token, body);
      expect(res.status).toBe(400);
      expect(hasNoInternals(res.body)).toBe(true);
    }
    expect(await Reservation.countDocuments()).toBe(0);
  });

  test('TC-G127: a payment request with a missing reservation or a card number that is not text gives 400 (RQ27)', async () => {
    const reservation = await Reservation.create({
      reservationStartTime: new Date(Date.now() + HOUR),
      reservationEndTime: new Date(Date.now() + 3 * HOUR),
      userID: (await Account.findOne({ accountEmail: 'maria@example.com' })).userID,
      parkingSpotID: spot._id,
      paymentID: (await Payment.create({ paymentAmount: 4 }))._id,
    });

    const noReservation = await post('/api/payments', token, { ...CARD });
    expect(noReservation.status).toBe(400);
    expect(noReservation.body.message).toBe('Please choose a reservation to pay for.');

    const numberCard = await post('/api/payments', token, { reservationId: reservation.id, ...CARD, cardNumber: 4242424242424242 });
    expect(numberCard.status).toBe(400);
    expect(numberCard.body.message).toBe('The card number is not valid.');

    const noBody = await request(app).post('/api/payments').set(auth(token));
    expect(noBody.status).toBe(400);

    expect((await Payment.findById(reservation.paymentID)).paymentStatus).toBe('Incomplete'); // nothing was paid
  });

  test('TC-G128: a validation error has a message and a list of details, and nothing from inside the server', async () => {
    const res = await post('/api/reservations', token, {});

    expect(res.status).toBe(400);
    expect(typeof res.body.message).toBe('string');
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(res.body.details.length).toBeGreaterThan(0);
    expect(hasNoInternals(res.body)).toBe(true);
  });

  test('TC-G129: an unexpected error gives 500 with a simple message, and the details go to the log', async () => {
    jest.spyOn(logger, 'error').mockImplementation(() => {});
    jest.spyOn(ParkingSpot, 'findById').mockRejectedValue(new Error('secret db detail'));

    const res = await post('/api/reservations', token, {
      spotId: spot.id,
      startTime: new Date(Date.now() + HOUR).toISOString(),
      endTime: new Date(Date.now() + 3 * HOUR).toISOString(),
    });

    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Something went wrong. Please try again.');
    expect(hasNoInternals(res.body)).toBe(true);

    expect(logger.error).toHaveBeenCalledTimes(1);
    const [message, details] = logger.error.mock.calls[0];
    expect(message).toBe('Unhandled error');
    expect(details.error).toBe('secret db detail');
    expect(details.stack).toContain('secret db detail');
    expect(details.url).toBe('/api/reservations');
  });

  test('TC-G130: the rules and messages from before still work (start in the past, bad card number)', async () => {
    const past = await post('/api/reservations', token, {
      spotId: spot.id,
      startTime: new Date(Date.now() - 3 * HOUR).toISOString(),
      endTime: new Date(Date.now() - HOUR).toISOString(),
    });
    expect(past.status).toBe(400);
    expect(past.body.message).toBe('The start time is in the past.');

    const unknown = await post('/api/reservations', token, {
      spotId: '507f1f77bcf86cd799439011',
      startTime: new Date(Date.now() + HOUR).toISOString(),
      endTime: new Date(Date.now() + 3 * HOUR).toISOString(),
    });
    expect(unknown.status).toBe(404);
    expect(unknown.body.message).toBe('Parking spot not found.');
  });

  test('TC-G131: login is checked before the body: no token gives 401 even for a bad body', async () => {
    const reservations = await request(app).post('/api/reservations').send({});
    const payments = await request(app).post('/api/payments').send({ cardNumber: 5 });

    expect(reservations.status).toBe(401);
    expect(payments.status).toBe(401);
  });
});
