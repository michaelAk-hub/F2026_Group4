// The final demo data (task 9.4): one command that gives an EMPTY database everything a demo needs.
//
//   node scripts/seed.js                  20 spots and sensors, the demo accounts and the demo history
//   node scripts/seed.js 30               30 spots instead of 20
//   node scripts/seed.js --reset --yes    first DELETE EVERYTHING in the database, then seed it again
//
// It uses MONGODB_URI from .env, so it can also fill a MongoDB Atlas database.
// It is safe to run again: what already exists is skipped, so nothing is created twice.
//
// What it creates:
//   - an administrator and a demo driver (the logins are printed at the end)
//   - parking spots "Lot A - Spot 01", "Lot A - Spot 02", ... each with a sensor
//     (the sensors become Available when the sensor simulator starts: node scripts/sensor-simulator.js)
//   - 12 paid reservations and 1 cancelled + refunded reservation of the demo driver in the last month,
//     with their payments, so the history pages and the admin reports are not empty
//   - 4 violations: 2 still open (one of them with a notification for the demo driver), 1 resolved, 1 dismissed
// There are NO active reservations, so every spot is free when the demo starts.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { loadConfig } = require('../src/config/env');
const { connectDB } = require('../src/config/db');
const Account = require('../src/models/Account');
const User = require('../src/models/User');
const Administrator = require('../src/models/administrator');
const ParkingSpot = require('../src/models/parkingSpot');
const Sensor = require('../src/models/sensor');
const Reservation = require('../src/models/reservation');
const Payment = require('../src/models/payment');
const Violation = require('../src/models/violation');
const Notification = require('../src/models/notification');
const Report = require('../src/models/report');
const { seedAdmin } = require('./seed-admin');

// Same price as reservationController.js (a test checks that they are equal)
const PRICE_PER_HOUR = 2;

const DEFAULT_SPOTS = 20;
const MIN_SPOTS = 4; // the 4 violations use the last 4 spots
const MAX_SPOTS = 500;

// Demo logins. They are not secrets: they only exist in demo data.
const DEMO_ADMIN = { email: 'admin@parking.com', password: 'Admin12345' };
const DEMO_DRIVER = { name: 'Demo Driver', email: 'driver@demo.com', password: 'Driver12345', carNumber: 'KAB 123' };

// Everything that --reset deletes
const ALL_MODELS = [Notification, Violation, Report, Reservation, Payment, Sensor, ParkingSpot, Account, User, Administrator];

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// The demo history of the driver: when (days ago) and how long, each on another spot.
// All of them are in the past, from yesterday to a month ago.
const PAID_HISTORY = [
  { daysAgo: 1, hours: 2 }, { daysAgo: 1, hours: 1 }, { daysAgo: 2, hours: 3 }, { daysAgo: 3, hours: 2 },
  { daysAgo: 4, hours: 1 }, { daysAgo: 6, hours: 2 }, { daysAgo: 8, hours: 3 }, { daysAgo: 10, hours: 2 },
  { daysAgo: 13, hours: 1 }, { daysAgo: 17, hours: 2 }, { daysAgo: 22, hours: 4 }, { daysAgo: 30, hours: 2 },
];
const CANCELLED_HISTORY = { daysAgo: 5, hours: 2 };

const spotName = (number) => `Lot A - Spot ${String(number).padStart(2, '0')}`;
const makeReceiptId = () => 'RCPT-' + crypto.randomBytes(5).toString('hex').toUpperCase();

// ---------- the driver ----------
async function seedDriver() {
  const email = DEMO_DRIVER.email.toLowerCase();
  const existing = await Account.findOne({ accountEmail: email });
  if (existing) {
    if (!existing.userID) throw new Error(`${email} is an administrator account, not the demo driver.`);
    return { user: await User.findById(existing.userID), created: false };
  }
  const user = await User.create({ userName: DEMO_DRIVER.name, userCarNumber: DEMO_DRIVER.carNumber });
  await Account.create({ accountEmail: email, accountPasswordHash: await bcrypt.hash(DEMO_DRIVER.password, 10), userID: user._id });
  return { user, created: true };
}

