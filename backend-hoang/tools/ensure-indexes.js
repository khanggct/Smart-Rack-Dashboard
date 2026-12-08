const { isDeepStrictEqual } = require('node:util');
const { withMongoDb } = require('../shared/db/client');
const { COLLECTION_SPECS } = require('../shared/contracts/schemas');

/**
 * Compare two index key specifications in exact field order.
 * @param {Record<string, number>} a
 * @param {Record<string, number>} b
 * @returns {boolean}
 */
function sameKeyOrder(a, b) {
  const entriesA = Object.entries(a);
  const entriesB = Object.entries(b);
  if (entriesA.length !== entriesB.length) return false;
  return entriesA.every(([k, v], i) => entriesB[i][0] === k && entriesB[i][1] === v);
}

/**
 * Verify an existing collection's validator, validationLevel, and validationAction match spec.
 * Throws a descriptive error on any mismatch.
 * @param {string} name
 * @param {object} info
 * @param {object} spec
 */
function assertCollectionValidation(name, info, spec) {
  const options = info && info.options ? info.options : {};
  const actualValidator = options.validator;
  const actualLevel = options.validationLevel;
  const actualAction = options.validationAction;
  const mismatches = [];

  if (!actualValidator) {
    mismatches.push('missing validator');
  } else if (!isDeepStrictEqual(actualValidator, spec.validator)) {
    mismatches.push(
      `validator mismatch (expected=${JSON.stringify(spec.validator)}, actual=${JSON.stringify(actualValidator)})`
    );
  }

  if (actualLevel !== 'strict') {
    mismatches.push(`validationLevel mismatch (expected="strict", actual=${JSON.stringify(actualLevel ?? null)})`);
  }

  if (actualAction !== 'error') {
    mismatches.push(`validationAction mismatch (expected="error", actual=${JSON.stringify(actualAction ?? null)})`);
  }

  if (mismatches.length > 0) {
    throw new Error(`Collection "${name}" validation mismatch: ${mismatches.join('; ')}`);
  }
}

async function ensureCollection(db, name, spec) {
  const existing = await db.listCollections({ name }).toArray();
  if (existing.length === 0) {
    await db.createCollection(name, {
      validator: spec.validator,
      validationLevel: 'strict',
      validationAction: 'error'
    });
    console.log(`[db:indexes] Created collection "${name}" with strict validator.`);
  } else {
    assertCollectionValidation(name, existing[0], spec);
    console.log(`[db:indexes] Collection "${name}" already exists with matching strict validator.`);
  }

  const col = db.collection(name);
  const currentIndexes = await col.indexes();

  for (const idx of spec.indexes) {
    const matched = currentIndexes.find(
      (ci) => sameKeyOrder(ci.key, idx.key) && Boolean(ci.unique) === Boolean(idx.unique)
    );
    if (matched) {
      console.log(`[db:indexes] Index OK on "${name}": ${matched.name}`);
    } else {
      await col.createIndex(idx.key, { name: idx.name, unique: idx.unique });
      console.log(`[db:indexes] Created index "${idx.name}" on "${name}".`);
    }
  }
}

async function main() {
  await withMongoDb(async (db) => {
    for (const [name, spec] of Object.entries(COLLECTION_SPECS)) {
      await ensureCollection(db, name, spec);
    }
    console.log('[db:indexes] PASS: All collections and indexes are ready.');
  });
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`[db:indexes] FAIL: ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  sameKeyOrder,
  assertCollectionValidation,
  ensureCollection,
  main
};
