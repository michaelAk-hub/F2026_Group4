# Test Report (Week 8)

Smart Parking Management System, CSE410 Group 4.
Written by Michalis Koutoumbas (Member 5). Test run: 6 December 2026, on `main` at commit `e0bbdb4`
plus the week 8 end-to-end tests.

## 1. Purpose and scope

Until week 7 every part of the system was tested on its own: backend routes with Jest and Supertest, frontend
pages with Jest and jsdom, and Maria's helpers with `node --test`. This report adds **end-to-end (E2E) tests**,
which run the whole system together, the way a driver and an administrator would use it. It also gives the
results of all the other test suites and links every requirement to its tests (see
[traceability-matrix.md](traceability-matrix.md)).

## 2. How the E2E tests work

`e2e/support/stack.js` starts the real system. Nothing inside the system is mocked:

| Part | What runs in the test | In real use |
|---|---|---|
| Database | MongoDB 9.0.4 in memory (mongodb-memory-server), empty at the start | MongoDB |
| Sensors | MQTT messages on `parking/spots/<id>/status` and `/availability`, with the same topics and payloads as `backend/scripts/sensor-simulator.js` | ESP32 sensors or the simulator |
| MQTT broker | Aedes (a Node.js broker) | Mosquitto |
| Backend | `node backend/src/server.js` on port 3000, started only from environment variables | the same |
| Seed data | the team's scripts `seed-admin.js` (1 administrator) and `seed-sensors.js` (5 spots) | the same |
| Frontend | the real `frontend/` pages from a small static web server | Live Server or Vercel |
| Browser | Chromium 158 (Playwright 1.63, headless), Cyprus time zone (`Europe/Nicosia`), British English | Chrome or Edge |

reports.html loads Chart.js from the jsDelivr CDN. In the tests the browser gets the same version (4.5.1)
from `e2e/node_modules`, so the tests do not depend on the internet.

**How to run** (port 3000 must be free, so stop `npm start` first):

```bash
cd backend && npm install
cd ../e2e && npm install && npm test
```

On GitHub the `e2e-tests` job in `.github/workflows/ci.yml` runs the same command on every push to `main`.

## 3. Results of all test suites

| Suite | Command | Tests | Passed | Failed |
|---|---|---|---|---|
| Backend (Jest, Supertest, memory MongoDB) | `cd backend && npm test` | 250 | 250 | 0 |
| Frontend (Jest, jsdom) | `cd frontend && npm test` | 248 | 248 | 0 |
| Frontend helpers (`node --test`) | `node --test tests/frontend/api.test.cjs tests/frontend/map.test.cjs tests/frontend/validators.test.js` | 69 | 69 | 0 |
| **End-to-end and matrix check (new)** | `cd e2e && npm test` | **19** | **19** | **0** |
| **Total** | | **586** | **586** | **0** |

The E2E suite takes about 15 seconds. It was run 4 times in a row with the same result (no flaky tests).

## 4. End-to-end test cases

### Driver journey (`e2e/tests/driver.e2e.test.js`)

