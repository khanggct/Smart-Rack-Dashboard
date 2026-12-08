const {
  normalizeUid,
  validateUserName,
  validatePermission,
  buildCardDto
} = require('./rfid-identity');
const {
  insertCard,
  findCardByUid,
  listCardsFromDb,
  updateCardById
} = require('../db/rfid-repository');

/**
 * Check that input is a plain object containing only allowed keys and no MongoDB $ operators.
 * @param {unknown} input
 * @param {string[]} allowedKeys
 * @returns {{ ok: true, value: Record<string, unknown> } | { ok: false, errorCode: 'VALIDATION_ERROR', message: string }}
 */
function checkPlainObjectWithAllowedKeys(input, allowedKeys) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errorCode: 'VALIDATION_ERROR', message: 'Input must be a plain object' };
  }
  for (const key of Object.keys(input)) {
    if (key.startsWith('$') || key.includes('.')) {
      return { ok: false, errorCode: 'VALIDATION_ERROR', message: 'Invalid operator or dotted field name' };
    }
    if (!allowedKeys.includes(key)) {
      return { ok: false, errorCode: 'VALIDATION_ERROR', message: `Unsupported field: ${key}` };
    }
  }
  return { ok: true, value: /** @type {Record<string, unknown>} */ (input) };
}

/**
 * Create an RFID service bound to a MongoDB Db instance (stores normalized UID directly).
 * @param {{
 *   db: import('mongodb').Db,
 *   retryOpts?: { maxRetries?: number, retryDelayMs?: number }
 * }} deps
 */
function createRfidService(deps) {
  if (!deps || !deps.db) {
    throw new Error('db instance is required');
  }

  const retryOpts = deps.retryOpts || {};

  async function createCard(input) {
    const shapeCheck = checkPlainObjectWithAllowedKeys(input, ['uid', 'userName', 'permission']);
    if (!shapeCheck.ok) return shapeCheck;

    const uidCheck = normalizeUid(shapeCheck.value.uid);
    if (!uidCheck.ok) return uidCheck;

    const nameCheck = validateUserName(shapeCheck.value.userName);
    if (!nameCheck.ok) return nameCheck;

    const permCheck = validatePermission(shapeCheck.value.permission);
    if (!permCheck.ok) return permCheck;

    const inserted = await insertCard(
      deps.db,
      {
        uid: uidCheck.normalizedUid,
        userName: nameCheck.userName,
        permission: permCheck.permission
      },
      retryOpts
    );

    if (!inserted.ok) return inserted;

    return {
      ok: true,
      card: buildCardDto(inserted.card)
    };
  }

  async function listCards(query = {}) {
    const shapeCheck = checkPlainObjectWithAllowedKeys(query || {}, ['limit', 'cursor']);
    if (!shapeCheck.ok) return shapeCheck;

    const limit = shapeCheck.value.limit === undefined ? 20 : shapeCheck.value.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return {
        ok: false,
        errorCode: 'VALIDATION_ERROR',
        message: 'limit must be an integer between 1 and 100'
      };
    }

    const cursor = shapeCheck.value.cursor === undefined ? null : shapeCheck.value.cursor;
    const res = await listCardsFromDb(deps.db, { limit, cursor }, retryOpts);
    if (!res.ok) return res;

    return {
      ok: true,
      items: res.items.map(buildCardDto),
      nextCursor: res.nextCursor
    };
  }

  async function updateCard(id, patch) {
    const shapeCheck = checkPlainObjectWithAllowedKeys(patch, ['userName', 'permission']);
    if (!shapeCheck.ok) return shapeCheck;

    const keys = Object.keys(shapeCheck.value);
    if (keys.length === 0) {
      return {
        ok: false,
        errorCode: 'VALIDATION_ERROR',
        message: 'At least one of userName or permission is required'
      };
    }

    const cleanPatch = {};
    if (Object.prototype.hasOwnProperty.call(shapeCheck.value, 'userName')) {
      const nameCheck = validateUserName(shapeCheck.value.userName);
      if (!nameCheck.ok) return nameCheck;
      cleanPatch.userName = nameCheck.userName;
    }
    if (Object.prototype.hasOwnProperty.call(shapeCheck.value, 'permission')) {
      const permCheck = validatePermission(shapeCheck.value.permission);
      if (!permCheck.ok) return permCheck;
      cleanPatch.permission = permCheck.permission;
    }

    const updated = await updateCardById(deps.db, id, cleanPatch, retryOpts);
    if (!updated.ok) return updated;

    return {
      ok: true,
      card: buildCardDto(updated.card)
    };
  }

  // Data lookup only. Authentication and access/lock decisions belong to the caller.
  async function getCardByUid(uid) {
    const uidCheck = normalizeUid(uid);
    if (!uidCheck.ok) return uidCheck;
    const found = await findCardByUid(deps.db, uidCheck.normalizedUid, retryOpts);
    if (!found.ok) return found;
    return { ok: true, card: found.card ? buildCardDto(found.card) : null };
  }

  return {
    createCard,
    listCards,
    updateCard,
    getCardByUid
  };
}

module.exports = {
  createRfidService
};
