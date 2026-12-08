const crypto = require('node:crypto');
const { evaluateAutoFan, evaluateManualFanCommand } = require('../../shared/logic/fan-control');

const DEFAULT_COMMAND_TIMEOUT_MS = 5000;
const DEFAULT_FRESHNESS_SEC = 60;

/**
 * Build standard MQTT fan topics for an environment and deviceId.
 * @param {string} [environment]
 * @param {string} [deviceId]
 */
function buildFanTopics(environment = 'qa', deviceId = 'qa-rack-01') {
  return {
    temperature: `smart-rack/${environment}/${deviceId}/telemetry/temperature`,
    commandFan: `smart-rack/${environment}/${deviceId}/command/fan`,
    ackFan: `smart-rack/${environment}/${deviceId}/ack/fan`
  };
}

/**
 * Create per-device CB1 runtime managing commandId, pending state, ACK matching, timeout, and per-client UI drafts.
 * @param {{
 *   environment?: string,
 *   deviceId?: string,
 *   commandTimeoutMs?: number,
 *   freshnessSec?: number,
 *   onTimeout?: (event: { commandId: string, desiredState: string, reason: string, activityEvent: object, uiStatus: object }) => void,
 *   setTimer?: (fn: () => void, ms: number) => any,
 *   clearTimer?: (handle: any) => void
 * }} [opts]
 */
