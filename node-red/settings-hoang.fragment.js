const path = require('node:path');
const { createHoangRuntime } = require('./lib/hoang-runtime');
const { createFanRuntime } = require('./lib/fan-runtime');

/**
 * Create the functionGlobalContext entries to merge into Smart-Rack-Dashboard's settings.js.
 * Keeps Khang's adminAuth, Firebase middleware, and httpStatic untouched.
 *
 * Usage inside Smart-Rack-Dashboard/settings.js:
 *   const { createHoangNodeRedGlobals } = require('<path-to-repo>/node-red/settings-hoang.fragment');
 *   ...
 *   functionGlobalContext: {
 *       ...createHoangNodeRedGlobals(),
 *   }
 *
 * @param {{ env?: Record<string, string | undefined>, envPath?: string, commandTimeoutMs?: number }} [opts]
 */
function createHoangNodeRedGlobals(opts = {}) {
  const envPath = opts.envPath || path.resolve(__dirname, '..', '.env');
  const hoangRuntime = createHoangRuntime({
    env: opts.env,
    envPath
  });
  const fanRuntime = createFanRuntime({
    environment: hoangRuntime.defaults.environment,
    deviceId: hoangRuntime.defaults.deviceId,
    freshnessSec: hoangRuntime.defaults.fanFreshnessSec,
    commandTimeoutMs: opts.commandTimeoutMs
  });

  return {
    hoangRuntime,
    fanRuntime
  };
}

module.exports = {
  createHoangNodeRedGlobals
};
