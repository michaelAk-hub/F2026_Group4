# Performance test results

Member 4's contribution for Week 8. Two tests: a load test of the availability map and a sensor-to-screen latency test.

## 1. What was tested

| Test case | Requirement | What it checks | Target |
|---|---|---|---|
| TC-PERF-01 | RQ21 | `GET /api/spots` with up to 100 concurrent users | Response time of 2 seconds or less |
| TC-PERF-02 | RQ22 | Time from a sensor message to the change appearing on the map | 5 seconds or less |

These test cases test the following requirements:

- **RQ21:** The system shall respond to availability/map requests within less or equal to 2 seconds for up to 100 concurrent users under normal load.
- **RQ22:** The system shall update the displayed availability map within less or equal to 5 seconds of receiving a sensor status update.

## 2. Summary

| Test | Result | Target | Verdict |
|---|---|---|---|
| TC-PERF-01: 100 concurrent users | Average **157 ms**, 99% of requests under **238 ms**, slowest **290 ms** | 2000 ms | **PASS** (about 13 times faster than the limit on average) |
| TC-PERF-02: sensor to screen, 50 samples | Average **492 ms**, 95th percentile **1016 ms**, slowest **1018 ms**, no sample without an answer | 5000 ms | **PASS** (about 5 times faster than the limit in the worst case) |

## 3. Test environment

| Item | Value |
|---|---|
| Date | 06/12/2026 |
| Computer Hardware | AMD Ryzen 7 7730U (2.0 GHz) CPU, 16GB RAM  |
| Operating system | Windows 11 |
| Node.js version | v26.13.0 |
| MongoDB | Local installation on the same computer |
| MQTT broker | Mosquitto on the same computer |
| Number of parking spots in the database | 100 |
| Sensor simulator during the load test | Running |
| Sensor simulator during the latency test | Stopped (so that no other messages disturb the measurement) |
| API rate limit during the tests | Raised for the test at 1000000 per 15 minutes. The default is 1000 requests per 15 minutes for each IP address, which would have answered almost every request of the load test with 429. |

Everything ran on one computer, and the test tools connect to `localhost`.

## 4. Test 1: load test (TC-PERF-01, RQ21)

### 4.1 Method

