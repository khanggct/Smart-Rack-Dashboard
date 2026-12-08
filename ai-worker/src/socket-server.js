const http = require('http');
const { Server } = require('socket.io');

const PREDICTION_EVENT = 'prediction:update';

/**
 * Strip potential secrets/URIs/stack traces from error messages before sending to clients.
 * @param {any} payload
 * @returns {object}
 */
function sanitizePredictionPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return {
      schemaVersion: 1,
      status: 'error',
      errorCode: 'WORKER_ERROR',
      message: 'Unexpected prediction payload',
      model: 'linear-regression',
      sampleCount: 0,
      generatedAt: new Date().toISOString(),
      lastSampleAt: null,
      predictedFor: null,
      predictedTemperatureC: null
    };
  }

  const sanitized = {
    schemaVersion: payload.schemaVersion ?? 1,
    deviceId: payload.deviceId ?? '',
    environment: payload.environment ?? '',
    source: payload.source ?? '',
    status: payload.status ?? 'error',
    model: payload.model ?? 'linear-regression',
    sampleCount: payload.sampleCount ?? 0,
    generatedAt: payload.generatedAt ?? new Date().toISOString(),
    lastSampleAt: payload.lastSampleAt ?? null,
    predictedFor: payload.predictedFor ?? null,
    predictedTemperatureC: payload.predictedTemperatureC ?? null
  };

  if (payload.status === 'error') {
    sanitized.errorCode = payload.errorCode || 'WORKER_ERROR';
    sanitized.message =
      payload.errorCode === 'VALIDATION_ERROR'
        ? 'Invalid prediction configuration'
        : 'Prediction service temporarily unavailable';
  }

  return sanitized;
}

/**
 * Create a standalone HTTP + Socket.IO server for NC11 predictions.
 * Caches the latest prediction in RAM so late-joining or reconnecting clients receive it immediately.
 * @param {{ host?: string, port: number, corsOrigin: string }} opts
 */
function createPredictionSocketServer(opts) {
  const host = opts.host || '127.0.0.1';
  const port = opts.port;
  const corsOrigin = opts.corsOrigin;

  let latestPrediction = null;
  let closePromise = null;
  let started = false;

  const httpServer = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          status: latestPrediction ? latestPrediction.status : 'starting',
          generatedAt: latestPrediction ? latestPrediction.generatedAt : null
        })
      );
      return;
    }
    res.writeHead(404);
    res.end('Not Found');
  });

  const io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        // Non-browser clients (e.g. Node.js QA client) send no Origin header
        if (!origin) return callback(null, true);
        if (origin === corsOrigin) return callback(null, true);
        return callback(new Error('Origin not allowed by CORS'));
      },
      methods: ['GET', 'POST']
    }
  });

  io.on('connection', (socket) => {
    if (latestPrediction) {
      socket.emit(PREDICTION_EVENT, latestPrediction);
    }
  });

  function start() {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        httpServer.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        httpServer.off('error', onError);
        started = true;
        resolve(httpServer.address());
      };

      httpServer.once('error', onError);
      httpServer.once('listening', onListening);
      httpServer.listen(port, host);
    });
  }

  function publishPrediction(payload) {
    const sanitized = sanitizePredictionPayload(payload);
    latestPrediction = sanitized;
    io.emit(PREDICTION_EVENT, sanitized);
    return sanitized;
  }

  function close() {
    if (closePromise) return closePromise;
    closePromise = new Promise((resolve) => {
      if (!started && !httpServer.listening) {
        io.close();
        resolve();
        return;
      }
      io.close(() => {
        if (httpServer.listening) {
          httpServer.close(() => resolve());
        } else {
          resolve();
        }
      });
    });
    return closePromise;
  }

  return {
    start,
    publishPrediction,
    close,
    getLatestPrediction: () => latestPrediction,
    getClientCount: () => io.engine.clientsCount,
    getAddress: () => httpServer.address()
  };
}

module.exports = {
  PREDICTION_EVENT,
  sanitizePredictionPayload,
  createPredictionSocketServer
};
