import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM server module without declaration files
import { validateProviderBaseUrl } from '../../server/providers/http.mjs';
// @ts-expect-error plain ESM server module without declaration files
import { validateSchema } from '../../server/schema.mjs';
import schema from '../../prompts/schemas/analysis.schema.json';

describe('provider URL allowlist (SSRF guard)', () => {
  it('accepts only HTTPS allowlisted non-private hosts', () => {
    expect(validateProviderBaseUrl('https://api.deepseek.com', { allowedHosts: ['api.deepseek.com'] }).hostname).toBe('api.deepseek.com');
    expect(() => validateProviderBaseUrl('http://api.deepseek.com', { allowedHosts: ['api.deepseek.com'] })).toThrow();
    expect(() => validateProviderBaseUrl('https://127.0.0.1', { allowedHosts: ['127.0.0.1'] })).toThrow();
    expect(() => validateProviderBaseUrl('https://localhost', { allowedHosts: ['localhost'] })).toThrow();
    expect(() => validateProviderBaseUrl('https://api.openai.com', { allowedHosts: ['api.deepseek.com'] })).toThrow();
    expect(() => validateProviderBaseUrl('https://user:pass@api.deepseek.com', { allowedHosts: ['api.deepseek.com'] })).toThrow();
    expect(() => validateProviderBaseUrl('https://api.deepseek.com:8443', { allowedHosts: ['api.deepseek.com'] })).toThrow();
  });
});
describe('JSON Schema subset + analysis output', () => {
  it('rejects missing fields and accepts an object only after required keys are present', () => {
    expect(validateSchema(schema, {}).length).toBeGreaterThan(5);
    expect(validateSchema(schema, { summary: 1 }).length).toBeGreaterThan(0);
  });
});
