const { MongoClient } = require('mongodb');
const { loadWorkerEnv } = require('./config');

function getAiMongoConfig(env = process.env) {
  if (env === process.env) loadWorkerEnv();
  const uri = env.MONGODB_AI_URI && env.MONGODB_AI_URI.trim();
  const dbName = env.MONGODB_DB_NAME && env.MONGODB_DB_NAME.trim();
  if (!uri || !/^mongodb(?:\+srv)?:\/\//.test(uri)) throw new Error('MONGODB_AI_URI is required and must be a MongoDB URI');
  if (!dbName) throw new Error('MONGODB_DB_NAME is required');
  return { uri, dbName };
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
