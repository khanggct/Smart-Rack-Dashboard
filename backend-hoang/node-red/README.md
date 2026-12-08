# Node-RED integration components

Install dependencies with npm ci inside backend-hoang. Configure backend-hoang/.env from .env.example. Keep the root Node-RED package/settings/auth unchanged except for merging the globals below.

In the root settings.js load createHoangNodeRedGlobals from ./backend-hoang/node-red/settings-hoang.fragment and spread its result into the existing functionGlobalContext. Preserve the existing entries, adminAuth and Firebase middleware. Restart Node-RED to load globals.

Import flows/hoang-backend-flows.json into the existing main flow, not into an empty project. It references the existing widget IDs and MQTT config cc2e6a8e86f3633d on main ef268d4. Do not run duplicate backend imports. Review the import/deploy diff before enabling commands.

Wire the existing temperature input through hoang-nc4-ingest; retain its numeric output for the current-temperature gauge and email branch, and its structured reading output for hoang-cb1-auto. Disable the Math.random temperature inject when using real data. Wire the fan manual button to hoang-cb1-manual, mode/threshold/save widgets to hoang-cb1-settings, and from/to/history widgets to hoang-nc5-query. The included MQTT nodes publish commands and subscribe ACKs on the configured device topics. Commands must not be retained.

Update the existing chart to read each point x/y from the history array, use time on the X axis and replace action; do not use arrival time as historical measurement time. Set temperature gauges to an appropriate Celsius range (e.g. 0..60). Preserve msg._client for per-browser queries/settings drafts.

The prediction template is included in the components and separately in exports/hoang-nc11-ui-template.json: import it once only. Configure workerUrl to an address reachable from the browser; localhost is correct only on the same machine. Match the Worker host/port/CORS origin and run npm run dev:ai in backend-hoang.

Root Firebase authorization and device identity are owned by the group integration. Internal data functions are not public endpoints; authenticate/authorize control requests before invoking them. RFID here provides database operations only (getCardByUid returns record/null, never an unlock decision). No changes to the root RFID/servo/Telegram implementation are included.

Verified: source unit 68/68, integration 29/29, isolated Atlas runtime QA. Not verified: full deployment in the Node-RED editor/browser, broker-to-real-ESP32 execution, real relay or firmware compilation. These are release limits, not PASS results.
