import { bodyById } from '../../features/pose/body17';
import type { Landmark, MetricId, MetricSample, PoseFrame } from '../../types/domain';
import { angleAtVertex, type Point2D } from './angles';

export const METRIC_IDS: MetricId[] = [
  'leftElbow', 'rightElbow', 'leftShoulder', 'rightShoulder',
  'leftHip', 'rightHip', 'leftKnee', 'rightKnee',
];

type MetricDef = { id: MetricId; label: string; short: string; points: [number, number, number] };
export const METRIC_DEFS: MetricDef[] = [
  { id: 'leftElbow', label: '左肘', short: '左肘', points: [11, 13, 15] },
  { id: 'rightElbow', label: '右肘', short: '右肘', points: [12, 14, 16] },
  { id: 'leftShoulder', label: '左肩', short: '左肩', points: [13, 11, 23] },
  { id: 'rightShoulder', label: '右肩', short: '右肩', points: [14, 12, 24] },
  { id: 'leftHip', label: '左髋', short: '左髋', points: [11, 23, 25] },
  { id: 'rightHip', label: '右髋', short: '右髋', points: [12, 24, 26] },
  { id: 'leftKnee', label: '左膝', short: '左膝', points: [23, 25, 27] },
  { id: 'rightKnee', label: '右膝', short: '右膝', points: [24, 26, 28] },
];

export function metricDef(id: MetricId): MetricDef {
  return METRIC_DEFS.find((d) => d.id === id)!;
}

export function confidenceOf(landmarks: Landmark[], indices: number[]): number {
  landmarks = bodyById(landmarks);
  let min = 1;
  for (const index of indices) {
    const lm = landmarks[index];
    if (!lm) return 0;
    const v = Math.min(lm.visibility ?? 0, lm.presence ?? 1);
    if (!Number.isFinite(v)) return 0;
    min = Math.min(min, v);
  }
  return min;
}

export function measureFrame(
  frame: PoseFrame, width: number, height: number, threshold = 0.5,
): Record<MetricId, MetricSample> {
  const out = {} as Record<MetricId, MetricSample>;
  const time = frame.time;
  const pointsById = frame.landmarks && bodyById(frame.landmarks);
  for (const def of METRIC_DEFS) {
    if (!frame.detected || !pointsById?.length) {
      out[def.id] = { time, value: null, confidence: null, reason: 'missing' };
      continue;
    }
    const confidence = confidenceOf(pointsById, def.points);
    if (!Number.isFinite(confidence) || confidence < threshold) {
      out[def.id] = { time, value: null, confidence: Number.isFinite(confidence) ? confidence : null, reason: 'low-confidence' };
      continue;
    }
    const points = def.points.map((i) => {
      const lm = pointsById[i];
      return { x: lm.x * width, y: lm.y * height } as Point2D;
    });
    const result = angleAtVertex(points[0], points[1], points[2]);
    out[def.id] = result.ok
      ? { time, value: Number(result.degrees.toFixed(2)), confidence: Number(confidence.toFixed(3)) }
      : { time, value: null, confidence: Number(confidence.toFixed(3)), reason: result.reason };
  }
  return out;
}

export function computeMetrics(
  frames: PoseFrame[], width: number, height: number, threshold = 0.5,
): Record<MetricId, MetricSample[]> {
  const out = Object.fromEntries(METRIC_IDS.map((id) => [id, []])) as unknown as Record<MetricId, MetricSample[]>;
  for (const frame of frames) {
    const measured = measureFrame(frame, width, height, threshold);
    for (const id of METRIC_IDS) out[id].push(measured[id]);
  }
  return out;
}

export type MetricSummary = {
  current: number | null;
  min: number | null; max: number | null;
  minTime: number | null; maxTime: number | null;
  confidence: number | null; coverage: number;
};

export function summarizeMetric(samples: MetricSample[], currentTime?: number): MetricSummary {
  const valid = samples.filter((s): s is MetricSample & { value: number } => s.value !== null);
  if (!valid.length) {
    return { current: null, min: null, max: null, minTime: null, maxTime: null, confidence: null, coverage: 0 };
  }
  let min = valid[0], max = valid[0];
  for (const s of valid) {
    if (s.value < min.value) min = s;
    if (s.value > max.value) max = s;
  }
  let current: MetricSample | undefined;
  if (currentTime !== undefined && samples.length) {
    current = samples.reduce((best, s) => Math.abs(s.time - currentTime) < Math.abs(best.time - currentTime) ? s : best, samples[0]);
  }
  return {
    current: current?.value ?? null,
    min: min.value, max: max.value, minTime: min.time, maxTime: max.time,
    confidence: current?.confidence ?? null,
    coverage: valid.length / samples.length,
  };
}

export function nearestSample(samples: MetricSample[], time: number, tolerance = 0.2): MetricSample | null {
  if (!samples.length) return null;
  let best = samples[0];
  for (const s of samples) if (Math.abs(s.time - time) < Math.abs(best.time - time)) best = s;
  return Math.abs(best.time - time) <= tolerance ? best : null;
}