function createFanRuntime(opts = {}) {
  const environment = opts.environment || 'qa';
  const deviceId = opts.deviceId || 'qa-rack-01';
  const commandTimeoutMs = Number.isFinite(opts.commandTimeoutMs) && opts.commandTimeoutMs > 0
    ? opts.commandTimeoutMs
    : DEFAULT_COMMAND_TIMEOUT_MS;
  const freshnessSec = Number.isFinite(opts.freshnessSec) && opts.freshnessSec > 0
    ? opts.freshnessSec
    : DEFAULT_FRESHNESS_SEC;
  const setTimerFn = opts.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearTimerFn = opts.clearTimer || ((handle) => clearTimeout(handle));
  let timeoutListener = typeof opts.onTimeout === 'function' ? opts.onTimeout : null;

  const topics = buildFanTopics(environment, deviceId);
  const clientDrafts = new Map();

  let currentFanState = 'unknown';
  let pendingCommand = null;
  let pendingTimer = null;
  let lastAckAt = null;
  let lastTimeoutAt = null;
  let brokerConnected = true;

  function clearPendingTimer() {
    if (pendingTimer !== null) {
      clearTimerFn(pendingTimer);
      pendingTimer = null;
    }
  }

  function getUiStatus() {
    const stateText =
      currentFanState === 'on'
        ? 'Đang bật'
        : currentFanState === 'off'
          ? 'Đang tắt'
          : 'Chưa xác nhận';

    if (pendingCommand) {
      return {
        currentFanState,
        isPending: true,
        pendingCommandId: pendingCommand.commandId,
        desiredState: pendingCommand.desiredState,
        label: `Đang chờ xác nhận (${pendingCommand.desiredState === 'on' ? 'BẬT' : 'TẮT'})...`,
        lastAckAt,
        lastTimeoutAt
      };
    }

    return {
      currentFanState,
      isPending: false,
      pendingCommandId: null,
      desiredState: null,
      label: stateText,
      lastAckAt,
      lastTimeoutAt
    };
  }

  function expirePendingCommand(commandId, now = new Date()) {
    if (!pendingCommand || pendingCommand.commandId !== commandId) {
      return { ok: false, ignored: true, reason: 'NO_MATCHING_PENDING_COMMAND' };
    }

    const expired = pendingCommand;
    pendingCommand = null;
    clearPendingTimer();
    lastTimeoutAt = now;

    // Never assume hardware turned on/off when ACK timed out; keep unknown if previously unconfirmed.
    const activityEvent = {
      schemaVersion: 1,
      eventId: `timeout-${expired.commandId}-${now.getTime()}`,
      deviceId,
      environment,
      eventType: 'fan.command.timeout',
      commandId: expired.commandId,
      occurredAt: now,
      details: {
        desiredState: expired.desiredState,
        reason: expired.reason,
        timeoutMs: commandTimeoutMs,
        message: 'ESP32 không phản hồi ACK trong thời gian chờ'
      }
    };

    const result = {
      ok: true,
      commandId: expired.commandId,
      desiredState: expired.desiredState,
      reason: expired.reason,
      activityEvent,
      uiStatus: {
        ...getUiStatus(),
        label: `${getUiStatus().label} (Quá hạn phản hồi)`
      }
    };

    if (timeoutListener) {
      timeoutListener(result);
    }

    return result;
  }

  function issueCommand({ desiredState, reason, now = new Date() }) {
    const issuedAt = now instanceof Date ? now : new Date(now);
    const expiresAt = new Date(issuedAt.getTime() + commandTimeoutMs);
    const commandId = `cmd-${issuedAt.getTime()}-${crypto.randomBytes(4).toString('hex')}`;

    const commandPayload = {
      schemaVersion: 1,
      commandId,
      deviceId,
      desiredState,
      reason,
      issuedAt: issuedAt.toISOString(),
      expiresAt: expiresAt.toISOString()
    };

    pendingCommand = {
      commandId,
      desiredState,
      reason,
      issuedAt,
      expiresAt
    };

    clearPendingTimer();
    pendingTimer = setTimerFn(() => {
      expirePendingCommand(commandId, new Date());
    }, commandTimeoutMs);
    if (pendingTimer && typeof pendingTimer.unref === 'function') {
      pendingTimer.unref();
    }

    const activityEventRequested = {
      schemaVersion: 1,
      eventId: `req-${commandId}`,
      deviceId,
      environment,
      eventType: 'fan.command.requested',
      commandId,
      occurredAt: issuedAt,
      details: {
        desiredState,
        reason,
        topic: topics.commandFan,
        expiresAt: commandPayload.expiresAt
      }
    };

    return {
      ok: true,
      topic: topics.commandFan,
      commandPayload,
      activityEventRequested,
      uiStatus: getUiStatus()
    };
  }

  function setBrokerConnected(connected) {
    brokerConnected = Boolean(connected);
  }

  function requestManualCommand({ desiredState, settings, brokerConnected: brokerFlag, now = new Date() }) {
    const effectiveBroker = brokerFlag !== undefined ? brokerFlag : brokerConnected;
    const decision = evaluateManualFanCommand({
      desiredState,
      settings,
      hasPendingCommand: Boolean(pendingCommand),
      brokerConnected: effectiveBroker
    });

    if (!decision.ok) {
      return {
        ok: false,
        errorCode: decision.errorCode,
        errors: decision.errors,
        uiStatus: getUiStatus()
      };
    }

    return issueCommand({
      desiredState: decision.desiredState,
      reason: 'manual',
      now
    });
  }

  function evaluateAutoTemperature({
    temperatureC,
    measuredAt,
    settings,
    brokerConnected: brokerFlag,
    now = new Date()
  }) {
    const effectiveBroker = brokerFlag !== undefined ? brokerFlag : brokerConnected;
    const decision = evaluateAutoFan({
      temperatureC,
      measuredAt,
      settings,
      currentFanState,
      hasPendingCommand: Boolean(pendingCommand),
      now,
      freshnessSec
    });

    if (!decision.ok || decision.action === 'keep') {
      return {
        ok: decision.ok,
        dispatched: false,
        decision,
        uiStatus: getUiStatus()
      };
    }

    if (!effectiveBroker) {
      return {
        ok: false,
        dispatched: false,
        errorCode: 'BROKER_OFFLINE',
        decision,
        uiStatus: getUiStatus()
      };
    }

    const issued = issueCommand({
      desiredState: decision.desiredState,
      reason: 'auto',
      now
    });

    return {
      ok: true,
      dispatched: true,
      decision,
      ...issued
    };
  }

  function handleAck(rawAck, { now = new Date() } = {}) {
    let parsed = rawAck;
    if (Buffer.isBuffer(rawAck)) {
      parsed = rawAck.toString('utf8');
    }
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        return { ok: false, ignored: true, errorCode: 'INVALID_ACK', errors: ['Malformed ACK JSON'] };
      }
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, ignored: true, errorCode: 'INVALID_ACK', errors: ['ACK must be an object'] };
    }
    if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== 1) {
      return { ok: false, ignored: true, errorCode: 'INVALID_ACK', errors: ['Unsupported ACK schemaVersion'] };
    }
    if (parsed.deviceId && parsed.deviceId !== deviceId) {
      return { ok: false, ignored: true, errorCode: 'WRONG_DEVICE', errors: [`ACK deviceId mismatch: ${parsed.deviceId}`] };
    }
    if (parsed.reportedState !== 'on' && parsed.reportedState !== 'off') {
      return { ok: false, ignored: true, errorCode: 'INVALID_ACK', errors: ['reportedState must be on or off'] };
    }
    if (typeof parsed.commandId !== 'string' || !parsed.commandId.trim()) {
      return { ok: false, ignored: true, errorCode: 'INVALID_ACK', errors: ['commandId is required in ACK'] };
    }

    if (!pendingCommand || pendingCommand.commandId !== parsed.commandId.trim()) {
      return {
        ok: false,
        ignored: true,
        errorCode: 'UNMATCHED_COMMAND_ID',
        errors: [`No pending command matching ${parsed.commandId}`]
      };
    }

    const matched = pendingCommand;
    pendingCommand = null;
    clearPendingTimer();
    currentFanState = parsed.reportedState;
    const ackTime = now instanceof Date ? now : new Date(now);
    lastAckAt = ackTime;

    const activityEventAcknowledged = {
      schemaVersion: 1,
      eventId: `ack-${matched.commandId}`,
      deviceId,
      environment,
      eventType: 'fan.command.acknowledged',
      commandId: matched.commandId,
      occurredAt: ackTime,
      details: {
        desiredState: matched.desiredState,
        reportedState: parsed.reportedState,
        reason: matched.reason,
        acknowledgedAt: typeof parsed.acknowledgedAt === 'string' ? parsed.acknowledgedAt : ackTime.toISOString()
      }
    };

    return {
      ok: true,
      ignored: false,
      commandId: matched.commandId,
      reportedState: parsed.reportedState,
      reason: matched.reason,
      activityEventAcknowledged,
      uiStatus: getUiStatus()
    };
  }

  function setClientDraft(clientId, patch = {}) {
    if (!clientId || typeof clientId !== 'string') return null;
    const prev = clientDrafts.get(clientId) || {};
    const next = { ...prev, ...patch, updatedAt: Date.now() };
    clientDrafts.set(clientId, next);
    return next;
  }

  function getClientDraft(clientId) {
    if (!clientId || typeof clientId !== 'string') return {};
    return clientDrafts.get(clientId) || {};
  }

  function clearClientDraft(clientId) {
    if (!clientId || typeof clientId !== 'string') return;
    clientDrafts.delete(clientId);
  }

  function setTimeoutListener(fn) {
    timeoutListener = typeof fn === 'function' ? fn : null;
  }

  function close() {
    clearPendingTimer();
    pendingCommand = null;
    timeoutListener = null;
    clientDrafts.clear();
  }

  return {
    topics,
    commandTimeoutMs,
    freshnessSec,
    setTimeoutListener,
    setBrokerConnected,
    getUiStatus,
    getStateSnapshot: () => ({
      currentFanState,
      pendingCommand,
      brokerConnected,
      lastAckAt,
      lastTimeoutAt
    }),
    requestManualCommand,
    evaluateAutoTemperature,
    handleAck,
    expirePendingCommand,
    setClientDraft,
    getClientDraft,
    clearClientDraft,
    close
  };
}

module.exports = {
  DEFAULT_COMMAND_TIMEOUT_MS,
  DEFAULT_FRESHNESS_SEC,
  buildFanTopics,
  createFanRuntime
};
