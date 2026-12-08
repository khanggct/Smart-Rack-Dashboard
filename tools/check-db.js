const { withMongoDb } = require('../shared/db/client');

async function main() {
  await withMongoDb(async (db) => {
    const ping = await db.command({ ping: 1 });
    const collections = await db.listCollections().toArray();
    console.log(`[db:check] PASS: Connected to database "${db.databaseName}".`, {
      ping: ping.ok,
      collections: collections.map((c) => c.name)
    });
  });
}

main().catch((err) => {
  console.error(`[db:check] FAIL: ${err.message}`);
  process.exit(1);
});
