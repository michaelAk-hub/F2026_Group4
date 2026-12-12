# Requirements Traceability Matrix

Smart Parking Management System, CSE410 Group 4. Week 9 (final) version, written by Michalis Koutoumbas (Member 5).

Each requirement (RQ01 to RQ36) is linked to its use case, the code that implements it, the other tests
of the team (unit, API, cross-browser, performance and packaging tests), and Member 5's end-to-end browser tests
(week 8: TC-MK81 to TC-MK97; week 9 demo rehearsal: TC-MK100 to TC-MK103, all in `e2e/tests/`).
The "Status" column says how well the requirement is proven by tests today:

- **Covered**: implemented, and at least one test checks it through the real system (E2E, API, or a measured
  performance test whose results are written in `docs/performance.md`).
- **Partly**: implemented, but part of the requirement has no test or no user interface yet (see the notes below).
- **By design**: a design rule (architecture, deployment) that is checked by code review, not by a single test.
- **Not tested**: no automated test yet.

This file is checked by `e2e/tests/traceability.test.js`: every requirement must appear exactly once, every file
named here must exist, and the E2E test IDs here must match the `(RQxx)` tags in the E2E test names.
So if someone renames a file or a test, the check fails until this matrix is updated.

| RQ | Requirement (short) | Use case | Implemented in | Other tests (unit, API, cross-browser, performance, packaging) | E2E tests (Member 5, weeks 8-9) | Status |
|---|---|---|---|---|---|---|
| RQ01 | Register with name, email, password and car number | UC01 Register Account | `backend/src/controllers/authController.js`, `frontend/js/register.js` | `backend/tests/auth.test.js`, `backend/tests/integration.flow.test.js`, `tests/frontend/validators.test.js`, `tests/frontend/api.test.cjs`, `backend/tests/api.test.js`, `e2e/tests/cross-browser.e2e.test.js` | TC-MK81 | Covered |
| RQ02 | Car number required before reserving | UC01 Register Account | `backend/src/models/User.js`, `frontend/js/validators.js` | `backend/tests/user.model.test.js`, `backend/tests/auth.test.js`, `tests/frontend/validators.test.js` | TC-MK81 | Covered |
| RQ03 | Log in with email and password | UC02 Log In | `backend/src/controllers/authController.js`, `frontend/js/login.js` | `backend/tests/auth.test.js`, `backend/tests/integration.flow.test.js`, `tests/frontend/validators.test.js`, `backend/tests/api.test.js` | TC-MK82, TC-MK102 | Covered |
| RQ04 | Log out and end the session | UC02 Log In | `frontend/js/auth.js` | `frontend/tests/auth.test.js` | TC-MK89, TC-MK96 | Covered |
| RQ05 | Real-time map of the spots with their status | UC03 View Available Parking Spots | `backend/src/controllers/spotsController.js`, `frontend/js/map.js` | `backend/tests/spots.test.js`, `backend/tests/reservations.test.js`, `tests/frontend/map.test.cjs`, `backend/tests/api.test.js` | TC-MK83, TC-MK102 | Covered |
| RQ06 | Availability updated from the sensors | UC03, UC09 Monitor Parking Spaces | `backend/src/services/mqttClient.js`, `backend/src/services/sensorService.js`, `backend/src/services/spotStream.js` | `backend/tests/sensorService.test.js`, `backend/tests/spotStream.test.js`, `backend/tests/integration.flow.test.js` | TC-MK84, TC-MK92, TC-MK100, TC-MK101 | Covered |
| RQ07 | Details of a selected spot | UC03 View Available Parking Spots | `frontend/js/spots.js` | `frontend/tests/spots.test.js`, `e2e/tests/cross-browser.e2e.test.js` | TC-MK83 | Covered |
| RQ08 | Select a free spot and request a reservation | UC04 Reserve Parking Spot | `backend/src/controllers/reservationController.js`, `frontend/js/reserve.js` | `backend/tests/reservations.test.js`, `backend/tests/integration.flow.test.js`, `backend/tests/api.test.js`, `e2e/tests/cross-browser.e2e.test.js` | TC-MK85, TC-MK86, TC-MK102 | Covered |
| RQ09 | Payment required before the reservation is confirmed | UC05 Make Payment | `backend/src/controllers/paymentController.js`, `backend/src/services/paymentService.js`, `frontend/js/payment.js` | `backend/tests/payments.test.js`, `backend/tests/paymentService.test.js`, `frontend/tests/payment.test.js`, `frontend/tests/integration.payment.test.js`, `backend/tests/api.test.js`, `e2e/tests/cross-browser.e2e.test.js` | TC-MK85, TC-MK102 | Covered |
| RQ10 | Reservation record and confirmation after payment | UC04 Reserve Parking Spot | `backend/src/controllers/reservationController.js` | `backend/tests/payments.test.js`, `backend/tests/integration.flow.test.js`, `frontend/tests/integration.payment.test.js`, `backend/tests/api.test.js` | TC-MK85 | Covered |
| RQ11 | Payment record linked to the reservation, and a receipt | UC05 Make Payment | `backend/src/controllers/paymentController.js`, `frontend/js/receipt.js` | `backend/tests/payments.test.js`, `backend/tests/history.test.js`, `frontend/tests/receipt.test.js`, `backend/tests/api.test.js`, `e2e/tests/cross-browser.e2e.test.js` | TC-MK85, TC-MK102 | Covered |
| RQ12 | Update profile and stored payment details | UC08 Update User Profile | `backend/src/controllers/profileController.js`, `frontend/js/profile.js` | `backend/tests/profile.test.js`, `frontend/tests/profile.test.js`, `e2e/tests/cross-browser.e2e.test.js` | TC-MK88 | Covered |
| RQ13 | See only your own reservations and payments | UC06 View Reservation History | `backend/src/controllers/historyController.js`, `frontend/js/history.js` | `backend/tests/history.test.js`, `backend/tests/cancel.test.js`, `frontend/tests/history.test.js`, `backend/tests/api.test.js` | TC-MK87 | Covered |
| RQ14 | Detect unauthorised parking and record a violation | UC10 Issue Violations | `backend/src/services/violationService.js`, `backend/src/services/sensorService.js` | `backend/tests/violations.test.js`, `backend/tests/sensorService.test.js`, `backend/tests/violationsApi.test.js` | TC-MK93, TC-MK97, TC-MK102 | Covered |
| RQ15 | Notify the user when a violation is issued | UC10 Issue Violations | `backend/src/services/violationService.js`, `backend/src/models/notification.js` | `backend/tests/sensorService.test.js`, `backend/tests/violations.test.js` | (none) | Partly |
| RQ16 | Administrators log in with email and password | UC09 Monitor Parking Spaces | `backend/src/controllers/authController.js`, `backend/scripts/seed-admin.js` | `backend/tests/adminDashboard.test.js`, `backend/tests/api.test.js` | TC-MK91, TC-MK102 | Covered |
| RQ17 | Administrators add, update and remove sensors | UC09 Monitor Parking Spaces | `backend/src/controllers/sensorsController.js`, `frontend/js/admin-sensors.js` | `backend/tests/sensors.test.js`, `frontend/tests/admin-sensors.test.js`, `backend/tests/api.test.js` | TC-MK94 | Covered |
| RQ18 | Live dashboard of usage and revenue | UC09 Monitor Parking Spaces | `backend/src/controllers/adminDashboardController.js`, `frontend/js/admin-dashboard.js` | `backend/tests/adminDashboard.test.js`, `frontend/tests/admin-dashboard.test.js`, `backend/tests/api.test.js`, `e2e/tests/cross-browser.e2e.test.js` | TC-MK91, TC-MK92, TC-MK102 | Covered |
| RQ19 | Administrators review and resolve violations | UC10 Issue Violations | `backend/src/controllers/violationController.js`, `frontend/js/admin-violations.js` | `backend/tests/violationsApi.test.js`, `frontend/tests/admin-violations.test.js`, `backend/tests/api.test.js`, `e2e/tests/cross-browser.e2e.test.js` | TC-MK93, TC-MK102 | Covered |
| RQ20 | Daily, weekly and monthly reports | UC11 Generate Reports | `backend/src/controllers/reportsController.js`, `frontend/js/reports.js` | `backend/tests/reports.test.js`, `frontend/tests/reports.test.js` | TC-MK95, TC-MK102 | Covered |
| RQ21 | Map requests answered in 2 seconds for 100 users | UC03 View Available Parking Spots | `backend/src/controllers/spotsController.js` | `docs/performance.md` | (none) | Covered |
| RQ22 | Map updated within 5 seconds of a sensor update | UC03 View Available Parking Spots | `backend/src/services/spotStream.js`, `frontend/js/map.js` | `backend/tests/spotStream.test.js`, `backend/tests/integration.flow.test.js`, `backend/scripts/latency-test.js`, `docs/performance.md` | TC-MK84, TC-MK92, TC-MK102, TC-MK103 | Covered |
| RQ23 | Passwords stored as salted hashes, never in plain text | UC08 Update User Profile | `backend/src/controllers/authController.js`, `backend/src/utils/logger.js` | `backend/tests/profile.test.js`, `backend/tests/logging.test.js`, `backend/tests/api.test.js` | TC-MK90 | Covered |
| RQ24 | Role-based access (driver / administrator) | UC02 Log In | `backend/src/middleware/auth.js`, `frontend/js/auth.js` | `backend/tests/auth.test.js`, `backend/tests/violationsApi.test.js`, `frontend/tests/auth.test.js`, `backend/tests/api.test.js` | TC-MK89, TC-MK96 | Covered |
| RQ25 | Session ends at log out, token expires | UC02 Log In | `backend/src/config/env.js`, `backend/src/middleware/auth.js`, `frontend/js/auth.js` | `backend/tests/env.test.js`, `frontend/tests/auth.test.js`, `backend/tests/api.test.js` | TC-MK89 | Partly |
| RQ26 | Spot states clearly shown, clear confirmations | UC03 View Available Parking Spots | `frontend/js/map.js`, `frontend/js/spots.js`, `frontend/css/layout.css` | `frontend/tests/spots.test.js`, `tests/frontend/map.test.cjs`, `frontend/tests/admin-dashboard.test.js`, `e2e/tests/cross-browser.e2e.test.js` | TC-MK83, TC-MK86 | Covered |
| RQ27 | Friendly error messages (login, payment, conflicts) | UC02, UC04, UC05 | `backend/src/middleware/errorHandler.js`, `backend/src/middleware/validate.js`, `frontend/js/api.js` | `backend/tests/errorHandling.test.js`, `backend/tests/payments.test.js`, `tests/frontend/validators.test.js`, `backend/tests/api.test.js` | TC-MK82, TC-MK85, TC-MK86 | Covered |
| RQ28 | Spot shown as Unknown when the sensor is silent or offline | UC03 View Available Parking Spots | `backend/src/controllers/spotsController.js`, `backend/src/services/sensorService.js` | `backend/tests/sensors.test.js`, `backend/tests/spotStream.test.js`, `backend/tests/spots.test.js`, `tests/frontend/map.test.cjs` | TC-MK84, TC-MK100, TC-MK101, TC-MK102 | Covered |
| RQ29 | Audit log of reservations, payments, violations, admin actions | (all) | `backend/src/utils/logger.js`, `backend/src/middleware/requestLogger.js` | `backend/tests/logging.test.js` | TC-MK90 | Partly |
| RQ30 | Modular architecture | (all) | `backend/src/routes/index.js`, `backend/src/controllers/`, `backend/src/services/` | (none) | (none) | By design |
| RQ31 | Clear API error codes and logging for debugging | (all) | `backend/src/middleware/errorHandler.js`, `backend/src/utils/logger.js` | `backend/tests/errorHandling.test.js`, `backend/tests/logging.test.js`, `backend/tests/api.test.js` | (none) | Covered |
| RQ32 | New spots and sensors without changing accounts | UC09 Monitor Parking Spaces | `backend/src/controllers/sensorsController.js` | `backend/tests/sensors.test.js`, `tests/frontend/map.test.cjs` | TC-MK94 | Covered |
| RQ33 | Scale by adding server instances | (all) | `backend/src/middleware/auth.js` | (none) | (none) | Not tested |
| RQ34 | Runs in modern desktop browsers, no installation | (all) | `frontend/` | `frontend/tests/layouts.test.js`, `frontend/tests/accessibility.test.js`, `e2e/tests/cross-browser.e2e.test.js` | TC-MK90, TC-MK97, TC-MK103 | Covered |
| RQ35 | Deployable with minimal configuration | (all) | `backend/src/config/env.js`, `backend/src/server.js` | `backend/tests/env.test.js`, `backend/tests/app.test.js`, `release/tests/package.test.js` | TC-MK101 | Covered |
| RQ36 | Cancel a reservation before it starts, refund if paid | UC12 Cancel Reservation | `backend/src/controllers/cancelController.js` | `backend/tests/cancel.test.js`, `backend/tests/api.test.js` | (none) | Partly |

