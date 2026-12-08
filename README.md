# Smart Rack Dashboard

This branch follows the group's main layout. Node-RED uses the root flows.json, settings.js, package.json, auth/ and public/; the shared ESP32 sketch stays in esp/. Hoang's backend modules are integrated at the root, without a second backend-hoang package.

## Layout

- esp/: shared group sketch plus GPIO33 fan module (HIGH on, LOW off).
- shared/: MongoDB schemas/repositories, history queries, fan decisions and RFID database operations.
- ai-worker/: independent Linear Regression scheduler and Socket.IO server.
- shared/runtime/: server-side helpers loaded by settings.js. The only deployed Node-RED flow is root flows.json; no extra imports are needed.

## Setup

Use Node.js >=20.19.0. Run npm ci at the root. Keep your existing .env locally, or create one with the variable names below and fill private values locally. No environment files, including examples, are published. Preserve the group's Firebase configuration and Node-RED credentials. Never commit .env, auth/.env, flows_cred.json or esp/wifi_secrets.h.

The backend uses MONGODB_URI; the Worker exclusively uses MONGODB_AI_URI with the standard read role on MONGODB_DB_NAME. Configure a dedicated Atlas Database User with read on that database and allow the deployment host in Atlas Network Access. Database validators/indexes must already be provisioned on the agreed database. Private provisioning and QA tools are kept locally and are not distributed in this repository. Incompatible existing collections require a separately reviewed migration.

Launch the group's installed Node-RED using node-red --userDir . --settings settings.js, and run npm run dev:ai in another terminal. The root package preserves main dependencies and adds MongoDB/Socket.IO; it does not bundle the Node-RED runtime or fix unrelated missing palette nodes in the original flow.

See [RFID database contract](RFID-DATABASE.md) and [ESP32 integration](esp/README.md). Match firmware environment/device ID, MQTT topics, browser-visible Worker URL and CORS origin to deployment.

## Ownership and acceptance

Hoang owns CB1, NC4, NC5, NC11 and the RFID database layer only. RFID APIs create/list/update/get by UID; they do not decide access or control a servo. Teammates retain their RFID/Firebase/servo/notification modules.

Before this layout refactor, source QA passed 72 unit and 29 integration tests. The dedicated AI read account and live Worker/Socket.IO connection/reconnection were verified on QA. stale_data for old samples is expected; predictions are never stored in MongoDB. Private tests, fixtures, reports and secrets remain local.

Firmware is source for integration. Windows Application Control blocked compilation in the agent environment. No binary, board upload, physical relay test or complete browser/device acceptance is claimed. Preserved teammate behavior is not certified by this refactor.

## Layout refactor verification — 2026-12-08

The new root layout passed 75/75 local unit checks (including root settings/imports, flow references and preservation of teammate sources), plus 7/7 local Worker/Socket.IO lifecycle integration tests. npm ci --ignore-scripts succeeded against the merged lockfile; dependency install hooks and a complete Node-RED/browser deployment were not exercised. Private tests use local fixtures and are excluded from Git. Atlas checks were not rerun in this checkout; no .env credentials were copied. The earlier live read-only verification remains historical evidence. Firmware compilation and physical testing remain pending.

## Local environment variables

Required: APP_ENV, DEFAULT_DEVICE_ID, DEFAULT_SOURCE, APP_TIMEZONE, AI_WORKER_PORT, AI_WORKER_CORS_ORIGIN, MONGODB_URI, MONGODB_DB_NAME. AI Worker additionally requires MONGODB_AI_URI (dedicated reader). The group authentication uses PROJECT_ID (root .env or existing auth/.env). Typical local settings: APP_ENV=qa, APP_TIMEZONE=Asia/Ho_Chi_Minh, AI_WORKER_PORT=3001, AI_WORKER_CORS_ORIGIN=http://localhost:1880. Match DEFAULT_DEVICE_ID and DEFAULT_SOURCE to the actual input; use measured for real sensor readings. Optional AI_WORKER_HOST, AI_PREDICT_INTERVAL_MS, AI_MIN_SAMPLES, AI_MAX_SAMPLES, AI_DATA_FRESHNESS_SEC and AI_HISTORY_WINDOW_MIN retain code defaults when unset. Backend optional fan defaults are FAN_ON_THRESHOLD_C, FAN_OFF_THRESHOLD_C and FAN_DATA_FRESHNESS_SEC. Obtain MongoDB credentials privately; never put them in flow JSON or browser code.

Node-RED integration uses only root flows.json and settings.js, with server helpers under shared/runtime/. Do not import the private node-red/ exports again. Removing the old node-red/ folder from the deployment does not remove required runtime code. For deployment, set the NC11 template workerUrl to the browser-reachable Worker address and match CORS. Firmware scoped status and the original global status widget still require group coordination.
