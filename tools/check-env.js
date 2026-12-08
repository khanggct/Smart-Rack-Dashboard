const path = require('path');
const { loadEnvFile, validateConfig, maskSecret } = require('../shared/config/env');

function main() {
  const args = process.argv.slice(2);
  const envArgIndex = args.indexOf('--env-file');
  const customEnvPath = envArgIndex !== -1 && args[envArgIndex + 1]
    ? path.resolve(process.cwd(), args[envArgIndex + 1])
    : undefined;

  const envLoad = loadEnvFile(customEnvPath);
  const result = validateConfig(process.env);

  console.log(`[check:env] Node.js: ${process.version}`);
  console.log(`[check:env] Env file loaded: ${envLoad.loaded ? envLoad.path : 'no (.env not found, using process.env)'}`);

  if (result.warnings.length > 0) {
    for (const warning of result.warnings) {
      console.warn(`[check:env] WARN: ${warning}`);
    }
  }

  if (!result.ok) {
    console.error('[check:env] FAIL: Configuration errors detected:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log('[check:env] PASS: Configuration is valid.');
  console.log('[check:env] Summary:', {
    appEnv: result.config.appEnv,
    deviceId: result.config.deviceId,
    source: result.config.source,
    timezone: result.config.timezone,
    aiWorkerPort: result.config.aiWorkerPort,
    aiWorkerCorsOrigin: result.config.aiWorkerCorsOrigin,
    mongoDbName: result.config.mongoDbName,
    mongodbUri: maskSecret('MONGODB_URI', process.env.MONGODB_URI)
  });
}

main();
