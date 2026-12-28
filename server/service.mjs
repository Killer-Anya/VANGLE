import crypto from 'node:crypto';
import { ApiError, ProviderError } from './errors.mjs';
import { audit } from './database/db.mjs';
import { buildPrompts, getPromptAssets } from './prompts.mjs';
import { inputHash, normalizeAnalysisInput } from './input.mjs';
import { buildQuoteAmounts, buildRateSnapshot, settleUsage } from './pricing.mjs';
import { validateAnalysis } from './schema.mjs';

const ID_RE = /^[A-Za-z0-9_-]{8,100}$/;

function nowIso() { return new Date().toISOString(); }
function dayKey(date = new Date()) { return date.toISOString().slice(0, 10); }
function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }

function publicQuote(row) {
  const snapshot = JSON.parse(row.rate_snapshot_json);
  return {
    requestId: row.id, status: row.status, provider: row.provider, model: row.model,
    modelVersion: row.model_version, displayName: snapshot.displayName,
    currency: row.currency, inputTypes: ['结构化文本（不含视频/图片/音频）'],
    estimatedInputTokens: row.estimated_input_tokens, maxInputTokens: row.max_input_tokens,
    estimatedOutputTokens: row.max_output_tokens, maxOutputTokens: row.max_output_tokens,
    estimatedApiCostMicros: row.estimated_api_cost_micros,
    estimatedPlatformFeeMicros: row.estimated_fee_micros,
    estimatedTotalMicros: row.estimated_total_micros,
    maxBudgetMicros: row.max_budget_micros,
    markupBps: row.markup_bps, rates: snapshot.rates, pricingPeriod: snapshot.period,
    pricingSource: row.pricing_source, pricingUpdatedAt: row.pricing_updated_at,
    createdAt: row.created_at, expiresAt: row.expires_at, simulated: Boolean(row.simulated),
  };
}

function publicBilling(row) {
  return {
    promptTokens: row.actual_prompt_tokens, cachedInputTokens: row.actual_cached_tokens,
    completionTokens: row.actual_completion_tokens,
    inputCostMicros: row.input_cost_micros, outputCostMicros: row.output_cost_micros,
    apiCostMicros: row.api_cost_micros, platformFeeMicros: row.platform_fee_micros,
    totalMicros: row.total_micros, reservedMicros: row.reserved_micros, currency: row.currency,
  };
}

function publicRequest(row, { includeResult = true } = {}) {
  return {
    requestId: row.id, status: row.status, provider: row.provider, model: row.model,
    modelVersion: row.model_version, currency: row.currency, inputType: row.input_type,
    createdAt: row.created_at, updatedAt: row.updated_at, completedAt: row.completed_at,
    simulated: Boolean(row.simulated),
    quote: publicQuote(row),
    billing: row.status === 'succeeded' ? publicBilling(row) : null,
    result: includeResult && row.result_json ? JSON.parse(row.result_json) : null,
    error: row.error_code ? { code: row.error_code, message: row.error_message } : null,
  };
}

export class AiService {
  constructor({ db, config, adapter = null, now = () => new Date() }) {
    this.db = db;
    this.config = config;
    this.adapter = adapter;
    this.now = now;
    this.assets = getPromptAssets();
  }

