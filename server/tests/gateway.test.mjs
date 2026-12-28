import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../config.mjs';
import { openDatabase, closeDatabase } from '../database/db.mjs';
import { AiService } from '../service.mjs';
import { createMockAdapter } from '../providers/mock.mjs';
import { createProviderAdapter } from '../providers/index.mjs';
import { createSessionManager } from '../auth.mjs';
import { createHttpServer } from '../http-app.mjs';
import { ApiError, ProviderError } from '../errors.mjs';

const SECRET = 'test-session-secret-at-least-sixteen-chars';
const DEVICE = 'dev_test_0001';
const INPUT = {
  question: '请说明哪些测量值得回看，以及证据不足的地方。',
  clip: { durationSec: 4, startSec: 0, endSec: 4 },
  athlete: { displayName: '测试运动员', hand: 'right', level: 'unknown' },
  events: [{ type: 'takeoff', timeSec: 1.6 }, { type: 'contact', timeSec: 2.2 }],
  metrics: [
    { id: 'leftElbow', current: 128, min: 95, max: 150, minTimeSec: 0.5, maxTimeSec: 2.1, confidence: 0.9, coverage: 0.95 },
    { id: 'rightElbow', current: 136, min: 100, max: 160, minTimeSec: 0.75, maxTimeSec: 2.3, confidence: 0.85, coverage: 0.9 },
    { id: 'leftKnee', current: 150, min: 120, max: 170, minTimeSec: 0.4, maxTimeSec: 1.8, confidence: 0.9, coverage: 1 },
    { id: 'rightKnee', current: 148, min: 118, max: 168, minTimeSec: 0.45, maxTimeSec: 1.85, confidence: 0.9, coverage: 1 },
  ],
  notes: '仅用于自动测试。',
};
function makeConfig(overrides = {}, env = {}) {
  const base = loadConfig({ env: { VANGLE_SESSION_SECRET: SECRET, VANGLE_DB_PATH: ':memory:', ...env }, readEnvFile: false });
  return { ...base, ...overrides };
}
function makeQuoteBody(id = 'cli_test_0001', patch = {}) {
  return { clientRequestId: id, consent: true, inputType: 'structured-text', input: INPUT, ...patch };
}
function setup(configOverrides = {}, env = {}, adapter = createMockAdapter()) {
  const config = makeConfig(configOverrides, env); const db = openDatabase(':memory:'); const service = new AiService({ db, config, adapter });
  return { config, db, service, adapter };
}
async function expectApiError(promise, code, status) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof ApiError); assert.equal(error.code, code);
    if (status !== undefined) assert.equal(error.status, status);
    return true;
  });
}
const simulationEnv = { VANGLE_BILLING_TEST_MODE: 'true' };

test('default readiness disables paid AI and never exposes a vendor key', () => {
  const { config, db, service } = setup({}, { DEEPSEEK_API_KEY: '' });
  const readiness = service.getReadiness();
  assert.equal(readiness.billingMode, 'disabled'); assert.equal(readiness.canAnalyze, false);
  assert.ok(readiness.reasons.includes('AI_DISABLED')); assert.ok(readiness.reasons.includes('LEGAL_OPERATOR_INCOMPLETE'));
  const healthText = JSON.stringify(service.getHealth());
  assert.ok(!healthText.includes(SECRET)); assert.ok(!healthText.includes('DEEPSEEK_API_KEY'));
  closeDatabase(db);
});

test('explicit simulation mode quotes, preauthorises, settles and marks output simulated', async () => {
  const { db, service, config } = setup({}, simulationEnv);
  assert.equal(service.getReadiness().billingMode, 'simulation');
  const { quote } = service.quote(DEVICE, makeQuoteBody());
  assert.equal(quote.simulated, true); assert.equal(quote.status, 'quoted');
  assert.equal(quote.maxBudgetMicros > quote.estimatedTotalMicros, true);
  const completed = await service.confirm(DEVICE, quote.requestId, 'pay_test_0001');
  assert.equal(completed.status, 'succeeded'); assert.equal(completed.simulated, true);
  assert.ok(completed.result); assert.match(completed.result.summary, /模拟计费测试/);
  assert.equal(completed.billing.promptTokens > 0, true); assert.equal(completed.billing.completionTokens > 0, true);
  assert.equal(completed.billing.platformFeeMicros, Math.ceil(completed.billing.apiCostMicros * 2000 / 10000));
  assert.equal(completed.billing.totalMicros, completed.billing.apiCostMicros + completed.billing.platformFeeMicros);
  assert.ok(completed.billing.totalMicros <= quote.maxBudgetMicros);
  assert.ok(completed.billing.promptTokens <= quote.maxInputTokens);
  assert.ok(completed.billing.completionTokens <= quote.maxOutputTokens);
  const row = db.prepare('SELECT status,reserved_micros,total_micros,error_code FROM ai_requests WHERE id=?').get(quote.requestId);
  assert.deepEqual({ ...row }, { status: 'succeeded', reserved_micros: 0, total_micros: completed.billing.totalMicros, error_code: null });
  closeDatabase(db);
});

