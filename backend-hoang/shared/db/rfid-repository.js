const { ObjectId } = require('mongodb');
const { COLLECTIONS } = require('../contracts/schemas');
const { withRetry } = require('./rack-repository');

const UID_INDEX_NAME = 'uniq_rfid_cards_uid';

/**
 * Check whether a MongoDB 11000 error belongs strictly to the uid unique index.
 * Prioritizes exact keyPattern { uid: 1 } or exact index name uniq_rfid_cards_uid.
 * @param {any} err
 * @returns {boolean}
 */
function isUidDuplicateError(err) {
  if (!err || err.code !== 11000) return false;
  if (err.keyPattern && typeof err.keyPattern === 'object') {
    const keys = Object.keys(err.keyPattern);
    return keys.length === 1 && keys[0] === 'uid' && err.keyPattern.uid === 1;
  }
  const msg = String(err.message || '');
  return msg.includes(`index: ${UID_INDEX_NAME}`);
}

/**
 * Parse a strict 24-hex ObjectId string.
 * @param {unknown} id
 * @returns {ObjectId | null}
 */
function parseObjectId(id) {
  if (id instanceof ObjectId) return id;
  if (typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id)) {
    return new ObjectId(id);
  }
  return null;
}

/**
 * Insert a new rfid_cards document (only uid, userName, permission).
 * @param {import('mongodb').Db} db
 * @param {{ uid: string, userName: string, permission: boolean }} cardDoc
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [opts]
 */
async function insertCard(db, cardDoc, opts = {}) {
  const col = db.collection(COLLECTIONS.RFID_CARDS);
  const doc = {
    uid: cardDoc.uid,
    userName: cardDoc.userName,
    permission: cardDoc.permission
  };

  try {
    const res = await withRetry(() => col.insertOne(doc), opts);
    return {
      ok: true,
      card: {
        _id: res.insertedId,
        ...doc
      }
    };
  } catch (err) {
    if (isUidDuplicateError(err)) {
      return {
        ok: false,
        errorCode: 'CARD_ALREADY_EXISTS',
        message: 'Card is already registered'
      };
    }
    return {
      ok: false,
      errorCode: 'DB_ERROR',
      message: 'Database write failed'
    };
  }
}

/**
 * Find a card by its normalized UID directly from MongoDB (no cache).
 * @param {import('mongodb').Db} db
 * @param {string} uid
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [opts]
 */
async function findCardByUid(db, uid, opts = {}) {
  const col = db.collection(COLLECTIONS.RFID_CARDS);
  try {
    const doc = await withRetry(() => col.findOne({ uid }), opts);
    return { ok: true, card: doc || null };
  } catch {
    return {
      ok: false,
      errorCode: 'DB_ERROR',
      message: 'Database lookup failed'
    };
  }
}

/**
 * List rfid_cards sorted by _id descending with cursor pagination.
 * @param {import('mongodb').Db} db
 * @param {{ limit?: number, cursor?: string | null }} [query]
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [opts]
 */
async function listCardsFromDb(db, query = {}, opts = {}) {
  const limit = query.limit ?? 20;
  const cursor = query.cursor ?? null;

  let filter = {};
  if (cursor !== null && cursor !== undefined) {
    const cursorId = parseObjectId(cursor);
    if (!cursorId) {
      return {
        ok: false,
        errorCode: 'VALIDATION_ERROR',
        message: 'cursor must be a valid 24-character ObjectId'
      };
    }
    filter = { _id: { $lt: cursorId } };
  }

  const col = db.collection(COLLECTIONS.RFID_CARDS);
  try {
    const docs = await withRetry(
      () => col.find(filter).sort({ _id: -1 }).limit(limit + 1).toArray(),
      opts
    );
    const hasMore = docs.length > limit;
    const items = hasMore ? docs.slice(0, limit) : docs;
    const nextCursor = hasMore && items.length > 0 ? String(items[items.length - 1]._id) : null;

    return {
      ok: true,
      items,
      nextCursor
    };
  } catch {
    return {
      ok: false,
      errorCode: 'DB_ERROR',
      message: 'Database list query failed'
    };
  }
}

/**
 * Update userName and/or permission by _id using $set (never upserts).
 * @param {import('mongodb').Db} db
 * @param {string} id
 * @param {{ userName?: string, permission?: boolean }} patch
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [opts]
 */
async function updateCardById(db, id, patch, opts = {}) {
  const objectId = parseObjectId(id);
  if (!objectId) {
    return {
      ok: false,
      errorCode: 'VALIDATION_ERROR',
      message: 'id must be a valid 24-character ObjectId'
    };
  }

  const col = db.collection(COLLECTIONS.RFID_CARDS);
  try {
    const updated = await withRetry(
      () =>
        col.findOneAndUpdate(
          { _id: objectId },
          { $set: patch },
          { returnDocument: 'after' }
        ),
      opts
    );

    if (!updated) {
      return {
        ok: false,
        errorCode: 'CARD_NOT_FOUND',
        message: 'Card not found'
      };
    }

    return {
      ok: true,
      card: updated
    };
  } catch {
    return {
      ok: false,
      errorCode: 'DB_ERROR',
      message: 'Database update failed'
    };
  }
}

module.exports = {
  UID_INDEX_NAME,
  isUidDuplicateError,
  parseObjectId,
  insertCard,
  findCardByUid,
  listCardsFromDb,
  updateCardById
};
