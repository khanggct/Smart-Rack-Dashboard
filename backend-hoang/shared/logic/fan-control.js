const { FAN_MODES, FAN_STATES } = require('../contracts/schemas');
const { parseUtcDate } = require('../validation/validators');

const VALID_FAN_RUNTIME_STATES = Object.freeze(['on', 'off', 'unknown']);
const DEFAULT_FRESHNESS_SEC = 60;

/**
 * Validate fan settings object for control logic.
 * @param {any} settings
 * @returns {{ ok: boolean, errors: string[], fan: { mode: string, onThresholdC: number, offThresholdC: number } | null }}
 */
function validateFanSettingsForLogic(settings) {
  const errors = [];
  const fan = settings && typeof settings === 'object' && settings.fan ? settings.fan : settings;

  if (!fan || typeof fan !== 'object' || Array.isArray(fan)) {
    return { ok: false, errors: ['settings.fan must be an object'], fan: null };
  }

  if (!FAN_MODES.includes(fan.mode)) {
    errors.push(`fan.mode must be one of: ${FAN_MODES.join(', ')}`);
  }
  if (typeof fan.onThresholdC !== 'number' || !Number.isFinite(fan.onThresholdC)) {
    errors.push('fan.onThresholdC must be a finite number');
  }
  if (typeof fan.offThresholdC !== 'number' || !Number.isFinite(fan.offThresholdC)) {
    errors.push('fan.offThresholdC must be a finite number');
  }
  if (
    typeof fan.onThresholdC === 'number' &&
    typeof fan.offThresholdC === 'number' &&
    Number.isFinite(fan.onThresholdC) &&
    Number.isFinite(fan.offThresholdC) &&
    fan.offThresholdC >= fan.onThresholdC
  ) {
    errors.push('fan.offThresholdC must be strictly less than fan.onThresholdC');
  }

  if (errors.length > 0) {
    return { ok: false, errors, fan: null };
  }

  return {
    ok: true,
    errors: [],
    fan: {
      mode: fan.mode,
      onThresholdC: fan.onThresholdC,
      offThresholdC: fan.offThresholdC
    }
  };
}

/**
 * Pure decision function for CB1 Auto fan control.
 * Does NOT send MQTT or mutate DB.
 *
 * @param {{
 *   temperatureC?: number | null,
 *   measuredAt?: Date | string | null,
 *   settings: { fan?: { mode: string, onThresholdC: number, offThresholdC: number } } | { mode: string, onThresholdC: number, offThresholdC: number },
 *   currentFanState?: 'on' | 'off' | 'unknown',
 *   hasPendingCommand?: boolean,
 *   now?: Date | string,
 *   freshnessSec?: number
 * }} input
 * @returns {{
 *   ok: boolean,
 *   action: 'turn_on' | 'turn_off' | 'keep',
 *   desiredState: 'on' | 'off' | null,
 *   reason: string,
 *   isStale: boolean,
 *   errorCode?: string,
 *   errors?: string[],
 *   ageSec?: number
 * }}
 */
