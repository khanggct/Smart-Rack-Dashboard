const {
  ENVIRONMENTS,
  TEMPERATURE_SOURCES,
  FAN_MODES,
  FAN_STATES,
  ACTIVITY_EVENT_TYPES,
  FAN_COMMAND_EVENT_TYPES
} = require('../contracts/schemas');

/**
 * Check if value is a non-empty trimmed string.
 * @param {unknown} value
 * @returns {boolean}
 */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Check if value is a finite number (rejects strings, NaN, Infinity).
 * @param {unknown} value
 * @returns {boolean}
 */
function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Parse a Date or ISO-8601 UTC string into a valid Date instance.
 * Rejects plain objects like { "$date": ... } or invalid strings.
 * @param {unknown} value
 * @returns {Date | null}
 */
function parseUtcDate(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : new Date(value.getTime());
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

/**
 * Validate and normalize a temperature_readings document.
 * @param {unknown} input
 * @returns {{ ok: boolean, errors: string[], value: object | null }}
 */
function validateTemperatureReading(input) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['Input must be an object'], value: null };
  }

  const schemaVersion = input.schemaVersion === undefined ? 1 : input.schemaVersion;
  if (schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (!isNonEmptyString(input.messageId)) errors.push('messageId must be a non-empty string');
  if (!isNonEmptyString(input.deviceId)) errors.push('deviceId must be a non-empty string');
  if (!ENVIRONMENTS.includes(input.environment)) {
    errors.push(`environment must be one of: ${ENVIRONMENTS.join(', ')}`);
  }
  if (!TEMPERATURE_SOURCES.includes(input.source)) {
    errors.push(`source must be one of: ${TEMPERATURE_SOURCES.join(', ')}`);
  }
  if (!isFiniteNumber(input.temperatureC)) {
    errors.push('temperatureC must be a finite number');
  }

  const measuredAt = parseUtcDate(input.measuredAt);
  if (!measuredAt) errors.push('measuredAt must be a valid Date or ISO string');

  const receivedAt = input.receivedAt === undefined ? new Date() : parseUtcDate(input.receivedAt);
  if (!receivedAt) errors.push('receivedAt must be a valid Date or ISO string');

  if (errors.length > 0) {
    return { ok: false, errors, value: null };
  }

  return {
    ok: true,
    errors: [],
    value: {
      schemaVersion: 1,
      messageId: input.messageId.trim(),
      deviceId: input.deviceId.trim(),
      environment: input.environment,
      source: input.source,
      temperatureC: input.temperatureC,
      measuredAt,
      receivedAt
    }
  };
}

/**
 * Validate event-specific details payload.
 * @param {string} eventType
 * @param {unknown} details
 * @returns {string[]}
 */
function validateEventDetails(eventType, details) {
  const errors = [];
  if (!details || typeof details !== 'object' || Array.isArray(details)) {
    return ['details must be a plain object'];
  }

  if (eventType === 'fan.command.requested') {
    if (!FAN_STATES.includes(details.desiredState)) {
      errors.push('details.desiredState must be on or off');
    }
    if (!FAN_MODES.includes(details.reason)) {
      errors.push('details.reason must be manual or auto');
    }
  } else if (eventType === 'fan.command.acknowledged') {
    if (!FAN_STATES.includes(details.reportedState)) {
      errors.push('details.reportedState must be on or off');
    }
  } else if (eventType === 'fan.command.failed') {
    if (!isNonEmptyString(details.errorCode) && !isNonEmptyString(details.reason)) {
      errors.push('details.errorCode or details.reason is required');
    }
  } else if (eventType === 'fan.command.timeout') {
    if (!Number.isInteger(details.timeoutMs) || details.timeoutMs <= 0) {
      errors.push('details.timeoutMs must be a positive integer');
    }
  } else if (eventType === 'fan.settings.updated') {
    if (!('before' in details) || !('after' in details)) {
      errors.push('details.before and details.after are required');
    } else if (!details.after || typeof details.after !== 'object' || Array.isArray(details.after)) {
      errors.push('details.after must be an object');
    }
  }

  return errors;
}

/**
 * Validate and normalize an activity_events document.
 * @param {unknown} input
 * @returns {{ ok: boolean, errors: string[], value: object | null }}
 */