test('quotes and confirmations are idempotent; a reused client id cannot change input', () => {
  const { db, service } = setup({}, simulationEnv);
  const first = service.quote(DEVICE, makeQuoteBody());
  const again = service.quote(DEVICE, makeQuoteBody());
  assert.equal(first.reused, false); assert.equal(again.reused, true); assert.equal(first.quote.requestId, again.quote.requestId);
  assert.throws(() => service.quote(DEVICE, makeQuoteBody('cli_test_0001', { input: { ...INPUT, question: 'changed' } })), (error) => error instanceof ApiError && error.code === 'IDEMPOTENCY_CONFLICT');
  assert.equal(service.quote(DEVICE, makeQuoteBody('cli_other_0002')).reused, false);
  return (async () => {
    const done = await service.confirm(DEVICE, first.quote.requestId, 'pay_same_0001');
    const repeated = await service.confirm(DEVICE, first.quote.requestId, 'pay_same_0001');
    assert.deepEqual(repeated, done);
    const count = db.prepare('SELECT COUNT(*) AS c FROM ai_requests WHERE device_id=? AND status=?').get(DEVICE, 'succeeded').c;
    assert.equal(count, 1);
    const day = new Date().toISOString().slice(0, 10); const usage = service.budgetUsage(DEVICE, day);
    assert.equal(usage.deviceSpent, done.billing.totalMicros); assert.equal(usage.deviceReserved, 0);
    closeDatabase(db);
  })();
});

test('daily budget blocks confirmation before calling the provider and leaves no reservation', async () => {
  let calls = 0; const mock = createMockAdapter();
  const adapter = { id: 'spy', async generate(args) { calls++; return mock.generate(args); } };
  const { db, service } = setup({ dailyUserBudgetMicros: 1 }, simulationEnv, adapter);
  const { quote } = service.quote(DEVICE, makeQuoteBody());
  await expectApiError(service.confirm(DEVICE, quote.requestId, 'pay_budget_001'), 'USER_DAILY_BUDGET_EXCEEDED', 429);
  assert.equal(calls, 0);
  const row = db.prepare('SELECT status,reserved_micros FROM ai_requests WHERE id=?').get(quote.requestId);
  assert.equal(row.status, 'quoted'); assert.equal(row.reserved_micros, 0);
  closeDatabase(db);
});

test('global budget and emergency stop are checked server-side', async () => {
  let calls = 0; const mock = createMockAdapter();
  const adapter = { id: 'spy', async generate(args) { calls++; return mock.generate(args); } };
  const global = setup({ dailyGlobalBudgetMicros: 1 }, simulationEnv, adapter);
  const q1 = global.service.quote(DEVICE, makeQuoteBody());
  await expectApiError(global.service.confirm(DEVICE, q1.quote.requestId, 'pay_global_001'), 'GLOBAL_DAILY_BUDGET_EXCEEDED', 503);
  assert.equal(calls, 0); closeDatabase(global.db);
  const stopped = setup({ emergencyStop: true }, simulationEnv, adapter);
  await expectApiError(Promise.resolve().then(() => stopped.service.quote(DEVICE, makeQuoteBody())), 'EMERGENCY_STOP', 503);
  assert.equal(calls, 0); closeDatabase(stopped.db);
});

test('provider failure releases the preauthorisation and charges nothing', async () => {
  const adapter = { id: 'failing', async generate() { throw new ProviderError('PROVIDER_TIMEOUT', '模拟上游超时。', 504); } };
  const { db, service } = setup({}, simulationEnv, adapter);
  const { quote } = service.quote(DEVICE, makeQuoteBody());
  await expectApiError(service.confirm(DEVICE, quote.requestId, 'pay_fail_001'), 'PROVIDER_TIMEOUT', 502);
  const row = db.prepare('SELECT status,reserved_micros,total_micros,error_code FROM ai_requests WHERE id=?').get(quote.requestId);
  assert.equal(row.status, 'failed'); assert.equal(row.reserved_micros, 0); assert.equal(row.total_micros, 0); assert.equal(row.error_code, 'PROVIDER_TIMEOUT');
  const usage = service.budgetUsage(DEVICE, new Date().toISOString().slice(0, 10));
  assert.equal(usage.deviceSpent, 0); assert.equal(usage.deviceReserved, 0);
  const retry = service.quote(DEVICE, makeQuoteBody('cli_fail_retry_2'));
  assert.equal(retry.reused, false);
  closeDatabase(db);
});