function evaluateAutoFan(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      ok: false,
      action: 'keep',
      desiredState: null,
      reason: 'INVALID_INPUT',
      isStale: false,
      errorCode: 'INVALID_INPUT',
      errors: ['Input must be an object']
    };
  }

  const settingsCheck = validateFanSettingsForLogic(input.settings);
  if (!settingsCheck.ok) {
    return {
      ok: false,
      action: 'keep',
      desiredState: null,
      reason: 'INVALID_CONFIG',
      isStale: false,
      errorCode: 'INVALID_CONFIG',
      errors: settingsCheck.errors
    };
  }

  const currentFanState = input.currentFanState === undefined ? 'unknown' : input.currentFanState;
  if (!VALID_FAN_RUNTIME_STATES.includes(currentFanState)) {
    return {
      ok: false,
      action: 'keep',
      desiredState: null,
      reason: 'INVALID_FAN_STATE',
      isStale: false,
      errorCode: 'INVALID_FAN_STATE',
      errors: [`currentFanState must be one of: ${VALID_FAN_RUNTIME_STATES.join(', ')}`]
    };
  }

  const { mode, onThresholdC, offThresholdC } = settingsCheck.fan;
  if (mode === 'manual') {
    return {
      ok: true,
      action: 'keep',
      desiredState: null,
      reason: 'MODE_MANUAL',
      isStale: false
    };
  }

  if (input.hasPendingCommand === true) {
    return {
      ok: true,
      action: 'keep',
      desiredState: null,
      reason: 'COMMAND_PENDING',
      isStale: false
    };
  }

  if (
    input.temperatureC === null ||
    input.temperatureC === undefined ||
    input.measuredAt === null ||
    input.measuredAt === undefined
  ) {
    return {
      ok: true,
      action: 'keep',
      desiredState: null,
      reason: 'NO_DATA',
      isStale: true
    };
  }

  if (typeof input.temperatureC !== 'number' || !Number.isFinite(input.temperatureC)) {
    return {
      ok: false,
      action: 'keep',
      desiredState: null,
      reason: 'INVALID_TEMPERATURE',
      isStale: false,
      errorCode: 'INVALID_TEMPERATURE',
      errors: ['temperatureC must be a finite number']
    };
  }

  const measuredDate = parseUtcDate(input.measuredAt);
  if (!measuredDate) {
    return {
      ok: false,
      action: 'keep',
      desiredState: null,
      reason: 'INVALID_MEASURED_AT',
      isStale: false,
      errorCode: 'INVALID_MEASURED_AT',
      errors: ['measuredAt must be a valid Date or ISO string']
    };
  }

  const nowDate = input.now === undefined ? new Date() : parseUtcDate(input.now);
  if (!nowDate) {
    return {
      ok: false,
      action: 'keep',
      desiredState: null,
      reason: 'INVALID_NOW',
      isStale: false,
      errorCode: 'INVALID_NOW',
      errors: ['now must be a valid Date or ISO string']
    };
  }

  const freshnessSec = input.freshnessSec === undefined ? DEFAULT_FRESHNESS_SEC : input.freshnessSec;
  if (typeof freshnessSec !== 'number' || !Number.isFinite(freshnessSec) || freshnessSec <= 0) {
    return {
      ok: false,
      action: 'keep',
      desiredState: null,
      reason: 'INVALID_CONFIG',
      isStale: false,
      errorCode: 'INVALID_CONFIG',
      errors: ['freshnessSec must be a positive number']
    };
  }

  const ageSec = (nowDate.getTime() - measuredDate.getTime()) / 1000;
  if (ageSec < -5) {
    return {
      ok: false,
      action: 'keep',
      desiredState: null,
      reason: 'FUTURE_TIMESTAMP',
      isStale: false,
      errorCode: 'FUTURE_TIMESTAMP',
      errors: [`measuredAt is in the future beyond 5s tolerance (ageSec=${ageSec})`],
      ageSec
    };
  }
  if (ageSec > freshnessSec) {
    return {
      ok: true,
      action: 'keep',
      desiredState: null,
      reason: 'STALE_DATA',
      isStale: true,
      ageSec
    };
  }

  if (input.temperatureC >= onThresholdC) {
    if (currentFanState === 'on') {
      return {
        ok: true,
        action: 'keep',
        desiredState: null,
        reason: 'ALREADY_ON',
        isStale: false,
        ageSec
      };
    }
    return {
      ok: true,
      action: 'turn_on',
      desiredState: 'on',
      reason: 'TEMP_ABOVE_ON_THRESHOLD',
      isStale: false,
      ageSec
    };
  }

  if (input.temperatureC <= offThresholdC) {
    if (currentFanState === 'off') {
      return {
        ok: true,
        action: 'keep',
        desiredState: null,
        reason: 'ALREADY_OFF',
        isStale: false,
        ageSec
      };
    }
    return {
      ok: true,
      action: 'turn_off',
      desiredState: 'off',
      reason: 'TEMP_BELOW_OFF_THRESHOLD',
      isStale: false,
      ageSec
    };
  }

  return {
    ok: true,
    action: 'keep',
    desiredState: null,
    reason: 'IN_HYSTERESIS_BAND',
    isStale: false,
    ageSec
  };
}

/**
 * Pure validation & decision function for CB1 Manual fan commands.
 * @param {{
 *   desiredState: 'on' | 'off',
 *   settings: object,
 *   hasPendingCommand?: boolean,
 *   brokerConnected?: boolean
 * }} input
 */
function evaluateManualFanCommand(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errorCode: 'INVALID_INPUT', errors: ['Input must be an object'] };
  }

  if (input.brokerConnected === false) {
    return { ok: false, errorCode: 'BROKER_OFFLINE', errors: ['MQTT broker is offline'] };
  }

  const settingsCheck = validateFanSettingsForLogic(input.settings);
  if (!settingsCheck.ok) {
    return { ok: false, errorCode: 'INVALID_CONFIG', errors: settingsCheck.errors };
  }

  if (settingsCheck.fan.mode !== 'manual') {
    return {
      ok: false,
      errorCode: 'MODE_CONFLICT',
      errors: ['Manual fan command is only allowed when fan.mode is manual']
    };
  }

  if (input.hasPendingCommand === true) {
    return {
      ok: false,
      errorCode: 'COMMAND_PENDING',
      errors: ['Another fan command is already pending']
    };
  }

  if (!FAN_STATES.includes(input.desiredState)) {
    return {
      ok: false,
      errorCode: 'INVALID_COMMAND',
      errors: ['desiredState must be on or off']
    };
  }

  return {
    ok: true,
    action: input.desiredState === 'on' ? 'turn_on' : 'turn_off',
    desiredState: input.desiredState,
    reason: 'MANUAL_COMMAND'
  };
}

module.exports = {
  DEFAULT_FRESHNESS_SEC,
  validateFanSettingsForLogic,
  evaluateAutoFan,
  evaluateManualFanCommand
};
