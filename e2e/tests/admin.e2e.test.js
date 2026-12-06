// End-to-end tests: the ADMINISTRATOR journey (Member 5, week 8). TC-MK91 to TC-MK97.
// The whole system runs (see support/stack.js) and a real browser clicks through the admin pages:
// log in -> dashboard -> a car parks without paying (MQTT) -> violation -> resolve it ->
// add / edit / delete a sensor -> reports -> role checks -> log out.
// Before the tests a driver books and pays Spot 01 through the API, so there is revenue to see.
// Run: cd e2e && npm test
const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { startStack, waitFor } = require('../support/stack');
const { launch, newUser, loginWithForm, screenshotOnFailure } = require('../support/browser');

const DRIVER = { name: 'Nikos Driver', email: 'nikos.e2e@parking.test', password: 'Driver2026', carNumber: 'NKS 321' };

let stack;
let browser;
let admin; // the administrator's browser window
let driver; // a driver's browser window, to see admin changes from the driver side
let bookedAt; // when the Spot 01 booking starts

const adminTile = (user, n) => user.page.locator('#admin-map .spot').nth(n - 1);
const rowsOf = (page, table) => page.$$eval(`${table} tbody tr`, (trs) => trs.map((tr) => [...tr.cells].map((c) => c.textContent.trim())));

// the calendar day in Cyprus, like the reports API counts days
const cyprusDay = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Nicosia' }).format(date);

