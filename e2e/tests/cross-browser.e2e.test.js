// Cross-browser tests of the frontend - Stefania (Week 9). TC-S45 to TC-S52.
// Week 10: the Help page was added to the pages, and TC-S59 tests it.
// The same checks run in 3 browser engines (RQ34):
//   chromium = Chrome and Microsoft Edge
//   firefox  = Mozilla Firefox
//   webkit   = Safari
// The backend is replaced by support/fake-api.js, so no database is needed.
// Run:  cd e2e
//       npx playwright install chromium firefox webkit   (only the first time)
//       node --test tests/cross-browser.e2e.test.js
// A browser that is not installed is skipped with a message.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const playwright = require('playwright');
const { startFakeSystem } = require('../support/fake-api');

const BROWSERS = ['chromium', 'firefox', 'webkit'];

// all pages of the frontend and who opens them (null = nobody is logged in)
const PAGES = [
  ['login.html', null], ['register.html', null],
  ['dashboard.html', 'driver'], ['reservation.html?spotId=spot01', 'driver'], ['receipt.html', 'driver'],
  ['my-reservations.html', 'driver'], ['profile.html', 'driver'],
  ['admin.html', 'admin'], ['admin-sensors.html', 'admin'], ['admin-violations.html', 'admin'], ['reports.html', 'admin'],
  ['help.html', null], ['help.html', 'driver'], ['help.html', 'admin'],
];

// reports.html loads Chart.js from a CDN. The test gives the browser the local copy
// (or a small stand-in if it is not installed), so the test does not need the internet.
const CHART_JS = path.join(__dirname, '..', 'node_modules', 'chart.js', 'dist', 'chart.umd.min.js');
const CHART_STANDIN = 'window.Chart = function () { return { destroy: function () {} }; };';

let system;

// true when Playwright has this browser on this computer
function isInstalled(name) {
  try {
    return fs.existsSync(playwright[name].executablePath());
  } catch (error) {
    return false;
  }
}

// "tomorrow" as YYYY-MM-DD in local time, so the reservation is never in the past
function tomorrow() {
  const day = new Date();
  day.setDate(day.getDate() + 1);
  return day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0');
}

before(async () => {
  system = await startFakeSystem();
});

after(async () => {
  if (system) await system.stop();
});