// ---------- the spots and their sensors ----------
async function seedSpots(count) {
  const spots = [];
  let created = 0;
  for (let i = 1; i <= count; i++) {
    let spot = await ParkingSpot.findOne({ spotLocation: spotName(i) });
    if (!spot) {
      spot = await ParkingSpot.create({ spotLocation: spotName(i) });
      created++;
    }
    if (!(await Sensor.exists({ parkingSpotID: spot._id }))) {
      // Unavailable until the sensor simulator connects (then the map shows the real state)
      await Sensor.create({ sensorAvailability: 'Unavailable', parkingSpotID: spot._id });
    }
    spots.push(spot);
  }
  return { spots, created };
}

// ---------- the history of the demo driver ----------
// Dates are set by hand: createdAt when the document is made, updatedAt afterwards with timestamps: false,
// because the revenue of the admin reports counts a payment at its updatedAt.
async function createPastPayment({ amount, paidAt, status, refundedAt }) {
  const payment = await Payment.create({
    paymentAmount: amount,
    paymentMethod: 'Card',
    paymentStatus: status,
    receiptId: makeReceiptId(),
    cardLast4: '4242',
    ...(status === 'Refunded' ? { refundedAt, refundAmount: amount } : {}),
    createdAt: paidAt,
  });
  await Payment.updateOne({ _id: payment._id }, { $set: { updatedAt: status === 'Refunded' ? refundedAt : paidAt } }, { timestamps: false });
  return payment;
}

async function createPastReservation({ start, end, status, userID, parkingSpotID, paymentID, madeAt }) {
  const reservation = await Reservation.create({
    reservationStartTime: start,
    reservationEndTime: end,
    reservationStatus: status,
    userID,
    parkingSpotID,
    paymentID,
    createdAt: madeAt,
  });
  await Reservation.updateOne({ _id: reservation._id }, { $set: { updatedAt: madeAt } }, { timestamps: false });
  return reservation;
}

async function seedHistory({ driver, spots, now }) {
  if (await Reservation.exists({ userID: driver._id })) return 'skipped'; // the demo driver already has a history

  const entries = [
    ...PAID_HISTORY.map((entry) => ({ ...entry, cancelled: false })),
    { ...CANCELLED_HISTORY, cancelled: true },
  ];

  for (const [index, entry] of entries.entries()) {
    // starts at least `daysAgo` days ago, so it is always in the past
    const start = new Date(now.getTime() - entry.daysAgo * DAY - 3 * HOUR);
    const end = new Date(start.getTime() + entry.hours * HOUR);
    const paidAt = new Date(start.getTime() - 30 * 60 * 1000); // paid 30 minutes before it started
    const amount = Math.round(entry.hours * PRICE_PER_HOUR * 100) / 100;

    const payment = await createPastPayment({
      amount,
      paidAt,
      status: entry.cancelled ? 'Refunded' : 'Complete',
      refundedAt: new Date(paidAt.getTime() + 10 * 60 * 1000), // cancelled 10 minutes after paying
    });
    await createPastReservation({
      start,
      end,
      status: entry.cancelled ? 'Cancelled' : 'Paid',
      userID: driver._id,
      parkingSpotID: spots[(index * 3) % spots.length]._id,
      paymentID: payment._id,
      madeAt: new Date(paidAt.getTime() - 15 * 60 * 1000),
    });
  }
  return 'created';
}

