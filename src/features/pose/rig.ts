import type { Landmark, PoseAnalysis } from '@/types/domain';
import { BODY_IDS, bodyById } from '@/features/pose/body17';

export type Vec = { x: number; y: number; z: number };
export type Joints = (Vec | null)[];
type Sample = { t: number; points: Joints };
export type Rig = {
  samples: Sample[];
  lengths: number[];
  step: number;
  top: number;
  floor: number;
  radius: number;
};

// Use semantic landmark indices throughout rendering, even for compact clips.
export const JOINTS: readonly number[] = BODY_IDS;
const FEET = [27, 28, 29, 30, 31, 32];
// Only constrain chains from proximal to distal. The sole closes each foot
// triangle visually, but must not move the front of the foot a second time.
const LIMBS: [number, number][] = [
  [11, 13], [12, 14], [13, 15], [14, 16],
  [23, 25], [24, 26], [25, 27], [26, 28],
  [27, 29], [28, 30], [27, 31], [28, 32],
];
export const BONES: [number, number][] = [
  [11, 12], [11, 23], [12, 24], [23, 33], [33, 24],
  ...LIMBS, [29, 31], [30, 32],
];
export const mix = (a: Vec, b: Vec, t: number): Vec =>
  ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
const dist = (a: Vec, b: Vec) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
const reliable = (p?: Landmark) => p && Math.min(p.presence ?? 1, p.visibility) >= 0.5 && [p.x, p.y, p.z].every(Number.isFinite);
const percentile = (values: number[], p = 0.5) =>
  values.sort((a, b) => a - b)[Math.round((values.length - 1) * p)];

/**
 * Visualization only. Model depth is hip-relative. Estimate vertical motion from
 * hip movement in the image, using the projected torso as a scale. No camera
 * travel, floor heights or smoothed points are written to the measured samples.
 */
export function prepareRig(analysis: Pick<PoseAnalysis, 'frames' | 'samplingFps'>, world: boolean, aspect: number): Rig {
  const step = 1 / analysis.samplingFps;
  const samples: Sample[] = [];
  const hips: number[] = [], scales: number[] = [];
  const boneSamples = LIMBS.map(() => [] as number[]);
  for (const frame of analysis.frames) {
    if (!frame.detected || !Number.isFinite(frame.time)) continue;
    const image = frame.landmarks && bodyById(frame.landmarks);
    const source = world ? frame.worldLandmarks && bodyById(frame.worldLandmarks) : image;
    if (!source) continue;
    const points: Joints = Array(34).fill(null);
    for (const i of JOINTS) {
      const p = source[i];
      if (reliable(p) && (!world || !image || reliable(image[i]))) points[i] = { x: p.x, y: p.y, z: p.z };
    }
    if (![11, 12, 23, 24].some(i => points[i])) continue;
    samples.push({ t: frame.time, points });
    if (!world) continue;
    hips.push(image && reliable(image[23]) && reliable(image[24]) ? (image[23].y + image[24].y) / 2 : NaN);
    if (image) for (const [i, j] of [[11, 23], [12, 24]]) {
      const a = points[i], b = points[j];
      if (!a || !b) continue;
      const size = Math.hypot((image[i].x - image[j].x) * aspect, image[i].y - image[j].y);
      if (size > 0.045) scales.push(Math.hypot(a.x - b.x, a.y - b.y) / size);
    }
    LIMBS.forEach(([i, j], k) => {
      const a = points[i], b = points[j];
      if (a && b) boneSamples[k].push(dist(a, b));
    });
  }

  let floor = 0.95, top = -0.94, radius = 0.65;
  const lengths: number[] = [];
  if (world && samples.length) {
    for (const list of boneSamples) lengths.push(percentile(list) || 0);
    const center = percentile(hips.filter(Number.isFinite));
    const ratio = percentile(scales) || 0;
    const bottoms: number[] = [];
    samples.forEach(({ points }, i) => {
      const shift = Number.isFinite(hips[i]) ? Math.max(-1.1, Math.min(1.1, (hips[i] - center) * ratio)) : 0;
      for (const point of points) if (point) point.y += shift;
      const feet = FEET.map(j => points[j]?.y ?? -Infinity);
      const bottom = Math.max(...feet);
      if (Number.isFinite(bottom)) bottoms.push(bottom);
    });
    floor = percentile(bottoms, 0.95) ?? floor;
    for (const { points } of samples) {
      const penetration = Math.max(0, ...FEET.map(i => (points[i]?.y ?? -Infinity) - floor));
      for (const point of points) if (point) {
        point.y -= penetration;
        top = Math.min(top, point.y - 0.11);
        radius = Math.max(radius, Math.hypot(point.x, point.z) + 0.07);
      }
    }
  }
  samples.sort((a, b) => a.t - b.t);
  return { samples, lengths, step, floor, top, radius };
}

