# Demo rehearsal and submission checklist (week 9)

Smart Parking Management System, CSE410 Group 4. Written by Michalis Koutoumbas (Member 5).
Final submission: **20 December 2026**.

This file explains how to rehearse the demo, how to make the submission package, and what must be checked before
it is submitted. The spoken demo script and the user manual are Member 2's documents; this file only covers the
tools that help the presenters rehearse and the package that is handed in.

## 1. Who provides what (week 9 plan)

| Member | Week 9 task | Goes into the package as |
|---|---|---|
| Member 1 (Maria) | UI freeze, screenshots for the final documentation | screenshots in the final report |
| Member 2 (Stefania) | User manual and demo script | `reports/` (the documents), and the demo script is followed on the day |
| Member 3 (Giorgos) | Final API documentation and setup/run instructions | committed in the repository, so in `source/` |
| Member 4 (Fytos) | Final database seed, release tag **v1.0**, backup of the repository and the database | the package is made **from the v1.0 tag** |
| Member 5 (Michalis) | Demo rehearsal, package the deliverables, submit | this file, `npm run demo`, `release/package-deliverables.js` |

## 2. Rehearsing the demo

### 2.1 Start everything with one command

No MongoDB, Mosquitto or `.env` file is needed. The command starts an empty database, an MQTT broker, the real
backend and the frontend, with 10 parking spots, an administrator and a driver account.

```
cd backend && npm install
cd ../e2e && npm install
npm run demo
```

Then open **http://localhost:5500/login.html**. The accounts are printed when the demo starts:

| Role | Email | Password |
|---|---|---|
| Administrator | `e2e.admin@parking.test` | `E2eAdmin2026` |
| Driver | `demo.driver@parking.test` | `DemoDriver2026` |

These are demo accounts in a database that only exists while the demo runs. Everything is deleted when it stops.
Port 3000 must be free (stop the backend if it was started with `npm start`). Another web port can be chosen with
`DEMO_WEB_PORT=8080 npm run demo`.

### 2.2 Play the sensors from the keyboard

There is no ESP32 at the presentation, so the presenter types commands in the terminal instead. Each command sends
the same MQTT message that a real sensor sends, so the maps change live:

| Command | What happens on the screen |
|---|---|
| `park 4` | a car arrives: Spot 04 becomes occupied (a violation appears if nobody booked it) |
| `leave 4` | the car leaves: Spot 04 becomes free |
| `offline 9` | the sensor stops: Spot 09 shows Unknown |
| `online 9` | the sensor comes back |
| `status` | lists all spots in the terminal |
| `help` / `quit` | the list of commands / stop the demo and delete its data |

A mistake (for example `park 40`) gets a clear answer and nothing is sent.

### 2.3 The automated rehearsal

`e2e/tests/demo-rehearsal.e2e.test.js` plays the whole demo story in two browser windows (a driver and an
administrator) and fails if any step breaks or is too slow. It runs with the other E2E tests on every push:

1. The administrator logs in: dashboard with 10 free spots.
2. The driver logs in: the map shows 10 free spots.
3. The driver reserves Spot 02 and pays €4.00: receipt.
4. Presenter `park 2`: the driver arrives, both maps show Spot 02 occupied.
5. Presenter `park 7`: a car without a booking, a violation appears.
6. The administrator resolves the violation with a note.
7. Presenter `offline 9`: the sensor stops, Spot 09 shows Unknown.
8. The dashboard and the reports show €4.00 and 1 violation.
9. Both log out.

Every run writes the time of each step to `e2e/test-results/demo-rehearsal.md`. In the last run the whole story
took 3.5 seconds and the slowest step 1.1 seconds; every live step must stay under 5 seconds (RQ22).

| Test | What it checks |
|---|---|
| TC-MK100 | the presenter commands are understood, and mistakes get a clear answer |
| TC-MK101 | one command starts the demo with 10 spots and the demo accounts, and the commands move the cars |
| TC-MK102 | the whole demo story above works in order on the driver and administrator screens |
| TC-MK103 | no JavaScript errors, and every live step is fast enough for the audience |

## 3. Making the submission package

`release/package-deliverables.js` makes one zip from the **v1.0 tag** (not from the files on someone's computer),
adds the final documents, and checks the result:

```
cd release
node package-deliverables.js --reports "C:\path\to\final documents"
```

| Option | Default | Meaning |
|---|---|---|
| `--ref` | `v1.0` | the tag, branch or commit to package |
| `--reports` | (none) | a folder with the final report, user manual and other documents (`.docx`, `.pdf`, `.pptx`, `.md`, images, `.mp4`) |
| `--out` | `release/dist` | where the zip is written (this folder is not committed) |

The zip `F2026_Group4-v1.0.zip` contains:

- `source/`: every committed file of the tag, exactly as in git.
- `reports/`: the final documents (Word lock files such as `~$report.docx` are left out).
- `MANIFEST.md`: the tag, the commit, the date, the list of files and how to install and run the system.
- `SHA256SUMS.txt`: a checksum of every file, so anyone can check that nothing changed.

Before the zip is written, the tool **refuses** to continue if:

- a required file is missing (the README, the CI workflow, the backend and frontend `package.json` files, the seed
  scripts, `backend/.env.example`, the traceability matrix, the test report or the performance report);
- the tag contains a `.env` file, `node_modules`, log files, database files or private keys;
- any committed file is larger than 10 MB (the documents in `reports/` have no limit, so a demo video is fine).

After writing it, it opens the zip again and checks every file. `release/tests/package.test.js` tests the tool
(TC-MK104 to TC-MK108), including that the source in the zip is byte for byte the committed code.

If v1.0 does not exist yet, the tool says so. To try it before then, use `--ref main`.

## 4. Checklist before submitting on 20 December

- [ ] Member 4 has created the **v1.0** tag on `main` and pushed it.
- [ ] GitHub Actions is green on the v1.0 commit (backend, frontend and E2E jobs).
- [ ] `npm run demo` was rehearsed once with Member 2's demo script, on the computer used for the presentation.
- [ ] The final documents are in one folder: final report (with Member 1's screenshots), user manual, demo script.
- [ ] `node package-deliverables.js --reports <folder>` finished with "Package ready" and no problems.
- [ ] The zip was opened once on another computer, and `MANIFEST.md` shows the v1.0 commit.
- [ ] Every member has their weekly commit links and GitHub ID ready.
- [ ] The zip is uploaded to the course page before 20 December.