for (const name of BROWSERS) {
  const skip = isInstalled(name) ? false : name + ' is not installed (run: npx playwright install ' + name + ')';

  describe('Cross-browser: ' + name, { skip, timeout: 120000 }, () => {
    let browser;
    let page;
    let errors; // JavaScript errors of the pages

    // opens a page as a driver, an admin or nobody
    async function openAs(file, role) {
      await page.goto(system.webUrl + '/login.html');
      await page.evaluate((r) => {
        localStorage.clear();
        sessionStorage.clear();
        if (r) {
          localStorage.setItem('token', 'test-token');
          localStorage.setItem('role', r);
        }
      }, role);
      await page.goto(system.webUrl + '/' + file);
    }

    before(async () => {
      browser = await playwright[name].launch();
      // Cyprus time. Firefox on Windows does not know the name "Europe/Nicosia",
      // so we use "Asia/Nicosia", and if a browser refuses it, the computer's own time zone.
      const options = { viewport: { width: 1280, height: 800 }, locale: 'en-GB' };
      let context;
      try {
        context = await browser.newContext({ ...options, timezoneId: 'Asia/Nicosia' });
      } catch (error) {
        context = await browser.newContext(options);
      }
      await context.route(/cdn\.jsdelivr\.net\/npm\/chart\.js/, (route) => route.fulfill({
        contentType: 'text/javascript',
        body: fs.existsSync(CHART_JS) ? fs.readFileSync(CHART_JS) : CHART_STANDIN,
      }));
      page = await context.newPage();
      errors = [];
      page.on('pageerror', (error) => errors.push(page.url() + ': ' + error.message));
    });

    after(async () => {
      if (browser) await browser.close();
      system.reset();
    });

    it('TC-S45: every page opens without JavaScript errors and shows its title and menu (RQ34)', async () => {
      for (const [file, role] of PAGES) {
        await openAs(file, role);
        await page.waitForLoadState('load');
        assert.equal(await page.isVisible('h1'), true, file + ': the h1 title is not visible');
        if (role) {
          assert.equal(await page.isVisible('.sidebar'), true, file + ': the menu is not visible');
        }
      }
      assert.deepEqual(errors, [], 'JavaScript errors in ' + name);
    });

    it('TC-S46: the layout is the same - menu on the left, no sideways scrolling at 1280 px (RQ34)', async () => {
      for (const [file, role] of PAGES.filter((p) => p[1] !== null)) {
        await openAs(file, role);
        const box = await page.locator('.sidebar').boundingBox();
        const main = await page.locator('main').boundingBox();
        assert.ok(Math.abs(box.width - 230) <= 2, file + ': the menu is ' + box.width + ' px wide instead of 230');
        assert.ok(box.x <= 1 && main.x >= box.width - 1, file + ': the page is not next to the menu');
        const scrollsSideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
        assert.equal(scrollsSideways, false, file + ': the page scrolls sideways');
      }
    });

    it('TC-S47: the parking map works with the mouse and the keyboard, and the filter works (RQ07, RQ26)', async () => {
      await openAs('dashboard.html', 'driver');
      await page.waitForFunction(() => document.querySelectorAll('#map .spot').length === 20);

      await page.click('#map .spot[data-spot-id="spot01"]');
      assert.equal((await page.textContent('#detail-id')).trim(), '01');
      assert.equal(await page.textContent('#detail-status'), 'Empty');

      // keyboard: focus a spot and press Enter
      await page.focus('#map .spot[data-spot-id="spot05"]');
      await page.keyboard.press('Enter');
      assert.equal(await page.textContent('#detail-status'), 'Reserved');

      await page.click('#legend button[data-status="occupied"]');
      const shown = await page.locator('#map .spot:not(.hidden-spot)').count();
      assert.equal(shown, 4, 'the Occupied filter should show 4 spots');
    });

    it('TC-S48: reservation - date and time lists, card check and payment to the receipt (RQ08, RQ09, RQ11)', async () => {
      await openAs('reservation.html?spotId=spot01', 'driver');
      await page.waitForSelector('#startHour option');

      // the date field and the hour/minute lists look different in each browser
      await page.fill('#startDate', tomorrow());
      await page.selectOption('#startHour', '10');
      await page.selectOption('#startMinute', '00');
      await page.fill('#endDate', tomorrow());
      await page.selectOption('#endHour', '12');
      await page.selectOption('#endMinute', '00');
      await page.click('#create-reservation');
      await page.waitForFunction(() => document.getElementById('payment-form').dataset.reservationId === 'r1');

      // a mistyped card number is refused in the browser
      await page.fill('#cardName', 'ELENI TEST');
      await page.fill('#cardNumber', '4242 4242 4242 4241');
      await page.fill('#expiry', '12/30');
      await page.fill('#cvv', '123');
      await page.click('#pay-button');
      assert.notEqual((await page.textContent('#cardNumber-error')).trim(), '');
      assert.equal(await page.getAttribute('#cardNumber', 'aria-invalid'), 'true');

      // a good card goes to the receipt
      await page.fill('#cardNumber', '4242 4242 4242 4242');
      await page.click('#pay-button');
      await page.waitForURL(/receipt\.html/);
      assert.equal(await page.textContent('#receipt-number'), 'RCPT-3F9A1C07D2');
      assert.equal(await page.textContent('#receipt-card'), '**** **** **** 4242');
      assert.equal(await page.textContent('#receipt-status'), 'Paid');
    });

    it('TC-S49: profile - saving shows a green toast that hides by itself (RQ12, RQ26)', async () => {
      await openAs('profile.html', 'driver');
      await page.waitForFunction(() => document.getElementById('carNumber').value !== '');
      await page.fill('#carNumber', 'kxe 999');
      await page.click('#save-profile');
      await page.waitForSelector('#toast-area .toast.success');
      assert.equal(await page.textContent('#toast-area .toast span'), 'Profile saved.');
      assert.equal(await page.inputValue('#carNumber'), 'KXE 999');
      await page.waitForSelector('#toast-area .toast', { state: 'detached', timeout: 5000 });
    });

    it('TC-S50: admin violations - Resolve removes the row and shows a toast (RQ19)', async () => {
      await openAs('admin-violations.html', 'admin');
      await page.waitForSelector('#violations-list tr');
      assert.equal(await page.locator('#violations-list tr').count(), 2);
      await page.click('#violations-list tr:first-child button');
      await page.fill('#violation-note', 'Driver paid at the office.');
      await page.click('#resolve-violation');
      await page.waitForSelector('#toast-area .toast.success');
      assert.equal(await page.locator('#violations-list tr').count(), 1);
      assert.equal(await page.isVisible('#violation-review'), false);
    });

    it('TC-S51: admin dashboard - live map and revenue boxes are filled (RQ18)', async () => {
      await openAs('admin.html', 'admin');
      await page.waitForFunction(() => document.querySelectorAll('#admin-map .spot').length === 20);
      await page.waitForFunction(() => document.getElementById('rev-24h').textContent.includes('8'));
      const tile = page.locator('#admin-map .spot').first();
      assert.equal(await tile.getAttribute('role'), 'img');
    });

    it('TC-S52: registering sends the form only once (RQ01)', async () => {
      await openAs('register.html', null);
      system.data.calls.length = 0;
      await page.fill('#name', 'Andreas Test');
      await page.fill('#email', 'andreas@parking.test');
      await page.fill('#password', 'Driver2026');
      await page.fill('#confirmPassword', 'Driver2026');
      await page.fill('#carNumber', 'MMN 123');
      await page.click('button[type="submit"]');
      await page.waitForTimeout(1500); // a second request would arrive in this time
      const sent = system.data.calls.filter((c) => c.route === 'POST /api/auth/register');
      assert.equal(sent.length, 1, 'the register form was sent ' + sent.length + ' times');
    });

    it('TC-S59: the Help page opens from the login page, the search works and an answer opens (RQ27)', async () => {
      await openAs('login.html', null);
      await page.click('a[href="help.html"]');
      await page.waitForSelector('#help-search');
      assert.equal((await page.textContent('h1')).trim(), 'Help');

      // not logged in: the menu offers Login and Register
      const menu = await page.$$eval('#help-menu a', (links) => links.map((a) => a.textContent));
      assert.deepEqual(menu, ['Login', 'Register', 'Help']);

      // the search box hides the other questions
      await page.fill('#help-search', 'keyboard');
      assert.equal(await page.locator('.help-question:visible').count(), 1);
      assert.equal((await page.textContent('#help-search-result')).trim(), '1 question found.');

      // click the question: the answer opens
      await page.click('.help-question:visible summary');
      assert.equal(await page.isVisible('.help-question[open] p'), true, 'the answer did not open');

      // a driver sees the driver menu and not the administrator questions
      await openAs('help.html', 'driver');
      await page.waitForSelector('#help-menu a.active');
      assert.equal(await page.isVisible('#admin-help'), false);
      assert.equal(await page.isVisible('#driver-help'), true);
    });
  });
}
