const DEFAULT_PREDICT_INTERVAL_MS = 300_000;

/**
 * Create a single-process non-overlapping scheduler for AI Worker prediction runs.
 * Releases the running lock in finally so errors never wedge future runs.
 * @param {{
 *   intervalMs?: number,
 *   runTask: () => Promise<any>,
 *   logger?: { log?: Function, warn?: Function, error?: Function }
 * }} opts
 */
function createPredictionScheduler(opts) {
  if (!opts || typeof opts.runTask !== 'function') {
    throw new Error('runTask function is required');
  }

  const intervalMs = opts.intervalMs ?? DEFAULT_PREDICT_INTERVAL_MS;
  if (!Number.isInteger(intervalMs) || intervalMs <= 0) {
    throw new Error('intervalMs must be a positive integer');
  }

  const logger = opts.logger || console;
  let timer = null;
  let isRunning = false;
  let activePromise = null;

  async function trigger() {
    if (isRunning) {
      if (logger.warn) {
        logger.warn('[scheduler] Previous prediction run still active; skipping overlapping trigger.');
      }
      return { skipped: true };
    }

    isRunning = true;
    const runPromise = (async () => {
      try {
        const result = await opts.runTask();
        return { skipped: false, result };
      } finally {
        isRunning = false;
        activePromise = null;
      }
    })();
    activePromise = runPromise;
    return runPromise;
  }

  function start({ runImmediately = false } = {}) {
    if (timer) return;
    if (runImmediately) {
      trigger().catch((err) => {
        if (logger.error) logger.error('[scheduler] Initial run failed:', err);
      });
    }
    timer = setInterval(() => {
      trigger().catch((err) => {
        if (logger.error) logger.error('[scheduler] Scheduled run failed:', err);
      });
    }, intervalMs);
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  async function waitForIdle() {
    if (activePromise) {
      await activePromise.catch(() => {});
    }
  }

  return {
    intervalMs,
    trigger,
    start,
    stop,
    waitForIdle,
    isActive: () => Boolean(timer),
    isBusy: () => isRunning
  };
}

module.exports = {
  DEFAULT_PREDICT_INTERVAL_MS,
  createPredictionScheduler
};
