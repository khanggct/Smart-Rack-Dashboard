const { parseUtcDate } = require('../../shared/validation/validators');

const DEFAULT_MIN_SAMPLES = 30;
const DEFAULT_MAX_SAMPLES = 60;
const DEFAULT_FRESHNESS_SEC = 60;
const DEFAULT_HISTORY_WINDOW_MIN = 30;
const DEFAULT_FUTURE_TOLERANCE_MS = 5000;
const PREDICTION_HORIZON_MIN = 5;

/**
 * Pure Ordinary Least Squares (OLS) Linear Regression: y = slope * t + intercept.
 * Requires at least 2 points with at least 2 distinct t values.
 * @param {Array<{ t: number, y: number }>} points
 * @returns {{ ok: boolean, slope?: number, intercept?: number, errorCode?: string }}
 */
function fitLinearRegression(points) {
  if (!Array.isArray(points) || points.length < 2) {
    return { ok: false, errorCode: 'INSUFFICIENT_POINTS' };
  }

  let sumT = 0;
  let sumY = 0;
  const n = points.length;

  for (const p of points) {
    if (typeof p.t !== 'number' || !Number.isFinite(p.t) || typeof p.y !== 'number' || !Number.isFinite(p.y)) {
      return { ok: false, errorCode: 'INVALID_POINT' };
    }
    sumT += p.t;
    sumY += p.y;
  }

  const meanT = sumT / n;
  const meanY = sumY / n;

  let numerator = 0;
  let denominator = 0;
  for (const p of points) {
    const dt = p.t - meanT;
    numerator += dt * (p.y - meanY);
    denominator += dt * dt;
  }

  if (denominator <= 0) {
    return { ok: false, errorCode: 'DEGENERATE_TIME_AXIS' };
  }

  const slope = numerator / denominator;
  const intercept = meanY - slope * meanT;
  return { ok: true, slope, intercept };
}

/**
 * Evaluate fitted line at target relative minute t.
 * @param {{ slope: number, intercept: number }} model
 * @param {number} targetT
 * @returns {number}
 */
function predictAtRelativeMinute(model, targetT) {
  return model.slope * targetT + model.intercept;
}

/**
 * Parse a valid timestamp strictly (rejects null, numbers like 0, or invalid strings).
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
 * Compare two records with the same measuredAt to keep the latest received one.
 * Uses receivedAt first, then _id string/value as deterministic tie-breaker.
 * @param {any} candidate
 * @param {any} current
 * @returns {boolean} True if candidate should replace current.
 */
function isLaterReceived(candidate, current) {
  const cRecv = candidate.receivedAtMs;
  const curRecv = current.receivedAtMs;
  if (cRecv !== curRecv) {
    return cRecv > curRecv;
  }
  const cId = candidate._id !== undefined ? String(candidate._id) : '';
  const curId = current._id !== undefined ? String(current._id) : '';
  return cId > curId;
}

/**
 * Clean, filter future outliers, and deduplicate samples by measuredAt.
 * When measuredAt collides, keeps the sample with the largest receivedAt (tie-breaker: _id).
 * @param {Array<any>} rawSamples
 * @param {Date} generatedAt
 * @param {number} [futureToleranceMs]
 */
function preprocessSamples(rawSamples, generatedAt, futureToleranceMs = DEFAULT_FUTURE_TOLERANCE_MS) {
  if (!Array.isArray(rawSamples)) return [];

  const maxAllowedMs = generatedAt.getTime() + futureToleranceMs;
  const byTimestamp = new Map();

  for (const item of rawSamples) {
    if (!item || typeof item !== 'object') continue;
    if (typeof item.temperatureC !== 'number' || !Number.isFinite(item.temperatureC)) continue;

    const measuredAt = parseStrictDate(item.measuredAt);
    if (!measuredAt) continue;

    const measuredMs = measuredAt.getTime();
    if (measuredMs > maxAllowedMs) continue;

    const receivedAt = parseStrictDate(item.receivedAt);
    const receivedAtMs = receivedAt ? receivedAt.getTime() : measuredMs;

    const normalized = {
      _id: item._id,
      temperatureC: item.temperatureC,
      measuredAt,
      measuredMs,
      receivedAtMs
    };

    const existing = byTimestamp.get(measuredMs);
    if (!existing || isLaterReceived(normalized, existing)) {
      byTimestamp.set(measuredMs, normalized);
    }
  }

  return Array.from(byTimestamp.values()).sort((a, b) => a.measuredMs - b.measuredMs);
}

