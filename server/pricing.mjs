/** Integer micro-USD pricing helpers. No floating point is used for money. */

export function ceilDiv(numerator, denominator) {
  if (!Number.isSafeInteger(numerator) || numerator < 0) throw new RangeError('numerator must be a non-negative safe integer');
  if (!Number.isSafeInteger(denominator) || denominator <= 0) throw new RangeError('denominator must be a positive safe integer');
  // Division/remainder form avoids integer overflow near Number.MAX_SAFE_INTEGER.
  return Math.floor(numerator / denominator) + (numerator % denominator === 0 ? 0 : 1);
}

export function assertRateSet(rates) {
  for (const key of ['cacheHitMicrosPerMillion', 'cacheMissMicrosPerMillion', 'outputMicrosPerMillion']) {
    if (!Number.isSafeInteger(rates?.[key]) || rates[key] < 0) throw new TypeError(`Invalid rate ${key}`);
  }
  return rates;
}

/** Return the immutable rate snapshot used for both quote and settlement. */
export function buildRateSnapshot({ providerId, provider, modelId, model, markupBps, pricingUpdatedAt, pricingSource, usePeak = true }) {
  if (!provider || !model) throw new Error('Unknown pricing model');
  const period = usePeak ? 'peak' : 'offPeak';
  const rates = assertRateSet(model[period]);
  return {
    providerId, providerName: provider.displayName, modelId, modelVersion: model.modelVersion,
    displayName: model.displayName, period, markupBps,
    rates: { ...rates },
    pricingUpdatedAt, pricingSource,
  };
}

/**
 * Conservative estimate. maxInputTokens is a byte-level upper bound (one token per
 * UTF-8 byte is deliberately pessimistic); maxOutputTokens is the hard provider cap.
 */
export function buildQuoteAmounts({ promptBytes, maxInputTokens, maxOutputTokens, rates, markupBps }) {
  const estimatedInputTokens = Math.ceil(promptBytes / 2);
  if (estimatedInputTokens > maxInputTokens) throw new RangeError('Input exceeds the maximum token budget');
  const estimateApi = ceilDiv(estimatedInputTokens * rates.cacheMissMicrosPerMillion + maxOutputTokens * rates.outputMicrosPerMillion, 1_000_000);
  const estimateFee = ceilDiv(estimateApi * markupBps, 10_000);
  const maxApi = ceilDiv(maxInputTokens * rates.cacheMissMicrosPerMillion + maxOutputTokens * rates.outputMicrosPerMillion, 1_000_000);
  const maxFee = ceilDiv(maxApi * markupBps, 10_000);
  return {
    estimatedInputTokens, maxInputTokens, maxOutputTokens,
    estimatedOutputTokens: maxOutputTokens,
    estimatedApiCostMicros: estimateApi,
    estimatedPlatformFeeMicros: estimateFee,
    estimatedTotalMicros: estimateApi + estimateFee,
    maxBudgetMicros: maxApi + maxFee,
  };
}

/** Actual usage settlement against the exact rate snapshot quoted earlier. */
export function settleUsage({ usage, rates, markupBps }) {
  const promptTokens = usage.promptTokens;
  const completionTokens = usage.completionTokens;
  const cachedTokens = Math.min(usage.cachedInputTokens ?? 0, promptTokens);
  if (![promptTokens, completionTokens, cachedTokens].every((n) => Number.isSafeInteger(n) && n >= 0)) {
    throw new TypeError('Provider usage must be non-negative integers');
  }
  const uncached = promptTokens - cachedTokens;
  const inputCostMicros = ceilDiv(uncached * rates.cacheMissMicrosPerMillion + cachedTokens * rates.cacheHitMicrosPerMillion, 1_000_000);
  const outputCostMicros = ceilDiv(completionTokens * rates.outputMicrosPerMillion, 1_000_000);
  const apiCostMicros = inputCostMicros + outputCostMicros;
  const platformFeeMicros = ceilDiv(apiCostMicros * markupBps, 10_000);
  return {
    promptTokens, completionTokens, cachedInputTokens: cachedTokens,
    uncachedInputTokens: uncached, reasoningTokens: usage.reasoningTokens ?? null,
    inputCostMicros, outputCostMicros, apiCostMicros, platformFeeMicros,
    totalMicros: apiCostMicros + platformFeeMicros,
  };
}

export function formatMicros(micros) {
  if (!Number.isSafeInteger(micros)) return '—';
  const sign = micros < 0 ? '-' : '';
  const abs = Math.abs(micros);
  return `${sign}$${Math.floor(abs / 1_000_000)}.${String(abs % 1_000_000).padStart(6, '0')}`;
}
