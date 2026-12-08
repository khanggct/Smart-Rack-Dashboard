const { COLLECTIONS, ENVIRONMENTS } = require('../contracts/schemas');
const {
  validateTemperatureReading,
  validateActivityEvent,
  validateDeviceSettings
} = require('../validation/validators');

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_RETRY_DELAY_MS = 150;

/**
 * Determine whether a MongoDB error is likely transient (network/timeout) and safe to retry.
 * Never retries schema validation (121) or duplicate key (11000).
 * @param {any} err
 * @returns {boolean}
 */
function isTransientMongoError(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.code === 11000 || err.code === 121) return false;
  const name = String(err.name || '');
  const msg = String(err.message || '');
  return (
    name === 'MongoNetworkError' ||
    name === 'MongoServerSelectionError' ||
    name === 'MongoNetworkTimeoutError' ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('timed out')
  );
}

/**
 * Retry a DB operation up to maxRetries times on transient errors.
 * @template T
 * @param {() => Promise<T>} fn
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [opts]
 * @returns {Promise<T>}
 */
async function withRetry(fn, opts = {}) {
  const maxRetries = opts.maxRetries ?? DEFAULT_MAX_RETRIES;
  const retryDelayMs = opts.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  let lastError;

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isTransientMongoError(err) || attempt >= maxRetries) {
        throw err;
      }
      if (retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
      }
    }
  }

  throw lastError;
}

/**
 * Validate and save a temperature reading to MongoDB (idempotent on duplicate messageId).
 * @param {import('mongodb').Db} db
 * @param {unknown} input
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [opts]
 */
async function saveTemperatureReading(db, input, opts = {}) {
  const checked = validateTemperatureReading(input);
  if (!checked.ok) {
    return {
      ok: false,
      inserted: false,
      duplicate: false,
      errorCode: 'VALIDATION_ERROR',
      errors: checked.errors
    };
  }

  const col = db.collection(COLLECTIONS.TEMPERATURE_READINGS);
  try {
    const res = await withRetry(() => col.insertOne(checked.value), opts);
    return {
      ok: true,
      inserted: true,
      duplicate: false,
      insertedId: res.insertedId,
      record: checked.value
    };
  } catch (err) {
    if (err && err.code === 11000) {
      return {
        ok: true,
        inserted: false,
        duplicate: true,
        messageId: checked.value.messageId
      };
    }
    return {
      ok: false,
      inserted: false,
      duplicate: false,
      errorCode: 'DB_ERROR',
      message: err instanceof Error ? err.message : String(err)
    };
  }
}

/**
 * Validate and save an activity event to MongoDB (idempotent on duplicate eventId).
 * @param {import('mongodb').Db} db
 * @param {unknown} input
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [opts]
 */
async function saveActivityEvent(db, input, opts = {}) {
  const checked = validateActivityEvent(input);
  if (!checked.ok) {
    return {
      ok: false,
      inserted: false,
      duplicate: false,
      errorCode: 'VALIDATION_ERROR',
      errors: checked.errors
    };
  }

  const col = db.collection(COLLECTIONS.ACTIVITY_EVENTS);
  try {
    const res = await withRetry(() => col.insertOne(checked.value), opts);
    return {
      ok: true,
      inserted: true,
      duplicate: false,
      insertedId: res.insertedId,
      record: checked.value
    };
  } catch (err) {
    if (err && err.code === 11000) {
      return {
        ok: true,
        inserted: false,
        duplicate: true,
        eventId: checked.value.eventId
      };
    }
    return {
      ok: false,
      inserted: false,
      duplicate: false,
      errorCode: 'DB_ERROR',
      message: err instanceof Error ? err.message : String(err)
    };
  }
}

/**
 * Fetch current device settings for a rack in an environment.
 * @param {import('mongodb').Db} db
 * @param {{ environment: string, deviceId: string }} query
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [opts]
 */
async function getDeviceSettings(db, query, opts = {}) {
  if (!query || !ENVIRONMENTS.includes(query.environment) || typeof query.deviceId !== 'string' || !query.deviceId.trim()) {
    return {
      ok: false,
      errorCode: 'VALIDATION_ERROR',
      errors: ['Valid environment and non-empty deviceId are required']
    };
  }

  const col = db.collection(COLLECTIONS.DEVICE_SETTINGS);
  try {
    const doc = await withRetry(
      () => col.findOne({ environment: query.environment, deviceId: query.deviceId.trim() }),
      opts
    );
    return {
      ok: true,
      found: Boolean(doc),
      settings: doc || null
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'DB_ERROR',
      message: err instanceof Error ? err.message : String(err)
    };
  }
}

/**
 * Validate and upsert current device settings for a rack.
 * @param {import('mongodb').Db} db
 * @param {unknown} input
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [opts]
 */
async function upsertDeviceSettings(db, input, opts = {}) {
  const checked = validateDeviceSettings(input);
  if (!checked.ok) {
    return {
      ok: false,
      errorCode: 'VALIDATION_ERROR',
      errors: checked.errors
    };
  }

  const { schemaVersion, deviceId, environment, fan, updatedAt } = checked.value;
  const col = db.collection(COLLECTIONS.DEVICE_SETTINGS);
  try {
    await withRetry(
      () =>
        col.updateOne(
          { environment, deviceId },
          {
            $set: { schemaVersion, fan, updatedAt },
            $setOnInsert: { deviceId, environment }
          },
          { upsert: true }
        ),
      opts
    );
    return {
      ok: true,
      settings: checked.value
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'DB_ERROR',
      message: err instanceof Error ? err.message : String(err)
    };
  }
}

module.exports = {
  isTransientMongoError,
  withRetry,
  saveTemperatureReading,
  saveActivityEvent,
  getDeviceSettings,
  upsertDeviceSettings
};
