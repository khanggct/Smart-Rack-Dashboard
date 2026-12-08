const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');
const { ENVIRONMENTS, TEMPERATURE_SOURCES } = require('../contracts/schemas');

const REQUIRED_VARS = [
  'APP_ENV',
  'DEFAULT_DEVICE_ID',
  'DEFAULT_SOURCE',
  'APP_TIMEZONE',
  'AI_WORKER_PORT',
  'AI_WORKER_CORS_ORIGIN',
  'MONGODB_URI',
  'MONGODB_DB_NAME'
];

const SECRET_KEYS = new Set(['MONGODB_URI', 'MONGODB_AI_URI']);

/**
 * Load environment variables from an explicit .env file if it exists.
 * @param {string} [envPath]
 * @returns {{ loaded: boolean, path: string }}
 */
function loadEnvFile(envPath = path.resolve(process.cwd(), '.env')) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
    return { loaded: true, path: envPath };
  }
  return { loaded: false, path: envPath };
}

/**
 * Validate numeric integer environment variable within optional bounds.
 * @param {Record<string, string | undefined>} env
 * @param {string} key
 * @param {{ min?: number, max?: number, defaultValue?: number }} [opts]
 * @returns {{ value: number | null, error: string | null }}
 */
function parseIntEnv(env, key, opts = {}) {
  const raw = env[key];
  if (raw === undefined || raw === '') {
    if (opts.defaultValue !== undefined) {
      return { value: opts.defaultValue, error: null };
    }
    return { value: null, error: `Missing integer env var: ${key}` };
  }
  const num = Number(raw);
  if (!Number.isInteger(num)) {
    return { value: null, error: `Invalid integer for ${key}` };
  }
  if (opts.min !== undefined && num < opts.min) {
    return { value: null, error: `${key} must be >= ${opts.min}` };
  }
  if (opts.max !== undefined && num > opts.max) {
    return { value: null, error: `${key} must be <= ${opts.max}` };
  }
  return { value: num, error: null };
}

/**
 * Validate URL-like environment variable.
 * @param {string | undefined} raw
 * @param {string} key
 * @param {string[]} allowedProtocols
 * @returns {string | null} Error message or null if valid.
 */
function validateUrlProtocol(raw, key, allowedProtocols) {
  if (!raw || typeof raw !== 'string') {
    return `Missing URL env var: ${key}`;
  }
  try {
    const parsed = new URL(raw);
    if (!allowedProtocols.includes(parsed.protocol)) {
      return `${key} must use one of protocols: ${allowedProtocols.join(', ')}`;
    }
    return null;
  } catch {
    return `Invalid URL format for ${key}`;
  }
}

/**
 * Validate configuration from an env object without exposing secrets.
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ ok: boolean, errors: string[], warnings: string[], config: object }}
 */
function validateConfig(env = process.env) {
  const errors = [];
  const warnings = [];

  for (const key of REQUIRED_VARS) {
    if (!env[key] || String(env[key]).trim() === '') {
      errors.push(`Missing required environment variable: ${key}`);
    }
  }

  if (env.APP_ENV && !ENVIRONMENTS.includes(env.APP_ENV)) {
    errors.push(`APP_ENV must be one of: ${ENVIRONMENTS.join(', ')}`);
  }

  if (env.DEFAULT_SOURCE && !TEMPERATURE_SOURCES.includes(env.DEFAULT_SOURCE)) {
    errors.push(`DEFAULT_SOURCE must be one of: ${TEMPERATURE_SOURCES.join(', ')}`);
  }

  const portResult = parseIntEnv(env, 'AI_WORKER_PORT', { min: 1, max: 65535 });
  if (portResult.error && env.AI_WORKER_PORT) {
    errors.push(portResult.error);
  }

  if (env.AI_WORKER_CORS_ORIGIN) {
    const corsErr = validateUrlProtocol(env.AI_WORKER_CORS_ORIGIN, 'AI_WORKER_CORS_ORIGIN', ['http:', 'https:']);
    if (corsErr) {
      errors.push(corsErr);
    } else {
      const parsedCors = new URL(env.AI_WORKER_CORS_ORIGIN);
      if (parsedCors.pathname !== '/' || parsedCors.search !== '' || parsedCors.hash !== '') {
        errors.push('AI_WORKER_CORS_ORIGIN must be an origin without path, query, or hash (e.g. http://localhost:1880)');
      }
    }
  }

  if (env.MONGODB_URI) {
    const uriErr = validateUrlProtocol(env.MONGODB_URI, 'MONGODB_URI', ['mongodb:', 'mongodb+srv:']);
    if (uriErr) {
      errors.push(uriErr);
    } else if (env.MONGODB_URI.includes('replace_user') || env.MONGODB_URI.includes('replace_password')) {
      warnings.push('MONGODB_URI still contains placeholder credentials.');
    }
  }

  const onThresh = parseIntEnv(env, 'FAN_ON_THRESHOLD_C', { defaultValue: 30 });
  const offThresh = parseIntEnv(env, 'FAN_OFF_THRESHOLD_C', { defaultValue: 28 });
  if (onThresh.error) errors.push(onThresh.error);
  if (offThresh.error) errors.push(offThresh.error);
  if (onThresh.value !== null && offThresh.value !== null && offThresh.value >= onThresh.value) {
    errors.push('FAN_OFF_THRESHOLD_C must be strictly less than FAN_ON_THRESHOLD_C');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    config: {
      appEnv: env.APP_ENV || null,
      deviceId: env.DEFAULT_DEVICE_ID || null,
      source: env.DEFAULT_SOURCE || null,
      timezone: env.APP_TIMEZONE || null,
      aiWorkerPort: portResult.value,
      aiWorkerCorsOrigin: env.AI_WORKER_CORS_ORIGIN || null,
      mongoDbName: env.MONGODB_DB_NAME || null,
      fanOnThresholdC: onThresh.value,
      fanOffThresholdC: offThresh.value
    }
  };
}

/**
 * Redact sensitive values for safe logging.
 * @param {string} key
 * @param {string | undefined} value
 * @returns {string}
 */
function maskSecret(key, value) {
  if (!value) return '<unset>';
  if (SECRET_KEYS.has(key)) return '<redacted>';
  return String(value);
}

module.exports = {
  REQUIRED_VARS,
  loadEnvFile,
  validateConfig,
  maskSecret
};
