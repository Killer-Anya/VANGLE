import crypto from 'node:crypto';
import { loadConfig } from './config.mjs';
import { openDatabase, closeDatabase } from './database/db.mjs';
import { createSessionManager } from './auth.mjs';
import { createProviderAdapter } from './providers/index.mjs';
import { AiService } from './service.mjs';
import { createHttpServer } from './http-app.mjs';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const adapter = createProviderAdapter(config);
const service = new AiService({ db, config, adapter });
const sessions = createSessionManager(config.sessionSecret, config.sessionTtlSeconds);
const server = createHttpServer({ config, service, sessions, staticDir: config.serveStatic ? config.distPath : null });
const readiness = service.getReadiness();
console.log(`VANGLE gateway listening on http://${config.host}:${config.port}`);
console.log(`AI billing mode: ${readiness.billingMode}${readiness.canAnalyze ? '' : ' (' + readiness.reasons.join(', ') + ')'}`);
if (config.simulationEnabled) console.log('SIMULATION ONLY: no vendor API calls, no real charges.');
if (!process.env.VANGLE_SESSION_SECRET) console.log('Note: ephemeral anonymous session secret in use; set VANGLE_SESSION_SECRET to keep sessions across restarts.');

server.listen(config.port, config.host);
server.on('error', (error) => { console.error('VANGLE server error:', error.message); process.exitCode = 1; });

let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`Received ${signal}; shutting down.`);
  server.close(() => { closeDatabase(db); process.exit(0); });
  setTimeout(() => { closeDatabase(db); process.exit(0); }, 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
