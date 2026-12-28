import { bodyById } from '../../features/pose/body17';
import type { Landmark, MetricId, MetricSample, MotionAction, PoseAnalysis, Project } from '@/types/domain';
import { confidenceOf, METRIC_DEFS, summarizeMetric } from '@/engine/biomechanics/metrics';
import { listSummaries } from '@/storage/db';

// Populated only with reviewed reference data. Keep 2D and 3D sources separate.
export type Standard = {
  action: MotionAction;
  metric: MetricId;
  method: 'world-3d';
  phase: string;
  low: number;
  high: number;
  source: string;
  version: string;
};
export const standards: readonly Standard[] = [];

export function worldAngle(a: Landmark, b: Landmark, c: Landmark) {
  const u = [a.x - b.x, a.y - b.y, a.z - b.z],
    v = [c.x - b.x, c.y - b.y, c.z - b.z];
  const length = Math.hypot(...u) * Math.hypot(...v);
  if (!Number.isFinite(length) || length < 1e-8) return null;
  const dot = u.reduce((sum, n, i) => sum + n * v[i], 0);
  return (Math.acos(Math.max(-1, Math.min(1, dot / length))) * 180) / Math.PI;
}
export function samplesFor(analysis: Pick<PoseAnalysis, 'frames'>, id: MetricId): MetricSample[] {
  const ids = METRIC_DEFS.find((d) => d.id === id)!.points;
  return analysis.frames.map(({ time, detected, landmarks, worldLandmarks }) => {
    const w = worldLandmarks && bodyById(worldLandmarks);
    if (!detected || !w || w.length < 33) return { time, value: null, confidence: null, reason: 'missing' };
    const confidence = Math.min(confidenceOf(w, ids), landmarks ? confidenceOf(landmarks, ids) : 1);
    if (confidence < 0.5) return { time, value: null, confidence, reason: 'low-confidence' };
    const value = worldAngle(w[ids[0]], w[ids[1]], w[ids[2]]);
    return { time, value, confidence, reason: value === null ? 'degenerate' : undefined };
  });
}
export const preferredMetric = (action: MotionAction, hand: string): MetricId =>
  action === 'receive'
    ? hand === 'left'
      ? 'leftKnee'
      : 'rightKnee'
    : action === 'block'
      ? hand === 'left'
        ? 'leftShoulder'
        : 'rightShoulder'
      : hand === 'left'
        ? 'leftElbow'
        : 'rightElbow';

export const degrees = (n: number | null | undefined) => (n == null ? '—' : n.toFixed(1) + '°');
export function motionSummary(project: Project) {
  const { id, name, createdAt, updatedAt, motion, current, analysis, athlete } = project;
  const peaks: Partial<Record<MetricId, number>> = {};
  if (motion && analysis?.status === 'complete' && analysis.trackingStoppedAt == null) {
    for (const { id } of METRIC_DEFS) {
      const values = samplesFor(analysis, id);
      const summary = summarizeMetric(values);
      if (summary.max !== null && summary.coverage >= 0.5 && values.filter((v) => v.value != null).length >= 3)
        peaks[id] = summary.max;
    }
  }
  return {
    id,
    name,
    createdAt,
    updatedAt,
    motion,
    current,
    peaks,
    stopped: analysis?.trackingStoppedAt != null,
    athlete: athlete.name,
    hand: athlete.hand,
    status: analysis?.status,
  };
}
export type TrainingRecord = ReturnType<typeof motionSummary>;
export async function trainingHistory() {
  return (await listSummaries(motionSummary)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function worldCSV(analysis: PoseAnalysis) {
  const lines = ['time_sec,metric,angle_deg_3d,confidence,reason'];
  for (const { id } of METRIC_DEFS)
    for (const s of samplesFor(analysis, id)) {
      lines.push(
        [s.time.toFixed(4), id, s.value?.toFixed(3) ?? '', s.confidence?.toFixed(3) ?? '', s.reason ?? ''].join(
          ',',
        ),
      );
    }
  return lines.join('\r\n') + '\r\n';
}
