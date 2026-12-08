const {
  COLLECTIONS,
  ENVIRONMENTS,
  TEMPERATURE_SOURCES,
  ACTIVITY_EVENT_TYPES
} = require('../contracts/schemas');
const { parseUtcDate } = require('../validation/validators');
const { withRetry } = require('./rack-repository');

const DEFAULT_TEMP_LIMIT = 1000;
const MAX_TEMP_LIMIT = 1000;
const DEFAULT_EVENT_LIMIT = 50;
const MAX_EVENT_LIMIT = 200;

/**
 * Validate common history range parameters [from, to).
 * @param {any} query
 * @param {{ requireSource?: boolean, defaultLimit: number, maxLimit: number }} opts
 */
function validateHistoryFilter(query, opts) {
  const errors = [];
  if (!query || typeof query !== 'object' || Array.isArray(query)) {
    return { ok: false, errors: ['Query must be an object'], filter: null };
  }

  if (!ENVIRONMENTS.includes(query.environment)) {
    errors.push(`environment must be one of: ${ENVIRONMENTS.join(', ')}`);
  }
  if (typeof query.deviceId !== 'string' || !query.deviceId.trim()) {
    errors.push('deviceId must be a non-empty string');
  }

  if (opts.requireSource) {
    if (!TEMPERATURE_SOURCES.includes(query.source)) {
      errors.push(`source must be one of: ${TEMPERATURE_SOURCES.join(', ')}`);
    }
  }

  const from = parseUtcDate(query.from);
  const to = parseUtcDate(query.to);
  if (!from) errors.push('from must be a valid Date or ISO string');
  if (!to) errors.push('to must be a valid Date or ISO string');
  if (from && to && from.getTime() >= to.getTime()) {
    errors.push('from must be strictly earlier than to ([from, to))');
  }

  let limit = opts.defaultLimit;
  if (query.limit !== undefined) {
    if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > opts.maxLimit) {
      errors.push(`limit must be an integer between 1 and ${opts.maxLimit}`);
    } else {
      limit = query.limit;
    }
  }

  let page = 1;
  if (query.page !== undefined) {
    if (!Number.isInteger(query.page) || query.page < 1) {
      errors.push('page must be a positive integer');
    } else {
      page = query.page;
    }
  }

  if (query.eventType !== undefined) {
    if (!ACTIVITY_EVENT_TYPES.includes(query.eventType)) {
      errors.push(`eventType must be one of: ${ACTIVITY_EVENT_TYPES.join(', ')}`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, filter: null };
  }

  return {
    ok: true,
    errors: [],
    filter: {
      environment: query.environment,
      deviceId: query.deviceId.trim(),
      source: opts.requireSource ? query.source : undefined,
      from,
      to,
      limit,
      page,
      eventType: query.eventType
    }
  };
}

/**
 * Query temperature_readings in [from, to) sorted ascending by measuredAt.
 * Returns both raw records and chartPoints [{ x, y }] ready for Node-RED chart.
 * Empty ranges return [] without zero-filling.
 * @param {import('mongodb').Db} db
 * @param {object} query
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [opts]
 */
async function queryTemperatureHistory(db, query, opts = {}) {
  const checked = validateHistoryFilter(query, {
    requireSource: true,
    defaultLimit: DEFAULT_TEMP_LIMIT,
    maxLimit: MAX_TEMP_LIMIT
  });
  if (!checked.ok) {
    return {
      ok: false,
      errorCode: 'VALIDATION_ERROR',
      errors: checked.errors,
      empty: true,
      count: 0,
      records: [],
      chartPoints: []
    };
  }

  const { environment, deviceId, source, from, to, limit } = checked.filter;
  const col = db.collection(COLLECTIONS.TEMPERATURE_READINGS);

  try {
    const records = await withRetry(
      () =>
        col
          .find(
            {
              environment,
              deviceId,
              source,
              measuredAt: { $gte: from, $lt: to }
            },
            {
              projection: {
                _id: 0,
                messageId: 1,
                deviceId: 1,
                environment: 1,
                source: 1,
                temperatureC: 1,
                measuredAt: 1
              }
            }
          )
          .sort({ measuredAt: 1 })
          .limit(limit)
          .toArray(),
      opts
    );

    const chartPoints = records.map((r) => ({
      x: r.measuredAt instanceof Date ? r.measuredAt.toISOString() : new Date(r.measuredAt).toISOString(),
      y: r.temperatureC
    }));

    return {
      ok: true,
      empty: records.length === 0,
      count: records.length,
      range: { from: from.toISOString(), to: to.toISOString() },
      records,
      chartPoints
    };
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

/**
 * Query activity_events in [from, to) sorted descending by occurredAt with pagination.
 * @param {import('mongodb').Db} db
 * @param {object} query
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [opts]
 */
async function queryActivityHistory(db, query, opts = {}) {
  const checked = validateHistoryFilter(query, {
    requireSource: false,
    defaultLimit: DEFAULT_EVENT_LIMIT,
    maxLimit: MAX_EVENT_LIMIT
  });
  if (!checked.ok) {
    return {
      ok: false,
      errorCode: 'VALIDATION_ERROR',
      errors: checked.errors,
      empty: true,
      total: 0,
      page: 1,
      limit: DEFAULT_EVENT_LIMIT,
      events: []
    };
  }

  const { environment, deviceId, from, to, limit, page, eventType } = checked.filter;
  const mongoFilter = {
    environment,
    deviceId,
    occurredAt: { $gte: from, $lt: to }
  };
  if (eventType) {
    mongoFilter.eventType = eventType;
  }

  const col = db.collection(COLLECTIONS.ACTIVITY_EVENTS);
  const skip = (page - 1) * limit;

  try {
    const [total, events] = await withRetry(
      () =>
        Promise.all([
          col.countDocuments(mongoFilter),
          col
            .find(mongoFilter, {
              projection: {
                _id: 0,
                eventId: 1,
                deviceId: 1,
                environment: 1,
                eventType: 1,
                commandId: 1,
                occurredAt: 1,
                details: 1
              }
            })
            .sort({ occurredAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .toArray()
        ]),
      opts
    );

    return {
      ok: true,
      empty: events.length === 0,
      total,
      page,
      limit,
      range: { from: from.toISOString(), to: to.toISOString() },
      events
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'DB_ERROR',
      message: err instanceof Error ? err.message : String(err),
      empty: true,
      total: 0,
      page,
      limit,
      events: []
    };
  }
}

module.exports = {
  DEFAULT_TEMP_LIMIT,
  MAX_TEMP_LIMIT,
  DEFAULT_EVENT_LIMIT,
  MAX_EVENT_LIMIT,
  queryTemperatureHistory,
  queryActivityHistory
};