test('invalid JSON and invalid source citations fail closed with no charge', async () => {
  const invalidJson = { id: 'badjson', async generate() { return { text: 'not json', usage: { promptTokens: 100, completionTokens: 10, cachedInputTokens: 0 } }; } };
  const a = setup({}, simulationEnv, invalidJson); const qa = a.service.quote(DEVICE, makeQuoteBody());
  await expectApiError(a.service.confirm(DEVICE, qa.quote.requestId, 'pay_badjson_01'), 'MODEL_OUTPUT_NOT_JSON', 502);
  assert.equal(a.db.prepare('SELECT status,total_micros,reserved_micros FROM ai_requests WHERE id=?').get(qa.quote.requestId).status, 'failed');
  closeDatabase(a.db);
  const base = createMockAdapter();
  const fabricating = { id: 'fabricator', async generate(args) { const out = await base.generate(args); const parsed = JSON.parse(out.text); parsed.sources = [{ id: 'fake-source', title: '不存在的教练标准', sourceType: 'knowledge', locator: 'https://example.invalid/fake', reviewStatus: 'approved' }]; parsed.evidence[0].sourceId = 'fake-source'; parsed.evidence[0].kind = 'knowledge'; return { ...out, text: JSON.stringify(parsed) }; } };
  const b = setup({}, simulationEnv, fabricating); const qb = b.service.quote(DEVICE, makeQuoteBody());
  await expectApiError(b.service.confirm(DEVICE, qb.quote.requestId, 'pay_fabricate_1'), 'MODEL_OUTPUT_INVALID', 502);
  const row = b.db.prepare('SELECT status,total_micros,api_cost_micros FROM ai_requests WHERE id=?').get(qb.quote.requestId);
  assert.equal(row.status, 'failed'); assert.equal(row.total_micros, 0); assert.equal(row.api_cost_micros, 0);
  closeDatabase(b.db);
});

test('quotes expire and price changes require a fresh quote', async () => {
  let now = new Date('2026-12-22T10:00:00Z');
  const cfg = makeConfig({}, simulationEnv); const db = openDatabase(':memory:'); const service = new AiService({ db, config: cfg, adapter: createMockAdapter(), now: () => now });
  const q = service.quote(DEVICE, makeQuoteBody());
  now = new Date(new Date(q.quote.expiresAt).getTime() + 1000);
  await expectApiError(service.confirm(DEVICE, q.quote.requestId, 'pay_expired_01'), 'QUOTE_EXPIRED', 409);
  assert.equal(db.prepare('SELECT status FROM ai_requests WHERE id=?').get(q.quote.requestId).status, 'failed');
  closeDatabase(db);
  const c2 = makeConfig({}, simulationEnv); const db2 = openDatabase(':memory:'); const s2 = new AiService({ db: db2, config: c2, adapter: createMockAdapter() });
  const q2 = s2.quote(DEVICE, makeQuoteBody()); c2.pricing.markupBps = 2100;
  await expectApiError(s2.confirm(DEVICE, q2.quote.requestId, 'pay_pricechange'), 'PRICE_CHANGED', 409);
  closeDatabase(db2);
});

test('adapter factory is explicit about provider support and never reads URLs from requests', () => {
  const cfg = makeConfig({}, simulationEnv);
  assert.equal(createProviderAdapter(cfg).id, 'mock');
  const live = makeConfig({ provider: 'deepseek', providerMode: 'live', simulationEnabled: false, providerApiKey: 'not-a-real-key' }, {});
  const deepseek = createProviderAdapter(live); assert.equal(deepseek.id, 'deepseek'); assert.equal(deepseek.baseUrl, 'https://api.deepseek.com');
  const custom = makeConfig({ provider: 'custom', customBaseUrl: 'http://localhost:1234/v1', customModel: 'x', simulationEnabled: false }, {});
  assert.throws(() => createProviderAdapter(custom));
});