// A driver books Spot 01 now -> now + 2 hours and pays 4 euro, with the real API
async function bookAndPaySpot1() {
  await stack.api('POST', '/auth/register', { body: DRIVER });
  const { token } = (await stack.api('POST', '/auth/login', { body: { email: DRIVER.email, password: DRIVER.password } })).data;
  bookedAt = new Date();
  const created = await stack.api('POST', '/reservations', {
    token,
    body: { spotId: stack.spots[0].id, startTime: bookedAt.toISOString(), endTime: new Date(bookedAt.getTime() + 2 * 3600000).toISOString() },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const reservationId = created.data.reservation.id;
  const paid = await stack.api('POST', '/payments', {
    token,
    body: { reservationId, cardName: 'NIKOS DRIVER', cardNumber: '4242424242424242', expiry: '12/30', cvv: '123' },
  });
  assert.equal(paid.status, 200, JSON.stringify(paid.data));
  const confirmed = await stack.api('POST', `/reservations/${reservationId}/confirm`, { token, body: {} });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
}

describe('E2E administrator journey', { timeout: 180000 }, () => {
  before(async () => {
    stack = await startStack();
    await bookAndPaySpot1();
    browser = await launch();
    admin = await newUser(browser, stack);
  });

  after(async () => {
    if (browser) await browser.close();
    if (stack) await stack.stop();
  });

  afterEach(async (t) => {
    if (t.passed === false) await screenshotOnFailure(admin, t.name.slice(0, 7));
  });

  it('TC-MK91: the administrator logs in and the dashboard shows the spots and the paid booking (RQ16, RQ18)', async () => {
    const { page } = admin;
    await loginWithForm(admin, stack.ADMIN.email, stack.ADMIN.password);
    await page.waitForURL(/admin\.html$/);
    assert.equal(await page.evaluate(() => localStorage.getItem('role')), 'admin');

    await page.waitForFunction(() => document.getElementById('occ-total').textContent.trim() === '5');
    await page.waitForSelector('#admin-map .spot');
    assert.equal(await page.locator('#admin-map .spot').count(), 5);
    assert.match(await page.textContent('#rev-24h'), /4[.,]00/);
    assert.match(await page.textContent('#rev-24h-count'), /\b1\b/);

    const latest = await rowsOf(page, '#latest-payments');
    assert.equal(latest.length, 1);
    assert.ok(latest[0].some((cell) => /4[.,]00/.test(cell)), `latest payments: ${JSON.stringify(latest)}`);
  });

  it('TC-MK92: a car parks in Spot 04 without a booking, the live admin map shows it within 5 seconds (RQ06, RQ18, RQ22)', async () => {
    const sent = Date.now();
    await stack.sensor(stack.spots[3].id, 'occupied');
    await adminTile(admin, 4).and(admin.page.locator('.occupied')).waitFor({ timeout: 5000 });
    assert.ok(Date.now() - sent <= 5000);

    // the booked driver arrives at Spot 01 too: this car IS allowed to be there
    await stack.sensor(stack.spots[0].id, 'occupied');
    await adminTile(admin, 1).and(admin.page.locator('.occupied')).waitFor({ timeout: 5000 });
  });

  it('TC-MK93: only the unpaid car gets a violation, and the administrator resolves it with a note (RQ14, RQ19)', async () => {
    const { page } = admin;
    await admin.open('admin-violations.html');
    await page.waitForSelector('#violations-list tr, #violations-table tbody tr');
    const rows = await rowsOf(page, '#violations-table');
    assert.equal(rows.length, 1, `open violations: ${JSON.stringify(rows)}`);
    assert.equal(rows[0][0], 'Lot A - Spot 04');
    assert.equal(rows[0][1], 'Unreserved parking');

    await page.getByRole('button', { name: 'Review' }).click();
    await page.waitForSelector('#violation-review:not([hidden])');
    await page.fill('#violation-note', 'Driver paid at the kiosk, E2E test');
    await page.click('#resolve-violation');
    await page.waitForSelector('#toast-area :text("Violation resolved.")');
    await page.waitForFunction(() => document.querySelectorAll('#violations-table tbody tr').length === 0);

    // the database agrees: Resolved, with the note and the administrator who closed it
    const { token } = (await stack.api('POST', '/auth/login', { body: stack.ADMIN })).data;
    const all = await stack.api('GET', '/violations?status=all', { token });
    const list = all.data.violations;
    assert.equal(list.length, 1);
    assert.equal(list[0].status, 'Resolved');
    assert.match(JSON.stringify(list[0]), /Driver paid at the kiosk/);
  });

  it('TC-MK94: the administrator adds, edits and deletes a sensor, and drivers see the new spot (RQ17, RQ32)', async () => {
    const { page } = admin;
    await admin.open('admin-sensors.html');
    await page.waitForFunction(() => document.querySelectorAll('#sensor-table tbody tr').length === 5);

    // add a sensor for a NEW spot
    await page.click('#add-sensor');
    await page.fill('#sensor-new-spot', 'Lot A - Spot 06');
    await page.fill('#sensor-latitude', '35.1700');
    await page.fill('#sensor-longitude', '33.3600');
    await page.click('#sensor-form button[type="submit"]');
    await page.waitForFunction(() => document.querySelectorAll('#sensor-table tbody tr').length === 6);
    let row = (await rowsOf(page, '#sensor-table')).find((r) => r[0] === 'Lot A - Spot 06');
    assert.ok(row, 'the new sensor must be in the table');
    assert.match(row[1], /35\.17.*33\.36/);

    // a driver (an account that existed before) sees the new spot on the map, nothing else changed
    driver = await newUser(browser, stack);
    await loginWithForm(driver, DRIVER.email, DRIVER.password);
    await driver.page.waitForURL(/dashboard\.html$/);
    await driver.page.waitForFunction(() => document.querySelectorAll('#map .spot').length === 6);

    // the new sensor connects over MQTT -> the new spot becomes free on the driver's map
    const spot6 = (await stack.api('GET', '/sensors', { token: (await stack.api('POST', '/auth/login', { body: stack.ADMIN })).data.token }))
      .data.sensors.find((s) => s.spotLocation === 'Lot A - Spot 06');
    await stack.sensor(spot6.spotId, 'online');
    await stack.sensor(spot6.spotId, 'free');
    await driver.page.waitForSelector(`#map .spot.empty[data-spot-id="${spot6.spotId}"]`, { timeout: 5000 });

    // edit its coordinates
    await page.locator('#sensor-table tbody tr', { hasText: 'Lot A - Spot 06' }).getByRole('button', { name: 'Edit' }).click();
    await page.fill('#sensor-latitude', '35.1800');
    await page.click('#sensor-form button[type="submit"]');
    await page.waitForFunction(() => [...document.querySelectorAll('#sensor-table tbody tr')].some((tr) => /35\.18/.test(tr.textContent)));

    // delete it (the page asks "Delete the sensor at ...?", the administrator says OK)
    page.once('dialog', (dialog) => dialog.accept());
    await page.locator('#sensor-table tbody tr', { hasText: 'Lot A - Spot 06' }).getByRole('button', { name: 'Delete' }).click();
    await page.waitForFunction(() => document.querySelectorAll('#sensor-table tbody tr').length === 5);
    row = (await rowsOf(page, '#sensor-table')).find((r) => r[0] === 'Lot A - Spot 06');
    assert.equal(row, undefined);
  });

  it('TC-MK95: the reports page shows the same revenue, usage and violations as what happened (RQ20)', async () => {
    const { page } = admin;
    await admin.open('reports.html');
    await page.waitForSelector('#report-rows tr', { state: 'attached' });
    await page.click('#report-values summary'); // the values table is folded, the administrator opens it

    const today = cyprusDay(new Date());
    // usage is counted on the day the booking STARTS; it started today unless the test ran across midnight
    const usageToday = cyprusDay(bookedAt) === today ? '1' : '0';

    for (const range of ['daily', 'weekly', 'monthly']) {
      await page.selectOption('#report-range', range);
      await page.waitForFunction((n) => document.querySelectorAll('#report-rows tr').length === n, { daily: 7, weekly: 8, monthly: 6 }[range]);
      const rows = await page.$$eval('#report-rows tr', (trs) => trs.map((tr) => [...tr.cells].map((c) => c.textContent.trim())));
      const last = rows[rows.length - 1];
      assert.match(last[2], /4[.,]00/, `${range}: revenue of the last period ${JSON.stringify(last)}`);
      assert.equal(last[3], '1', `${range}: violations of the last period`);
      if (range === 'daily') assert.equal(last[1], usageToday);
      // every other period is empty: the database only has today's data
      for (const earlier of rows.slice(0, -1)) assert.deepEqual(earlier.slice(1), ['0', earlier[2], '0']);
    }

    // the three charts are drawn (Chart.js made a chart on each canvas)
    const charts = await page.evaluate(() => ['usage-chart', 'revenue-chart', 'violations-chart']
      .map((id) => Boolean(window.Chart && window.Chart.getChart(document.getElementById(id)))));
    assert.deepEqual(charts, [true, true, true]);
  });

  it('TC-MK96: the administrator is sent away from driver pages, and log out ends the session (RQ04, RQ24)', async () => {
    const { page } = admin;
    for (const driverPage of ['dashboard.html', 'reservation.html', 'my-reservations.html', 'profile.html']) {
      await admin.open(driverPage);
      await page.waitForURL(/admin\.html$/);
    }
    const token = await page.evaluate(() => localStorage.getItem('token'));
    assert.equal((await stack.api('GET', '/reservations/mine', { token })).status, 403);

    await page.getByRole('link', { name: /log ?out/i }).or(page.getByRole('button', { name: /log ?out/i })).first().click();
    await page.waitForURL(/login\.html$/);
    await admin.open('reports.html');
    await page.waitForURL(/login\.html$/);
    assert.equal(await page.evaluate(() => localStorage.getItem('token')), null);
  });

  it('TC-MK97: the admin pages ran without JavaScript errors and the violation came from the real MQTT path (RQ14, RQ34)', async () => {
    const expected = (e) => /Failed to load resource: the server responded with a status of 4\d\d/.test(e);
    const errors = [...admin.errors, ...(driver ? driver.errors : [])].filter((e) => !expected(e));
    assert.deepEqual(errors, []);
    await waitFor(() => /Violation recorded for spot .*Unreserved parking/.test(stack.serverOutput()), 'the violation line in the server log', 1000);
  });
});