| ID | What the test does | Expected result | RQ | Result |
|---|---|---|---|---|
| TC-MK81 | Fills in the register form without a car number, then with one | First an error under the car number field and no account; then "Account created successfully. Please log in." and the API accepts the new login | RQ01, RQ02 | Pass |
| TC-MK82 | Logs in with a wrong password, then with the right one | A clear error, still on login.html, no token saved; then dashboard.html with role "driver" | RQ03, RQ27 | Pass |
| TC-MK83 | Opens the map and clicks Spot 03 | 5 spots 01 to 05, all empty; the details panel shows Spot 03 and links to `reservation.html?spotId=...` | RQ05, RQ07, RQ26 | Pass |
| TC-MK84 | Sends MQTT messages for Spot 05: occupied, offline, online + free | The open map shows occupied, then unknown, then empty, each within 5 seconds, without reloading the page | RQ06, RQ22, RQ28 | Pass |
| TC-MK85 | Reserves Spot 02 (now to now + 2 h), tries to pay first, pays with the declined test card, then with a good card | €4.00 on the ticket; "Continue to payment" message; "declined" message and the PAY button works again; receipt with Spot 02, €4.00, `**** **** **** 4242`, Paid; only the last 4 digits in the browser; 1 Paid reservation in the database | RQ08, RQ09, RQ10, RQ11, RQ27 | Pass |
| TC-MK86 | A second driver opens the map and tries to book Spot 02 | Spot 02 is not shown as free; "This spot is no longer free" | RQ08, RQ26, RQ27 | Pass |
| TC-MK87 | Both drivers open My Reservations | The first sees exactly 1 row (02, €4.00); the second sees "no reservations yet" | RQ13 | Pass |
| TC-MK88 | Changes the profile name, saves and reloads | Toast message; the new name is still there after the reload | RQ12 | Pass |
| TC-MK89 | The driver opens the 4 admin pages, calls 2 admin APIs, then logs out | Sent back to dashboard.html; the API answers 403; after log out the token is gone and My Reservations goes to login.html | RQ04, RQ24, RQ25 | Pass |
| TC-MK90 | Checks the browser errors and the server output after the journey | No JavaScript errors (except BUG-W8-01 below); no password or card number in the server output; the audit events `reservation.created`, `payment.declined`, `payment.approved`, `reservation.confirmed` are there | RQ23, RQ29, RQ34 | Pass |

### Administrator journey (`e2e/tests/admin.e2e.test.js`)

Before these tests a driver books and pays Spot 01 through the API, so there is revenue to see.

| ID | What the test does | Expected result | RQ | Result |
|---|---|---|---|---|
| TC-MK91 | The administrator logs in with the form | admin.html; 5 spots; €4.00 and 1 payment in the last 24 hours; the payment in "Latest payments" | RQ16, RQ18 | Pass |
| TC-MK92 | MQTT: a car parks in Spot 04 (no booking) and in Spot 01 (booked) | Both spots turn occupied on the live admin map within 5 seconds | RQ06, RQ18, RQ22 | Pass |
| TC-MK93 | Opens Violations, reviews the only violation, writes a note, clicks Resolve | Exactly 1 violation: Spot 04, "Unreserved parking" (Spot 01 has none because it was paid); "Violation resolved."; the list is empty; the database has status Resolved with the note | RQ14, RQ19 | Pass |
| TC-MK94 | Adds a sensor for a new "Lot A - Spot 06", edits its coordinates, deletes it | The table shows it; a driver who registered before sees 6 spots, and Spot 06 turns free when its sensor connects; the edit is saved; after the delete there are 5 rows again | RQ17, RQ32 | Pass |
| TC-MK95 | Opens Reports and chooses daily, weekly and monthly | 7, 8 and 6 periods; the last period has €4.00 revenue and 1 violation (and 1 booking for daily); older periods are 0; the 3 charts are drawn | RQ20 | Pass |
| TC-MK96 | The administrator opens the 4 driver pages, then logs out | Sent back to admin.html; the driver API answers 403; after log out reports.html goes to login.html | RQ04, RQ24 | Pass |
| TC-MK97 | Checks the browser errors and the server output | No JavaScript errors on the admin pages; the violation was recorded by the MQTT path (`Violation recorded for spot ... Unreserved parking`) | RQ14, RQ34 | Pass |

### Traceability matrix check (`e2e/tests/traceability.test.js`)

| ID | What the test does | RQ | Result |
|---|---|---|---|
| TC-MK98 | Reads docs/traceability-matrix.md: RQ01 to RQ36 exactly once, every file named there exists, the summary agrees with the Status column, and the E2E IDs match the `(RQxx)` tags in the test names | all | Pass |
| TC-MK99 | Gives the checker 6 broken copies (missing RQ, wrong file name, unknown status, wrong E2E link, test without tag, extra tag) and expects each mistake to be found | all | Pass |

