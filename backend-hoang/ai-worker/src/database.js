const { MongoClient } = require('mongodb');
const { loadEnvFile } = require('../../shared/config/env');
const { getMongoConfig } = require('../../shared/db/client');

function getAiMongoConfig(env = process.env) {
  if (env === process.env) loadEnvFile();
  if (typeof env.MONGODB_AI_URI !== 'string' || !env.MONGODB_AI_URI.trim()) {
    throw new Error('MONGODB_AI_URI is required: configure a dedicated Atlas user with read on the target database');
  }
  return getMongoConfig({ ...env, MONGODB_URI: env.MONGODB_AI_URI.trim() }, { loadEnv: false });
}
async function assertAiReadOnly(db) {
  const result = await db.command({ connectionStatus: 1, showPrivileges: false });
  const roles = result.authInfo?.authenticatedUserRoles;
  if (!Array.isArray(roles) || roles.length === 0 || !roles.every(role => role.role === 'read' && role.db === db.databaseName)) {
    throw new Error('AI database account must have only the read role on the configured database');
  }
  // Verify data access without attempting any database write.
  await db.collection('temperature_readings').findOne({}, { projection: { _id: 1 } });
}
async function connectAiDatabase(env = process.env, createClient) {
  const { uri, dbName } = getAiMongoConfig(env);
  const client = createClient ? createClient(uri) : new MongoClient(uri, { serverSelectionTimeoutMS: 15000, connectTimeoutMS: 15000 });
  try {
    await client.connect();
    const db = client.db(dbName);
    await assertAiReadOnly(db);
    return { db, dbName, close: () => client.close() };
  } catch {
    await client.close().catch(() => {});
    throw new Error('AI database access check failed; verify MONGODB_AI_URI, read-only role, database name and network access');
  }
}
module.exports = { getAiMongoConfig, assertAiReadOnly, connectAiDatabase };
