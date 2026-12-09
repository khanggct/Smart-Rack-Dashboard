const { readWorkerConfig } = require('./config');
const { connectAiDatabase } = require('./database');
const { runPredictionOnce, predictionError } = require('./predictor');
const { createPredictionScheduler } = require('./scheduler');
const { createPredictionSocketServer } = require('./socket-server');

async function startWorker(options = {}) {
  const config = { ...readWorkerConfig(options.env || process.env), ...options };
  const logger = options.logger || console;
  const dbHandle = await (options.connectDb || (() => connectAiDatabase(options.env || process.env)))();
  let socketServer;
  try {
    socketServer = createPredictionSocketServer(config);
    await socketServer.start();
  } catch (err) {
    await dbHandle.close();
    throw err;
  }
  const predict = options.runPrediction || runPredictionOnce;
  const { environment, deviceId, source, minSamples, maxSamples, freshnessSec, historyWindowMin } = config;
  const predictionOptions = { environment, deviceId, source, minSamples, maxSamples, freshnessSec, historyWindowMin };
  const scheduler = createPredictionScheduler({
    intervalMs: config.intervalMs, logger,
    runTask: async () => {
      let result;
      try { result = await predict(dbHandle.db, predictionOptions); }
      catch { logger.error('[ai-worker] Prediction failed; retrying next cycle.'); result = predictionError(config, 'WORKER_ERROR'); }
      const payload = socketServer.publishPrediction(result);
      logger.log('[ai-worker] Prediction:', payload);
      return payload;
    }
  });
  scheduler.start({ runImmediately: options.runImmediately !== false });
  logger.log('[ai-worker] Started:', { database: dbHandle.dbName, address: socketServer.getAddress(), intervalMs: config.intervalMs });

  let shutdownPromise;
  function shutdown(signal) {
    if (!shutdownPromise) shutdownPromise = (async () => {
      scheduler.stop();
      await scheduler.waitForIdle();
      await socketServer.close();
      await dbHandle.close();
      if (signal && options.exit !== null) (options.exit || process.exit)(0);
    })();
    return shutdownPromise;
  }
  if (options.registerSignals !== false) {
    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));
  }
  return { scheduler, socketServer, dbHandle, shutdown };
}
if (require.main === module) startWorker().catch(() => {
  console.error('[ai-worker] Cannot start: check AI database and Worker configuration.');
  process.exitCode = 1;
});
module.exports = { startWorker };
