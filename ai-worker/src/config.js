const dns = require("node:dns");
const path = require('node:path');
const dotenv = require('dotenv');

dns.setServers(["1.1.1.1", "1.0.0.1"]);
function loadWorkerEnv() {
  dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
}

function parseUtcDate(value) {
  if (!(value instanceof Date) && (typeof value !== 'string' || !value.trim())) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function readWorkerConfig(env = process.env) {
  if (env === process.env) loadWorkerEnv();
  function number(key, fallback) {
    const n = env[key] ? Number(env[key]) : fallback;
    if (!Number.isInteger(n) || n <= 0) throw new Error('Invalid ' + key);
    return n;
  }
  const config = {
    host: env.AI_WORKER_HOST || '127.0.0.1',
    port: number('AI_WORKER_PORT', 3001),
    corsOrigin: env.AI_WORKER_CORS_ORIGIN || 'http://127.0.0.1:1880',
    deviceId: env.DEFAULT_DEVICE_ID || 'rack-01',
    intervalMs: number('AI_PREDICT_INTERVAL_MS', 300000),
    minSamples: number('AI_MIN_SAMPLES', 30),
    maxSamples: number('AI_MAX_SAMPLES', 60),
    freshnessSec: number('AI_DATA_FRESHNESS_SEC', 60),
    historyWindowMin: number('AI_HISTORY_WINDOW_MIN', 30)
  };
  const origin = new URL(config.corsOrigin);
  if (!['http:', 'https:'].includes(origin.protocol) || origin.pathname !== '/' || origin.search || origin.hash || config.port > 65535) throw new Error('Invalid Worker port or CORS origin');
  return config;
}
module.exports = { loadWorkerEnv, parseUtcDate, readWorkerConfig };