## Summary

| Status | Requirements | Count |
|---|---|---|
| Covered | RQ01-RQ14, RQ16-RQ24, RQ26-RQ28, RQ31, RQ32, RQ34, RQ35 | 30 |
| Partly | RQ15, RQ25, RQ29, RQ36 | 4 |
| By design | RQ30 | 1 |
| Not tested | RQ33 | 1 |

## Notes on the requirements that are not fully covered

- **RQ15 (Partly)**: when a driver with an unpaid reservation parks, `violationService.notifyUser()` saves a
  notification in the database (tested in `sensorService.test.js`). There is no API route and no page that shows
  notifications to the driver yet, so the driver never sees it. Needs a `GET /api/me/notifications` route and a
  place on the dashboard.
- **RQ21 (Covered, week 9)**: Member 4's load test (TC-PERF-01 in `docs/performance.md`, run with autocannon)
  measured 157 ms on average and 290 ms at the slowest for 100 concurrent users, against a limit of 2 s. It is a
  measured test that is repeated by hand (section 8 of `docs/performance.md`), not part of `npm test`.
- **RQ33 (Not tested)**: running several server instances behind a load balancer has not been tried. The tokens
  are stateless (JWT), so any instance can check them, but the live map stream checks the database from each
  instance. This is written as a known limit.