function validateActivityEvent(input) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['Input must be an object'], value: null };
  }

  const schemaVersion = input.schemaVersion === undefined ? 1 : input.schemaVersion;
  if (schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (!isNonEmptyString(input.eventId)) errors.push('eventId must be a non-empty string');
  if (!isNonEmptyString(input.deviceId)) errors.push('deviceId must be a non-empty string');
  if (!ENVIRONMENTS.includes(input.environment)) {
    errors.push(`environment must be one of: ${ENVIRONMENTS.join(', ')}`);
  }
  if (!ACTIVITY_EVENT_TYPES.includes(input.eventType)) {
    errors.push(`eventType must be one of: ${ACTIVITY_EVENT_TYPES.join(', ')}`);
  }

  const requiresCommandId = FAN_COMMAND_EVENT_TYPES.includes(input.eventType);
  if (requiresCommandId && !isNonEmptyString(input.commandId)) {
    errors.push('commandId is required for fan.command.* events');
  } else if (input.commandId !== undefined && input.commandId !== null && !isNonEmptyString(input.commandId)) {
    errors.push('commandId must be a non-empty string when provided');
  }

  const occurredAt = parseUtcDate(input.occurredAt);
  if (!occurredAt) errors.push('occurredAt must be a valid Date or ISO string');

  if (ACTIVITY_EVENT_TYPES.includes(input.eventType)) {
    errors.push(...validateEventDetails(input.eventType, input.details));
  } else if (!input.details || typeof input.details !== 'object' || Array.isArray(input.details)) {
    errors.push('details must be a plain object');
  }

  if (errors.length > 0) {
    return { ok: false, errors, value: null };
  }

  const doc = {
    schemaVersion: 1,
    eventId: input.eventId.trim(),
    deviceId: input.deviceId.trim(),
    environment: input.environment,
    eventType: input.eventType,
    occurredAt,
    details: { ...input.details }
  };

  if (isNonEmptyString(input.commandId)) {
    doc.commandId = input.commandId.trim();
  }

  return { ok: true, errors: [], value: doc };
}

/**
 * Validate and normalize a device_settings document.
 * @param {unknown} input
 * @returns {{ ok: boolean, errors: string[], value: object | null }}
 */
function validateDeviceSettings(input) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['Input must be an object'], value: null };
  }

  const schemaVersion = input.schemaVersion === undefined ? 1 : input.schemaVersion;
  if (schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (!isNonEmptyString(input.deviceId)) errors.push('deviceId must be a non-empty string');
  if (!ENVIRONMENTS.includes(input.environment)) {
    errors.push(`environment must be one of: ${ENVIRONMENTS.join(', ')}`);
  }

  if (!input.fan || typeof input.fan !== 'object' || Array.isArray(input.fan)) {
    errors.push('fan must be an object');
  } else {
    if (!FAN_MODES.includes(input.fan.mode)) {
      errors.push(`fan.mode must be one of: ${FAN_MODES.join(', ')}`);
    }
    if (!isFiniteNumber(input.fan.onThresholdC)) {
      errors.push('fan.onThresholdC must be a finite number');
    }
    if (!isFiniteNumber(input.fan.offThresholdC)) {
      errors.push('fan.offThresholdC must be a finite number');
    }
    if (
      isFiniteNumber(input.fan.onThresholdC) &&
      isFiniteNumber(input.fan.offThresholdC) &&
      input.fan.offThresholdC >= input.fan.onThresholdC
    ) {
      errors.push('fan.offThresholdC must be strictly less than fan.onThresholdC');
    }
  }

  const updatedAt = input.updatedAt === undefined ? new Date() : parseUtcDate(input.updatedAt);
  if (!updatedAt) errors.push('updatedAt must be a valid Date or ISO string');

  if (errors.length > 0) {
    return { ok: false, errors, value: null };
  }

  return {
    ok: true,
    errors: [],
    value: {
      schemaVersion: 1,
      deviceId: input.deviceId.trim(),
      environment: input.environment,
      fan: {
        mode: input.fan.mode,
        onThresholdC: input.fan.onThresholdC,
        offThresholdC: input.fan.offThresholdC
      },
      updatedAt
    }
  };
}

module.exports = {
  parseUtcDate,
  validateTemperatureReading,
  validateActivityEvent,
  validateDeviceSettings
};
