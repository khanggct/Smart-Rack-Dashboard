const { COLLECTIONS, ENVIRONMENTS, TEMPERATURE_SOURCES } = require('../../shared/contracts/schemas');
const { parseUtcDate } = require('../../shared/validation/validators');
const {
  DEFAULT_MAX_SAMPLES,
  DEFAULT_MIN_SAMPLES,
  DEFAULT_FRESHNESS_SEC,
  DEFAULT_HISTORY_WINDOW_MIN,
  DEFAULT_FUTURE_TOLERANCE_MS,
  PREDICTION_HORIZON_MIN,
  predictTemperatureFromSamples
} = require('./regression');

/**
 * Parse a Date or ISO-8601 UTC string strictly (rejects null, numbers, or invalid strings).
 * @param {unknown} value
 * @returns {Date | null}
 */
function parseStrictDate(value) {
  if (value === null || value === undefined || typeof value === 'number') {
    return null;
  }
  return parseUtcDate(value);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isPositiveFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isNonNegativeFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Build a standardized NC11 error envelope.
 * @param {{
 *   deviceId: string,
 *   environment: string,
 *   source: string,
 *   errorCode: 'VALIDATION_ERROR' | 'DB_ERROR',
 *   message: string,
 *   generatedAt: Date,
 *   predictedFor: Date
 * }} params
 */
function buildErrorResult({ deviceId, environment, source, errorCode, message, generatedAt, predictedFor }) {
  return {
    schemaVersion: 1,
    deviceId,
    environment,
    source,
    status: 'error',
    errorCode,
    message,
    model: 'linear-regression',
    sampleCount: 0,
    generatedAt: generatedAt.toISOString(),
    lastSampleAt: null,
    predictedFor: predictedFor.toISOString(),
    predictedTemperatureC: null
  };
}

/**
 * Run one NC11 prediction cycle against MongoDB (read-only).
 * Never writes prediction results to MongoDB.
 * Distinguishes DB/service errors (status: 'error') from data states (ok / insufficient_data / stale_data).
 *
 * @param {import('mongodb').Db} db
 * @param {{
 *   environment: string,
 *   deviceId: string,
 *   source: string,
 *   generatedAt?: Date | string,
 *   maxSamples?: number,
 *   minSamples?: number,
 *   freshnessSec?: number,
 *   historyWindowMin?: number,
 *   futureToleranceMs?: number
 * }} opts
 */
async function runPredictionOnce(db, opts) {
  const hasGeneratedAt = opts !== null && opts !== undefined && opts.generatedAt !== undefined;
  const parsedGeneratedAt = hasGeneratedAt ? parseStrictDate(opts.generatedAt) : new Date();
  const generatedAt = parsedGeneratedAt || new Date();
  const predictedFor = new Date(generatedAt.getTime() + PREDICTION_HORIZON_MIN * 60_000);

  if (
    !opts ||
    !ENVIRONMENTS.includes(opts.environment) ||
    typeof opts.deviceId !== 'string' ||
    !opts.deviceId.trim() ||
    !TEMPERATURE_SOURCES.includes(opts.source)
  ) {
    return buildErrorResult({
      deviceId: opts && opts.deviceId ? String(opts.deviceId) : '',
      environment: opts && opts.environment ? String(opts.environment) : '',
      source: opts && opts.source ? String(opts.source) : '',
      errorCode: 'VALIDATION_ERROR',
      message: 'Valid environment, deviceId, and source are required',
      generatedAt,
      predictedFor
    });
  }

  const deviceId = opts.deviceId.trim();

  if (hasGeneratedAt && !parsedGeneratedAt) {
    return buildErrorResult({
      deviceId,
      environment: opts.environment,
      source: opts.source,
      errorCode: 'VALIDATION_ERROR',
      message: 'generatedAt must be a valid Date or ISO string',
      generatedAt,
      predictedFor
    });
  }

  const maxSamples = opts.maxSamples === undefined ? DEFAULT_MAX_SAMPLES : opts.maxSamples;
  const minSamples = opts.minSamples === undefined ? DEFAULT_MIN_SAMPLES : opts.minSamples;
  const freshnessSec = opts.freshnessSec === undefined ? DEFAULT_FRESHNESS_SEC : opts.freshnessSec;
  const historyWindowMin = opts.historyWindowMin === undefined ? DEFAULT_HISTORY_WINDOW_MIN : opts.historyWindowMin;
  const futureToleranceMs = opts.futureToleranceMs === undefined ? DEFAULT_FUTURE_TOLERANCE_MS : opts.futureToleranceMs;

  if (
    !Number.isInteger(minSamples) ||
    !Number.isInteger(maxSamples) ||
    minSamples < DEFAULT_MIN_SAMPLES ||
    maxSamples > DEFAULT_MAX_SAMPLES ||
    minSamples > maxSamples
  ) {
    return buildErrorResult({
      deviceId,
      environment: opts.environment,
      source: opts.source,
      errorCode: 'VALIDATION_ERROR',
      message: `minSamples and maxSamples must be integers within [${DEFAULT_MIN_SAMPLES}, ${DEFAULT_MAX_SAMPLES}] with minSamples <= maxSamples`,
      generatedAt,
      predictedFor
    });
  }

  if (!isPositiveFiniteNumber(freshnessSec)) {
    return buildErrorResult({
      deviceId,
      environment: opts.environment,
      source: opts.source,
      errorCode: 'VALIDATION_ERROR',
      message: 'freshnessSec must be a positive finite number',
      generatedAt,
      predictedFor
    });
  }

  if (!isPositiveFiniteNumber(historyWindowMin)) {
    return buildErrorResult({
      deviceId,
      environment: opts.environment,
      source: opts.source,
      errorCode: 'VALIDATION_ERROR',
      message: 'historyWindowMin must be a positive finite number',
      generatedAt,
      predictedFor
    });
  }

  if (!isNonNegativeFiniteNumber(futureToleranceMs)) {
    return buildErrorResult({
      deviceId,
      environment: opts.environment,
      source: opts.source,
      errorCode: 'VALIDATION_ERROR',
      message: 'futureToleranceMs must be a non-negative finite number',
      generatedAt,
      predictedFor
    });
  }

  let rawDocs;
  try {
    rawDocs = await db
      .collection(COLLECTIONS.TEMPERATURE_READINGS)
      .find(
        {
          environment: opts.environment,
          deviceId,
          source: opts.source
        },
        {
          projection: {
            _id: 1,
            temperatureC: 1,
            measuredAt: 1,
            receivedAt: 1
          }
        }
      )
      .sort({ measuredAt: -1, receivedAt: -1, _id: -1 })
      .limit(maxSamples)
      .toArray();
  } catch (err) {
    return buildErrorResult({
      deviceId,
      environment: opts.environment,
      source: opts.source,
      errorCode: 'DB_ERROR',
      message: err instanceof Error ? err.message : String(err),
      generatedAt,
      predictedFor
    });
  }

  const result = predictTemperatureFromSamples(rawDocs, {
    generatedAt,
    minSamples,
    freshnessSec,
    historyWindowMin,
    futureToleranceMs
  });

  return {
    schemaVersion: 1,
    deviceId,
    environment: opts.environment,
    source: opts.source,
    status: result.status,
    model: result.model,
    sampleCount: result.sampleCount,
    generatedAt: result.generatedAt,
    lastSampleAt: result.lastSampleAt,
    predictedFor: result.predictedFor,
    predictedTemperatureC: result.predictedTemperatureC
  };
}

module.exports = {
  runPredictionOnce
};