## 5. Do the tests really find mistakes?

A test that always passes proves nothing. So 7 mistakes were put into the code one at a time, the E2E suite
was run, and then the file was put back with `git checkout`. Every mistake was found:

| # | Mistake put into the code | File | Failed tests |
|---|---|---|---|
| 1 | An offline sensor is no longer shown as Unknown | `backend/src/controllers/spotsController.js` | TC-MK84 |
| 2 | The live map stream checks for changes every 8 s instead of 1 s | `backend/src/services/spotStream.js` | TC-MK84, TC-MK92, TC-MK94 |
| 3 | Parking without a booking creates no violation | `backend/src/services/violationService.js` | TC-MK93, TC-MK95, TC-MK97 |
| 4 | The role check is removed from the admin sensors page | `frontend/admin-sensors.html` | TC-MK89 |
| 5 | The receipt shows the wrong last 4 digits | `frontend/js/payment.js` | TC-MK85 |
| 6 | The reports count Pending payments instead of Complete ones | `backend/src/controllers/reportsController.js` | TC-MK95 |
| 7 | A requirement row is removed from the matrix | `docs/traceability-matrix.md` | TC-MK98 |

## 6. Defects found

| ID | Found by | Description | Severity | Owner | Status |
|---|---|---|---|---|---|
| BUG-W8-01 | TC-MK90 | `frontend/my-reservations.html` loads `js/history.js` twice (lines 77 and 78). The second copy fails with "Identifier 'filters' has already been declared". The page still works because the first copy runs, but there is a red error in the browser console. Fix: delete one of the two `<script>` lines. | Low | Maria (page from week 6); frontend bug fixing is Member 1's week 8 task | Open. TC-MK90 accepts only this exact error until it is fixed, and prints "BUG-W8-01 still open". |
| BUG-W8-02 | Review during E2E | The dashboard shows a fixed example "Spot 05 · 26 Oct 2026 · 14:00 - 16:00" as the next reservation (`frontend/dashboard.html` line 98), even for a new driver with no reservations. | Low | Page owner | Open (known since week 6) |
| GAP-W8-01 | Matrix | No Cancel button on My Reservations, so RQ36 can only be used through the API. | Medium | Frontend | Open |
| GAP-W8-02 | Matrix | Violation notifications (RQ15) are saved but no page or API shows them to the driver. | Medium | Backend + frontend | Open |
| GAP-W8-03 | Matrix | Closing a violation and changing sensors are not written to the audit log (RQ29). | Low | Backend | Open |

None of these were changed by the week 8 work: they are in teammates' files, so they are reported here for the
owners to fix (the two BUG items fit Member 1's week 8 task "Fix frontend bugs and UI consistency").

## 7. Requirement coverage

From [traceability-matrix.md](traceability-matrix.md): 27 requirements Covered, 5 Partly (RQ15, RQ25, RQ29,
RQ34, RQ36), 2 By design (RQ30, RQ35), 2 Not tested (RQ21 and RQ33, performance and scaling). 17 of the 36
requirements are now also checked end to end through the real browser.

## 8. Limits of this testing

- Only Chromium is used (the engine of Chrome and Edge). Other browsers are covered by Member 2's week 8
  cross-browser checks.
- The E2E tests use one or two users at a time. Speed under load (RQ21, 100 users) is Member 4's week 8 load
  test; the E2E tests add the browser side of the 5-second rule (RQ22).
- The 2-minute "sensor silent" rule of RQ28 is tested in the backend tests with a fake clock; the E2E test
  uses the "offline" message instead, which shows Unknown at once.
- Usage in the reports is counted on the day a booking starts. If the test runs just before midnight, the
  booking may start on the next day, and TC-MK95 then expects 0 for today instead of 1.
