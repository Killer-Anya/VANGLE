import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATION = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_requests (
  id TEXT PRIMARY KEY,
  client_request_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  day_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('quoted','authorized','running','succeeded','failed','canceled')),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  model_version TEXT NOT NULL,
  currency TEXT NOT NULL,
  input_type TEXT NOT NULL,
  input_json TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  rate_snapshot_json TEXT NOT NULL,
  pricing_source TEXT NOT NULL,
  pricing_updated_at TEXT NOT NULL,
  markup_bps INTEGER NOT NULL,
  max_output_tokens INTEGER NOT NULL,
  estimated_input_tokens INTEGER NOT NULL,
  max_input_tokens INTEGER NOT NULL,
  estimated_api_cost_micros INTEGER NOT NULL,
  estimated_fee_micros INTEGER NOT NULL,
  estimated_total_micros INTEGER NOT NULL,
  max_budget_micros INTEGER NOT NULL,
  reserved_micros INTEGER NOT NULL DEFAULT 0,
  actual_prompt_tokens INTEGER,
  actual_cached_tokens INTEGER,
  actual_completion_tokens INTEGER,
  input_cost_micros INTEGER,
  output_cost_micros INTEGER,
  api_cost_micros INTEGER,
  platform_fee_micros INTEGER,
  total_micros INTEGER,
  result_json TEXT,
  error_code TEXT,
  error_message TEXT,
  simulated INTEGER NOT NULL DEFAULT 0,
  confirm_idempotency_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  completed_at TEXT,
  UNIQUE(device_id, client_request_id)
);
CREATE INDEX IF NOT EXISTS idx_ai_requests_device_day ON ai_requests(device_id, day_key);
CREATE INDEX IF NOT EXISTS idx_ai_requests_day ON ai_requests(day_key);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  request_id TEXT,
  device_id TEXT,
  event TEXT NOT NULL,
  detail_json TEXT
);
`;

export function openDatabase(filename) {
  if (filename !== ':memory:') fs.mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(MIGRATION);
  db.prepare('INSERT OR IGNORE INTO schema_meta(key,value) VALUES(?,?)').run('schema_version', '1');
  return db;
}

export function closeDatabase(db) {
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* best effort */ }
  db.close();
}

export function audit(db, { requestId = null, deviceId = null, event, detail = null }) {
  db.prepare('INSERT INTO audit_log(at, request_id, device_id, event, detail_json) VALUES(?,?,?,?,?)')
    .run(new Date().toISOString(), requestId, deviceId, event, detail ? JSON.stringify(detail) : null);
}

export function backupDatabase(db, destination) {
  if (destination === ':memory:') throw new Error('Backup target cannot be memory');
  const dir = path.dirname(path.resolve(destination));
  fs.mkdirSync(dir, { recursive: true });
  const escaped = path.resolve(destination).replaceAll("'", "''");
  db.exec(`VACUUM INTO '${escaped}'`);
  return destination;
}
