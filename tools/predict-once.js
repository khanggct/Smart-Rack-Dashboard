const { connectAiDatabase } = require('../ai-worker/src/database');
const { runPredictionOnce } = require('../ai-worker/src/predictor');

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

async function main() {
  const handle = await connectAiDatabase();
  let result;
  try {
    const db = handle.db;
    result = await (async () => {
    return runPredictionOnce(db, {
      environment: process.env.APP_ENV || 'qa',
      deviceId: process.env.DEFAULT_DEVICE_ID || 'qa-rack-01',
      source: process.env.DEFAULT_SOURCE || 'simulated',
      minSamples: intEnv('AI_MIN_SAMPLES', 30),
      maxSamples: intEnv('AI_MAX_SAMPLES', 60),
      freshnessSec: intEnv('AI_DATA_FRESHNESS_SEC', 60),
      historyWindowMin: intEnv('AI_HISTORY_WINDOW_MIN', 30)
    });
    })();
  } finally { await handle.close(); }

  console.log('[predict:once] Result:', result);
  if (result.status === 'error') {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[predict:once] FAIL: check AI database configuration and network access.');
  process.exit(1);
});
