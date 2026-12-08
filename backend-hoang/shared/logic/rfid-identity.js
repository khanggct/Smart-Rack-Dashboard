const SUPPORTED_BYTE_LENGTHS = Object.freeze([4, 7, 10]);
const SUPPORTED_HEX_LENGTHS = Object.freeze([8, 14, 20]);
const MAX_USERNAME_CODEPOINTS = 100;

/**
 * Normalize an RFID UID string to uppercase continuous hex (8, 14, or 20 chars).
 * Accepts continuous hex or consistent single-separator byte pairs (' ', ':', or '-').
 * Rejects non-strings, 0x prefixes, mixed separators, invalid hex, and odd lengths.
 * @param {unknown} rawUid
 * @returns {{ ok: true, normalizedUid: string } | { ok: false, errorCode: 'VALIDATION_ERROR', message: string }}
 */
function normalizeUid(rawUid) {
  if (typeof rawUid !== 'string') {
    return { ok: false, errorCode: 'VALIDATION_ERROR', message: 'UID must be a string' };
  }

  const trimmed = rawUid.trim();
  if (trimmed.length === 0) {
    return { ok: false, errorCode: 'VALIDATION_ERROR', message: 'UID must not be empty' };
  }

  if (/0x/i.test(trimmed)) {
    return { ok: false, errorCode: 'VALIDATION_ERROR', message: 'UID must not contain 0x prefix' };
  }

  let hexOnly = null;

  if (/^[0-9a-fA-F]+$/.test(trimmed)) {
    if (!SUPPORTED_HEX_LENGTHS.includes(trimmed.length)) {
      return {
        ok: false,
        errorCode: 'VALIDATION_ERROR',
        message: 'Continuous UID must be 8, 14, or 20 hex characters'
      };
    }
    hexOnly = trimmed.toUpperCase();
  } else {
    const sepMatch = trimmed.match(/^[0-9a-fA-F]{2}([ :-])[0-9a-fA-F]{2}/);
    if (!sepMatch) {
      return { ok: false, errorCode: 'VALIDATION_ERROR', message: 'Invalid UID format' };
    }
    const sep = sepMatch[1];
    const parts = trimmed.split(sep);
    if (!SUPPORTED_BYTE_LENGTHS.includes(parts.length)) {
      return {
        ok: false,
        errorCode: 'VALIDATION_ERROR',
        message: 'Separated UID must contain 4, 7, or 10 byte pairs'
      };
    }
    for (const part of parts) {
      if (!/^[0-9a-fA-F]{2}$/.test(part)) {
        return {
          ok: false,
          errorCode: 'VALIDATION_ERROR',
          message: 'Each UID byte group must be exactly 2 hex characters with consistent separator'
        };
      }
    }
    hexOnly = parts.join('').toUpperCase();
  }

  return { ok: true, normalizedUid: hexOnly };
}

/**
 * Validate userName: string, trimmed 1..100 Unicode code points.
 * @param {unknown} rawName
 * @returns {{ ok: true, userName: string } | { ok: false, errorCode: 'VALIDATION_ERROR', message: string }}
 */
function validateUserName(rawName) {
  if (typeof rawName !== 'string') {
    return { ok: false, errorCode: 'VALIDATION_ERROR', message: 'userName must be a string' };
  }
  const trimmed = rawName.trim();
  const codePointLen = [...trimmed].length;
  if (codePointLen < 1 || codePointLen > MAX_USERNAME_CODEPOINTS) {
    return {
      ok: false,
      errorCode: 'VALIDATION_ERROR',
      message: `userName must be between 1 and ${MAX_USERNAME_CODEPOINTS} Unicode characters after trim`
    };
  }
  return { ok: true, userName: trimmed };
}

/**
 * Validate strict BSON/JS boolean permission (rejects strings/numbers/null).
 * @param {unknown} rawPermission
 * @returns {{ ok: true, permission: boolean } | { ok: false, errorCode: 'VALIDATION_ERROR', message: string }}
 */
function validatePermission(rawPermission) {
  if (typeof rawPermission !== 'boolean') {
    return { ok: false, errorCode: 'VALIDATION_ERROR', message: 'permission must be a boolean' };
  }
  return { ok: true, permission: rawPermission };
}

/**
 * Build UI DTO for an rfid_cards document (returns full normalized UID).
 * @param {{ _id: any, uid: string, userName: string, permission: boolean }} doc
 */
function buildCardDto(doc) {
  return {
    id: String(doc._id),
    uid: doc.uid,
    userName: doc.userName,
    permission: doc.permission
  };
}

module.exports = {
  SUPPORTED_BYTE_LENGTHS,
  SUPPORTED_HEX_LENGTHS,
  MAX_USERNAME_CODEPOINTS,
  normalizeUid,
  validateUserName,
  validatePermission,
  buildCardDto
};
