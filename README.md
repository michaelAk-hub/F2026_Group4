# Smart Parking Management System – F2026_Group4

CSE410 Software Engineering II, European University Cyprus.

## Team

| Member | Role | GitHub ID |
|---|---|---|
| Maria Antoniou | Member 1 – Frontend (design system, map, reservation flow, reports UI) | MariaAnt135 |
| Larisa Stefania Opritescu | Member 2 – Frontend (layouts, payment UI, profile, accessibility) | Stefania-Opritescu |
| Georgios Georgiou | Member 3 – Backend (auth, reservations, admin API) | giorgos1990 |
| Neofytos Papaconstantinou | Member 4 – Backend (sensors/MQTT, payments, violations, load tests) | Fytoss |
| Michalis Koutoumpas | Member 5 – Full-stack (spots API, SSE stream, admin dashboard, profile + reports APIs, QA) | michaelAk-hub |

## Tech stack

- **Frontend:** HTML, CSS, JavaScript (no framework), Fetch API, EventSource, Chart.js
- **Backend:** Node.js + Express.js, JWT, bcrypt, helmet, express-rate-limit
- **Database:** MongoDB + Mongoose
- **Sensors:** ESP32 simulated by a Node script, Mosquitto MQTT broker, mqtt.js
- **Testing:** Jest, Supertest, Postman/Newman, autocannon or k6, Lighthouse

## Repository structure

```
frontend/    HTML/CSS/JS client
backend/     Node.js + Express API
  src/
    config/       environment settings (env.js) and database connection (db.js)
    models/       Mongoose models (User, Account, ...)
    routes/       API routes (all under /api)
    controllers/  request handlers
    middleware/   error handler and other middleware
    utils/        helper functions
    app.js        Express app
    server.js     entry point: checks settings, connects to MongoDB, starts the API
  tests/     Jest tests
simulator/   ESP32 sensor simulator (MQTT)
docs/        report, diagrams
.github/     CI workflow, PR and issue templates
```

## Getting started

1. Install Node.js 20+, MongoDB and Mosquitto.
2. Install the backend dependencies:
   ```bash
   cd backend
   npm install
   ```
3. Create your local environment file and fill in the values:
   ```bash
   cp .env.example .env      # Mac / Linux
   copy .env.example .env    # Windows
   ```
   `.env` holds secrets and is git-ignored. Never commit it.
4. Start the API (MongoDB must be running):
   ```bash
   npm start        # or: npm run dev  (restarts on file changes)
   ```
   Check it works: open http://localhost:3000/api/health. It returns `{"status":"ok","database":"connected"}`.
5. Run the tests:
   ```bash
   npm test
   ```
   The tests use a temporary in-memory MongoDB (`mongodb-memory-server`), so they don't need your local database. The first run downloads MongoDB, so it needs internet and can take a minute.

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `PORT` | yes | Port the API listens on (1–65535) |
| `MONGODB_URI` | yes | MongoDB connection string |
| `JWT_SECRET` | yes | Secret for signing JWTs (at least 32 characters) |
| `MQTT_URL` | yes | Mosquitto broker URL |
| `NODE_ENV` | no | `development` (default) or `production` |
| `JWT_EXPIRES_IN` | no | Token lifetime, default `1h` |

The backend validates these at startup (`backend/src/config/env.js`) and stops with a clear error if one is missing or invalid.

## API

All endpoints start with `/api`.