The tool is [autocannon](https://github.com/mcollina/autocannon). Each run keeps a fixed number of connections open for 30 seconds. Every connection sends a new request to `GET /api/spots` the moment the previous one is answered. `GET /api/spots` needs no login.

```
npx autocannon -c 10  -d 30 http://localhost:3000/api/spots
npx autocannon -c 50  -d 30 http://localhost:3000/api/spots
npx autocannon -c 100 -d 30 http://localhost:3000/api/spots
```

### 4.2 Results

| Connections | Average | 50% | 97.5% | 99% | Slowest | Requests per second (average) | Requests in 30 s |
|---|---|---|---|---|---|---|---|
| 10 | 11.39 ms | 11 ms | 19 ms | 21 ms | 35 ms | 843 | about 25,000 |
| 50 | 61.77 ms | 59 ms | 84 ms | 88 ms | 101 ms | 803 | about 24,000 |
| **100** | **156.96 ms** | 152 ms | 225 ms | 238 ms | 290 ms | 634 | about 19,000 |

The output of autocannon did not list any errors or non-2xx responses in any run.

### 4.3 Observations

- **RQ21 is met with a large margin.** With 100 connections the average response took 157 ms and the slowest took 290 ms, against a limit of 2000 ms.
- **The server was working at its limit in every run.** The number of requests per second stays roughly the same (about 630 to 840) while the number of connections grows, and the response time grows in proportion. For example, 100 connections divided by 634 requests per second is 158 ms, which is what was measured. So the extra time is requests waiting in line for the one Node.js process, not requests failing.
- **The test is much harder than real use.** A real user does not send a new request the moment the last one is answered, and the map receives its changes through the live stream (`/api/spots/stream`) and does not poll. 100 real users would send far fewer requests than the 634 per second that were handled here.
- **Each response is about 13 KB** (250 MB read for about 19,000 requests).

## 5. Test 2: sensor-to-screen latency (TC-PERF-02, RQ22)

### 5.1 Method

The script `backend/scripts/latency-test.js` imitates a sensor and a browser:

1. It opens the live stream of the map (`GET /api/spots/stream`), the same way the browser does.
2. It starts a stopwatch and sends a sensor message for one parking spot to Mosquitto, in the same format as the sensor simulator.
3. It stops the stopwatch when the stream reports that this spot changed to the new state.
4. It waits 2 seconds, then repeats with the opposite state (`occupied`, `free`, `occupied`, and so on), so that every message is a real change. It did this 50 times.

The measured time covers the whole path: Mosquitto, the API, the database update, and the live stream. This also shows that the database is updated within 5 seconds of a sensor message.

```
node scripts/latency-test.js 50
```

### 5.2 Results

| Minimum | Average | 95th percentile | Slowest | Samples without an answer | Limit | Result |
|---|---|---|---|---|---|---|
| 3 ms | 492 ms | 1016 ms | 1018 ms | 0 | 5000 ms | **PASS** |

All 50 samples are listed in the appendix.

### 5.3 Observations

- **RQ22 is met with a large margin.** The slowest of 50 samples took 1018 ms, against a limit of 5000 ms.
- **The times fall into two groups.** 26 samples took between 3 and 21 ms, and 24 samples took between 1002 and 1018 ms. The live stream checks the database once per second, so a change is either picked up by the check that is just about to happen, or it waits for the next check, which is about one second later (plus a few milliseconds of work).
- **Why the groups are so sharp:** The test waits a whole number of seconds (2 seconds) after each answer, so it stays in step with the server's one-second check, and its messages always arrive close to the same point of the cycle. Real sensors send at random moments, so real delays are spread between 0 and about 1 second, with an average of about 0.5 seconds, which is close to the measured average of 492 ms. The slowest measured time, 1018 ms, is the realistic worst case in either situation.

## 6. Conclusion

Both performance requirements are met on the test computer. The map responds to 100 concurrent users in 157 ms on average (RQ21, limit 2 s), and a sensor change reaches the map in at most about 1 second (RQ22, limit 5 s).

## 7. Limitations

- The tests ran on one computer, with the API, MongoDB, Mosquitto and the test tools together, and the connection was `localhost`. A network between the user and the server would add time.
- The load test covered `GET /api/spots` only. It did not test 100 open live streams, or the reservation and payment routes.
- The latency test used one parking spot and one sensor at a time. It did not test many sensors sending at once.
- The API rate limit was raised for the test. In normal use one IP address is limited to 1000 requests per 15 minutes.
- The tests ran once, and the numbers will differ a little between runs and between computers.

## 8. How to repeat the tests

1. Start MongoDB, Mosquitto and the API. Create the spots with `node scripts/seed-sensors.js 100`.
2. Raise the rate limit in the terminal the API is started from (Command Prompt: `set API_RATE_LIMIT=1000000`, PowerShell: `$env:API_RATE_LIMIT=1000000`), then `npm start`. Check with `curl.exe -i http://localhost:3000/api/spots` that the line `RateLimit-Policy` shows the new value.
3. Run the three autocannon commands from section 4.1, and check that the output shows no errors and no non-2xx responses.
4. Stop the sensor simulator, then run `node scripts/latency-test.js 50`.
5. Resolve or dismiss the violations that the test created (a spot that becomes occupied without a paid reservation creates one).

## Appendix: all latency samples (TC-PERF-02)

| Sample | Sent | Map shows | Time |
|---|---|---|---|
| 1 | occupied | occupied | 1015 ms |
| 2 | free | empty | 6 ms |
| 3 | occupied | occupied | 1015 ms |
| 4 | free | empty | 5 ms |
| 5 | occupied | occupied | 1011 ms |
| 6 | free | empty | 1007 ms |
| 7 | occupied | occupied | 1014 ms |
| 8 | free | empty | 21 ms |
| 9 | occupied | occupied | 1015 ms |
| 10 | free | empty | 1014 ms |
| 11 | occupied | occupied | 6 ms |
| 12 | free | empty | 1011 ms |
| 13 | occupied | occupied | 4 ms |
| 14 | free | empty | 1005 ms |
| 15 | occupied | occupied | 1016 ms |
| 16 | free | empty | 18 ms |
| 17 | occupied | occupied | 5 ms |
| 18 | free | empty | 17 ms |
| 19 | occupied | occupied | 19 ms |
| 20 | free | empty | 18 ms |
| 21 | occupied | occupied | 18 ms |
| 22 | free | empty | 18 ms |
| 23 | occupied | occupied | 1012 ms |
| 24 | free | empty | 18 ms |
| 25 | occupied | occupied | 1015 ms |
| 26 | free | empty | 5 ms |
| 27 | occupied | occupied | 1002 ms |
| 28 | free | empty | 1018 ms |
| 29 | occupied | occupied | 3 ms |
| 30 | free | empty | 1005 ms |
| 31 | occupied | occupied | 17 ms |
| 32 | free | empty | 18 ms |
| 33 | occupied | occupied | 7 ms |
| 34 | free | empty | 1008 ms |
| 35 | occupied | occupied | 6 ms |
| 36 | free | empty | 1014 ms |
| 37 | occupied | occupied | 4 ms |
| 38 | free | empty | 19 ms |
| 39 | occupied | occupied | 1016 ms |
| 40 | free | empty | 1012 ms |
| 41 | occupied | occupied | 1015 ms |
| 42 | free | empty | 1016 ms |
| 43 | occupied | occupied | 1015 ms |
| 44 | free | empty | 4 ms |
| 45 | occupied | occupied | 19 ms |
| 46 | free | empty | 18 ms |
| 47 | occupied | occupied | 1011 ms |
| 48 | free | empty | 19 ms |
| 49 | occupied | occupied | 1017 ms |
| 50 | free | empty | 5 ms |
