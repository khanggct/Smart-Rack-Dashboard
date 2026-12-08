const crypto = require('node:crypto');
const path = require('node:path');
const { MongoClient } = require('mongodb');
const { loadEnvFile, validateConfig } = require('../../shared/config/env');
const { getMongoConfig } = require('../../shared/db/client');
const {
  saveTemperatureReading,
  saveActivityEvent,
  getDeviceSettings,
  upsertDeviceSettings
} = require('../../shared/db/rack-repository');
const {
  queryTemperatureHistory,
  queryActivityHistory
} = require('../../shared/db/history-queries');
const { createRfidService } = require('../../shared/logic/rfid-service');
const { parseUtcDate } = require('../../shared/validation/validators');

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

const DEFAULT_BROKER_HOST = 'broker.hivemq.com';
const DEFAULT_BROKER_PORT = 1883;

const EVENT_LABELS_VI = Object.freeze({
  'fan.command.requested': 'Gửi lệnh quạt',
  'fan.command.acknowledged': 'ESP32 xác nhận quạt',
  'fan.command.failed': 'Gửi lệnh quạt lỗi',
  'fan.command.timeout': 'Quạt quá hạn phản hồi',
  'fan.settings.updated': 'Cập nhật cấu hình quạt'
});

/**
 * Parse a Date, ISO UTC string, or naive HTML datetime-local string (assumed +07:00 for Asia/Ho_Chi_Minh).
 * @param {unknown} raw
 * @param {string} [timezone]
 * @returns {Date | null}
 */
function parseInputTimestamp(raw, timezone = 'Asia/Ho_Chi_Minh') {
  if (raw instanceof Date) {
    return parseUtcDate(raw);
  }
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  // Naive datetime-local format: YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?$/.test(trimmed)) {
    const normalized = trimmed.replace(' ', 'T');
    const offset = timezone === 'Asia/Ho_Chi_Minh' ? '+07:00' : 'Z';
    return parseUtcDate(`${normalized}${offset}`);
  }

  return parseUtcDate(trimmed);
}

/**
 * Resolve runtime configuration from env without leaking secrets.
 * @param {Record<string, string | undefined>} [env]
 * @param {{ envPath?: string, loadEnv?: boolean }} [opts]
 */
function resolveRuntimeDefaults(env = process.env, opts = {}) {
  if (opts.loadEnv !== false && env === process.env) {
    loadEnvFile(opts.envPath || path.resolve(__dirname, '..', '..', '.env'));
  }

  const check = validateConfig(env);
  const environment = env.APP_ENV || 'qa';
  const deviceId = (env.DEFAULT_DEVICE_ID || 'qa-rack-01').trim();
  const source = env.DEFAULT_SOURCE || 'measured';
  const timezone = env.APP_TIMEZONE || 'Asia/Ho_Chi_Minh';
  const fanOnThresholdC = Number(env.FAN_ON_THRESHOLD_C ?? 30);
  const fanOffThresholdC = Number(env.FAN_OFF_THRESHOLD_C ?? 28);
  const fanFreshnessSec = Number(env.FAN_DATA_FRESHNESS_SEC ?? 60);

  return {
    configValid: check.ok,
    configErrors: check.errors,
    environment,
    deviceId,
    source,
    timezone,
    brokerHost: env.MQTT_HOST || DEFAULT_BROKER_HOST,
    brokerPort: Number(env.MQTT_PORT || DEFAULT_BROKER_PORT),
    fanDefaults: {
      mode: 'manual',
      onThresholdC: Number.isFinite(fanOnThresholdC) ? fanOnThresholdC : 30,
      offThresholdC: Number.isFinite(fanOffThresholdC) ? fanOffThresholdC : 28
    },
    fanFreshnessSec: Number.isFinite(fanFreshnessSec) && fanFreshnessSec > 0 ? fanFreshnessSec : 60
  };
}

/**
 * Parse raw MQTT temperature payload into a strict temperature_readings input object.
 * Supports full contract JSON as well as legacy numeric payloads from smart-rack/temperature.
 * Rejects NaN, non-finite numbers, strings like "abc", arrays, and booleans.
 *
 * @param {unknown} rawPayload
 * @param {{
 *   environment?: string,
 *   deviceId?: string,
 *   source?: string,
 *   allowSimpleNumericFallback?: boolean,
 *   receivedAt?: Date
 * }} [meta]
 */
