import net from 'node:net';
import { ProviderError } from '../errors.mjs';

const PRIVATE_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];

/**
 * Provider URLs are operator configuration only, never request input.
 * Enforce HTTPS, no embedded credentials, no private/local host and no redirects.
 */
export function validateProviderBaseUrl(raw, { allowedHosts = null } = {}) {
  let url;
  try { url = new URL(raw); } catch { throw new ProviderError('PROVIDER_URL_INVALID', 'Provider base URL is invalid', 503); }
  if (url.protocol !== 'https:') throw new ProviderError('PROVIDER_URL_INSECURE', 'Provider base URL must use HTTPS', 503);
  if (url.username || url.password) throw new ProviderError('PROVIDER_URL_INVALID', 'Provider URL must not contain credentials', 503);
  if (url.port && url.port !== '443') throw new ProviderError('PROVIDER_URL_INVALID', 'Provider URL must use port 443', 503);
  if (url.search || url.hash) throw new ProviderError('PROVIDER_URL_INVALID', 'Provider URL must not contain query or fragment', 503);
  const host = url.hostname.toLowerCase();
  if (!host || host === 'localhost' || host === '0.0.0.0' || host === '[::1]' || net.isIP(host) || host.endsWith('.') || PRIVATE_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new ProviderError('PROVIDER_URL_FORBIDDEN', 'Provider host is not allowed', 503);
  }
  if (allowedHosts && !allowedHosts.includes(host)) throw new ProviderError('PROVIDER_URL_FORBIDDEN', 'Provider host is not in the configured allowlist', 503);
  return url;
}

export async function postJson(url, { headers, body, timeoutMs = 60_000, maxResponseBytes = 1_000_000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response;
    try {
      response = await fetch(url, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
      });
    } catch (error) {
      if (controller.signal.aborted) throw new ProviderError('PROVIDER_TIMEOUT', 'AI 厂商请求超时。未向用户计费。', 504);
      throw new ProviderError('PROVIDER_UNREACHABLE', '无法连接 AI 厂商。未向用户计费。', 502);
    }
    if (!response.ok) {
      // Never log provider bodies or request headers: they may include secrets.
      throw new ProviderError(`PROVIDER_HTTP_${response.status}`, `AI 厂商返回 HTTP ${response.status}。本次未向用户计费。`, response.status === 429 ? 429 : 502);
    }
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxResponseBytes) throw new ProviderError('PROVIDER_RESPONSE_TOO_LARGE', 'AI 厂商响应超过大小上限。', 502);
    try { return JSON.parse(text); } catch { throw new ProviderError('PROVIDER_INVALID_JSON', 'AI 厂商返回了非 JSON 响应。', 502); }
  } finally {
    clearTimeout(timer);
  }
}

export function finiteUsageInteger(value) {
  if (value === undefined || value === null) return null;
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function requireUsage(prompt, completion) {
  if (!Number.isSafeInteger(prompt) || prompt < 0 || !Number.isSafeInteger(completion) || completion < 0) {
    throw new ProviderError('PROVIDER_USAGE_MISSING', 'AI 厂商没有返回可核验的 Token 用量，无法结算。', 502);
  }
  return { promptTokens: prompt, completionTokens: completion };
}
