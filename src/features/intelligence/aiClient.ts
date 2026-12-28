import type { AIQuote, AIRequest } from '@/types/ai';

const TOKEN_KEY = 'vangle.gateway.token.v1';
export type AiHealth = {
  ok: boolean; service: string; version: string;
  ai: {
    billingMode: 'disabled' | 'simulation' | 'live'; canAnalyze: boolean; simulated: boolean; reasons: string[]; notice: string;
    provider: string; model: string; pricingVerified: boolean; legalReviewRequired: boolean; paymentCollectionEnabled: boolean;
    maxOutputTokens: number; maxInputBytes: number; pricesUpdatedAt: string;
  };
};
export type AiPricingPublic = {
  currency: string; markupBps: number; markupExplanation: string; pricingUpdatedAt: string; source: string;
  peakPolicy: Record<string, unknown>; exchangeRate: null | number; provider: string; model: string; modelVersion: string | null;
  rates: { cacheHitMicrosPerMillion: number; cacheMissMicrosPerMillion: number; outputMicrosPerMillion: number };
  simulated: boolean; readiness: { billingMode: string; canAnalyze: boolean; simulated: boolean; reasons: string[]; notice: string };
};

export class AiClientError extends Error {
  code: string; status: number | null; extra: Record<string, unknown>;
  constructor(code: string, message: string, status: number | null = null, extra: Record<string, unknown> = {}) {
    super(message); this.name = 'AiClientError'; this.code = code; this.status = status; this.extra = extra;
  }
}
export function getGatewayToken(): string | null {
  try { return typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null; } catch { return null; }
}
function setGatewayToken(token: string) { try { localStorage.setItem(TOKEN_KEY, token); } catch { /* private mode: keep in memory below */ } memoryToken = token; }
let memoryToken: string | null = null;

async function rawFetch(path: string, init: RequestInit = {}, auth = true): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const token = memoryToken ?? getGatewayToken();
  if (auth && token) headers.set('authorization', `Bearer ${token}`);
  try { return await fetch(path, { ...init, headers }); }
  catch { throw new AiClientError('GATEWAY_UNREACHABLE', '无法连接 AI 网关。本地分析、保存与导出不受影响；如需付费 AI，请在本机启动可选网关并重试。'); }
}
async function parseResponse<T>(response: Response): Promise<T> {
  let payload: unknown = null;
  try { payload = await response.json(); } catch { /* handled below */ }
  if (!response.ok) {
    const data = payload as { error?: { code?: string; message?: string; [key: string]: unknown } } | null;
    throw new AiClientError(data?.error?.code ?? `HTTP_${response.status}`, data?.error?.message ?? `AI 网关返回 HTTP ${response.status}。`, response.status, data?.error ?? {});
  }
  return payload as T;
}
export async function getAiHealth(): Promise<AiHealth> {
  const response = await rawFetch('/api/health', { method: 'GET' }, false);
  return parseResponse<AiHealth>(response);
}
export async function getAiPricing(): Promise<AiPricingPublic> {
  const response = await rawFetch('/api/ai/pricing', { method: 'GET' }, false);
  return parseResponse<AiPricingPublic>(response);
}
export async function ensureSession(force = false): Promise<void> {
  if (!force && (memoryToken ?? getGatewayToken())) return;
  const response = await rawFetch('/api/session', { method: 'POST', body: '{}' }, true);
  const data = await parseResponse<{ token: string; deviceId: string }>(response);
  if (!data.token) throw new AiClientError('SESSION_FAILED', '无法创建匿名设备会话。');
  setGatewayToken(data.token);
}
async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  await ensureSession();
  let response = await rawFetch(path, init, true);
  if (response.status === 401) { await ensureSession(true); response = await rawFetch(path, init, true); }
  return response;
}
export type AiInput = Record<string, unknown>;
export async function createAiQuote(input: AiInput, consent: boolean, clientRequestId: string): Promise<{ quote: AIQuote; reused: boolean }> {
  const response = await authFetch('/api/ai/quote', { method: 'POST', body: JSON.stringify({ input, consent, inputType: 'structured-text', clientRequestId }) });
  return parseResponse<{ quote: AIQuote; reused: boolean }>(response);
}
export async function confirmAiQuote(requestId: string, idempotencyKey: string): Promise<{ request: AIRequest }> {
  const response = await authFetch(`/api/ai/requests/${encodeURIComponent(requestId)}/confirm`, { method: 'POST', headers: { 'idempotency-key': idempotencyKey }, body: '{}' });
  return parseResponse<{ request: AIRequest }>(response);
}
export async function cancelAiQuote(requestId: string): Promise<{ request: AIRequest }> {
  const response = await authFetch(`/api/ai/requests/${encodeURIComponent(requestId)}/cancel`, { method: 'POST', body: '{}' });
  return parseResponse<{ request: AIRequest }>(response);
}
export async function fetchAiRequest(requestId: string): Promise<{ request: AIRequest }> {
  const response = await authFetch(`/api/ai/requests/${encodeURIComponent(requestId)}`);
  return parseResponse<{ request: AIRequest }>(response);
}
