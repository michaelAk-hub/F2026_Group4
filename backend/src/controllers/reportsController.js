// Reports for administrators (Member 5, Week 7) - RQ20
// GET /api/reports?range=daily|weekly|monthly[&periods=N][&end=YYYY-MM-DD]   (administrators only)
//
// One answer has a list of periods (days, weeks or months, oldest first) and the totals of
// all of them. Every period has the same three parts:
//   usage      = paid reservations that START in the period, their booked hours, the cancelled ones
//   revenue    = paid payments (Complete) at the moment they were paid (updatedAt), as in the
//                admin dashboard of Week 6; refunds (cancelled paid reservations) are kept apart
//   violations = violations detected in the period (violationDate), by status
// Days, weeks (Monday to Sunday) and months are counted in Cyprus time.
const Payment = require('../models/payment');
const Reservation = require('../models/reservation');
const Violation = require('../models/violation');
const ParkingSpot = require('../models/parkingSpot');

const HOUR = 60 * 60 * 1000;

// How many periods are shown when ?periods is not given, and the most that can be asked for
const RANGES = {
  daily: { periods: 7, max: 31 },
  weekly: { periods: 8, max: 26 },
  monthly: { periods: 6, max: 12 },
};

// ---------- 1. Cyprus time ----------
// Hosting servers often run on UTC time, so the days are always counted in Cyprus time,
// whatever the clock of the server is. Cyprus is UTC+2 in winter and UTC+3 in summer.
const TIME_ZONE = 'Europe/Nicosia';
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE, hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});

// What a clock in Cyprus shows at the moment "date": { year, month (1-12), day, hour, minute, second }
function cyprusClock(date) {
  const parts = {};
  for (const { type, value } of clock.formatToParts(date)) parts[type] = Number(value);
  return parts;
}

// How far Cyprus is ahead of UTC at the moment "ms" (2 or 3 hours, in milliseconds)
function cyprusOffset(ms) {
  const c = cyprusClock(new Date(ms));
  return Date.UTC(c.year, c.month - 1, c.day, c.hour, c.minute, c.second) - Math.floor(ms / 1000) * 1000;
}

// The real moment when a clock in Cyprus shows this date and time.
// The offset is checked twice, because it can change between the two moments (summer / winter time).
function cyprusTime(year, month, day, hour = 0, minute = 0, second = 0) {
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const guess = asUtc - cyprusOffset(asUtc);
  return new Date(asUtc - cyprusOffset(guess));
}

// ---------- 2. The periods ----------
// A calendar day is kept as a Date at 00:00 UTC (only its year, month and day are used), so adding
// days and months is plain calendar counting. It becomes a real moment with toMoment() at the end.

// The calendar day in Cyprus at the moment "date"
function cyprusDay(date) {
  const c = cyprusClock(date);
  return new Date(Date.UTC(c.year, c.month - 1, c.day));
}

const toMoment = (day) => cyprusTime(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()); // 00:00 in Cyprus

// The first day of the period of "range" that contains the calendar day "day"
function periodStart(range, day) {
  const d = new Date(day);
  if (range === 'weekly') {
    const daysSinceMonday = (d.getUTCDay() + 6) % 7; // Sunday 0, Monday 1 ... Saturday 6
    d.setUTCDate(d.getUTCDate() - daysSinceMonday);
  }
  if (range === 'monthly') d.setUTCDate(1);
  return d;
}

// The first day of the next (step 1) or previous (step -1) period
function moveStart(range, start, step) {
  const d = new Date(start);
  if (range === 'daily') d.setUTCDate(d.getUTCDate() + step);
  if (range === 'weekly') d.setUTCDate(d.getUTCDate() + 7 * step);
  if (range === 'monthly') d.setUTCMonth(d.getUTCMonth() + step);
  return d;
}

const two = (n) => String(n).padStart(2, '0');
// The name of a period: "2026-11-29" for a day, the Monday "2026-11-23" for a week, "2026-11" for a month
function label(range, day) {
  const month = `${day.getUTCFullYear()}-${two(day.getUTCMonth() + 1)}`;
  return range === 'monthly' ? month : `${month}-${two(day.getUTCDate())}`;
}