// Symmetric temporal filtering suppresses jitter without delaying fast strokes.
function smooth(rig: Rig, index: number, joint: number): Vec | null {
  const { samples, step } = rig;
  const sample = samples[index], left = samples[index - 1], right = samples[index + 1];
  const b = sample.points[joint], a = left?.points[joint], c = right?.points[joint];
  if (!a || !b || !c || right.t - left.t > Math.min(0.27, 2.5 * step)) return b;
  const deviation = dist(a, c);
  const velocity = rig.lengths.length ? deviation : deviation * 3;
  const weight = 0.36 / (1 + velocity * 7);
  return mix(b, mix(a, c, (sample.t - left.t) / (right.t - left.t || 1)), weight);
}

function stabilizeLimbs(points: Joints, lengths: number[]) {
  // Anchor at the shoulders and hips. Restore limb lengths after interpolation,
  // without filling missing joints or forcing perspective changes on the 2D view.
  for (let k = 0; k < lengths.length; k++) {
    const [i, j] = LIMBS[k];
    const a = points[i], b = points[j], target = lengths[k];
    if (!a || !b || !target) continue;
    const length = dist(a, b);
    if (length < 0.25 * target) { points[j] = null; continue; }
    points[j] = mix(a, b, target / length);
  }
}

export function poseAt(rig: Rig, time: number): Joints | null {
  const { samples, step, lengths } = rig;
  if (!samples.length || !Number.isFinite(time)) return null;
  let lo = 0, hi = samples.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (samples[mid].t <= time) lo = mid + 1;
    else hi = mid;
  }
  const left = samples[lo - 1], right = samples[lo];
  const dt = left && right ? right.t - left.t : Infinity;
  const bridge = dt <= Math.min(0.26, Math.max(1.6 * step, 0.13));
  const before = left ? time - left.t : Infinity, after = right ? right.t - time : Infinity;
  const hold = Math.min(0.085, Math.max(0.04, 0.54 * step));
  if (!bridge && Math.min(before, after) > hold) return null;
  const points: Joints = Array(34).fill(null);
  for (const i of JOINTS) {
    const a = left ? smooth(rig, lo - 1, i) : null;
    const b = right ? smooth(rig, lo, i) : null;
    if (bridge && a && b) points[i] = mix(a, b, before / dt);
    else if (before <= after && before <= hold) points[i] = a;
    else if (after < before && after <= hold) points[i] = b;
  }
  // The two hips may receive different filter weights in a fast rotation.
  if (points[33]) points[33] = points[23] && points[24] ? mix(points[23], points[24], 0.5) : null;
  if (lengths.length) stabilizeLimbs(points, lengths);
  return points.some(Boolean) ? points : null;
}

export function project(point: Vec, yaw: number, pitch: number): Vec {
  const z = point.x * Math.sin(yaw) + point.z * Math.cos(yaw);
  return {
    x: point.x * Math.cos(yaw) - point.z * Math.sin(yaw),
    y: point.y * Math.cos(pitch) - z * Math.sin(pitch),
    z: point.y * Math.sin(pitch) + z * Math.cos(pitch),
  };
}
