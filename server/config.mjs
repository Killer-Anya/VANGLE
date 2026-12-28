import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadEnvFile(filename, env = process.env) {
  if (!fs.existsSync(filename)) return;
  for (const rawLine of fs.readFileSync(filename, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (env[key] === undefined) env[key] = value.replace(/\\n/g, '\n');
  }
}

function intEnv(env, name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`Invalid ${name}: expected integer ${min}..${max}`);
  return value;
}

function boolEnv(env, name, fallback = false) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`Invalid ${name}: expected true or false`);
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), 'utf8'));
}

export function loadConfig({ env = process.env, readEnvFile = true } = {}) {
  if (readEnvFile) loadEnvFile(path.join(ROOT, '.env'), env);
  const pricing = readJson('config/pricing.json');
  const policy = readJson('config/ai-policy.json');
  const models = readJson('config/models.json');
  const production = env.NODE_ENV === 'production';
  const simulationRequested = boolEnv(env, 'VANGLE_BILLING_TEST_MODE', false);
  if (production && simulationRequested) throw new Error('VANGLE_BILLING_TEST_MODE is forbidden when NODE_ENV=production');
  const simulationEnabled = simulationRequested && !production;
  const secret = env.VANGLE_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
  const allowedOrigins = (env.VANGLE_ALLOWED_ORIGIN || 'http://127.0.0.1:4173,http://127.0.0.1:5173,http://localhost:4173,http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean);
  const dbPath = env.VANGLE_DB_PATH || 'server/data/vangle.sqlite';
  const provider = env.VANGLE_PROVIDER || policy.provider;
  const model = env.VANGLE_MODEL || policy.model;
  const operatorFromEnv = {
    legalName: env.VANGLE_OPERATOR_LEGAL_NAME || policy.operator.legalName,
    contactEmail: env.VANGLE_OPERATOR_EMAIL || policy.operator.contactEmail,
    jurisdiction: env.VANGLE_OPERATOR_JURISDICTION || policy.operator.jurisdiction,
    refundPolicy: env.VANGLE_OPERATOR_REFUND_POLICY || policy.operator.refundPolicy,
    reviewedByCounsel: boolEnv(env, 'VANGLE_OPERATOR_REVIEWED_BY_COUNSEL', policy.operator.reviewedByCounsel),
  };
  const providerApiKey = {
    deepseek: env.DEEPSEEK_API_KEY,
    openai: env.OPENAI_API_KEY,
    gemini: env.GEMINI_API_KEY,
    anthropic: env.ANTHROPIC_API_KEY,
    custom: env.VANGLE_CUSTOM_API_KEY,
  }[provider] || '';
  return {
    root: ROOT, production, pricing, policy, models,
    host: env.VANGLE_HOST || '127.0.0.1',
    port: intEnv(env, 'VANGLE_PORT', 8787, { min: 1, max: 65535 }),
    dbPath: dbPath === ':memory:' ? ':memory:' : path.resolve(ROOT, dbPath),
    allowedOrigins,
    sessionSecret: secret,
    sessionTtlSeconds: intEnv(env, 'VANGLE_SESSION_TTL_SECONDS', 30 * 24 * 3600, { min: 300 }),
    aiEnabled: boolEnv(env, 'VANGLE_AI_ENABLED', false),
    operatorConfirmed: boolEnv(env, 'VANGLE_OPERATOR_CONFIRMED', false),
    formalBillingApproved: boolEnv(env, 'VANGLE_FORMAL_BILLING_APPROVED', false),
    emergencyStop: boolEnv(env, 'VANGLE_EMERGENCY_STOP', false),
    simulationEnabled,
    serveStatic: boolEnv(env, 'VANGLE_SERVE_STATIC', false),
    distPath: path.join(ROOT, 'dist'),
    provider, model,
    providerMode: simulationEnabled ? 'simulation' : 'live',
    providerApiKey,
    providerBaseUrlOverride: env.VANGLE_PROVIDER_BASE_URL || null,
    customBaseUrl: env.VANGLE_CUSTOM_BASE_URL || null,
    customModel: env.VANGLE_CUSTOM_MODEL || null,
    openaiModel: env.VANGLE_OPENAI_MODEL || 'gpt-4.1-mini',
    geminiModel: env.VANGLE_GEMINI_MODEL || 'gemini-2.5-flash',
    anthropicModel: env.VANGLE_ANTHROPIC_MODEL || 'claude-sonnet-4-5',
    providerTimeoutMs: intEnv(env, 'VANGLE_PROVIDER_TIMEOUT_MS', 60_000, { min: 1000, max: 180000 }),
    dailyUserBudgetMicros: intEnv(env, 'VANGLE_DAILY_USER_BUDGET_MICROS', 5_000_000),
    dailyGlobalBudgetMicros: intEnv(env, 'VANGLE_DAILY_GLOBAL_BUDGET_MICROS', 50_000_000),
    maxOutputTokens: intEnv(env, 'VANGLE_MAX_OUTPUT_TOKENS', policy.maxOutputTokens, { min: 100, max: 4096 }),
    maxInputBytes: intEnv(env, 'VANGLE_MAX_INPUT_BYTES', policy.maxInputBytes, { min: 2048, max: 60_000 }),
    maxRequestsPerDevicePerDay: intEnv(env, 'VANGLE_DAILY_REQUESTS_PER_DEVICE', policy.maxRequestsPerDevicePerDay, { min: 1, max: 1000 }),
    quoteTtlSeconds: intEnv(env, 'VANGLE_QUOTE_TTL_SECONDS', policy.quoteTtlSeconds, { min: 30, max: 3600 }),
    operator: operatorFromEnv,
    trustProxy: boolEnv(env, 'VANGLE_TRUST_PROXY', false),
    rateLimitPerMinute: intEnv(env, 'VANGLE_RATE_LIMIT_PER_MINUTE', 180, { min: 10, max: 10000 }),
  };
}