  getReadiness() {
    const c = this.config;
    const reasons = [];
    if (c.emergencyStop) reasons.push('EMERGENCY_STOP');
    if (c.simulationEnabled) {
      if (reasons.length) {
        return {
          billingMode: 'disabled', canAnalyze: false, simulated: true, reasons,
          notice: '紧急停用已开启：付费 AI（包括模拟计费测试）已暂停；本地功能不受影响。',
          formalBillingApproved: false, paymentCollectionEnabled: false,
        };
      }
      return {
        billingMode: 'simulation', canAnalyze: true, simulated: true, reasons: [],
        notice: '模拟计费测试：不调用任何厂商 API，不产生真实费用；输出为测试夹具。',
        formalBillingApproved: false, paymentCollectionEnabled: false,
      };
    }
    if (!c.aiEnabled) reasons.push('AI_DISABLED');
    if (!c.operatorConfirmed) reasons.push('OPERATOR_NOT_CONFIRMED');
    if (!c.formalBillingApproved) reasons.push('FORMAL_BILLING_NOT_APPROVED');
    const legal = ['legalName', 'contactEmail', 'jurisdiction', 'refundPolicy'].filter((k) => !c.operator[k]);
    if (legal.length) reasons.push('LEGAL_OPERATOR_INCOMPLETE');
    if (!c.operator.reviewedByCounsel) reasons.push('LEGAL_NOT_REVIEWED');
    const providerDef = c.pricing.providers[c.provider];
    const modelDef = providerDef?.models[c.model];
    const pricingVerified = Boolean(c.pricing.verified && providerDef && modelDef && providerDef.priceSource && providerDef.pricingUpdatedAt);
    if (!pricingVerified) reasons.push('PRICING_UNVERIFIED');
    if (!c.providerApiKey) reasons.push('PROVIDER_KEY_MISSING');
    return {
      billingMode: reasons.length ? 'disabled' : 'live', canAnalyze: reasons.length === 0, simulated: false,
      reasons, legalMissing: legal, pricingVerified, formalBillingApproved: c.formalBillingApproved,
      paymentCollectionEnabled: false,
      notice: reasons.length ? '付费 AI 尚未启用：缺少运营与合规配置；本地分析、保存与导出不受影响。' : '付费 AI 已配置。价格按官方峰时价保守计算。',
    };
  }

  assertReady() {
    const readiness = this.getReadiness();
    if (readiness.canAnalyze) return readiness;
    throw new ApiError(503, readiness.reasons[0] ?? 'AI_DISABLED', readiness.notice, { reasons: readiness.reasons });
  }

  ensureAdapter() {
    if (!this.adapter) throw new ApiError(503, 'PROVIDER_NOT_CONFIGURED', '未配置 AI Provider Adapter。');
    return this.adapter;
  }

  resolveRates() {
    const c = this.config;
    const provider = c.pricing.providers[c.provider];
    const model = provider?.models[c.model];
    if (!provider || !model) throw new ApiError(503, 'PRICING_UNAVAILABLE', '该厂商/模型没有已核实的价格配置，不能预授权。');
    const snapshot = buildRateSnapshot({
      providerId: c.provider, provider, modelId: c.model, model,
      markupBps: c.pricing.markupBps, pricingUpdatedAt: provider.pricingUpdatedAt,
      pricingSource: provider.priceSource, usePeak: c.pricing.peakPolicy.usePeakAlwaysForCharging !== false,
    });
    return snapshot;
  }

  getPricingPublic() {
    return {
      currency: this.config.pricing.currency, markupBps: this.config.pricing.markupBps,
      markupExplanation: '费用 = 官方 API 成本 × (1 + 20%)；20% 是运营加价，不是毛利率或已验证成本。',
      pricingUpdatedAt: this.config.pricing.pricingUpdatedAt, source: this.config.pricing.source,
      peakPolicy: this.config.pricing.peakPolicy, exchangeRate: this.config.pricing.exchangeRate,
      provider: this.config.provider, model: this.config.model,
      modelVersion: this.config.pricing.providers[this.config.provider]?.models[this.config.model]?.modelVersion ?? null,
      rates: this.resolveRates().rates, simulated: this.config.simulationEnabled,
      readiness: this.getReadiness(),
    };
  }

  getHealth() {
    const r = this.getReadiness();
    return {
      ok: true, ai: {
        billingMode: r.billingMode, canAnalyze: r.canAnalyze, simulated: r.simulated, reasons: r.reasons,
        notice: r.notice, provider: this.config.provider, model: this.config.model,
        pricingVerified: Boolean(this.config.pricing.providers[this.config.provider]?.models[this.config.model]),
        legalReviewRequired: true, paymentCollectionEnabled: false,
        maxOutputTokens: this.config.maxOutputTokens, maxInputBytes: this.config.maxInputBytes,
        pricesUpdatedAt: this.config.pricing.pricingUpdatedAt,
      },
    };
  }

