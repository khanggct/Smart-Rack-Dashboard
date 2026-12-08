# Node-RED integration

Root settings.js already loads createHoangNodeRedGlobals from this directory; the default environment path is the root .env. Existing Firebase middleware, editor authentication and login files remain in place.

Root flows.json already contains and wires the CB1/NC4/NC5/NC11 components to the group's widgets. Do not import flows/hoang-backend-flows.json or exports/hoang-nc11-ui-template.json again: these are reusable exports, not additional deployments.

Temperature MQTT feeds validation/storage, the existing numeric gauge/email branch and Auto evaluation. The random temperature inject is disabled. Fan controls, settings drafts and history inputs connect to the backend; the chart uses measured timestamps. Commands are non-retained; ESP32 ACKs update fan state and activity history.

Run npm ci at the repository root, configure .env, then launch the group's Node-RED installation with node-red --userDir . --settings settings.js. Keep the existing credential store private. The runtime and all palette node types in the original group flow must be installed on the deployment machine.

MQTT defaults match main: HiveMQ Public, port 1883, no TLS. Match APP_ENV and DEFAULT_DEVICE_ID with esp/fan_control.h. Firmware status uses smart-rack/<environment>/<deviceId>/status. The original global status widget is preserved and is not proof of a scoped device heartbeat; coordinate status wiring before hardware acceptance.

Start npm run dev:ai separately. Set workerUrl in the NC11 template to a browser-reachable address and match Worker bind address/port/CORS. Localhost assumes browser and Worker run on the same machine. Use HTTPS/reverse proxy when required by deployment.

RFID database access is available through hoangRuntime.getRfidService() server-side, after the group's authorization checks. RFID UI, Firebase verifier, scan/permission/servo logic and notifications are preserved teammate responsibilities.

Software regression/import/flow-reference checks do not certify browser deployment or actual broker-to-device operation. Firmware compilation and physical relay acceptance remain pending.
