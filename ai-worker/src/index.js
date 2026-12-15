const dns = require('node:dns');
const path = require('node:path');
const http = require('node:http');
const { MongoClient } = require('mongodb');
const { Server } = require('socket.io');
const { predictTemperature } = require('./regression');

// 1. Đọc .env ở gốc project. Giữ DNS đã dùng để kết nối Atlas trên máy nhóm.
dns.setServers(['1.1.1.1', '1.0.0.1']);
require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
const config = {
  uri: process.env.MONGODB_AI_URI,
  database: process.env.MONGODB_DB_NAME,
  deviceId: process.env.DEFAULT_DEVICE_ID || 'rack-01',
  host: process.env.AI_WORKER_HOST || '127.0.0.1',
  port: Number(process.env.AI_WORKER_PORT || 3001),
  origin: process.env.AI_WORKER_CORS_ORIGIN || 'http://127.0.0.1:1880',
  intervalMs: Number(process.env.AI_PREDICT_INTERVAL_MS || 300000),
  minSamples: Number(process.env.AI_MIN_SAMPLES || 30),
  maxSamples: Number(process.env.AI_MAX_SAMPLES || 60),
  freshnessSec: Number(process.env.AI_DATA_FRESHNESS_SEC || 60),
  historyWindowMin: Number(process.env.AI_HISTORY_WINDOW_MIN || 30)
};

// Chuyển thời gian MongoDB thành Date; bỏ giá trị rỗng hoặc sai kiểu.
function readDate(value) {
  if (!(value instanceof Date) && (typeof value !== 'string' || !value.trim())) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

// 2. Một lượt dự đoán: đọc cloud -> lọc mẫu -> fit/predict -> trả gói kết quả.
async function createPrediction(db, settings = config) {
  const now = new Date();
  const predictedFor = new Date(now.getTime() + 5 * 60_000);
  const result = {
    schemaVersion: 1, deviceId: settings.deviceId,
    status: 'insufficient_data', model: 'linear-regression', sampleCount: 0,
    generatedAt: now.toISOString(), lastSampleAt: null,
    predictedFor: predictedFor.toISOString(), predictedTemperatureC: null
  };
  try {
    const rows = await db.collection('temperature_readings')
      .find({ deviceId: settings.deviceId }, {
        projection: { _id: 1, temperatureC: 1, measuredAt: 1 }
      })
      .sort({ measuredAt: -1, _id: -1 }).limit(settings.maxSamples).toArray();

    // Database đã sắp mới trước: khi trùng thời gian, giữ document đầu tiên.
    const byTime = new Map();
    for (const row of rows) {
      const date = readDate(row.measuredAt);
      if (!date || !Number.isFinite(row.temperatureC)) continue;
      const time = date.getTime();
      if (time > now.getTime() + 5000 || byTime.has(time)) continue;
      byTime.set(time, { measuredAt: date, temperatureC: row.temperatureC });
    }
    let samples = [...byTime.values()].sort((a, b) => a.measuredAt - b.measuredAt);
    result.sampleCount = samples.length;
    if (samples.length === 0) return result;

    const latest = samples[samples.length - 1].measuredAt;
    result.lastSampleAt = latest.toISOString();
    if (now - latest > settings.freshnessSec * 1000) {
      result.status = 'stale_data';
      return result;
    }
    const windowStart = now.getTime() - settings.historyWindowMin * 60_000;
    samples = samples.filter(sample => sample.measuredAt.getTime() >= windowStart);
    result.sampleCount = samples.length;
    if (samples.length < settings.minSamples) return result;

    const temperature = predictTemperature(samples, predictedFor);
    if (temperature !== null) {
      result.status = 'ok';
      result.predictedTemperatureC = temperature;
    }
  } catch {
    // Không đưa URI, mật khẩu hoặc stack trace vào gói gửi lên trình duyệt.
    result.status = 'error';
    result.errorCode = 'DB_ERROR';
    result.message = 'Prediction service temporarily unavailable';
  }
  return result;
}

// 3. Khởi động kết nối và lịch chạy. UI hiện tại vẫn dùng prediction:update.
async function startWorker() {
  const positiveNumbers = ['port', 'intervalMs', 'minSamples', 'maxSamples', 'freshnessSec', 'historyWindowMin'];
  if (!config.uri || !config.database || positiveNumbers.some(key => !Number.isInteger(config[key]) || config[key] <= 0) ||
      config.port > 65535 || config.minSamples < 30 || config.maxSamples > 60 || config.minSamples > config.maxSamples) {
    throw new Error('Kiểm tra URI, tên database và các số cấu hình trong .env.');
  }
  const client = new MongoClient(config.uri, { serverSelectionTimeoutMS: 15000, connectTimeoutMS: 15000 });
  const httpServer = http.createServer();
  const io = new Server(httpServer, {
    cors: { origin: config.origin, methods: ['GET', 'POST'] }
  });
  let timer;
  let activePrediction = null;
  let latestPrediction = null;
  let stopping = false;

  // Client vừa vào nhận ngay kết quả mới nhất; không phải chờ chu kỳ kế tiếp.
  io.on('connection', socket => {
    if (latestPrediction) socket.emit('prediction:update', latestPrediction);
  });
  function predictOnce() {
    if (stopping || activePrediction) return;
    activePrediction = (async () => {
      latestPrediction = await createPrediction(client.db(config.database));
      io.emit('prediction:update', latestPrediction);
      console.log('[ai-worker] Prediction:', latestPrediction);
    })().finally(() => { activePrediction = null; });
    return activePrediction;
  }

  try {
    await client.connect();
    await new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(config.port, config.host, resolve);
    });
    console.log('[ai-worker] Started:', {
      database: config.database, address: httpServer.address(), intervalMs: config.intervalMs
    });
    predictOnce(); // Tính ngay khi mở, sau đó mỗi 5 phút theo .env.
    timer = setInterval(predictOnce, config.intervalMs);
  } catch (error) {
    io.close();
    await client.close();
    throw error;
  }

  // Ctrl+C: dừng lịch, chờ lượt đang chạy, đóng socket và database.
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    if (activePrediction) await activePrediction;
    await new Promise(resolve => io.close(resolve));
    await client.close();
  }
  process.once('SIGINT', () => shutdown());
  process.once('SIGTERM', () => shutdown());
  return { shutdown };
}

if (require.main === module) {
  startWorker().catch(() => {
    console.error('[ai-worker] Cannot start: check AI database, .env and port 3001.');
    process.exitCode = 1;
  });
}
module.exports = { createPrediction, startWorker };
