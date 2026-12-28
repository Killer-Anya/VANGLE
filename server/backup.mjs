#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { openDatabase, backupDatabase, closeDatabase } from './database/db.mjs';

const config = loadConfig();
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const destination = process.argv[2] || path.join(config.root, 'backups', `vangle-${stamp}.sqlite`);
const resolved = path.resolve(destination);
const db = openDatabase(config.dbPath);
try {
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  backupDatabase(db, resolved);
  const stat = fs.statSync(resolved);
  console.log(`SQLite online backup written: ${resolved} (${stat.size} bytes). Restore only while the gateway is stopped.`);
} catch (error) {
  console.error(`Backup failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  closeDatabase(db);
}
