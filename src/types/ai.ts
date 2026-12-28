export type AIEvidenceKind = 'metric' | 'event' | 'reference' | 'knowledge' | 'limitation' | 'user';

export type AIEvidence = {
  id: string; kind: AIEvidenceKind; claim: string;
  timestampSec: number | null; metricId: string | null; sourceId: string | null;
};

export type AIObservation = {
  id: string; text: string; kind: 'fact' | 'inference';
  evidenceRefs: string[]; timestampSec: number | null; metricId: string | null;
};

export type AISource = {
  id: string; title: string; sourceType: 'knowledge' | 'user' | 'limitation';
  locator: string; reviewStatus: string;
};

export type AIAnalysisResult = {
  summary: string;
  observations: AIObservation[];
  issues: Array<{ id: string; title: string; description: string; severity: 'info' | 'watch' | 'priority'; evidenceRefs: string[]; timestampSec: number | null }>;
  evidence: AIEvidence[];
  hypotheses: Array<{ text: string; confidence: number; test: string }>;
  confidence: { overall: number; rationale: string; limitations: string[] };
  recommendations: Array<{ id: string; text: string; kind: 'recommendation' | 'safety'; evidenceRefs: string[]; drillId: string | null }>;
  drills: Array<{ id: string; name: string; purpose: string; sets: number | null; reps: number | null; cue: string; validation: string }>;
  validation: { insufficientData: boolean; reasons: string[]; checks: string[] };
  sources: AISource[];
};

export type AIQuote = {
  requestId: string; status: string; provider: string; model: string; modelVersion: string; displayName: string;
  currency: string; inputTypes: string[];
  estimatedInputTokens: number; maxInputTokens: number; estimatedOutputTokens: number; maxOutputTokens: number;
  estimatedApiCostMicros: number; estimatedPlatformFeeMicros: number; estimatedTotalMicros: number;
  maxBudgetMicros: number; markupBps: number;
  rates: { cacheHitMicrosPerMillion: number; cacheMissMicrosPerMillion: number; outputMicrosPerMillion: number };
  pricingPeriod: string; pricingSource: string; pricingUpdatedAt: string;
  createdAt: string; expiresAt: string; simulated: boolean;
};

export type AIRequest = {
  requestId: string; status: string; provider: string; model: string; modelVersion: string; currency: string;
  inputType: string; createdAt: string; updatedAt: string; completedAt: string | null; simulated: boolean;
  quote: AIQuote; billing: AIAnalysisRecord['billing'] | null; result: AIAnalysisResult | null;
  error: { code: string; message: string } | null;
};
import type { AIAnalysisRecord } from './domain';
