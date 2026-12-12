// Demo rehearsal (Member 5, week 9). TC-MK100 to TC-MK103.
// The demo launcher (demo.js) is started exactly as on demo day, and the whole demo story is played
// with two browser windows side by side, the driver's and the administrator's, while the presenter's
// commands move the cars. Every step is timed. The timings are written to test-results/demo-rehearsal.md.
// Run: cd e2e && npm test
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startDemo, welcome, SPOTS } = require('../demo');
const { parseCommand, statusLines } = require('../support/demo-commands');
const { launch, newUser, loginWithForm } = require('../support/browser');

let demo;
let browser;
let driver;
let admin;
const steps = []; // [{ step, ms }] for the rehearsal log

const tile = (n) => `#map .spot:nth-child(${n})`;
const spotClass = (page, n) => page.evaluate((i) => {
  const all = document.querySelectorAll('#map .spot');
  return all[i - 1] ? all[i - 1].className : '';
}, n);

// does one step of the story and records how long the visible result took
async function step(name, action) {
  const started = Date.now();
  await action();
  steps.push({ step: name, ms: Date.now() - started });
}

describe('Demo rehearsal', { timeout: 240000 }, () => {
  before(async () => {
    demo = await startDemo(); // the real default: frontend on http://localhost:5500
    browser = await launch();
  });

  after(async () => {
    if (browser) await browser.close();
    if (demo) await demo.stack.stop();
  });

  it('TC-MK100: the presenter commands are understood, and mistakes get a clear answer (RQ06, RQ28)', () => {
    assert.deepEqual(parseCommand('park 4', 10), { action: 'sensor', value: 'occupied', spot: 4 });
    assert.deepEqual(parseCommand('  LEAVE   10 ', 10), { action: 'sensor', value: 'free', spot: 10 });
    assert.deepEqual(parseCommand('offline 2', 10), { action: 'sensor', value: 'offline', spot: 2 });
    assert.deepEqual(parseCommand('online 2', 10), { action: 'sensor', value: 'online', spot: 2 });
    for (const word of ['status', 'help', 'quit']) assert.deepEqual(parseCommand(word, 10), { action: word });
    assert.deepEqual(parseCommand('exit', 10), { action: 'quit' });
    assert.deepEqual(parseCommand('   ', 10), { action: 'none' });

    const wrong = [
      ['park', 'Write the spot number after "park", for example: park 4'],
      ['park four', 'Write the spot number after "park", for example: park 4'],
      ['park 2 3', 'Write the spot number after "park", for example: park 4'],
      ['park 0', 'There is no spot 0. The spots are 1 to 10.'],
      ['park 11', 'There is no spot 11. The spots are 1 to 10.'],
      ['fly 2', 'Unknown command "fly". Type help to see the commands.'],
      ['constructor 1', 'Unknown command "constructor". Type help to see the commands.'],
      ['status 2', '"status" needs no number.'],
    ];
    for (const [line, message] of wrong) assert.deepEqual(parseCommand(line, 10), { action: 'error', message }, line);

    assert.equal(statusLines([{ location: 'Lot A - Spot 01', status: 'empty' }]), '  Lot A - Spot 01    empty');
  });

  it('TC-MK101: one command starts the demo with 10 spots and demo accounts, and the commands move the cars (RQ06, RQ28, RQ35)', async () => {
    assert.equal(demo.url, 'http://localhost:5500/login.html');
    assert.equal(demo.stack.spots.length, SPOTS);
    const text = welcome(demo);
    for (const part of [demo.url, demo.driver.email, demo.driver.password, demo.admin.email, demo.admin.password, '4242 4242 4242 4242']) {
      assert.ok(text.includes(part), `the welcome text must show ${part}`);
    }
    for (const account of [demo.driver, demo.admin]) {
      const login = await demo.stack.api('POST', '/auth/login', { body: { email: account.email, password: account.password } });
      assert.equal(login.status, 200);
    }

    const { token } = (await demo.stack.api('POST', '/auth/login', { body: demo.admin })).data;
    const stateOf = async (n) => (await demo.stack.api('GET', '/spots', { token })).data.spots
      .find((s) => s.id === demo.stack.spots[n - 1].id).status;
    const waitState = async (n, wanted) => {
      for (let i = 0; i < 40 && (await stateOf(n)) !== wanted; i++) await new Promise((r) => setTimeout(r, 100));
      assert.equal(await stateOf(n), wanted);
    };

    assert.equal(await demo.run('offline 10'), 'Lot A - Spot 10: sensor sent "offline"');
    await waitState(10, 'unknown');
    await demo.run('online 10');
    await demo.run('leave 10');
    await waitState(10, 'empty');
    assert.equal(await demo.run('park 99'), 'There is no spot 99. The spots are 1 to 10.');
    const status = await demo.run('status');
    assert.equal(status.split('\n').length, 10);
    assert.match(status, /Lot A - Spot 10\s+empty/);
  });

  it('TC-MK102: the whole demo story works in order on the driver and admin screens (RQ03, RQ05, RQ08, RQ09, RQ11, RQ14, RQ16, RQ18, RQ19, RQ20, RQ22, RQ28)', async () => {
    driver = await newUser(browser, demo.stack);
    admin = await newUser(browser, demo.stack);

    await step('1. The administrator logs in: dashboard with 10 free spots', async () => {
      await loginWithForm(admin, demo.admin.email, demo.admin.password);
      await admin.page.waitForURL(/admin\.html$/);
      await admin.page.waitForFunction((n) => document.getElementById('occ-total').textContent.trim() === String(n), SPOTS);
    });

    await step('2. The driver logs in: the map shows 10 free spots', async () => {
      await loginWithForm(driver, demo.driver.email, demo.driver.password);
      await driver.page.waitForURL(/dashboard\.html$/);
      await driver.page.waitForFunction((n) => document.querySelectorAll('#map .spot.empty').length === n, SPOTS);
    });

    await step('3. The driver reserves Spot 02 and pays €4.00: receipt', async () => {
      const { page } = driver;
      await page.click(tile(2));
      await page.click('#detail-reserve');
      await page.waitForFunction(() => document.querySelector('.ticket-spot').textContent === '02');
      await page.click('#create-reservation');
      await page.waitForFunction(() => document.getElementById('create-reservation').textContent === 'Reservation created');
      for (const [field, value] of [['cardName', 'DEMO DRIVER'], ['cardNumber', '4242 4242 4242 4242'], ['expiry', '12/30'], ['cvv', '123']]) {
        await page.fill(`#${field}`, value);
      }
      await page.click('#pay-button');
      await page.waitForURL(/receipt\.html$/);
      assert.equal((await page.textContent('#receipt-amount')).trim(), '€4.00');
      // back to the map, so step 4 times only the sensor update (RQ22), not the page loading
      await driver.open('dashboard.html');
      await page.waitForSelector('#map .spot');
    });

    await step('4. Presenter: "park 2" - the driver arrives, both maps show Spot 02 occupied', async () => {
      await demo.run('park 2');
      await driver.page.waitForFunction(() => /\boccupied\b/.test(document.querySelectorAll('#map .spot')[1].className), null, { timeout: 5000 });
      await admin.page.waitForFunction(() => /\boccupied\b/.test(document.querySelectorAll('#admin-map .spot')[1].className), null, { timeout: 5000 });
    });

    await step('5. Presenter: "park 7" - a car without a booking, a violation appears', async () => {
      await demo.run('park 7');
      await admin.page.waitForFunction(() => /\boccupied\b/.test(document.querySelectorAll('#admin-map .spot')[6].className), null, { timeout: 5000 });
      await admin.open('admin-violations.html');
      await admin.page.waitForSelector('#violations-table tbody tr');
      const rows = await admin.page.$$eval('#violations-table tbody tr', (trs) => trs.map((tr) => tr.cells[0].textContent.trim()));
      assert.deepEqual(rows, ['Lot A - Spot 07'], 'only Spot 07: Spot 02 has a paid booking');
    });

    await step('6. The administrator resolves the violation with a note', async () => {
      await admin.page.getByRole('button', { name: 'Review' }).click();
      await admin.page.fill('#violation-note', 'Demo: the driver paid at the kiosk');
      await admin.page.click('#resolve-violation');
      await admin.page.waitForSelector('#toast-area :text("Violation resolved.")');
    });

    await step('7. Presenter: "offline 9" - the sensor stops, Spot 09 shows Unknown', async () => {
      await demo.run('offline 9');
      await driver.page.waitForFunction(() => /\bunknown\b/.test(document.querySelectorAll('#map .spot')[8].className), null, { timeout: 5000 });
    });

    await step('8. The dashboard and the reports show €4.00 and 1 violation', async () => {
      await admin.open('admin.html');
      await admin.page.waitForFunction(() => /4[.,]00/.test(document.getElementById('rev-24h').textContent));
      await admin.open('reports.html');
      await admin.page.waitForSelector('#report-rows tr', { state: 'attached' });
      const last = await admin.page.$$eval('#report-rows tr', (trs) => [...trs[trs.length - 1].cells].map((c) => c.textContent.trim()));
      assert.match(last[2], /4[.,]00/);
      assert.equal(last[3], '1');
    });

    await step('9. Both log out', async () => {
      for (const user of [driver, admin]) {
        await user.page.getByRole('link', { name: /log ?out/i }).or(user.page.getByRole('button', { name: /log ?out/i })).first().click();
        await user.page.waitForURL(/login\.html$/);
      }
    });

    assert.equal(steps.length, 9);
    assert.equal(await spotClass(driver.page, 2), '', 'after log out the map is gone');
  });

  it('TC-MK103: the rehearsal had no JavaScript errors and every live step was fast enough for the audience (RQ22, RQ34)', (t) => {
    const expected = (e) => /Failed to load resource: the server responded with a status of 4\d\d/.test(e);
    assert.deepEqual([...driver.errors, ...admin.errors].filter((e) => !expected(e)), []);

    // the rehearsal log: one line per step, for the team before the demo
    const total = steps.reduce((sum, s) => sum + s.ms, 0);
    const log = ['# Demo rehearsal (automated)', '', `Run: ${new Date().toISOString()}`, '',
      '| Step | Time |', '|---|---|', ...steps.map((s) => `| ${s.step} | ${(s.ms / 1000).toFixed(1)} s |`),
      `| **Total** | **${(total / 1000).toFixed(1)} s** |`, ''].join('\n');
    const folder = path.join(__dirname, '..', 'test-results');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'demo-rehearsal.md'), log);
    for (const s of steps) t.diagnostic(`${s.step}: ${(s.ms / 1000).toFixed(1)} s`);

    // the live steps (sensor -> screen) must stay under 5 s, the limit of RQ22
    for (const s of steps.filter((x) => /Presenter/.test(x.step) && !/violation/.test(x.step))) {
      assert.ok(s.ms <= 5000, `${s.step} took ${s.ms} ms`);
    }
  });
});