- **RQ25 (Partly)**: logging out deletes the token in the browser (TC-MK89), and the token expires after
  `JWT_EXPIRES_IN` (1 hour by default). The server does not keep a list of logged-out tokens, so a copied token
  still works until it expires. This is normal for JWT, but it should be written in the report as a known limit.
- **RQ29 (Partly)**: reservations and payments are written to the audit log (TC-MK90 checks
  `reservation.created`, `payment.declined`, `payment.approved`, `reservation.confirmed`). Closing a violation and
  adding, editing or deleting a sensor (administrative actions) are not written to the audit log yet.
- **RQ30 (By design)**: the code is split into routes, controllers, services and models; this is checked by
  code review.
- **RQ34 (Covered, week 9)**: Member 2's cross-browser test (TC-S45 to TC-S52) runs the main pages in Chromium,
  Firefox and WebKit (the engine of Safari). Member 5's E2E tests run the whole system in Chromium with no
  JavaScript errors (TC-MK90, TC-MK97, TC-MK103).
- **RQ35 (Covered, week 9)**: the E2E tests start the real server from environment variables only
  (`backend/.env.example`), `npm run demo` in `e2e/` starts the whole system with one command (TC-MK101), and
  `release/tests/package.test.js` checks that the submission package has every file needed to install it and no
  secrets (TC-MK104 to TC-MK108).
