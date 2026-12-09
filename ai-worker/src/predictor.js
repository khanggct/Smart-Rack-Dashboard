const { parseUtcDate } = require('./config');
const { predictTemperatureFromSamples } = require('./regression');

function predictionError(opts = {}, errorCode = 'DB_ERROR', generatedAt = new Date()) {
  return {
    schemaVersion: 1, deviceId: opts.deviceId || '', environment: opts.environment || '', source: opts.source || '',
    status: 'error', errorCode, model: 'linear-regression', sampleCount: 0,
    generatedAt: generatedAt.toISOString(), lastSampleAt: null,
    predictedFor: new Date(generatedAt.getTime() + 300000).toISOString(), predictedTemperatureC: null
  };
}

// Doc 30–60 mau; khong ghi du doan vao MongoDB.
async function runPredictionOnce(db, opts = {}) {
  opts = opts || {};
  const generatedAt = opts.generatedAt === undefined ? new Date() : parseUtcDate(opts.generatedAt);
  const { minSamples = 30, maxSamples = 60, freshnessSec = 60, historyWindowMin = 30, futureToleranceMs = 5000 } = opts;
  const valid = generatedAt && ['qa', 'production'].includes(opts.environment) &&
    typeof opts.deviceId === 'string' && opts.deviceId.trim() && ['measured', 'simulated'].includes(opts.source) &&
    Number.isInteger(minSamples) && Number.isInteger(maxSamples) && minSamples >= 30 && maxSamples <= 60 && minSamples <= maxSamples &&
    Number.isFinite(freshnessSec) && freshnessSec > 0 && Number.isFinite(historyWindowMin) && historyWindowMin > 0 &&
    Number.isFinite(futureToleranceMs) && futureToleranceMs >= 0;
  if (!valid) {
    const field = !generatedAt ? 'generatedAt' : !Number.isFinite(freshnessSec) || freshnessSec <= 0 ? 'freshnessSec' :
      !Number.isFinite(historyWindowMin) || historyWindowMin <= 0 ? 'historyWindowMin' :
      !Number.isFinite(futureToleranceMs) || futureToleranceMs < 0 ? 'futureToleranceMs' : 'scope or sample limits';
    return { ...predictionError(opts, 'VALIDATION_ERROR', generatedAt || new Date()), message: 'Invalid ' + field };
  }

  const scope = { environment: opts.environment, deviceId: opts.deviceId.trim(), source: opts.source };
  let samples;
  try {
    samples = await db.collection('temperature_readings')
      .find(scope, { projection: { _id: 1, temperatureC: 1, measuredAt: 1, receivedAt: 1 } })
      .sort({ measuredAt: -1, receivedAt: -1, _id: -1 }).limit(maxSamples).toArray();
  } catch {
    return predictionError(scope, 'DB_ERROR', generatedAt);
  }
  const result = predictTemperatureFromSamples(samples, { generatedAt, minSamples, freshnessSec, historyWindowMin, futureToleranceMs });
  const { coefficients, ...prediction } = result;
  return { schemaVersion: 1, ...scope, ...prediction };
}
module.exports = { runPredictionOnce, predictionError };
