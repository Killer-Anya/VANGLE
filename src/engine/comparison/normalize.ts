import { bodyById } from '../../features/pose/body17';
import type { Landmark, MetricId, PoseFrame } from '../../types/domain';
import { METRIC_DEFS } from '../biomechanics/metrics';

const HIPS = [23, 24] as const;
const SHOULDERS = [11, 12] as const;

function midpoint(landmarks: Landmark[], indices: readonly number[], width: number, height: number, mirror: boolean) {
  const a = landmarks[indices[0]], b = landmarks[indices[1]];
  if (!a || !b) return null;
  const xa = (mirror ? 1 - a.x : a.x) * width, xb = (mirror ? 1 - b.x : b.x) * width;
  return { x: (xa + xb) / 2, y: ((a.y + b.y) / 2) * height };
}

/**
 * Estimated anatomical proportion overlay: align hip midpoints and uniformly scale
 * by torso length (shoulder midpoint ↔ hip midpoint). No rotation, no per-segment
 * warping, and no claim of 3D pose registration. Mirroring reflects x and therefore
 * swaps displayed left/right semantics.
 */
export function normalizeReferenceLandmarks(
  reference: Landmark[], current: Landmark[], width: number, height: number, mirror: boolean,
): Landmark[] | null {
  if (!Array.isArray(reference) || !Array.isArray(current) || width <= 0 || height <= 0) return null;
  reference = bodyById(reference);
  current = bodyById(current);
  const refHip = midpoint(reference, HIPS, width, height, mirror);
  const curHip = midpoint(current, HIPS, width, height, false);
  const refShoulder = midpoint(reference, SHOULDERS, width, height, mirror);
  const curShoulder = midpoint(current, SHOULDERS, width, height, false);
  if (!refHip || !curHip || !refShoulder || !curShoulder) return null;
  const refLength = Math.hypot(refShoulder.x - refHip.x, refShoulder.y - refHip.y);
  const curLength = Math.hypot(curShoulder.x - curHip.x, curShoulder.y - curHip.y);
  if (!Number.isFinite(refLength) || !Number.isFinite(curLength) || refLength < width * 0.03 || curLength < width * 0.03) return null;
  const scale = curLength / refLength;
  if (!Number.isFinite(scale) || scale <= 0 || scale > 12 || scale < 0.08) return null;
  return reference.map((lm) => ({
    ...lm,
    x: (curHip.x + ((mirror ? 1 - lm.x : lm.x) * width - refHip.x) * scale) / width,
    y: (curHip.y + (lm.y * height - refHip.y) * scale) / height,
  }));
}

const MIRROR_PAIR: Partial<Record<MetricId, MetricId>> = {
  leftElbow: 'rightElbow', rightElbow: 'leftElbow',
  leftShoulder: 'rightShoulder', rightShoulder: 'leftShoulder',
  leftHip: 'rightHip', rightHip: 'leftHip',
  leftKnee: 'rightKnee', rightKnee: 'leftKnee',
};

/** When the reference video is mirror-displayed, its displayed side swaps left/right. */
export function mirroredMetricId(id: MetricId): MetricId {
  return MIRROR_PAIR[id] ?? id;
}

export function metricLabel(id: MetricId, mirrored: boolean): string {
  const label = METRIC_DEFS.find((def) => def.id === id)?.short ?? id;
  if (!mirrored) return label;
  return `镜像侧→${METRIC_DEFS.find((def) => def.id === mirroredMetricId(id))?.short ?? label}`;
}

export function findFrameAt(frames: PoseFrame[], time: number, samplingFps: number): PoseFrame | null {
  if (!frames.length) return null;
  let best = frames[0];
  for (const frame of frames) if (Math.abs(frame.time - time) < Math.abs(best.time - time)) best = frame;
  const tolerance = 0.55 / Math.max(1, samplingFps) + 1e-4;
  return Math.abs(best.time - time) <= tolerance ? best : null;
}
