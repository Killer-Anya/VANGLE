import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM server module without declaration files
import { buildQuoteAmounts, ceilDiv, settleUsage } from '../../server/pricing.mjs';

const rates = { cacheHitMicrosPerMillion: 6000, cacheMissMicrosPerMillion: 300000, outputMicrosPerMillion: 1200000 };
describe('micro-USD pricing with integer arithmetic', () => {
  it('rounds integer division up and rejects invalid amounts', () => {
    expect(ceilDiv(1, 2)).toBe(1); expect(ceilDiv(0, 5)).toBe(0); expect(ceilDiv(10, 5)).toBe(2);
    expect(ceilDiv(Number.MAX_SAFE_INTEGER, 1)).toBe(Number.MAX_SAFE_INTEGER);
    expect(ceilDiv(Number.MAX_SAFE_INTEGER, 2)).toBe(Math.ceil(Number.MAX_SAFE_INTEGER / 2));
    expect(() => ceilDiv(-1, 5)).toThrow();
  });
  it('builds conservative quote amounts and a higher maximum budget', () => {
    const q = buildQuoteAmounts({ promptBytes: 1000, maxInputTokens: 2000, maxOutputTokens: 500, rates, markupBps: 2000 });
    expect(q.estimatedInputTokens).toBe(500);
    expect(q.estimatedApiCostMicros).toBe(750);
    expect(q.estimatedPlatformFeeMicros).toBe(150);
    expect(q.estimatedTotalMicros).toBe(900);
    expect(q.maxBudgetMicros).toBe(1440);
    expect(q.maxBudgetMicros).toBeGreaterThan(q.estimatedTotalMicros);
  });
  it('charges cached and uncached input separately and uses 20% platform markup, not margin', () => {
    const settled = settleUsage({ usage: { promptTokens: 1000, completionTokens: 200, cachedInputTokens: 200 }, rates, markupBps: 2000 });
    expect(settled.inputCostMicros).toBe(242);
    expect(settled.outputCostMicros).toBe(240);
    expect(settled.apiCostMicros).toBe(482);
    expect(settled.platformFeeMicros).toBe(97);
    expect(settled.totalMicros).toBe(579);
    expect(settled.totalMicros).toBe(settled.apiCostMicros + settled.platformFeeMicros);
  });
  it('clamps cached tokens and handles zero usage', () => {
    const zero = settleUsage({ usage: { promptTokens: 0, completionTokens: 0, cachedInputTokens: 10 }, rates, markupBps: 2000 });
    expect(zero.cachedInputTokens).toBe(0); expect(zero.totalMicros).toBe(0);
    expect(() => settleUsage({ usage: { promptTokens: -1, completionTokens: 0 }, rates, markupBps: 2000 })).toThrow();
  });
});