// "count" periods, oldest first; the last one contains the calendar day "endDay".
// start and end are real moments: from 00:00 Cyprus time of the first day, up to (not with) end.
function buildPeriods(range, count, endDay) {
  let day = periodStart(range, endDay);
  for (let i = 1; i < count; i++) day = moveStart(range, day, -1);

  const periods = [];
  for (let i = 0; i < count; i++) {
    const next = moveStart(range, day, 1);
    periods.push({ label: label(range, day), start: toMoment(day), end: toMoment(next) });
    day = next;
  }
  return periods;
}

// ---------- 3. Reading the query ----------

// Gives { range, count, end } or { error } with the message for a 400 answer
function readQuery(query) {
  const { range, periods, end } = query;
  // typeof: ?range=daily&range=weekly gives a list, not one word
  if (typeof range !== 'string' || !Object.prototype.hasOwnProperty.call(RANGES, range)) {
    return { error: 'Range must be daily, weekly or monthly.' };
  }

  let count = RANGES[range].periods;
  if (periods !== undefined) {
    count = Number(periods);
    if (!/^\d+$/.test(String(periods)) || count < 1 || count > RANGES[range].max) {
      return { error: `Periods must be a whole number from 1 to ${RANGES[range].max} for a ${range} report.` };
    }
  }

  let endDay = cyprusDay(new Date()); // today in Cyprus
  if (end !== undefined) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(end));
    endDay = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
    // 2026-02-30 would quietly become 2 March, so the day must still be the one asked for
    if (!endDay || endDay.getUTCMonth() !== Number(match[2]) - 1 || endDay.getUTCDate() !== Number(match[3])) {
      return { error: 'End must be a real date written as YYYY-MM-DD.' };
    }
  }
  return { range, count, end: endDay };
}

// ---------- 4. Counting in the database ----------

// MongoDB $bucket puts every document in the period whose [start, end) contains "field".
// The $match before it keeps only documents inside the report, so no document is left over.
function inPeriods(field, boundaries, output) {
  return [
    { $match: { [field]: { $gte: boundaries[0], $lt: boundaries[boundaries.length - 1] } } },
    { $bucket: { groupBy: `$${field}`, boundaries, output } },
  ];
}

// The result of $bucket as a Map: start time of a period -> its numbers
const byStart = (rows) => new Map(rows.map((row) => [row._id.getTime(), row]));

function money(boundaries, status, field, amountField) {
  return Payment.aggregate([
    { $match: { paymentStatus: status } },
    ...inPeriods(field, boundaries, { amount: { $sum: `$${amountField}` }, payments: { $sum: 1 } }),
  ]);
}

function usage(boundaries) {
  const isPaid = { $eq: ['$reservationStatus', 'Paid'] };
  return Reservation.aggregate([
    // Unpaid reservations are not confirmed yet (pre-payment rule, RQ09), so they are not usage
    { $match: { reservationStatus: { $in: ['Paid', 'Cancelled'] } } },
    ...inPeriods('reservationStartTime', boundaries, {
      reservations: { $sum: { $cond: [isPaid, 1, 0] } },
      // booked time in milliseconds; changed to hours below
      bookedMs: { $sum: { $cond: [isPaid, { $subtract: ['$reservationEndTime', '$reservationStartTime'] }, 0] } },
      cancelled: { $sum: { $cond: [isPaid, 0, 1] } },
    }),
  ]);
}

function violations(boundaries) {
  const countIf = (status) => ({ $sum: { $cond: [{ $eq: ['$violationStatus', status] }, 1, 0] } });
  return Violation.aggregate(inPeriods('violationDate', boundaries, {
    total: { $sum: 1 },
    unresolved: countIf('Unresolved'),
    resolved: countIf('Resolved'),
    dismissed: countIf('Dismissed'),
  }));
}

