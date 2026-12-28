import { ProviderError } from '../errors.mjs';
import { finiteUsageInteger, postJson, requireUsage, validateProviderBaseUrl } from './http.mjs';

export function createAnthropicAdapter({ baseUrl, apiKey, timeoutMs, allowedHosts = null }) {
  const url = validateProviderBaseUrl(baseUrl, { allowedHosts });
  const endpoint = new URL((url.pathname.replace(/\/+$/, '') || '') + '/v1/messages', url.origin);
  return {
    id: 'anthropic', baseUrl: url.origin,
    async generate({ system, user, model, maxOutputTokens }) {
      if (!apiKey) throw new ProviderError('PROVIDER_KEY_MISSING', 'Anthropic 密钥未配置。', 503);
      const payload = await postJson(endpoint, {
        timeoutMs,
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: { model, system, messages: [{ role: 'user', content: user }], max_tokens: maxOutputTokens, temperature: 0.2 },
      });
      const text = (payload?.content ?? []).filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
      if (!text.trim()) throw new ProviderError('PROVIDER_EMPTY_OUTPUT', 'Anthropic 返回空内容。', 502);
      const usage = requireUsage(payload?.usage?.input_tokens, payload?.usage?.output_tokens);
      usage.cachedInputTokens = finiteUsageInteger(payload?.usage?.cache_read_input_tokens) ?? 0;
      usage.reasoningTokens = null;
      return { text, usage, finishReason: payload?.stop_reason ?? null, providerRequestId: payload?.id ?? null };
    },
  };
}