async function startTestServer() {
  const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vangle-static-'));
  fs.mkdirSync(path.join(staticDir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><title>VANGLE TEST SHELL</title>');
  fs.writeFileSync(path.join(staticDir, 'assets', 'app.js'), 'console.log("vangle fixture");');
  const config = { ...makeConfig({}, simulationEnv), allowedOrigins: ['http://127.0.0.1:4173'] };
  const db = openDatabase(':memory:'); const service = new AiService({ db, config, adapter: createMockAdapter() });
  const sessions = createSessionManager(SECRET, config.sessionTtlSeconds);
  const server = createHttpServer({ config, service, sessions, staticDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); const base = `http://127.0.0.1:${address.port}`;
  return { config, db, service, server, base, staticDir, cleanup: async () => { await new Promise((resolve) => server.close(resolve)); closeDatabase(db); fs.rmSync(staticDir, { recursive: true, force: true }); } };
}

test('HTTP gateway: anonymous session, CORS, auth, idempotent confirm, isolation, static safety', async () => {
  const ctx = await startTestServer();
  try {
    const health = await fetch(`${ctx.base}/api/health`); const healthText = await health.text();
    assert.equal(health.status, 200); assert.ok(!healthText.includes(SECRET)); assert.ok(!healthText.includes('not-a-real-key'));
    const noAuth = await fetch(`${ctx.base}/api/ai/quote`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:4173' }, body: JSON.stringify(makeQuoteBody()) });
    assert.equal(noAuth.status, 401);
    const badOrigin = await fetch(`${ctx.base}/api/health`, { headers: { origin: 'https://evil.example' } }); assert.equal(badOrigin.status, 403);
    const sessionResponse = await fetch(`${ctx.base}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const session = await sessionResponse.json(); assert.equal(sessionResponse.status, 200); assert.match(session.token, /\./);
    const authHeaders = { authorization: `Bearer ${session.token}`, origin: 'http://127.0.0.1:4173', 'content-type': 'application/json' };
    const quoteRes = await fetch(`${ctx.base}/api/ai/quote`, { method: 'POST', headers: authHeaders, body: JSON.stringify(makeQuoteBody('cli_http_00001')) });
    const quoteBody = await quoteRes.json(); assert.equal(quoteRes.status, 200); assert.equal(quoteBody.quote.simulated, true);
    const noKeyRes = await fetch(`${ctx.base}/api/ai/requests/${quoteBody.quote.requestId}/confirm`, { method: 'POST', headers: authHeaders, body: '{}' }); assert.equal(noKeyRes.status, 400);
    const confirmRes = await fetch(`${ctx.base}/api/ai/requests/${quoteBody.quote.requestId}/confirm`, { method: 'POST', headers: { ...authHeaders, 'idempotency-key': 'pay_http_00001' }, body: '{}' });
    const confirmed = await confirmRes.json(); assert.equal(confirmRes.status, 200, JSON.stringify(confirmed)); assert.equal(confirmed.request.status, 'succeeded'); assert.equal(confirmed.request.simulated, true);
    const againRes = await fetch(`${ctx.base}/api/ai/requests/${quoteBody.quote.requestId}/confirm`, { method: 'POST', headers: { ...authHeaders, 'idempotency-key': 'pay_http_00001' }, body: '{}' });
    const again = await againRes.json(); assert.equal(again.request.billing.totalMicros, confirmed.request.billing.totalMicros);
    const otherSession = await (await fetch(`${ctx.base}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    const foreign = await fetch(`${ctx.base}/api/ai/requests/${quoteBody.quote.requestId}`, { headers: { authorization: `Bearer ${otherSession.token}` } }); assert.equal(foreign.status, 404);
    const history = await (await fetch(`${ctx.base}/api/ai/history`, { headers: { authorization: `Bearer ${session.token}` } })).json();
    assert.equal(history.items.length, 1); assert.equal(history.items[0].result, null);
    const staticHome = await fetch(`${ctx.base}/`); const html = await staticHome.text();
    assert.equal(staticHome.status, 200); assert.match(html, /VANGLE TEST SHELL/); assert.match(staticHome.headers.get('content-security-policy') ?? '', /wasm-unsafe-eval/); assert.equal(staticHome.headers.get('x-frame-options'), 'DENY');
    const asset = await fetch(`${ctx.base}/assets/app.js`); assert.equal(asset.status, 200); assert.match(asset.headers.get('content-type') ?? '', /javascript/);
    for (const privatePath of ['/server/index.mjs', '/server/data/vangle.sqlite', '/.env', '/package.json', '/../package.json', '/%2e%2e%2fpackage.json']) {
      const res = await fetch(`${ctx.base}${privatePath}`); const text = await res.text();
      assert.notEqual(res.status, 200, `private path must not be served: ${privatePath}`);
      assert.ok(!text.includes('vangle-ai-gateway') && !text.includes('"dependencies"'), `private content leaked: ${privatePath}`);
    }
    const traversal = await fetch(`${ctx.base}/%2e%2e%2fsecret.txt`); assert.ok([403, 404].includes(traversal.status));
  } finally { await ctx.cleanup(); }
});
