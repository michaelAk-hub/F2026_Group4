# API documentation – Smart Parking Management System

This is the final list of all endpoints of the backend (week 9). For how to install and start the
system, see [setup.md](setup.md).

- Base URL on a laptop: `http://localhost:3000/api`
- Every request and answer is JSON (`Content-Type: application/json`), except `GET /api/spots/stream` (Server-Sent Events).
- Every error answer has the same shape: `{ "message": "..." }`. The frontend (`api.js`) shows this `message` to the user.
  Some errors also have a list: `details` (validation) or `errors` (card problems).

## Contents

1. [Login and roles](#1-login-and-roles)
2. [Common errors and limits](#2-common-errors-and-limits)
3. [Health](#3-health)
4. [Auth: register and login](#4-auth-register-and-login)
5. [Parking spots and live map](#5-parking-spots-and-live-map)
6. [Driver: profile and history](#6-driver-profile-and-history)
7. [Driver: reservations](#7-driver-reservations)
8. [Driver: payments](#8-driver-payments)
9. [Administrator: dashboard and reports](#9-administrator-dashboard-and-reports)
10. [Administrator: sensors](#10-administrator-sensors)
11. [Administrator: violations](#11-administrator-violations)
12. [Sensor messages (MQTT)](#12-sensor-messages-mqtt)
13. [All endpoints in one table](#13-all-endpoints-in-one-table)

---

## 1. Login and roles

1. The user logs in with `POST /api/auth/login` and gets a `token` (a JWT).
2. For every protected endpoint the frontend sends the token in a header:

   ```
   Authorization: Bearer <token>
   ```

3. The token keeps the account id and the role (`driver` or `admin`). It is valid for 1 hour
   (`JWT_EXPIRES_IN`). After that the user has to log in again.

| Situation | Status | message |
|---|---|---|
| No token, or the header does not start with `Bearer` | 401 | `Please log in.` |
| Token is wrong, changed or too old | 401 | `Login expired, please log in again.` |
| Logged in, but with the wrong role (e.g. a driver opens an admin endpoint) | 403 | `You are not allowed to open this page.` |

In the tables below the column **Login** says who can use an endpoint:
**–** = everyone, **driver** = only a logged-in driver, **admin** = only a logged-in administrator (RQ24).

## 2. Common errors and limits

These can come from every endpoint (`backend/src/middleware/errorHandler.js` and `security.js`):

| Status | message | When |
|---|---|---|
| 400 | `The request body is not valid JSON.` | The body is broken JSON |
| 400 | `The request contains an invalid value.` | A value of the wrong type (e.g. a wrong id) |
| 400 | the message of the field, e.g. `Name is required` | A database rule is broken (`details` has all of them) |
| 404 | `Route not found: /api/...` | The URL does not exist |
| 413 | `The request body is too large.` | The body is bigger than 10 KB |
| 429 | `Too many requests. Please wait a few minutes and try again.` | More than 1000 requests in 15 minutes from one IP |
| 429 | `Too many failed logins. Please wait 15 minutes and try again.` | More than 10 wrong logins in 15 minutes from one IP |
| 500 | `Something went wrong. Please try again.` | A problem on the server. The details go only to the log, never to the user (RQ31) |

Security (week 7):

- Safe HTTP headers with helmet (no `X-Powered-By`, `nosniff`, HTTPS only, ...).
- Keys that MongoDB could read as commands (`$ne`, `$gt`, `a.b`, `__proto__`) are removed from the body and the query.
- Every answer has the `RateLimit-Policy` and `RateLimit` headers, so the client knows how many requests are left.
  `/api/health` is not limited.
- Passwords are saved only as a bcrypt hash. A full card number or a CVV is never saved, only the last 4 digits.

---

## 3. Health

| Method | URL | Login |
|---|---|---|
| GET | `/api/health` | – |

```json
{ "status": "ok", "database": "connected" }
```

If the database is not connected: `503` with `{ "status": "error", "database": "disconnected" }`.

---

## 4. Auth: register and login

### `POST /api/auth/register` – new driver account (RQ01)

Login: –

Body:

```json
{
  "name": "Maria Driver",
  "email": "maria@example.com",
  "password": "secret123",
  "confirmPassword": "secret123",
  "carNumber": "KAB 123"
}
```

- `password`: 8 or more characters and at least one number.
- `confirmPassword` is optional. If it is sent, it must be the same as `password`.
- `email` is saved in small letters and without spaces (`" MARIA@Example.COM "` becomes `maria@example.com`).
- `carNumber`: 3 letters and 3 numbers (`KAB123` or `KAB 123`), saved in capital letters.

Answer `201`:

```json
{
  "message": "Account created",
  "user": { "id": "6754...", "name": "Maria Driver", "email": "maria@example.com", "carNumber": "KAB 123" }
}
```

Errors:

| Status | message |
|---|---|
| 400 | `Password needs 8+ characters and a number.` |
| 400 | `Passwords do not match.` |
| 400 | `Email must be text.` |
| 400 | `Name is required`, `Email is not valid`, `Use 3 letters and 3 numbers: ABC123 or ABC 123`, ... |
| 409 | `This email is already registered.` |

### `POST /api/auth/login` – log in (RQ03)

Login: –. At most 10 wrong logins in 15 minutes for each IP. Correct logins are not counted.

Body:

```json
{ "email": "maria@example.com", "password": "secret123" }
```

Answer `200`:

```json
{ "token": "eyJhbGciOiJIUzI1NiIs...", "role": "driver" }
```

`role` is `driver` or `admin`. The frontend sends a driver to `dashboard.html` and an administrator to `admin.html`.

Errors:

| Status | message |
|---|---|
| 400 | `Email and password are required.` |
| 400 | `Email and password must be text.` (e.g. `{ "$ne": null }`) |
| 401 | `Incorrect email or password.` (the same message for a wrong email and a wrong password) |
| 429 | `Too many failed logins. Please wait 15 minutes and try again.` |

There is no register page for administrators. An administrator account is made with a script, see [setup.md](setup.md#6-make-an-administrator-account).

---

## 5. Parking spots and live map

### `GET /api/spots` – all spots with their state (RQ05)

Login: –. Optional query: `?status=empty` (or `occupied`, `reserved`, `unknown`).

```json
{
  "total": 20,
  "counts": { "empty": 14, "occupied": 4, "reserved": 1, "unknown": 1 },
  "spots": [
    { "id": "6720f1...", "location": "Lot A - Spot 01", "status": "empty", "coordinates": null, "lastUpdate": "2026-12-10T10:00:00.000Z" }
  ]
}
```

- A spot is `unknown` when it has no sensor, its sensor is offline, or the sensor sent nothing for more than 2 minutes (RQ28).
- `counts` is always for all the spots, also when `status` is used.
- A wrong `status`: `400` with `status must be one of: empty, occupied, reserved, unknown`.

### `GET /api/spots/stream` – live updates (Server-Sent Events, RQ06, RQ22)

Login: –. The connection stays open. The server sends two kinds of events:

| Event | When | data |
|---|---|---|
| `snapshot` | Right after connecting | The same as `GET /api/spots`: `{ total, counts, spots }` |
| `update` | When a spot changes | `{ total, counts, spots: [only the changed spots], removed: [ids] }` |

```js
const stream = new EventSource('http://localhost:3000/api/spots/stream');
stream.addEventListener('snapshot', (e) => drawMap(JSON.parse(e.data)));
stream.addEventListener('update', (e) => updateMap(JSON.parse(e.data)));
```

The server checks the spots every second, so a change is on the map in less than 5 seconds (RQ22).
If the connection drops, the browser connects again by itself.

---

## 6. Driver: profile and history

### `GET /api/me` – my profile (RQ12)

Login: driver

```json
{ "user": { "id": "6754...", "name": "Maria Driver", "email": "maria@example.com", "carNumber": "KAB 123", "paymentMethod": "Visa ending 4242" } }
```

### `PUT /api/me` – change my profile (RQ12)

Login: driver. Body, every field optional: `{ "name", "email", "carNumber", "paymentMethod" }`.
Other fields (password, role, ids) are ignored.

Answer `200`: `{ "message": "Profile updated.", "user": { ... } }`

| Status | message |
|---|---|
| 400 | `Nothing to update. Send name, email, carNumber or paymentMethod.` |
| 400 | `Do not save a card number. Use a short name such as "Visa ending 4242".` |
| 400 | `The payment method can have at most 40 characters.` |
| 400 | a rule of the field, e.g. `Use 3 letters and 3 numbers: ABC123 or ABC 123` (nothing is saved) |
| 409 | `This email is already registered.` |

### `GET /api/reservations/mine` – my reservations (RQ13)

Login: driver. Only the reservations of the logged-in driver, newest first.

```json
{
  "reservations": [
    {
      "_id": "6755...",
      "reservationStartTime": "2026-12-12T10:00:00.000Z",
      "reservationEndTime": "2026-12-12T12:00:00.000Z",
      "reservationStatus": "Paid",
      "parkingSpotID": { "_id": "6720f1...", "spotLocation": "Lot A - Spot 01" },
      "paymentID": { "_id": "6755...", "paymentAmount": 4, "paymentStatus": "Complete", "paymentMethod": "Card", "receiptId": "RCPT-3F9A1C07D2", "cardLast4": "4242" }
    }
  ]
}
```

### `GET /api/payments/mine` – my payments (RQ13)

Login: driver. Newest first, each with the `reservationId` it belongs to.

```json
{ "payments": [ { "_id": "6755...", "paymentAmount": 4, "paymentStatus": "Complete", "receiptId": "RCPT-3F9A1C07D2", "cardLast4": "4242", "reservationId": "6755..." } ] }
```

---

## 7. Driver: reservations

A reservation is made in 3 steps (RQ08 – RQ11):

```
POST /api/reservations            -> reservation "Unpaid" + payment "Incomplete"
POST /api/payments                -> payment "Complete", receipt
POST /api/reservations/:id/confirm -> reservation "Paid"
```

An unpaid reservation is deleted after 15 minutes, so it does not block the spot.
The price is €2 per hour and it is calculated by the server, never sent by the browser.

### `POST /api/reservations` – reserve a spot (RQ08, RQ10)

Login: driver

Body:

```json
{ "spotId": "6720f1...", "startTime": "2026-12-12T10:00:00.000Z", "endTime": "2026-12-12T12:00:00.000Z" }
```

Answer `201`:

```json
{
  "message": "Reservation created. Please pay to confirm it.",
  "reservation": { "id": "6755...", "spotId": "6720f1...", "startTime": "...", "endTime": "...", "status": "Unpaid", "paymentId": "6755...", "amount": 4 }
}
```

| Status | message |
|---|---|
| 400 | `Please choose a parking spot.` |
| 400 | `Please give a start and an end time.` |
| 400 | `The end time must be after the start time.` |
| 400 | `The start time is in the past.` |
| 400 | `A reservation can be at most 24 hours.` |
| 400 | `A reservation must be at least 15 minutes.` |
| 403 | `Only drivers can reserve a spot.` |
| 404 | `Parking spot not found.` |
| 409 | `This spot is already reserved for that time.` (no double booking, also when two drivers click at the same moment) |

### `POST /api/reservations/:id/confirm` – confirm after paying (RQ09)

Login: driver. No body. Only the owner can confirm.

Answer `200`: `{ "message": "Reservation confirmed.", "reservation": { ..., "status": "Paid" } }`

| Status | message |
|---|---|
| 402 | `Please pay first to confirm the reservation.` |
| 404 | `Reservation not found.` (also for the reservation of another driver) |
| 409 | `This reservation was cancelled.` |

### `DELETE /api/reservations/:id` – cancel

Login: driver. Only the owner can cancel.

- Not paid yet: the reservation is deleted. Answer: `{ "message": "Reservation cancelled. Nothing was charged." }`
- Paid and not started yet: the reservation becomes `Cancelled` and the payment `Refunded` (full amount).

```json
{
  "message": "Reservation cancelled. Your payment was refunded.",
  "refund": { "amount": 4, "receiptId": "RCPT-3F9A1C07D2", "cardLast4": "4242", "refundedAt": "2026-12-11T15:00:00.000Z" }
}
```

| Status | message |
|---|---|
| 403 | `You can only cancel your own reservations.` |
| 404 | `Reservation not found.` |
| 409 | `This reservation is already cancelled.` |
| 409 | `This reservation has already started and can no longer be cancelled.` |

---

## 8. Driver: payments

### `POST /api/payments` – pay a reservation (RQ09, RQ11)

Login: driver. This is a mock payment: no real money moves.

Body:

```json
{ "reservationId": "6755...", "cardName": "Maria Driver", "cardNumber": "4242 4242 4242 4242", "expiry": "12/45", "cvv": "123" }
```

Answer `200`:

```json
{
  "message": "Payment successful.",
  "receipt": { "receiptId": "RCPT-3F9A1C07D2", "reservationId": "6755...", "paymentId": "6755...", "amount": 4, "cardLast4": "4242" }
}
```

Test cards: `4242 4242 4242 4242` is approved. `4000 0000 0000 0002` is always declined.

| Status | message |
|---|---|
| 400 | `Please choose a reservation to pay for.` |
| 400 | `Please enter the name on the card.`, `The card number is not valid.`, `Please enter the expiry date as MM/YY.`, `This card has expired.`, `The CVV must be 3 or 4 digits.` (all problems together in `errors`, RQ27) |
| 402 | `Your card was declined. Please try another card.` (the driver can try again) |
| 404 | `Reservation not found.` |
| 409 | `This reservation is already paid.` / `This reservation was cancelled.` |

---

## 9. Administrator: dashboard and reports

### `GET /api/admin/dashboard` (RQ18)

Login: admin

```json
{
  "occupancy": { "total": 20, "counts": { "empty": 14, "occupied": 4, "reserved": 1, "unknown": 1 }, "occupiedPercent": 20, "activeReservations": 1 },
  "revenue": { "currency": "EUR", "last24h": { "amount": 4, "payments": 1 }, "last7d": { "amount": 12, "payments": 3 }, "last30d": { "amount": 20, "payments": 5 } },
  "refunds": { "last30d": { "amount": 4, "payments": 1 } },
  "latestPayments": [ { "receiptId": "RCPT-3F9A1C07D2", "amount": 4, "paidAt": "...", "spot": "Lot A - Spot 01" } ],
  "generatedAt": "2026-12-11T15:00:00.000Z"
}
```

### `GET /api/reports?range=daily|weekly|monthly` (RQ20)

Login: admin. Usage, revenue and violations for each day, week or month.
Optional: `periods` (how many) and `end` (`YYYY-MM-DD`). The full example of the answer is in the
[README](../README.md#reports-get-apireports). A wrong `range`, `periods` or `end` gives `400`.

---

## 10. Administrator: sensors

All 4 endpoints: Login admin (RQ17). Every spot can have only one sensor.

### `GET /api/sensors` – all sensors

```json
{
  "total": 1,
  "sensors": [
    { "id": "6730...", "spotId": "6720f1...", "spotLocation": "Lot A - Spot 01", "availability": "Available", "coordinates": "34.6786,33.0413", "lastSeen": "2026-12-11T15:00:00.000Z" }
  ]
}
```

`availability` is `Available` only if the sensor is online and sent a message in the last 2 minutes, the same limit as the map (RQ28).

### `POST /api/sensors` – add a sensor

Body, one of the two:

```json
{ "spotId": "6720f1...", "coordinates": "34.6786,33.0413" }
{ "spotLocation": "Lot B - Spot 01", "coordinates": "34.6786,33.0413" }
```

With `spotLocation` a new spot is made if the name does not exist yet. `coordinates` is optional.
A new sensor starts as `Unavailable` until its first MQTT message.

Answer `201`: `{ "message": "Sensor added.", "sensor": { ... } }`

| Status | message |
|---|---|
| 400 | `The coordinates must be "latitude,longitude", e.g. 34.6786,33.0413.` |
| 400 | `Please choose a parking spot.` / `Please give the parking spot (at most 50 characters).` |
| 404 | `Parking spot not found.` |
| 409 | `This parking spot already has a sensor.` |

### `PUT /api/sensors/:id` – change a sensor

Body: `{ "coordinates": "34.68,33.04", "spotLocation": "Lot A - Spot 06" }`, one of them or both.
`"coordinates": null` removes the coordinates.

Answer `200`: `{ "message": "Sensor updated.", "sensor": { ... } }`

| Status | message |
|---|---|
| 400 | `Nothing to change: send coordinates or spotLocation.` |
| 404 | `Sensor not found.` |
| 409 | `Another parking spot already has this name.` |

### `DELETE /api/sensors/:id` – remove a sensor

The spot stays (old reservations point to it) and it is shown as `unknown` on the map.

Answer `200`: `{ "message": "Sensor removed. The spot is shown as unknown until a new sensor is added." }`.
A wrong id: `404` `Sensor not found.`

---

## 11. Administrator: violations

### `GET /api/violations?status=Unresolved` (RQ14, RQ19)

Login: admin. `status` is `Unresolved` (default), `Resolved`, `Dismissed` or `all`. Newest first.

```json
{
  "violations": [
    { "id": "6740...", "type": "Unreserved parking", "date": "2026-12-11T14:00:00.000Z", "status": "Unresolved", "note": "", "spotId": "6720f1...", "spotLocation": "Lot A - Spot 03" }
  ]
}
```

A violation is made by the backend when a sensor sees a car in a spot without a paid reservation.

### `PUT /api/violations/:id` – resolve or dismiss

Login: admin. Body: `{ "status": "Resolved", "note": "Driver paid at the desk." }` (`status` can also be `Dismissed`, the note is optional, at most 500 characters).

Answer `200`: `{ "message": "Violation resolved.", "violation": { ... } }`. The administrator who closed it is saved.

| Status | message |
|---|---|
| 400 | `Status must be Resolved or Dismissed.` |
| 400 | `The note must be text of at most 500 characters.` |
| 404 | `Violation not found.` |
| 409 | `This violation is already closed.` |

---

## 12. Sensor messages (MQTT)

The sensors do not use the REST API. They send MQTT messages to Mosquitto and the backend listens (`backend/src/services/mqttClient.js`):

| Topic | Message |
|---|---|
| `parking/spots/<parkingSpotID>/status` | JSON, e.g. `{ "sensorID": "6730...", "parkingSpotID": "6720f1...", "status": "occupied" }` (`status` is `free` or `occupied`) |
| `parking/spots/<parkingSpotID>/availability` | plain text `online` or `offline` |

Wrong messages (not JSON, a wrong spot id or another status) are ignored and written to the log.

The sensor simulator (`backend/scripts/sensor-simulator.js`) sends these messages for every sensor in the database.

---

## 13. All endpoints in one table

| Method | URL | Login | What it does | Owner |
|---|---|---|---|---|
| GET | `/api/health` | – | Server and database status | Member 3 |
| POST | `/api/auth/register` | – | New driver account | Member 3 |
| POST | `/api/auth/login` | – | Log in, get the token | Member 3 |
| GET | `/api/spots` | – | All spots with their state | Member 5 |
| GET | `/api/spots/stream` | – | Live map updates (SSE) | Member 5 |
| GET | `/api/me` | driver | My profile | Member 5 |
| PUT | `/api/me` | driver | Change my profile | Member 5 |
| GET | `/api/reservations/mine` | driver | My reservations | Member 5 |
| GET | `/api/payments/mine` | driver | My payments | Member 5 |
| POST | `/api/reservations` | driver | Reserve a spot | Member 3 |
| POST | `/api/reservations/:id/confirm` | driver | Confirm a paid reservation | Member 3 |
| DELETE | `/api/reservations/:id` | driver | Cancel (and refund) | Member 4 |
| POST | `/api/payments` | driver | Pay a reservation | Member 4 |
| GET | `/api/admin/dashboard` | admin | Occupancy and revenue | Member 5 |
| GET | `/api/reports` | admin | Daily / weekly / monthly reports | Member 5 |
| GET | `/api/sensors` | admin | All sensors | Member 3 |
| POST | `/api/sensors` | admin | Add a sensor | Member 3 |
| PUT | `/api/sensors/:id` | admin | Change a sensor | Member 3 |
| DELETE | `/api/sensors/:id` | admin | Remove a sensor | Member 3 |
| GET | `/api/violations` | admin | List violations | Member 4 |
| PUT | `/api/violations/:id` | admin | Resolve or dismiss a violation | Member 4 |

The API tests of these endpoints are in `backend/tests/` (for example `api.test.js`, `security.test.js`).