// Violations of the whole report by type, e.g. "Unreserved parking" (Member 4), most first
async function violationTypes(from, to) {
  const rows = await Violation.aggregate([
    { $match: { violationDate: { $gte: from, $lt: to } } },
    { $group: { _id: { $ifNull: ['$violationType', 'Other'] }, count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
  ]);
  return rows.map((row) => ({ type: row._id, count: row.count }));
}

// The 3 spots with the most paid reservations in the whole report
async function topSpots(from, to) {
  const rows = await Reservation.aggregate([
    { $match: { reservationStatus: 'Paid', reservationStartTime: { $gte: from, $lt: to } } },
    { $group: { _id: '$parkingSpotID', reservations: { $sum: 1 } } },
    { $sort: { reservations: -1, _id: 1 } },
    { $limit: 3 },
  ]);
  const spots = await ParkingSpot.find({ _id: { $in: rows.map((r) => r._id) } }).select('spotLocation').lean();
  const locationOf = new Map(spots.map((s) => [String(s._id), s.spotLocation]));
  return rows.map((row) => ({ spot: locationOf.get(String(row._id)) || 'Removed spot', reservations: row.reservations }));
}

// 2 decimals for euros and hours (avoids 0.1 + 0.2 = 0.30000000000000004)
const round = (value) => Math.round(value * 100) / 100;

function emptyPeriod() {
  return {
    usage: { reservations: 0, hours: 0, cancelled: 0 },
    revenue: { amount: 0, payments: 0 },
    refunds: { amount: 0, payments: 0 },
    violations: { total: 0, unresolved: 0, resolved: 0, dismissed: 0 },
  };
}

// ---------- 5. The endpoint ----------

// GET /api/reports?range=daily|weekly|monthly[&periods=N][&end=YYYY-MM-DD]
async function adminReports(req, res) {
  const query = readQuery(req.query);
  if (query.error) return res.status(400).json({ message: query.error });

  const periods = buildPeriods(query.range, query.count, query.end);
  const boundaries = [...periods.map((p) => p.start), periods[periods.length - 1].end];
  const from = boundaries[0];
  const to = boundaries[boundaries.length - 1];

  const [paid, refunded, used, detected, types, spots] = await Promise.all([
    money(boundaries, 'Complete', 'updatedAt', 'paymentAmount'),
    money(boundaries, 'Refunded', 'refundedAt', 'refundAmount'),
    usage(boundaries),
    violations(boundaries),
    violationTypes(from, to),
    topSpots(from, to),
  ]);
  const paidBy = byStart(paid);
  const refundedBy = byStart(refunded);
  const usedBy = byStart(used);
  const detectedBy = byStart(detected);

  const totals = emptyPeriod();
  const rows = periods.map((period) => {
    const key = period.start.getTime();
    const row = { label: period.label, start: period.start.toISOString(), end: period.end.toISOString(), ...emptyPeriod() };
    const p = paidBy.get(key);
    const r = refundedBy.get(key);
    const u = usedBy.get(key);
    const v = detectedBy.get(key);
    if (p) row.revenue = { amount: round(p.amount), payments: p.payments };
    if (r) row.refunds = { amount: round(r.amount), payments: r.payments };
    if (u) row.usage = { reservations: u.reservations, hours: round(u.bookedMs / HOUR), cancelled: u.cancelled };
    if (v) row.violations = { total: v.total, unresolved: v.unresolved, resolved: v.resolved, dismissed: v.dismissed };

    // add this period to the totals
    for (const part of ['usage', 'revenue', 'refunds', 'violations']) {
      for (const name of Object.keys(totals[part])) totals[part][name] = round(totals[part][name] + row[part][name]);
    }
    return row;
  });

  totals.usage.topSpots = spots;
  totals.violations.byType = types;

  res.json({
    range: query.range,
    timeZone: TIME_ZONE,
    currency: 'EUR',
    from: from.toISOString(),
    to: to.toISOString(),
    periods: rows,
    totals,
    generatedAt: new Date().toISOString(),
  });
}

module.exports = { adminReports, buildPeriods, readQuery, cyprusTime, cyprusDay, TIME_ZONE };