| Method | URL | What it returns | Owner |
|---|---|---|---|
| GET | `/api/health` | `{"status":"ok","database":"connected"}` when the server and database work | Member 3 |
| GET | `/api/spots` | All parking spots with their state for the live map | Member 5 |
| GET | `/api/spots?status=empty` | Only the spots in one state (`empty`, `occupied`, `reserved`, `unknown`) | Member 5 |
| GET | `/api/spots/stream` | Live updates of the spots (Server-Sent Events) | Member 5 |
| GET | `/api/me` | The profile of the logged-in driver: `{ user: { name, email, carNumber, paymentMethod } }` (driver login needed) | Member 5 |
| PUT | `/api/me` | Change `name`, `email`, `carNumber` and/or `paymentMethod` (e.g. "Visa ending 4242", never a card number). Wrong values: 400, nothing saved; email of another account: 409 | Member 5 |
| GET | `/api/reservations/mine` | `{ reservations }`: only MY reservations, newest first, with `parkingSpotID.spotLocation` and the payment in `paymentID` | Member 5 |
| GET | `/api/payments/mine` | `{ payments }`: only MY payments, newest first, with `receiptId`, `cardLast4` and `reservationId` | Member 5 |
| GET | `/api/admin/dashboard` | Administrators only: live occupancy, revenue of the last 24 h / 7 days / 30 days, refunds and the 5 latest payments (used by `admin.html`) | Member 5 |
| GET | `/api/reports?range=daily` | Administrators only: usage, revenue and violations per day, week (`weekly`) or month (`monthly`), for the reports page. See [Reports](#reports-get-apireports) | Member 5 |

Example answer of `GET /api/spots`:

```json
{
  "total": 20,
  "counts": { "empty": 14, "occupied": 4, "reserved": 1, "unknown": 1 },
  "spots": [
    { "id": "6720f1...", "location": "Lot A - Spot 01", "status": "empty", "coordinates": null, "lastUpdate": "2026-10-26T10:00:00.000Z" }
  ]
}
```

- `status` is one of `empty`, `occupied`, `reserved`, `unknown` – the same names as the CSS classes of the map on `dashboard.html`.
- A spot is `unknown` when it has no sensor, its sensor is offline (`sensorAvailability: "Unavailable"`), or the sensor has not sent a message for more than 2 minutes (`sensorLastSeen`, RQ28).
- `lastUpdate` is the time of the last sensor message (`sensorLastSeen`).
- `counts` is always for all spots, so the dashboard summary boxes can use it.
- To try it: fill the database with the sensor seed script of Member 4 (`seed-sensors`), start the sensor simulator so the sensors keep sending messages, start the API with `npm start` and open http://localhost:3000/api/spots.

### Live updates: `GET /api/spots/stream`

The map stays open and the server sends a message every time a spot changes (Server-Sent Events). In the browser:

```js
const stream = new EventSource('http://localhost:3000/api/spots/stream');

// 1. Right after connecting: all spots, the same data as GET /api/spots
stream.addEventListener('snapshot', (e) => {
  const data = JSON.parse(e.data); // { total, counts, spots }
});

// 2. Then, only when something changes: the changed spots and the new counts
stream.addEventListener('update', (e) => {
  const data = JSON.parse(e.data); // { total, counts, spots: [changed spots], removed: [ids] }
});
```

- The server checks the spots every second, so a change reaches the map within the 5 seconds of RQ22. One check is shared by all open maps.
- A spot that becomes `unknown` because its sensor went silent (RQ28) is also sent as an update.
- A new sensor time alone (heartbeat) is not sent, only changes that the map shows.
- If the connection drops, the browser reconnects by itself after 3 seconds and gets a new `snapshot`.

### Reports: `GET /api/reports`

Administrators only (RQ20). It gives the numbers for the reports page, one row per day, week or month, oldest first, and the totals.

| Query | Meaning |
|---|---|
| `range` | `daily`, `weekly` (Monday to Sunday) or `monthly` (required) |
| `periods` | How many days / weeks / months (default 7 / 8 / 6, at most 31 / 26 / 12) |
| `end` | `YYYY-MM-DD`: the last period is the one that contains this day (default: today) |

Example: `GET /api/reports?range=weekly&periods=2&end=2026-11-29` with the admin token (`Authorization: Bearer <token>`):

```json
{
  "range": "weekly",
  "timeZone": "Europe/Nicosia",
  "currency": "EUR",
  "from": "2026-11-15T22:00:00.000Z",
  "to": "2026-11-29T22:00:00.000Z",
  "periods": [
    {
      "label": "2026-11-16",
      "start": "2026-11-15T22:00:00.000Z",
      "end": "2026-11-22T22:00:00.000Z",
      "usage": { "reservations": 3, "hours": 6.5, "cancelled": 1 },
      "revenue": { "amount": 13, "payments": 3 },
      "refunds": { "amount": 4, "payments": 1 },
      "violations": { "total": 2, "unresolved": 1, "resolved": 1, "dismissed": 0 }
    }
  ],
  "totals": {
    "usage": { "reservations": 3, "hours": 6.5, "cancelled": 1, "topSpots": [{ "spot": "Lot A - Spot 01", "reservations": 2 }] },
    "revenue": { "amount": 13, "payments": 3 },
    "refunds": { "amount": 4, "payments": 1 },
    "violations": { "total": 2, "unresolved": 1, "resolved": 1, "dismissed": 0, "byType": [{ "type": "Unreserved parking", "count": 2 }] }
  },
  "generatedAt": "2026-11-29T16:00:00.000Z"
}
```

- `label` is the name for the chart: `2026-11-29` (a day), the Monday `2026-11-23` (a week) or `2026-11` (a month). Every period is in the list, also the ones with only zeros.
- **usage**: paid reservations on the day they start, their booked hours, and the cancelled ones. Unpaid reservations are not counted.
- **revenue**: paid payments at the moment they were paid, the same rule as the admin dashboard. A refunded payment is not revenue; it is counted in **refunds** on the day of the refund.
- **violations**: violations detected in the period (Member 4), by their status now.
- Days are counted in Cyprus time (`Europe/Nicosia`), also when the server runs on UTC.
- A wrong `range`, `periods` or `end` gives `400` with `{ message }`; no token `401`; a driver `403`.

### Administrator account

There is no sign-up page for administrators. Create one (or change its password) in the backend folder:

```bash
node scripts/seed-admin.js admin@parking.com Admin12345
```

Then log in on `login.html` with that email and password; administrators are sent to `admin.html` (the admin dashboard).

## End-to-end tests

`e2e/` starts the whole system (in-memory MongoDB, an MQTT broker, the real backend on port 3000 and the
frontend pages) and clicks through it in a headless Chromium browser: the driver journey (register, map, live
sensor updates, reserve, pay, receipt, history, profile, log out) and the administrator journey (dashboard,
violations, sensors, reports). Stop `npm start` first, because the tests need port 3000.

```bash
cd backend && npm install && cd ../e2e
npm install
npm test
```

The test report is in [docs/test-report-week8.md](docs/test-report-week8.md) and the requirements
traceability matrix in [docs/traceability-matrix.md](docs/traceability-matrix.md). GitHub Actions runs the
backend, frontend and end-to-end tests on every push to `main`.

## Demo and final submission

`npm run demo` in `e2e/` starts the whole system with 10 spots and demo accounts, with no MongoDB, Mosquitto or
`.env` needed. Open http://localhost:5500/login.html and type `park 4`, `leave 4`, `offline 9` or `status` in
the terminal to play the sensors. `release/package-deliverables.js` makes the submission zip from the `v1.0`
tag. Both are explained in [docs/submission-checklist.md](docs/submission-checklist.md).

## Branching and commit rules

The instructor only accepts commits that are on `main`, so everyone commits directly to `main`. There is no `dev` branch.

Before you push, follow these 3 rules so `main` keeps working:

1. **Sync before you start working:** `git pull origin main`
2. **Run the tests before you push:** `cd backend && npm test`. Only push if everything passes.
3. **Only commit your own files:** add files by name (`git add path/to/file`), not `git add .`, and never edit or delete a teammate's files without asking them.

Typical workflow:

```bash
git pull origin main
# ... make your changes ...
cd backend && npm test && cd ..
git add <your files>
git commit -m "feat(scope): what changed"
git pull origin main   # get teammates' latest work before pushing
git push origin main
```

- If you already have work on a `feature/...` branch, merge it into `main` (`git checkout main && git pull && git merge feature/<branch> && git push origin main`).
- Commit messages: `type(scope): what changed` (`feat`, `fix`, `test`, `docs`, `chore`).
- Each member's essential weekly commit is on `main` by Sunday 23:59.
- GitHub Actions runs the tests on every push to `main`; fix a red ✗ straight away.
- Track tasks on the GitHub Projects board.