function normalizeTemperaturePayload(rawPayload, meta = {}) {
  const receivedAt = meta.receivedAt instanceof Date ? meta.receivedAt : new Date();
  const allowSimpleNumericFallback = meta.allowSimpleNumericFallback !== false;
  let parsed = rawPayload;

  if (Buffer.isBuffer(rawPayload)) {
    parsed = rawPayload.toString('utf8').trim();
  }

  if (typeof parsed === 'string') {
    const trimmed = parsed.trim();
    if (!trimmed) {
      return { ok: false, errorCode: 'VALIDATION_ERROR', errors: ['Empty temperature payload'] };
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return { ok: false, errorCode: 'VALIDATION_ERROR', errors: ['Malformed JSON temperature payload'] };
      }
    } else if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
      parsed = Number(trimmed);
    } else {
      return { ok: false, errorCode: 'VALIDATION_ERROR', errors: ['Temperature string is not a valid finite number or JSON object'] };
    }
  }

  if (isFiniteNumber(parsed)) {
    if (!allowSimpleNumericFallback) {
      return { ok: false, errorCode: 'VALIDATION_ERROR', errors: ['Structured temperature JSON payload required'] };
    }
    return {
      ok: true,
      timestampEstimated: true,
      reading: {
        schemaVersion: 1,
        messageId: `mqtt-${receivedAt.getTime()}-${crypto.randomBytes(4).toString('hex')}`,
        deviceId: meta.deviceId || 'qa-rack-01',
        environment: meta.environment || 'qa',
        source: meta.source || 'measured',
        temperatureC: Number(parsed.toFixed(2)),
        measuredAt: receivedAt,
        receivedAt
      }
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, errorCode: 'VALIDATION_ERROR', errors: ['Temperature payload must be a finite number or JSON object'] };
  }

  const tempVal = parsed.temperatureC !== undefined ? parsed.temperatureC : parsed.temperature;
  if (!isFiniteNumber(tempVal)) {
    return { ok: false, errorCode: 'VALIDATION_ERROR', errors: ['temperatureC must be a finite number'] };
  }

  const hasMeasuredAt = parsed.measuredAt !== undefined && parsed.measuredAt !== null;
  const measuredAt = hasMeasuredAt ? parseUtcDate(parsed.measuredAt) : receivedAt;
  if (hasMeasuredAt && !measuredAt) {
    return { ok: false, errorCode: 'VALIDATION_ERROR', errors: ['measuredAt must be a valid Date or ISO string'] };
  }

  const deviceId = typeof parsed.deviceId === 'string' && parsed.deviceId.trim()
    ? parsed.deviceId.trim()
    : meta.deviceId || 'qa-rack-01';
  const environment = parsed.environment || meta.environment || 'qa';
  const source = parsed.source || meta.source || 'measured';
  const messageId = typeof parsed.messageId === 'string' && parsed.messageId.trim()
    ? parsed.messageId.trim()
    : `mqtt-${measuredAt.getTime()}-${crypto.randomBytes(4).toString('hex')}`;

  return {
    ok: true,
    timestampEstimated: !hasMeasuredAt,
    reading: {
      schemaVersion: parsed.schemaVersion === undefined ? 1 : parsed.schemaVersion,
      messageId,
      deviceId,
      environment,
      source,
      temperatureC: tempVal,
      measuredAt,
      receivedAt
    }
  };
}

/**
 * Format activity_events records for Node-RED FlowFuse ui-table (time, event, details).
 * @param {Array<object>} events
 * @param {string} [timezone]
 */
function formatActivityTableRows(events, timezone = 'Asia/Ho_Chi_Minh') {
  if (!Array.isArray(events)) return [];
  return events.map((ev) => {
    const dt = ev.occurredAt instanceof Date ? ev.occurredAt : new Date(ev.occurredAt);
    const time = Number.isNaN(dt.getTime())
      ? '--'
      : dt.toLocaleString('vi-VN', { timeZone: timezone, hour12: false });

    const label = EVENT_LABELS_VI[ev.eventType] || ev.eventType;
    const detailsObj = ev.details && typeof ev.details === 'object' ? ev.details : {};
    const parts = [];
    if (ev.commandId) parts.push(`cmd=${ev.commandId}`);
    if (detailsObj.desiredState) parts.push(`lệnh=${detailsObj.desiredState}`);
    if (detailsObj.reportedState) parts.push(`trạng thái=${detailsObj.reportedState}`);
    if (detailsObj.reason) parts.push(`nguồn=${detailsObj.reason}`);
    if (detailsObj.after && typeof detailsObj.after === 'object') {
      parts.push(`${detailsObj.after.mode} (${detailsObj.after.offThresholdC}..${detailsObj.after.onThresholdC}°C)`);
    } else if (detailsObj.fan && typeof detailsObj.fan === 'object') {
      parts.push(`${detailsObj.fan.mode} (${detailsObj.fan.offThresholdC}..${detailsObj.fan.onThresholdC}°C)`);
    }
    if (detailsObj.message) parts.push(String(detailsObj.message));

    return {
      time,
      event: label,
      details: parts.join(' | ') || JSON.stringify(detailsObj)
    };
  });
}