// ---------- the violations ----------
// Two are still open (they use the last two spots), two are closed. The open ones give the administrator
// something to resolve in the demo.
async function seedViolations({ driver, adminId, spots, now }) {
  if (await Violation.exists({})) return 'skipped'; // violations exist already

  const last = spots.length;
  const [resolvedSpot, dismissedSpot, openUnpaidSpot, openUnreservedSpot] = spots.slice(last - 4);

  await Violation.create({
    violationType: 'Unreserved parking',
    violationDate: new Date(now.getTime() - 9 * DAY),
    violationStatus: 'Resolved',
    violationNote: 'The driver was a visitor and was warned at the gate.',
    parkingSpotID: resolvedSpot._id,
    administratorID: adminId,
  });
  await Violation.create({
    violationType: 'Unpaid reservation',
    violationDate: new Date(now.getTime() - 3 * DAY),
    violationStatus: 'Dismissed',
    violationNote: 'The payment was confirmed at the desk.',
    parkingSpotID: dismissedSpot._id,
    userID: driver._id,
    administratorID: adminId,
  });

  const open = await Violation.create({
    violationType: 'Unpaid reservation',
    violationDate: new Date(now.getTime() - 2 * HOUR),
    parkingSpotID: openUnpaidSpot._id,
    userID: driver._id,
  });
  await Notification.create({
    userID: driver._id,
    violationID: open._id,
    notificationMessage: `A parking spot violation was recorded in ${openUnpaidSpot.spotLocation}: The spot is occupied but your reservation has not been paid. Please complete the payment.`,
  });
  await Violation.create({
    violationType: 'Unreserved parking',
    violationDate: new Date(now.getTime() - 30 * 60 * 1000),
    parkingSpotID: openUnreservedSpot._id,
  });
  return 'created';
}

// ---------- everything ----------
// Gives back what was done. "now" is a parameter so that a test can use a fixed time.
async function seedDemo({ spots = DEFAULT_SPOTS, reset = false, confirmReset = false, now = new Date(), log = () => {} } = {}) {
  if (!Number.isInteger(spots) || spots < MIN_SPOTS || spots > MAX_SPOTS) {
    throw new Error(`The number of spots must be a whole number from ${MIN_SPOTS} to ${MAX_SPOTS}.`);
  }
  if (reset) {
    if (!confirmReset) throw new Error('--reset DELETES ALL DATA of the database. Add --yes to confirm.');
    for (const model of ALL_MODELS) await model.deleteMany({});
    log('All data was deleted (--reset --yes).');
  }

  const admin = await seedAdmin(DEMO_ADMIN.email, DEMO_ADMIN.password);
  log(`Administrator ${DEMO_ADMIN.email}: ${admin}`);

  const driver = await seedDriver();
  log(`Demo driver ${DEMO_DRIVER.email}: ${driver.created ? 'created' : 'already there'}`);

  const spotResult = await seedSpots(spots);
  log(`Spots: ${spots} (${spotResult.created} new), each with a sensor`);

  const adminAccount = await Account.findOne({ accountEmail: DEMO_ADMIN.email });
  const history = await seedHistory({ driver: driver.user, spots: spotResult.spots, now });
  log(`Demo history: ${history}`);
  const violations = await seedViolations({ driver: driver.user, adminId: adminAccount.administratorID, spots: spotResult.spots, now });
  log(`Violations: ${violations}`);

  return { admin, driver: driver.created ? 'created' : 'existing', spots: { total: spots, created: spotResult.created }, history, violations };
}

async function main() {
  const args = process.argv.slice(2);
  const spotsArg = args.find((a) => /^\d+$/.test(a));
  const spots = spotsArg ? Number(spotsArg) : DEFAULT_SPOTS;
  const reset = args.includes('--reset');
  const confirmReset = args.includes('--yes');

  await connectDB(loadConfig().mongodbUri);
  console.log(`Database: ${mongoose.connection.name}`);

  await seedDemo({ spots, reset, confirmReset, log: console.log });

  console.log('\nDemo logins (open login.html):');
  console.log(`  Administrator  ${DEMO_ADMIN.email}   ${DEMO_ADMIN.password}`);
  console.log(`  Driver         ${DEMO_DRIVER.email}   ${DEMO_DRIVER.password}`);
  console.log('\nNext: start the API (npm start), then the sensors (node scripts/sensor-simulator.js).');
  console.log('The map shows "unknown" until the simulator is running.');
  await mongoose.disconnect();
}

module.exports = { seedDemo, DEMO_ADMIN, DEMO_DRIVER, PRICE_PER_HOUR, MIN_SPOTS, MAX_SPOTS, DEFAULT_SPOTS };

if (require.main === module) {
  main().catch(async (err) => {
    console.error('Could not seed the database:', err.message);
    await mongoose.disconnect();
    process.exit(1);
  });
}
