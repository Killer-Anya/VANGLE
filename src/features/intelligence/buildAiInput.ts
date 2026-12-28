import type { MetricId, Project } from '@/types/domain';
import { METRIC_DEFS, nearestSample, summarizeMetric } from '@/engine/biomechanics/metrics';

function round(value: number | null, digits = 2): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Number(value.toFixed(digits));
}
function metricSummaries(project: Project, role: 'current' | 'reference', currentTime: number) {
  const media = role === 'current' ? project.current : project.reference;
  const analysis = role === 'current' ? project.analysis : project.referenceAnalysis;
  if (!media || !analysis) return [];
  const base = media.start;
  const relativeNow = currentTime - base;
  return METRIC_DEFS.map((def) => {
    const samples = analysis.metrics[def.id as MetricId] ?? [];
    const summary = summarizeMetric(samples, relativeNow);
    const currentSample = nearestSample(samples, relativeNow, 0.55 / Math.max(1, analysis.samplingFps));
    return {
      id: def.id, label: def.short, current: currentSample?.value === null || currentSample?.value === undefined ? null : round(currentSample.value),
      min: round(summary.min), max: round(summary.max),
      minTimeSec: summary.minTime === null ? null : round(summary.minTime - base, 3),
      maxTimeSec: summary.maxTime === null ? null : round(summary.maxTime - base, 3),
      confidence: round(summary.confidence), coverage: round(summary.coverage),
    };
  }).filter((metric) => metric.min !== null || metric.max !== null);
}
function relativeEvents(events: Project['events'], base: number, end: number) {
  return events.filter((event) => event.time >= base - 1e-4 && event.time <= end + 1e-4).map((event) => ({ type: event.type, timeSec: round(event.time - base, 3) }));
}

/**
 * The ONLY payload sent to the optional AI gateway. No video/blob, image,
 * filename, object URL, keypoints or identity data. Timestamps are relative to
 * each clip start to remain within the declared clip duration.
 */
export function buildAiInput(project: Project, currentAbsTime: number, question: string): Record<string, unknown> {
  const current = project.current;
  const metrics = metricSummaries(project, 'current', currentAbsTime);
  let reference: Record<string, unknown> | null = null;
  if (project.reference && project.referenceAnalysis) {
    const media = project.reference;
    reference = {
      durationSec: round(media.end - media.start, 3),
      events: relativeEvents(project.referenceEvents, media.start, media.end),
      metrics: metricSummaries(project, 'reference', currentAbsTime - project.compare.offsetSec),
      timingOffsetSec: round(project.compare.offsetSec - current.start + media.start, 3),
      mirrored: project.compare.mirror,
    };
  }
  return {
    question: question.trim().slice(0, 700),
    clip: { durationSec: round(current.end - current.start, 3), startSec: 0, endSec: round(current.end - current.start, 3) },
    athlete: { displayName: project.athlete.name.trim().slice(0, 40) || '未命名运动员', hand: project.athlete.hand, level: project.athlete.level },
    events: relativeEvents(project.events, current.start, current.end),
    metrics,
    notes: project.notes.trim().slice(0, 1200),
    reference,
  };
}
export function aiInputSummary(input: Record<string, unknown>): { metricCount: number; eventCount: number; hasReference: boolean; questionLength: number; notesLength: number } {
  return {
    metricCount: Array.isArray(input.metrics) ? input.metrics.length : 0,
    eventCount: Array.isArray(input.events) ? input.events.length : 0,
    hasReference: Boolean(input.reference), questionLength: String(input.question ?? '').length,
    notesLength: String(input.notes ?? '').length,
  };
}
