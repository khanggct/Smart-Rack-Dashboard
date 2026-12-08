# Smart Rack shared backend

Copy this folder into the group Node-RED repository as `backend-hoang/`. Do not replace the Node-RED root `package.json`, `settings.js`, `auth/` or `flows.json`.

This handoff contains completed backend modules. Wiring them into the group UI/MQTT/authentication and testing real hardware remain separate integration work. This folder has not been pushed to GitHub.

## Setup

Use Node.js >=20.19.0. Run `npm ci` in this folder. If `.env` does not exist, copy `.env.example` to `.env` and fill in MongoDB connection settings. Never commit `.env`.

Run `npm run check:env` and `npm run db:check` to check configuration/connectivity. `npm run db:indexes` creates missing collections/indexes and checks validators; it writes metadata, so run it only on the agreed target database. Existing incompatible RFID schemas require a separately reviewed migration; no migration or seed is bundled here.

## Modules for Node-RED server-side integration

- `shared/db/rack-repository.js`: save temperature/events and read/update fan settings.
- `shared/db/history-queries.js`: temperature history and activity history queries.
- `shared/logic/fan-control.js`: pure Manual/Auto decisions; the caller must implement MQTT commands, pending ACK and timeout handling.
- `shared/logic/rfid-service.js`: `createRfidService({ db })`, providing createCard/listCards/updateCard/getCardByUid. UID is a string, normalized uppercase hex; names use `userName`, permission is boolean. Edit by MongoDB `id`. getCardByUid returns a record or null, never an access decision. No delete API is provided. See [RFID database contract](RFID-DATABASE.md).

Use a persistent MongoDB connection and import these modules in the Node-RED server process. Browser UI must not receive MongoDB credentials. Firebase-verified admin/device authorization must run before calling the services; these internal functions are not public endpoints.

## AI Worker

Run `npm run dev:ai` in this folder; `npm run predict:once` runs one prediction. Predictions are emitted as `prediction:update`, held in RAM, and not written to MongoDB. The browser template and backend flow components are bundled under node-red; deployment wiring is described in node-red/README.md.

Default bind host `127.0.0.1` and localhost browser URLs assume the same machine. Agree on the actual server hostname, HTTPS/reverse proxy, browser-visible Worker URL and CORS origin before using another machine. A separate read-only Atlas user for this process still needs end-to-end verification.

## Scope of this export

Personal tests, QA clients, fixtures, migration tools, reports, plans, hardware sketches and unmerged Node-RED examples are excluded. The source project retains them locally; this package has no test/QA scripts pointing to excluded files. End-to-end integration is not claimed complete.

## Ownership clarified on 2026-12-08

Hoang owns CB1/NC4/NC5/NC11 and the additional RFID database layer only. Khang owns CB3/NC3/NC6/NC9 and all RFID scan, login, access decision, servo and Telegram integration. Storing/returning permission is a database operation; interpreting it to open a lock is outside this package.

## Release scope — 2026-12-08

Source QA: 68/68 unit tests passed, 29/29 integration tests passed (Atlas and Socket.IO), and isolated Node-RED runtime QA on Atlas passed after fixing device isolation and dispatch/audit ordering. Tests and personal QA scripts remain local per the handoff scope.

Included Node-RED files are importable backend components, not a replacement for the root flows/settings. See [integration instructions](node-red/README.md). End-to-end browser/ESP32 acceptance is still pending. Firmware and the full merged flow candidate are intentionally excluded; firmware still needs strict command validation, duplicate ACK handling, compilation and real-board verification. Root Firebase/Telegram/RFID logic is unchanged.
