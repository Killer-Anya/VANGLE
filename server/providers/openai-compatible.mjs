import { ProviderError } from '../errors.mjs';
import { finiteUsageInteger, postJson, requireUsage, validateProviderBaseUrl } from './http.mjs';

/**
 * Works with DeepSeek and OpenAI-compatible chat completions. The endpoint is
 * always derived from operator config, never from the client request.
 */
export function createOpenAiCompatibleAdapter({ id, baseUrl, apiKey, timeoutMs, allowedHosts = null, extraHeaders = {} }) {
  const url = validateProviderBaseUrl(baseUrl, { allowedHosts });
  const endpoint = new URL(url.pathname.replace(/\/+$/, '') + '/chat/completions', url.origin);
  return {
    id, baseUrl: url.origin + url.pathname.replace(/\/+$/, ''),
    async generate({ system, user, model, maxOutputTokens }) {
      if (!apiKey) throw new ProviderError('PROVIDER_KEY_MISSING', 'AI 厂商密钥未配置，无法调用。', 503);
      const payload = await postJson(endpoint, {
        timeoutMs, headers: { authorization: `Bearer ${apiKey}`, ...extraHeaders },
        body: {
          model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          temperature: 0.2, max_tokens: maxOutputTokens, stream: false,
          response_format: { type: 'json_object' },
        },
      });
      const text = payload?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) throw new ProviderError('PROVIDER_EMPTY_OUTPUT', 'AI 厂商返回空内容。', 502);
      const usage = requireUsage(payload?.usage?.prompt_tokens, payload?.usage?.completion_tokens);
      usage.cachedInputTokens = finiteUsageInteger(payload?.usage?.prompt_cache_hit_tokens ?? payload?.usage?.prompt_tokens_details?.cached_tokens) ?? 0;
      usage.reasoningTokens = finiteUsageInteger(payload?.usage?.completion_tokens_details?.reasoning_tokens);
      return { text, usage, finishReason: payload?.choices?.[0]?.finish_reason ?? null, providerRequestId: payload?.id ?? null };
    },
  };
}
