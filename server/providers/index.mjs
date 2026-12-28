import { createOpenAiCompatibleAdapter } from './openai-compatible.mjs';
import { createAnthropicAdapter } from './anthropic.mjs';
import { createGeminiAdapter } from './gemini.mjs';
import { createMockAdapter } from './mock.mjs';
import { ApiError } from '../errors.mjs';

export function createProviderAdapter(config) {
  if (config.simulationEnabled) return createMockAdapter();
  const key = config.providerApiKey;
  const timeoutMs = config.providerTimeoutMs;
  switch (config.provider) {
    case 'deepseek': {
      const base = config.providerBaseUrlOverride || config.pricing.providers.deepseek.baseUrl;
      return createOpenAiCompatibleAdapter({ id: 'deepseek', baseUrl: base, apiKey: key, timeoutMs, allowedHosts: ['api.deepseek.com'] });
    }
    case 'openai':
      return createOpenAiCompatibleAdapter({ id: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: key, timeoutMs, allowedHosts: ['api.openai.com'] });
    case 'anthropic':
      return createAnthropicAdapter({ baseUrl: 'https://api.anthropic.com', apiKey: key, timeoutMs, allowedHosts: ['api.anthropic.com'] });
    case 'gemini':
      return createGeminiAdapter({ apiKey: key, timeoutMs, allowedHosts: ['generativelanguage.googleapis.com'] });
    case 'custom': {
      if (!config.customBaseUrl || !config.customModel) throw new ApiError(503, 'CUSTOM_PROVIDER_UNCONFIGURED', '自定义厂商需显式配置 HTTPS 地址与模型。');
      return createOpenAiCompatibleAdapter({ id: 'custom', baseUrl: config.customBaseUrl, apiKey: key, timeoutMs, allowedHosts: [new URL(config.customBaseUrl).hostname] });
    }
    default:
      throw new ApiError(503, 'PROVIDER_UNKNOWN', '未知的 AI Provider。');
  }
}
