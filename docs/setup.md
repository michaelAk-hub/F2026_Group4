# Setup and run instructions – Smart Parking Management System

How to install and start the whole system on a laptop (Windows, Mac or Linux), step by step.
The list of all endpoints is in [api.md](api.md).

The system has 4 parts that run together:

```
sensor simulator --MQTT--> Mosquitto --MQTT--> backend (Node.js + Express) <--HTTP/SSE--> frontend (browser)
                                                      |
                                                   MongoDB
```

## 1. What you need

| Program | Version | Why |
|---|---|---|
| Node.js | 20.19 or newer | Runs the backend, the simulator and the tests |
| MongoDB | 7 or newer (or a free MongoDB Atlas database) | Saves the users, spots, reservations, payments |
| Mosquitto | 2 | MQTT broker for the sensor messages |
| Git | any | To get the code |
| A browser | Chrome, Edge, Firefox or Safari | For the frontend |

Mosquitto can also run with Docker (see step 4), then you do not need to install it.

## 2. Get the code

```bash
git clone https://github.com/michaelAk-hub/F2026_Group4.git
cd F2026_Group4
```

## 3. Backend settings (.env)

```bash
cd backend
npm install
cp .env.example .env      # Mac / Linux
copy .env.example .env    # Windows
```

Open `.env` and fill in the values. `.env` has secrets, so it is in `.gitignore`: never commit it.

| Variable | Required | Example | Meaning |
|---|---|---|---|
| `PORT` | yes | `3000` | Port of the API (1 – 65535) |
| `MONGODB_URI` | yes | `mongodb://localhost:27017/smart_parking` | MongoDB connection (local or Atlas) |
| `JWT_SECRET` | yes | a random text of 32+ characters | Signs the login tokens |
| `MQTT_URL` | yes | `mqtt://localhost:1883` | Mosquitto address |
| `NODE_ENV` | no | `development` | `development` or `production` |
| `JWT_EXPIRES_IN` | no | `1h` | How long a login lasts |
| `API_RATE_LIMIT` | no | `1000` | Requests in 15 minutes for each IP |
| `LOGIN_RATE_LIMIT` | no | `10` | Wrong logins in 15 minutes for each IP |
| `TRUST_PROXY` | no | `1` | Number of proxies in front of the API (1 on Render) |
| `LOG_LEVEL` | no | `info` | How much the log writes |

The backend checks the required values when it starts. If one is missing or wrong, it stops with a clear
message, for example `Missing required environment variables: JWT_SECRET`.

A random `JWT_SECRET` can be made with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 4. Start MongoDB and Mosquitto

**MongoDB:** start the MongoDB service (or use your Atlas connection string in `MONGODB_URI`).

**Mosquitto**, one of the two:

```bash
# a) with Docker, in the backend folder (uses backend/mosquitto/config/mosquitto.conf)
docker compose up -d

# b) installed on the laptop
mosquitto -c mosquitto/config/mosquitto.conf
```

The config allows connections without a password. It is only for the project demo, not for a real car park.

## 5. Start the backend

In the `backend` folder:

```bash
npm start          # or: npm run dev  (restarts when a file changes)
```

You should see:

```
MongoDB connected
API running on http://localhost:3000/api
MQTT connected to mqtt://localhost:1883
```

Check it in the browser: http://localhost:3000/api/health gives `{"status":"ok","database":"connected"}`.

While it runs, the backend also does two jobs every minute: it deletes unpaid reservations after 15 minutes
and it marks silent sensors, so their spot is shown as unknown.

The log is written to the terminal and to `backend/logs/app.log`.

## 6. Make an administrator account

There is no register page for administrators. In a second terminal, in the `backend` folder:

```bash
node scripts/seed-admin.js admin@parking.com Admin12345
```

The password needs 8+ characters and a number. Running it again with the same email changes the password.

## 7. Parking spots and the sensor simulator

There are no real ESP32 sensors, so a script pretends to be one sensor for each spot.
In the `backend` folder:

```bash
node scripts/seed-sensors.js 20      # makes Lot A - Spot 01 ... Spot 20, each with a sensor (default 5)
node scripts/sensor-simulator.js     # leave it running: cars arrive and leave by chance
```

`seed-sensors.js` can run again safely: spots that already exist are skipped.
An administrator can also add sensors later from the Sensors page (`admin-sensors.html`).

## 8. Open the frontend

The frontend is plain HTML, CSS and JavaScript, so there is nothing to build. It calls the API at
`http://localhost:3000/api` (`frontend/js/api.js`, `API_BASE_URL`).

Serve the `frontend` folder with a small web server, one of the two:

```bash
cd frontend
npx http-server -p 5500        # Node.js
python3 -m http.server 5500    # or Python
```

Or use the "Live Server" extension of VS Code. Then open http://localhost:5500/login.html.

- A driver: click Register, make an account and log in. The driver goes to the map (`dashboard.html`).
- An administrator: log in with the account of step 6. The administrator goes to `admin.html`.

## 9. Run the tests

| Tests | Folder | Command | Needs |
|---|---|---|---|
| Backend API (Jest + Supertest) | `backend` | `npm test` | nothing: a temporary MongoDB is started in memory |
| Frontend (Jest) | `frontend` | `npm install`, then `npm test` | nothing |
| End-to-end (Playwright) | `e2e` | see the README, section "End-to-end tests" | port 3000 free (stop `npm start` first) |

The first backend test run downloads MongoDB for the in-memory database, so it needs internet and can take a minute.
A single test file: `npm test -- tests/api.test.js`. With coverage: `npm test -- --coverage`.

GitHub Actions (`.github/workflows/ci.yml`) runs the backend, frontend and end-to-end tests on every push to `main`.

## 10. Common problems

| Problem | Fix |
|---|---|
| `Could not start the server: Missing required environment variables: ...` | `.env` is missing or a value is empty, see step 3 |
| `JWT_SECRET must be at least 32 characters` | Use a longer secret |
| `/api/health` gives `503` / `"database":"disconnected"` | MongoDB is not running or `MONGODB_URI` is wrong |
| The map shows every spot as unknown (grey) | Mosquitto or the simulator is not running (steps 4 and 7) |
| `EADDRINUSE: address already in use :::3000` | Another program uses port 3000: stop it or change `PORT` |
| The browser says "CORS" or "Failed to fetch" | The backend is not running, or `API_BASE_URL` in `frontend/js/api.js` is wrong |
| `429 Too many failed logins` | Wait 15 minutes, or restart the backend on your laptop |
| The tests stop at the start the first time | They are downloading MongoDB, wait or check the internet |
