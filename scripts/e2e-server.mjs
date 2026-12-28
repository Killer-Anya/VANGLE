import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// E2E-only gateway: real billing code path, explicit simulation adapter, no
// network provider calls. This script must never be used as a production entry.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dbBase = path.join(root, '.scratch/e2e-final.sqlite');
for (const suffix of ['', '-wal', '-shm']) { try { fs.rmSync(dbBase + suffix, { force: true }); } catch { /* ignore */ } }
process.env.VANGLE_BILLING_TEST_MODE = 'true';
process.env.VANGLE_SERVE_STATIC = 'true';
process.env.VANGLE_SESSION_SECRET = 'e2e-session-secret-not-for-production-use';
process.env.VANGLE_DB_PATH = '.scratch/e2e-final.sqlite';
process.env.VANGLE_PORT = process.env.VANGLE_E2E_PORT || '8787';
if (process.env.NODE_ENV === 'production') {
  console.error('scripts/e2e-server.mjs refuses to run with NODE_ENV=production.');
  process.exit(1);
}
await import('../server/index.mjs');
