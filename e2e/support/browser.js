// Browser helpers for the end-to-end tests (Member 5, week 8).
// Every test uses a real Chromium browser (Playwright) that opens the real frontend pages.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

// reports.html loads Chart.js from the jsDelivr CDN. The CDN is not always reachable from a
// test machine, so the browser gets the same version (4.5.1) from e2e/node_modules instead.
const CHART_JS = path.join(__dirname, '..', 'node_modules', 'chart.js', 'dist', 'chart.umd.min.js');

// Screenshots of failed tests go here (the folder is in e2e/.gitignore)
const SHOTS = path.join(__dirname, '..', 'test-results');

async function launch() {
  return chromium.launch(); // headless
}

// A new browser window with its own localStorage, like a different person on another computer.
// The clock is Cyprus time, like the real users. Every JavaScript error on any page is recorded,
// so a test can check that the pages run without errors (RQ34).
async function newUser(browser, stack) {
  const context = await browser.newContext({ timezoneId: 'Europe/Nicosia', locale: 'en-GB' });
  await context.route(/cdn\.jsdelivr\.net\/npm\/chart\.js/, (route) =>
    route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(CHART_JS) }));

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`${page.url()}: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`${page.url()}: ${msg.text()}`);
  });

  return {
    page,
    errors,
    context,
    open: (file) => page.goto(`${stack.webUrl}/${file}`),
    // The page the browser shows now, for example "dashboard.html"
    currentPage: () => new URL(page.url()).pathname.replace(/^\//, ''),
    close: () => context.close(),
  };
}

// Logs in with the real login form and waits for the page the role is sent to
async function loginWithForm(user, email, password) {
  await user.open('login.html');
  await user.page.fill('#email', email);
  await user.page.fill('#password', password);
  await user.page.click('button[type="submit"]');
}

async function screenshotOnFailure(user, name) {
  if (!user) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await user.page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }).catch(() => {});
}

module.exports = { launch, newUser, loginWithForm, screenshotOnFailure };
