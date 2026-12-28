/**
 * Explicit billing-text fixture. Never calls a network provider and never
 * pretends to be a real model. Used only when VANGLE_BILLING_TEST_MODE=true
 * outside production, plus automated tests.
 */

const LABELS = {
  leftElbow: '左肘', rightElbow: '右肘', leftShoulder: '左肩', rightShoulder: '右肩',
  leftHip: '左髋', rightHip: '右髋', leftKnee: '左膝', rightKnee: '右膝',
};

const n = (v, digits = 1) => typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : 'N/A';

export function buildMockAnalysis(input) {
  const evidence = [{
    id: 'ev_limit_2d', kind: 'limitation',
    claim: '二维画面角是投影测量，不等于三维关节角；没有标定、球轨迹或测力台，不能输出精确速度、GRF、力矩或医疗判断。',
    timestampSec: null, metricId: null, sourceId: null,
  }];
  const observations = [];
  const validMetrics = input.metrics.filter((m) => m.current !== null || m.min !== null).slice(0, 3);
  for (const m of validMetrics) {
    const id = `ev_metric_${m.id}`;
    const ts = m.minTimeSec ?? m.maxTimeSec ?? 0;
    evidence.push({
      id, kind: 'metric',
      claim: `${LABELS[m.id] ?? m.id}：当前 ${n(m.current)}°；区间 ${n(m.min)}–${n(m.max)}°；二维投影计算值；置信度 ${n(m.confidence, 2)}；有效覆盖率 ${Math.round((m.coverage ?? 0) * 100)}%。`,
      timestampSec: ts, metricId: m.id, sourceId: null,
    });
    observations.push({
      id: `obs_${m.id}`, kind: 'fact',
      text: `【模拟】${LABELS[m.id] ?? m.id}记录了数字的二维画面角，最小值出现在 ${n(ts, 2)} 秒附近（${n(m.min)}°）。`,
      evidenceRefs: [id], timestampSec: ts, metricId: m.id,
    });
  }
  const insufficient = input.evidenceQuality === 'insufficient' || validMetrics.length === 0;
  if (!validMetrics.length) {
    observations.push({
      id: 'obs_insufficient', kind: 'inference',
      text: '当前没有足够的有效二维角度测量，不能据此判断动作质量。', evidenceRefs: ['ev_limit_2d'], timestampSec: null, metricId: null,
    });
  }
  const sources = input.sources.map((s) => ({ id: s.id, title: s.title, sourceType: 'knowledge', locator: s.locator, reviewStatus: s.reviewStatus }));
  return {
    summary: '【模拟计费测试；未调用任何厂商 API，不是 AI 模型结论，也不构成专业训练建议】此结果用于验证报价、预授权、结算、JSON Schema 和来源引用链。正式分析需要在运营者完成法律、价格与支付审核后配置真实厂商。',
    observations,
    issues: validMetrics.length ? [{
      id: 'issue_review', title: '【模拟】仅供复核流程演练', description: '这是一条结构验证项，不是对动作的负面判断。请对照原始视频与关键帧，由合格教练或本人复核。',
      severity: 'info', evidenceRefs: [`ev_metric_${validMetrics[0].id}`], timestampSec: validMetrics[0].minTimeSec ?? validMetrics[0].maxTimeSec ?? 0,
    }] : [],
    evidence,
    hypotheses: [],
    confidence: {
      overall: insufficient ? 0.2 : 0.5,
      rationale: '【模拟】置信度仅用于测试字段与界面，不表达真实技术判断。',
      limitations: input.limitations,
    },
    recommendations: [{
      id: 'rec_review', kind: 'safety', drillId: null,
      text: '【模拟】先确认训练环境与拍摄安全，再由合格教练人工复核原始视频；本测试结果不能用于诊断、治疗或保证训练效果。',
      evidenceRefs: ['ev_limit_2d'],
    }],
    drills: [],
    validation: {
      insufficientData: insufficient,
      reasons: insufficient ? ['有效二维角度测量不足；且本次为模拟计费测试。'] : ['本次为模拟计费测试，不是真实模型分析。'],
      checks: ['已按 JSON Schema 校验；来源与证据引用已核对；未发送原始视频或图片。'],
    },
    sources,
  };
}

export function createMockAdapter() {
  return {
    id: 'mock', baseUrl: 'none (local simulation)',
    async generate({ system, user, input, maxOutputTokens }) {
      const analysis = buildMockAnalysis(input);
      const text = JSON.stringify(analysis);
      const promptTokens = Math.ceil(Buffer.byteLength(system + '\n' + user, 'utf8') / 2);
      const completionTokens = Math.min(maxOutputTokens, Math.ceil(Buffer.byteLength(text, 'utf8') / 3));
      return {
        text,
        usage: { promptTokens, completionTokens, cachedInputTokens: 0, reasoningTokens: null },
        finishReason: 'stop', providerRequestId: 'mock-local-no-network',
      };
    },
  };
}