/**
 * Full NC11 business prediction pipeline on a batch of raw samples (up to 60 fetched docs).
 * Order: clean & deduplicate -> check empty -> check freshness (stale_data) ->
 *        filter historyWindowMin -> check minSamples (30) -> fit OLS -> predict +5 min.
 *
 * @param {Array<any>} rawSamples
 * @param {{
 *   generatedAt?: Date | string,
 *   minSamples?: number,
 *   freshnessSec?: number,
 *   historyWindowMin?: number,
 *   futureToleranceMs?: number
 * }} [opts]
 */
function predictTemperatureFromSamples(rawSamples, opts = {}) {
  const generatedAt = opts.generatedAt !== undefined ? parseStrictDate(opts.generatedAt) : new Date();
  if (!generatedAt) {
    throw new Error('generatedAt must be a valid Date or ISO string');
  }

  const minSamples = opts.minSamples ?? DEFAULT_MIN_SAMPLES;
  const freshnessSec = opts.freshnessSec ?? DEFAULT_FRESHNESS_SEC;
  const historyWindowMin = opts.historyWindowMin ?? DEFAULT_HISTORY_WINDOW_MIN;
  const futureToleranceMs = opts.futureToleranceMs ?? DEFAULT_FUTURE_TOLERANCE_MS;

  const predictedFor = new Date(generatedAt.getTime() + PREDICTION_HORIZON_MIN * 60_000);
  const cleaned = preprocessSamples(rawSamples, generatedAt, futureToleranceMs);

  if (cleaned.length === 0) {
    return {
      status: 'insufficient_data',
      model: 'linear-regression',
      sampleCount: 0,
      generatedAt: generatedAt.toISOString(),
      lastSampleAt: null,
      predictedFor: predictedFor.toISOString(),
      predictedTemperatureC: null
    };
  }

  const lastSample = cleaned[cleaned.length - 1];
  const ageSec = (generatedAt.getTime() - lastSample.measuredMs) / 1000;
  if (ageSec > freshnessSec) {
    return {
      status: 'stale_data',
      model: 'linear-regression',
      sampleCount: cleaned.length,
      generatedAt: generatedAt.toISOString(),
      lastSampleAt: lastSample.measuredAt.toISOString(),
      predictedFor: predictedFor.toISOString(),
      predictedTemperatureC: null
    };
  }

  const windowStartMs = generatedAt.getTime() - historyWindowMin * 60_000;
  const inWindow = cleaned.filter((s) => s.measuredMs >= windowStartMs);

  if (inWindow.length < minSamples) {
    return {
      status: 'insufficient_data',
      model: 'linear-regression',
      sampleCount: inWindow.length,
      generatedAt: generatedAt.toISOString(),
      lastSampleAt: lastSample.measuredAt.toISOString(),
      predictedFor: predictedFor.toISOString(),
      predictedTemperatureC: null
    };
  }

  const t0Ms = inWindow[0].measuredMs;
  const points = inWindow.map((s) => ({
    t: (s.measuredMs - t0Ms) / 60_000,
    y: s.temperatureC
  }));

  const fit = fitLinearRegression(points);
  if (!fit.ok) {
    return {
      status: 'insufficient_data',
      model: 'linear-regression',
      sampleCount: inWindow.length,
      generatedAt: generatedAt.toISOString(),
      lastSampleAt: lastSample.measuredAt.toISOString(),
      predictedFor: predictedFor.toISOString(),
      predictedTemperatureC: null
    };
  }

  const targetT = (predictedFor.getTime() - t0Ms) / 60_000;
  const predictedTemperatureC = predictAtRelativeMinute(fit, targetT);

  return {
    status: 'ok',
    model: 'linear-regression',
    sampleCount: inWindow.length,
    generatedAt: generatedAt.toISOString(),
    lastSampleAt: lastSample.measuredAt.toISOString(),
    predictedFor: predictedFor.toISOString(),
    predictedTemperatureC,
    coefficients: {
      slopePerMin: fit.slope,
      interceptAtWindowStart: fit.intercept
    }
  };
}

module.exports = {
  DEFAULT_MIN_SAMPLES,
  DEFAULT_MAX_SAMPLES,
  DEFAULT_FRESHNESS_SEC,
  DEFAULT_HISTORY_WINDOW_MIN,
  DEFAULT_FUTURE_TOLERANCE_MS,
  PREDICTION_HORIZON_MIN,
  fitLinearRegression,
  predictAtRelativeMinute,
  preprocessSamples,
  predictTemperatureFromSamples
};