/**
 * Create a singleton Node-RED backend runtime sharing one MongoDB connection across NC4, CB1, NC5, and optional RFID DB access.
 * @param {{
 *   db?: import('mongodb').Db,
 *   env?: Record<string, string | undefined>,
 *   envPath?: string,
 *   createClient?: (uri: string) => { connect: () => Promise<void>, db: (name: string) => any, close: () => Promise<void> },
 *   retryOpts?: { maxRetries?: number, retryDelayMs?: number }
 * }} [opts]
 */
function createHoangRuntime(opts = {}) {
  const hasCustomEnv = Boolean(opts.env);
  const env = opts.env || process.env;
  const defaults = resolveRuntimeDefaults(env, { envPath: opts.envPath, loadEnv: !hasCustomEnv });

  let client = null;
  let db = opts.db || null;
  let connectPromise = null;
  let rfidService = null;

  async function ensureDb() {
    if (db) return db;
    if (!connectPromise) {
      connectPromise = (async () => {
        let localClient = null;
        try {
          const { uri, dbName } = getMongoConfig(env, { loadEnv: !hasCustomEnv });
          localClient = opts.createClient
            ? opts.createClient(uri)
            : new MongoClient(uri, { serverSelectionTimeoutMS: 15000, connectTimeoutMS: 15000 });
          await localClient.connect();
          client = localClient;
          db = client.db(dbName);
          return db;
        } catch (err) {
          if (localClient) {
            await localClient.close().catch(() => {});
          }
          client = null;
          db = null;
          connectPromise = null;
          throw err;
        }
      })();
    }
    return connectPromise;
  }

  async function healthCheck() {
    try {
      const database = await ensureDb();
      await database.command({ ping: 1 });
      return {
        ok: true,
        dbName: database.databaseName,
        environment: defaults.environment,
        deviceId: defaults.deviceId
      };
    } catch (err) {
      return {
        ok: false,
        errorCode: 'DB_ERROR',
        message: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async function ingestTemperature(rawPayload, meta = {}) {
    const normalized = normalizeTemperaturePayload(rawPayload, {
      environment: meta.environment || defaults.environment,
      deviceId: meta.deviceId || defaults.deviceId,
      source: meta.source || defaults.source,
      allowSimpleNumericFallback: meta.allowSimpleNumericFallback,
      receivedAt: meta.receivedAt
    });

    if (!normalized.ok) {
      return {
        ok: false,
        errorCode: normalized.errorCode,
        errors: normalized.errors,
        reading: null,
        numericTemperatureC: null
      };
    }

    if (normalized.reading.environment !== (meta.environment || defaults.environment) ||
        normalized.reading.deviceId !== (meta.deviceId || defaults.deviceId)) {
      return { ok: false, errorCode: 'VALIDATION_ERROR', errors: ['Temperature device/environment does not match this runtime'], reading: null, numericTemperatureC: null };
    }

    try {
      const database = await ensureDb();
      const dbResult = await saveTemperatureReading(database, normalized.reading, opts.retryOpts);
      return {
        ok: dbResult.ok,
        inserted: dbResult.inserted,
        duplicate: dbResult.duplicate,
        errorCode: dbResult.errorCode || null,
        errors: dbResult.errors || null,
        message: dbResult.message || null,
        timestampEstimated: normalized.timestampEstimated,
        reading: normalized.reading,
        numericTemperatureC: normalized.reading.temperatureC
      };
    } catch (err) {
      return {
        ok: false,
        errorCode: 'DB_ERROR',
        message: err instanceof Error ? err.message : String(err),
        timestampEstimated: normalized.timestampEstimated,
        reading: normalized.reading,
        numericTemperatureC: normalized.reading.temperatureC
      };
    }
  }

  async function getFanSettings(query = {}) {
    const environment = query.environment || defaults.environment;
    const deviceId = query.deviceId || defaults.deviceId;
    try {
      const database = await ensureDb();
      const res = await getDeviceSettings(database, { environment, deviceId }, opts.retryOpts);
      if (!res.ok) return res;
      if (res.found && res.settings) {
        return { ok: true, found: true, settings: res.settings };
      }
      return {
        ok: true,
        found: false,
        settings: {
          schemaVersion: 1,
          deviceId,
          environment,
          fan: { ...defaults.fanDefaults },
          updatedAt: new Date()
        }
      };
    } catch (err) {
      return {
        ok: false,
        errorCode: 'DB_ERROR',
        message: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async function saveFanSettings(input = {}) {
    const now = input.updatedAt instanceof Date ? input.updatedAt : new Date();
    const doc = {
      schemaVersion: 1,
      deviceId: input.deviceId || defaults.deviceId,
      environment: input.environment || defaults.environment,
      fan: {
        mode: input.mode ?? (input.fan && input.fan.mode),
        onThresholdC: Number(input.onThresholdC ?? (input.fan && input.fan.onThresholdC)),
        offThresholdC: Number(input.offThresholdC ?? (input.fan && input.fan.offThresholdC))
      },
      updatedAt: now
    };

    try {
      const database = await ensureDb();
      const prevRes = await getDeviceSettings(
        database,
        { environment: doc.environment, deviceId: doc.deviceId },
        opts.retryOpts
      );
      const beforeFan = prevRes.ok && prevRes.found && prevRes.settings ? prevRes.settings.fan : null;

      const res = await upsertDeviceSettings(database, doc, opts.retryOpts);
      if (!res.ok) return res;

      await saveActivityEvent(
        database,
        {
          schemaVersion: 1,
          eventId: `settings-${now.getTime()}-${crypto.randomBytes(4).toString('hex')}`,
          deviceId: doc.deviceId,
          environment: doc.environment,
          eventType: 'fan.settings.updated',
          occurredAt: now,
          details: { before: beforeFan, after: res.settings.fan }
        },
        opts.retryOpts
      );

      return res;
    } catch (err) {
      return {
        ok: false,
        errorCode: 'DB_ERROR',
        message: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async function recordActivityEvent(eventInput) {
    try {
      const database = await ensureDb();
      return await saveActivityEvent(database, eventInput, opts.retryOpts);
    } catch (err) {
      return {
        ok: false,
        errorCode: 'DB_ERROR',
        message: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async function getTemperatureHistory(query = {}) {
    const from = parseInputTimestamp(query.from, defaults.timezone);
    const to = parseInputTimestamp(query.to, defaults.timezone);
    if (!from || !to) {
      return {
        ok: false,
        errorCode: 'VALIDATION_ERROR',
        errors: ['Valid from and to timestamps are required'],
        empty: true,
        count: 0,
        records: [],
        chartPoints: []
      };
    }

    try {
      const database = await ensureDb();
      return await queryTemperatureHistory(
        database,
        {
          environment: query.environment || defaults.environment,
          deviceId: query.deviceId || defaults.deviceId,
          source: query.source || defaults.source,
          from,
          to,
          limit: query.limit
        },
        opts.retryOpts
      );
    } catch (err) {
      return {
        ok: false,
        errorCode: 'DB_ERROR',
        message: err instanceof Error ? err.message : String(err),
        empty: true,
        count: 0,
        records: [],
        chartPoints: []
      };
    }
  }

  async function getActivityHistory(query = {}) {
    const from = parseInputTimestamp(query.from, defaults.timezone);
    const to = parseInputTimestamp(query.to, defaults.timezone);
    if (!from || !to) {
      return {
        ok: false,
        errorCode: 'VALIDATION_ERROR',
        errors: ['Valid from and to timestamps are required'],
        empty: true,
        total: 0,
        page: 1,
        limit: 50,
        events: [],
        tableRows: []
      };
    }

    try {
      const database = await ensureDb();
      const res = await queryActivityHistory(
        database,
        {
          environment: query.environment || defaults.environment,
          deviceId: query.deviceId || defaults.deviceId,
          from,
          to,
          eventType: query.eventType,
          page: query.page,
          limit: query.limit
        },
        opts.retryOpts
      );
      return {
        ...res,
        tableRows: formatActivityTableRows(res.events, defaults.timezone)
      };
    } catch (err) {
      return {
        ok: false,
        errorCode: 'DB_ERROR',
        message: err instanceof Error ? err.message : String(err),
        empty: true,
        total: 0,
        page: 1,
        limit: 50,
        events: [],
        tableRows: []
      };
    }
  }

  async function getRfidService() {
    if (rfidService) return rfidService;
    const database = await ensureDb();
    rfidService = createRfidService({ db: database, retryOpts: opts.retryOpts });
    return rfidService;
  }

  async function close() {
    if (connectPromise) {
      await connectPromise.catch(() => {});
    }
    if (client) {
      await client.close();
    }
    client = null;
    db = null;
    rfidService = null;
    connectPromise = null;
  }

  return {
    defaults,
    parseInputTimestamp: (raw) => parseInputTimestamp(raw, defaults.timezone),
    normalizeTemperaturePayload,
    formatActivityTableRows: (events) => formatActivityTableRows(events, defaults.timezone),
    ensureDb,
    healthCheck,
    ingestTemperature,
    getFanSettings,
    saveFanSettings,
    recordActivityEvent,
    getTemperatureHistory,
    getActivityHistory,
    getRfidService,
    close
  };
}

module.exports = {
  DEFAULT_BROKER_HOST,
  DEFAULT_BROKER_PORT,
  EVENT_LABELS_VI,
  parseInputTimestamp,
  resolveRuntimeDefaults,
  normalizeTemperaturePayload,
  formatActivityTableRows,
  createHoangRuntime
};
