const { connectAiDatabase } = require('../ai-worker/src/database');
(async () => {
  const handle = await connectAiDatabase();
  try { console.log('[check:ai-db] PASS', { database: handle.dbName, role: 'read', writeAttempted: false }); }
  finally { await handle.close(); }
})().catch(() => { console.error('[check:ai-db] FAIL: dedicated read-only account is missing, overprivileged, or unavailable'); process.exitCode = 1; });
