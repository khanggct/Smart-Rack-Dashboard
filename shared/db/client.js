const dns = require('dns');
const { MongoClient } = require('mongodb');
const { loadEnvFile, validateConfig } = require('../config/env');

// Avoid local router DNS refusing _mongodb._tcp SRV lookups on Windows.
dns.setServers(['8.8.8.8', '1.1.1.1']);

/**
 * Resolve MongoDB connection settings from an env object (defaults to process.env).
 * @param {Record<string, string | undefined>} [env]
 * @param {{ loadEnv?: boolean }} [opts]
 * @returns {{ uri: string, dbName: string }}
 */
function getMongoConfig(env = process.env, opts = {}) {
  const shouldLoad = opts.loadEnv !== false && env === process.env;
  if (shouldLoad) {
    loadEnvFile();
  }
  const check = validateConfig(env);
  if (!check.ok) {
    throw new Error(`Invalid environment configuration:\n- ${check.errors.join('\n- ')}`);
  }

  const uri = env.MONGODB_URI;
  if (uri.includes('replace_user') || uri.includes('replace_password')) {
    throw new Error('MONGODB_URI still contains placeholder credentials. Update .env with your MongoDB Atlas URI.');
  }

  return {
    uri,
    dbName: env.MONGODB_DB_NAME
  };
}

/**
 * Connect to MongoDB Atlas, run a callback with the Db instance, and close cleanly.
 * Never logs the URI or credentials.
 * @template T
 * @param {(db: import('mongodb').Db, client: import('mongodb').MongoClient) => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function withMongoDb(fn) {
  const { uri, dbName } = getMongoConfig();
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 15000
  });

  try {
    await client.connect();
    const db = client.db(dbName);
    return await fn(db, client);
  } finally {
    await client.close();
  }
}

module.exports = {
  getMongoConfig,
  withMongoDb
};