  budgetUsage(deviceId, day) {
    const rowFor = (where, args) => this.db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status IN ('authorized','running') THEN reserved_micros ELSE 0 END),0) AS reserved,
        COALESCE(SUM(CASE WHEN status = 'succeeded' THEN total_micros ELSE 0 END),0) AS spent
      FROM ai_requests WHERE ${where} AND day_key = ?`).get(...args, day);
    const device = rowFor('device_id = ?', [deviceId]);
    const global = rowFor('1 = 1', []);
    const requestCount = this.db.prepare("SELECT COUNT(*) AS count FROM ai_requests WHERE device_id = ? AND day_key = ? AND status IN ('authorized','running','succeeded')").get(deviceId, day).count;
    return { deviceReserved: Number(device.reserved), deviceSpent: Number(device.spent), globalReserved: Number(global.reserved), globalSpent: Number(global.spent), requestCount: Number(requestCount) };
  }

  quote(deviceId, body) {
    this.assertReady();
    if (!body || typeof body !== 'object') throw new ApiError(400, 'INVALID_BODY', '请求正文必须是 JSON 对象');
    if (body.consent !== true) throw new ApiError(400, 'CONSENT_REQUIRED', '必须先明确授权发送本次结构化摘要。');
    if (body.inputType !== undefined && body.inputType !== 'structured-text') throw new ApiError(400, 'INPUT_TYPE_NOT_ALLOWED', 'MVP 只允许结构化文本，不支持视频、图片或音频。');
    const clientRequestId = String(body.clientRequestId ?? '');
    if (!ID_RE.test(clientRequestId)) throw new ApiError(400, 'INVALID_CLIENT_REQUEST_ID', 'clientRequestId 格式不合法');
    const input = normalizeAnalysisInput(body.input, this.config.policy);
    const hash = inputHash(input);
    const existing = this.db.prepare('SELECT * FROM ai_requests WHERE device_id = ? AND client_request_id = ?').get(deviceId, clientRequestId);
    if (existing) {
      if (existing.input_hash !== hash) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', '同一 clientRequestId 不能用于不同输入。');
      return { quote: publicQuote(existing), reused: true };
    }
    const prompts = buildPrompts(input, this.config.maxInputBytes);
    const snapshot = this.resolveRates();
    const maxInputTokens = this.config.maxInputBytes;
    let amounts;
    try {
      amounts = buildQuoteAmounts({ promptBytes: prompts.bytes, maxInputTokens, maxOutputTokens: this.config.maxOutputTokens, rates: snapshot.rates, markupBps: snapshot.markupBps });
    } catch (error) {
      if (error instanceof RangeError) throw new ApiError(413, 'INPUT_TOO_LARGE', '分析输入超过 Token 上限，请缩短问题或备注。');
      throw error;
    }
    const now = this.now();
    const nowText = now.toISOString();
    const expiresAt = new Date(now.getTime() + this.config.quoteTtlSeconds * 1000).toISOString();
    const id = `aiq_${crypto.randomUUID()}`;
    this.db.prepare(`INSERT INTO ai_requests(
      id,client_request_id,device_id,day_key,status,provider,model,model_version,currency,input_type,
      input_json,input_hash,rate_snapshot_json,pricing_source,pricing_updated_at,markup_bps,max_output_tokens,
      estimated_input_tokens,max_input_tokens,estimated_api_cost_micros,estimated_fee_micros,estimated_total_micros,
      max_budget_micros,reserved_micros,simulated,created_at,updated_at,expires_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, clientRequestId, deviceId, dayKey(now), 'quoted', snapshot.providerId, snapshot.modelId, snapshot.modelVersion,
      this.config.pricing.currency, 'structured-text', JSON.stringify(input), hash, JSON.stringify(snapshot),
      snapshot.pricingSource, snapshot.pricingUpdatedAt, snapshot.markupBps, this.config.maxOutputTokens,
      amounts.estimatedInputTokens, amounts.maxInputTokens, amounts.estimatedApiCostMicros, amounts.estimatedPlatformFeeMicros,
      amounts.estimatedTotalMicros, amounts.maxBudgetMicros, 0, this.config.simulationEnabled ? 1 : 0, nowText, nowText, expiresAt,
    );
    audit(this.db, { requestId: id, deviceId, event: 'quote_created', detail: { hash, maxBudgetMicros: amounts.maxBudgetMicros, simulated: this.config.simulationEnabled } });
    return { quote: publicQuote(this.db.prepare('SELECT * FROM ai_requests WHERE id = ?').get(id)), reused: false };
  }

  getRequest(deviceId, requestId) {
    this.assertOwnId(requestId);
    const row = this.db.prepare('SELECT * FROM ai_requests WHERE id = ? AND device_id = ?').get(requestId, deviceId);
    if (!row) throw new ApiError(404, 'REQUEST_NOT_FOUND', '找不到该分析请求。');
    return publicRequest(row);
  }

  assertOwnId(requestId) {
    if (typeof requestId !== 'string' || !/^aiq_[a-zA-Z0-9-]{8,80}$/.test(requestId)) throw new ApiError(400, 'INVALID_REQUEST_ID', '请求 ID 格式不合法');
  }

  markFailed(row, code, message) {
    const at = nowIso();
    this.db.prepare("UPDATE ai_requests SET status='failed', reserved_micros=0, api_cost_micros=0, platform_fee_micros=0, total_micros=0, error_code=?, error_message=?, updated_at=?, completed_at=? WHERE id=?")
      .run(code, message.slice(0, 500), at, at, row.id);
    const fresh = this.db.prepare('SELECT * FROM ai_requests WHERE id = ?').get(row.id);
    audit(this.db, { requestId: row.id, deviceId: row.device_id, event: 'request_failed', detail: { code, simulated: Boolean(row.simulated) } });
    return publicRequest(fresh);
  }

  cancel(deviceId, requestId) {
    this.assertOwnId(requestId);
    const row = this.db.prepare('SELECT * FROM ai_requests WHERE id = ? AND device_id = ?').get(requestId, deviceId);
    if (!row) throw new ApiError(404, 'REQUEST_NOT_FOUND', '找不到该分析请求。');
    if (row.status !== 'quoted') throw new ApiError(409, 'REQUEST_NOT_CANCELABLE', '只有尚未确认的报价可以取消。');
    const at = nowIso();
    this.db.prepare("UPDATE ai_requests SET status='canceled', reserved_micros=0, updated_at=?, completed_at=? WHERE id=?").run(at, at, row.id);
    audit(this.db, { requestId: row.id, deviceId, event: 'quote_canceled' });
    return publicRequest(this.db.prepare('SELECT * FROM ai_requests WHERE id = ?').get(row.id));
  }

  async confirm(deviceId, requestId, idempotencyKey) {
    this.assertOwnId(requestId);
    if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_.:-]{8,128}$/.test(idempotencyKey)) {
      throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', '确认请求必须带 8–128 位的 Idempotency-Key。');
    }
    this.assertReady();
    const row = this.db.prepare('SELECT * FROM ai_requests WHERE id = ? AND device_id = ?').get(requestId, deviceId);
    if (!row) throw new ApiError(404, 'REQUEST_NOT_FOUND', '找不到该分析请求。');
    if (row.status === 'succeeded') return publicRequest(row);
    if (row.status === 'failed' || row.status === 'canceled') throw new ApiError(409, 'REQUEST_NOT_CONFIRMABLE', row.error_message || '该请求已结束，不能再次确认。', { requestId });
    if (row.status === 'authorized' || row.status === 'running') throw new ApiError(409, 'REQUEST_IN_PROGRESS', '该请求正在处理中，请稍候查询结果，勿重复提交。', { requestId });
    if (this.now().toISOString() > row.expires_at) {
      this.markFailed(row, 'QUOTE_EXPIRED', '报价已过期，请重新获取报价。');
      throw new ApiError(409, 'QUOTE_EXPIRED', '报价已过期，请重新获取报价。', { requestId });
    }
    const snapshot = this.resolveRates();
    const quotedSnapshot = JSON.parse(row.rate_snapshot_json);
    if (JSON.stringify(snapshot.rates) !== JSON.stringify(quotedSnapshot.rates) || snapshot.pricingUpdatedAt !== quotedSnapshot.pricingUpdatedAt || snapshot.markupBps !== quotedSnapshot.markupBps) {
      this.markFailed(row, 'PRICE_CHANGED', '定价已更新，请重新获取报价并确认。');
      throw new ApiError(409, 'PRICE_CHANGED', '定价已更新，请重新获取报价并确认。', { requestId });
    }
    const currentDay = dayKey(this.now());
    const budget = this.budgetUsage(deviceId, currentDay);
    if (budget.requestCount >= this.config.maxRequestsPerDevicePerDay) {
      throw new ApiError(429, 'DEVICE_DAILY_REQUEST_LIMIT', '该设备的今日付费分析次数已达上限。');
    }
    if (budget.deviceSpent + budget.deviceReserved + row.max_budget_micros > this.config.dailyUserBudgetMicros) {
      throw new ApiError(429, 'USER_DAILY_BUDGET_EXCEEDED', '该设备今日付费 AI 预算不足，未发起调用、未扣费。');
    }
    if (budget.globalSpent + budget.globalReserved + row.max_budget_micros > this.config.dailyGlobalBudgetMicros) {
      throw new ApiError(503, 'GLOBAL_DAILY_BUDGET_EXCEEDED', '全站今日付费 AI 预算已触发限流，未发起调用、未扣费。');
    }
    const at = nowIso();
    // Synchronous state transition: Node's single event loop makes this the preauthorization gate.
    const changed = this.db.prepare("UPDATE ai_requests SET status='running', reserved_micros=max_budget_micros, day_key=?, confirm_idempotency_key=?, updated_at=? WHERE id=? AND status='quoted'").run(currentDay, idempotencyKey, at, row.id);
    if (changed.changes !== 1) throw new ApiError(409, 'REQUEST_IN_PROGRESS', '该请求状态已改变，请查询结果。', { requestId });
    audit(this.db, { requestId, deviceId, event: 'preauthorized', detail: { reservedMicros: row.max_budget_micros, simulated: this.config.simulationEnabled } });
    const input = JSON.parse(row.input_json);
    let prompts;
    try {
      prompts = buildPrompts(input, this.config.maxInputBytes);
    } catch (error) {
      const failed = this.markFailed(row, 'INPUT_INVALID', '分析输入无法构建，未调用厂商、未扣费。');
      throw new ApiError(413, 'INPUT_TOO_LARGE', '分析输入超过 Token 上限。', { requestId, request: failed });
    }
    let providerResult;
    try {
      providerResult = await this.ensureAdapter().generate({
        system: prompts.system, user: prompts.user, input, model: row.model, maxOutputTokens: row.max_output_tokens,
      });
    } catch (error) {
      const code = error instanceof ProviderError ? error.code : 'PROVIDER_ERROR';
      const message = error instanceof ProviderError ? error.message : '调用 AI 厂商失败。本次未向用户计费。';
      const fresh = this.db.prepare('SELECT * FROM ai_requests WHERE id = ?').get(row.id);
      const failed = this.markFailed(fresh, code, message);
      throw new ApiError(502, code, message, { requestId, request: failed });
    }
    let settled;
    try {
      settled = settleUsage({ usage: providerResult.usage, rates: quotedSnapshot.rates, markupBps: quotedSnapshot.markupBps });
    } catch (error) {
      const fresh = this.db.prepare('SELECT * FROM ai_requests WHERE id = ?').get(row.id);
      const failed = this.markFailed(fresh, 'PROVIDER_USAGE_INVALID', 'AI 厂商 Token 用量无法核验，本次未向用户计费。');
      throw new ApiError(502, 'PROVIDER_USAGE_INVALID', 'AI 厂商 Token 用量无法核验，本次未向用户计费。', { requestId, request: failed });
    }
    const usageWithinCaps = settled.promptTokens <= row.max_input_tokens && settled.completionTokens <= row.max_output_tokens && settled.totalMicros <= row.max_budget_micros;
    if (!usageWithinCaps) {
      const fresh = this.db.prepare('SELECT * FROM ai_requests WHERE id = ?').get(row.id);
      const failed = this.markFailed(fresh, 'USAGE_OVER_RESERVATION', 'AI 厂商用量超过预留上限，本次未向用户计费；已记录供运营者核查。');
      audit(this.db, { requestId, deviceId, event: 'settlement_overflow', detail: { promptTokens: settled.promptTokens, completionTokens: settled.completionTokens, totalMicros: settled.totalMicros, reserved: row.max_budget_micros } });
      throw new ApiError(502, 'USAGE_OVER_RESERVATION', '用量超过预留上限，本次未向用户计费。', { requestId, request: failed });
    }
    let parsed;
    try {
      const text = String(providerResult.text ?? '').trim();
      const start = text.indexOf('{'); const end = text.lastIndexOf('}');
      if (start < 0 || end <= start) throw new Error('No JSON object');
      parsed = JSON.parse(text.slice(start, end + 1));
    } catch {
      const fresh = this.db.prepare('SELECT * FROM ai_requests WHERE id = ?').get(row.id);
      const failed = this.markFailed(fresh, 'MODEL_OUTPUT_NOT_JSON', '模型输出不是有效 JSON，未向用户计费，可重试。');
      throw new ApiError(502, 'MODEL_OUTPUT_NOT_JSON', '模型输出不是有效 JSON，未向用户计费，可重试。', { requestId, request: failed });
    }
    const schemaErrors = validateAnalysis(parsed, this.assets.schema, input);
    if (schemaErrors.length) {
      const fresh = this.db.prepare('SELECT * FROM ai_requests WHERE id = ?').get(row.id);
      const failed = this.markFailed(fresh, 'MODEL_OUTPUT_INVALID', '模型输出不符合结构或引用校验，未向用户计费，可重试。');
      audit(this.db, { requestId, deviceId, event: 'output_validation_failed', detail: { errorCount: schemaErrors.length, sample: schemaErrors.slice(0, 5).map((s) => s.slice(0, 160)) } });
      throw new ApiError(502, 'MODEL_OUTPUT_INVALID', '模型输出不符合结构或引用校验，未向用户计费，可重试。', { requestId, request: failed });
    }
    const completed = nowIso();
    this.db.prepare(`UPDATE ai_requests SET status='succeeded', reserved_micros=0,
      actual_prompt_tokens=?, actual_cached_tokens=?, actual_completion_tokens=?,
      input_cost_micros=?, output_cost_micros=?, api_cost_micros=?, platform_fee_micros=?, total_micros=?,
      result_json=?, updated_at=?, completed_at=? WHERE id=?`).run(
      settled.promptTokens, settled.cachedInputTokens, settled.completionTokens,
      settled.inputCostMicros, settled.outputCostMicros, settled.apiCostMicros, settled.platformFeeMicros, settled.totalMicros,
      JSON.stringify(parsed), completed, completed, row.id,
    );
    audit(this.db, { requestId, deviceId, event: 'settled', detail: { totalMicros: settled.totalMicros, simulated: this.config.simulationEnabled } });
    return publicRequest(this.db.prepare('SELECT * FROM ai_requests WHERE id = ?').get(row.id));
  }

  history(deviceId, limit = 20) {
    const rows = this.db.prepare('SELECT * FROM ai_requests WHERE device_id = ? ORDER BY created_at DESC LIMIT ?').all(deviceId, Math.min(50, Math.max(1, limit)));
    return rows.map((row) => ({
      ...publicRequest(row, { includeResult: false }),
      preview: String(JSON.parse(row.input_json).question ?? '').slice(0, 80),
    }));
  }
}
