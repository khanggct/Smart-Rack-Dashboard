const { MongoClient } = require('mongodb');
const { getAiMongoConfig: defaultGetMongoConfig, connectAiDatabase } = require('./database');
const { runPredictionOnce: defaultRunPredictionOnce } = require('./predictor');
const { createPredictionScheduler, DEFAULT_PREDICT_INTERVAL_MS } = require('./scheduler');
const { createPredictionSocketServer } = require('./socket-server');

function intEnv(env, name, fallback, { allowZero = false } = {}) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n)) return fallback;
  if (allowZero ? n >= 0 : n > 0) return n;
  return fallback;
}

/**
 * Start the long-running AI Worker process (Socket.IO server + scheduler + MongoDB client).
 * Supports dependency injection for deterministic lifecycle & Socket.IO testing.
 * @param {object} [deps]
 */
async function startWorker(deps = {}) {
  const env = deps.env || process.env;
  const logger = deps.logger || console;
  const getConfigFn = deps.getMongoConfig || defaultGetMongoConfig;
  const predictFn = deps.runPrediction || deps.runPredictionOnce || defaultRunPredictionOnce;
  const registerSignals = deps.registerSignals ?? deps.registerSignalHandlers ?? true;
  const exitFn = deps.exit === undefined ? (code) => process.exit(code) : deps.exit;

  const dbHandle = deps.connectDb
    ? await deps.connectDb()
    : await (async () => {
        if (!deps.createClient) return connectAiDatabase(env);
        const { uri, dbName } = getConfigFn();
        const client = deps.createClient
          ? deps.createClient(uri)
          : new MongoClient(uri, {
              serverSelectionTimeoutMS: 15000,
              connectTimeoutMS: 15000
            });
        try { await client.connect(); } catch (err) { await client.close().catch(() => {}); throw err; }
        return {
          db: client.db(dbName),
          dbName,
          close: () => client.close()
        };
      })();

  const host = deps.host ?? (env.AI_WORKER_HOST || '127.0.0.1');
  const port = deps.port ?? intEnv(env, 'AI_WORKER_PORT', deps.env ? 0 : 3001, { allowZero: true });
  const corsOrigin = deps.corsOrigin ?? (env.AI_WORKER_CORS_ORIGIN || 'http://localhost:1880');
  const environment = deps.environment ?? (env.APP_ENV || 'qa');
  const deviceId = deps.deviceId ?? (env.DEFAULT_DEVICE_ID || 'qa-rack-01');
  const source = deps.source ?? (env.DEFAULT_SOURCE || 'simulated');
  const intervalMs = deps.intervalMs ?? intEnv(env, 'AI_PREDICT_INTERVAL_MS', DEFAULT_PREDICT_INTERVAL_MS);
  const minSamples = deps.minSamples ?? intEnv(env, 'AI_MIN_SAMPLES', 30);
  const maxSamples = deps.maxSamples ?? intEnv(env, 'AI_MAX_SAMPLES', 60);
  const freshnessSec = deps.freshnessSec ?? intEnv(env, 'AI_DATA_FRESHNESS_SEC', 60);
  const historyWindowMin = deps.historyWindowMin ?? intEnv(env, 'AI_HISTORY_WINDOW_MIN', 30);

  const socketServer = (deps.createSocketServer || createPredictionSocketServer)({
    host,
    port,
    corsOrigin
  });

  try {
    await socketServer.start();
  } catch (err) {
    await dbHandle.close().catch(() => {});
    throw err;
  }

  const scheduler = createPredictionScheduler({
    intervalMs,
    logger,
    runTask: async () => {
      let result;
      try {
        result = await predictFn(dbHandle.db, {
          environment,
          deviceId,
          source,
          minSamples,
          maxSamples,
          freshnessSec,
          historyWindowMin
        });
      } catch (err) {
        logger.error('[ai-worker] Unexpected prediction error:', err instanceof Error ? err.message : String(err));
        const now = new Date();
        result = {
          schemaVersion: 1,
          deviceId,
          environment,
          source,
          status: 'error',
          errorCode: 'WORKER_ERROR',
          model: 'linear-regression',
          sampleCount: 0,
          generatedAt: now.toISOString(),
          lastSampleAt: null,
          predictedFor: new Date(now.getTime() + 5 * 60_000).toISOString(),
          predictedTemperatureC: null
        };
      }

      const published = socketServer.publishPrediction(result);
      logger.log('[ai-worker] Prediction run:', published);
      return published;
    }
  });

  const address = socketServer.getAddress();
  logger.log('[ai-worker] Started.', {
    dbName: dbHandle.dbName || 'injected',
    host,
    port: address && typeof address === 'object' ? address.port : port,
    corsOrigin,
    environment,
    deviceId,
    source,
    intervalMs,
    minSamples,
    maxSamples
  });

  scheduler.start({ runImmediately: deps.runImmediately !== false });

  let shutdownPromise = null;
  async function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = (async () => {
      if (signal) {
        logger.log(`[ai-worker] Received ${signal}; shutting down...`);
      }
      scheduler.stop();
      await scheduler.waitForIdle();
      await socketServer.close();
      await dbHandle.close();
      if (signal && typeof exitFn === 'function') {
        exitFn(0);
      }
    })();
    return shutdownPromise;
  }

  if (registerSignals !== false) {
    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));
  }

  return { scheduler, socketServer, dbHandle, shutdown };
}

if (require.main === module) {
  startWorker().catch((err) => {
    console.error('[ai-worker] Fatal startup error: check AI database configuration and server settings.');
    process.exit(1);
  });
}

module.exports = {
  startWorker
};