- **RQ36 (Partly)**: cancelling and refunding work through the API (`DELETE /api/reservations/:id`, 14 tests in
  `cancel.test.js`), but there is no Cancel button on the My Reservations page, so there is no E2E test.

## Changes from the week 7 matrix

- Six requirements were missing from the week 7 table and are now included: RQ15, RQ21, RQ29, RQ30, RQ33, RQ34.
- The table now names test **files**, which can be checked automatically. Test IDs from the early weeks
  (TC-S, TC-MA, TC-SENSOR and the week 2-3 TC-G IDs) are written in the weekly reports but not in the test code,
  so they cannot be checked here.
- New column for the week 8 end-to-end tests.

## Changes from the week 8 matrix

- Added the team's week 8 tests: `backend/tests/api.test.js` (Member 3, TC-G148 to TC-G160),
  `e2e/tests/cross-browser.e2e.test.js` (Member 2, TC-S45 to TC-S52) and `backend/scripts/latency-test.js` with
  `docs/performance.md` (Member 4, TC-PERF-01 and TC-PERF-02).
- Added the week 9 demo rehearsal tests (TC-MK100 to TC-MK103) and the packaging tests (TC-MK104 to TC-MK108).
- RQ21, RQ34 and RQ35 are now Covered. Still open: RQ15, RQ25, RQ29, RQ36 (Partly) and RQ33 (Not tested).
- BUG-W8-01 (a script loaded twice on My Reservations) was fixed by Member 2 in week 8.
