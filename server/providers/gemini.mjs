import { ProviderError } from '../errors.mjs';
import { finiteUsageInteger, postJson, requireUsage, validateProviderBaseUrl } from './http.mjs';

export function createGeminiAdapter({ baseUrl = 'https://generativelanguage.googleapis.com', apiKey, timeoutMs, allowedHosts = null }) {
  const url = validateProviderBaseUrl(baseUrl, { allowedHosts });
  return {
    id: 'gemini', baseUrl: url.origin,
    async generate({ system, user, model, maxOutputTokens }) {
      if (!apiKey) throw new ProviderError('PROVIDER_KEY_MISSING', 'Gemini 密钥未配置。', 503);
      if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw new ProviderError('PROVIDER_MODEL_INVALID', 'Gemini 模型名不合法。', 503);
      const endpoint = new URL(`/v1beta/models/${model}:generateContent`, url.origin);
      const payload = await postJson(endpoint, {
        timeoutMs, headers: { 'x-goog-api-key': apiKey },
        body: {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens, responseMimeType: 'application/json' },
        },
      });
      const text = (payload?.candidates?.[0]?.content?.parts ?? []).map((p) => p?.text ?? '').join('');
      if (!text.trim()) throw new ProviderError('PROVIDER_EMPTY_OUTPUT', 'Gemini 返回空内容。', 502);
      const u = payload?.usageMetadata ?? {};
      const usage = requireUsage(u.promptTokenCount, u.candidatesTokenCount);
      usage.cachedInputTokens = finiteUsageInteger(u.cachedContentTokenCount) ?? 0;
      usage.reasoningTokens = finiteUsageInteger(u.thoughtsTokenCount);
      if (usage.cachedInputTokens > usage.promptTokens) usage.cachedInputTokens = 0;
      return { text, usage, finishReason: payload?.candidates?.[0]?.finishReason ?? null, providerRequestId: payload?.responseId ?? null };
    },
  };
}
