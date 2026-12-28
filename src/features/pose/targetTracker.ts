import type { Landmark, PoseFrame } from '@/types/domain';
import { bodyById } from './body17';

type Point = { x: number; y: number };
// Normalized source rectangle. Camera input is scaled uniformly in both axes.
export type SourceRect = Point & { width: number; height: number };
export type PoseTarget = Point & { time: number };
type DetectionPoint = Point & Partial<Landmark>;
export type Detection = { landmarks: DetectionPoint[][]; worldLandmarks?: DetectionPoint[][] };
type Pose = { candidate?: number; landmarks: Landmark[]; worldLandmarks: Landmark[] | null };
type Body = { points: Point[]; center: Point; size: number; pose: Pose; time: number };

const limbs = [
  [11, 12],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [24, 26],
  [25, 27],
  [26, 28],
];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const visible = (p?: Landmark) => p && Math.min(p.visibility, p.presence) >= 0.35;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function segmentDistance(p: Point, a: Point, b: Point): number {
  const x = b.x - a.x,
    y = b.y - a.y;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)));
  return distance(p, { x: a.x + t * x, y: a.y + t * y });
}

function readPoints(source?: DetectionPoint[], image?: Landmark[]): Landmark[] | null {
  if (!source || ![16, 33].includes(source.length)) return null;
  return bodyById(
    source.map((p, i) => {
      // A failed hand or face prediction must not invalidate a tracked torso.
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || (image && !Number.isFinite(p.z)))
        return { x: 0, y: 0, z: 0, visibility: 0, presence: 0 };
      return {
        x: p.x,
        y: p.y,
        z: Number.isFinite(p.z) ? p.z! : 0,
        visibility: Number.isFinite(p.visibility) ? p.visibility! : (image?.[i]?.visibility ?? 0),
        presence: Number.isFinite(p.presence) ? p.presence! : (image?.[i]?.presence ?? 1),
      };
    }),
  );
}

function readPose(result: Detection, i: number, crop?: SourceRect): Pose | null {
  const landmarks = readPoints(result.landmarks[i]);
  if (!landmarks) return null;
  const worldLandmarks = readPoints(
    result.worldLandmarks?.[i],
    result.landmarks[i].length === 16 ? landmarks.filter(Boolean).slice(0, 16) : landmarks,
  );
  if (crop)
    landmarks.forEach((p, id) => {
      // MediaPipe image depth is in image-width units. World positions are already
      // metric hip-relative coordinates and must not be transformed with the crop.
      if (p.x < 0 || p.y < 0 || p.x > 1 || p.y > 1) {
        p.visibility = 0;
        if (worldLandmarks) worldLandmarks[id].visibility = 0;
      }
      p.x = crop.x + p.x * crop.width;
      p.y = crop.y + p.y * crop.height;
      p.z *= crop.width;
    });
  return { landmarks, worldLandmarks, candidate: i };
}

/** Measure in units of video height, not stretched normalized coordinates. */
function describe(pose: Pose, time: number, aspect: number): Body | null {
  const core = [11, 12, 23, 24];
  if (core.some((i) => !pose.landmarks[i]) || core.filter((i) => visible(pose.landmarks[i])).length < 3)
    return null;
  const points: Point[] = [];
  for (const i of [11, 12, 23, 24, 25, 26, 27, 28]) {
    const p = pose.landmarks[i];
    if (p) points[i] = { x: p.x * aspect, y: p.y };
  }
  const shoulders = midpoint(points[11], points[12]);
  const hips = midpoint(points[23], points[24]);
  const size = Math.max(
    distance(shoulders, hips),
    distance(points[11], points[12]),
    distance(points[23], points[24]),
  );
  // An inverted or collapsed torso often means the model mixed two
  // overlapping players. Never use it as the anchor for the next crop.
  if (size < 0.018 || size > 1.8 || hips.y < shoulders.y || distance(shoulders, hips) < 0.55 * size)
    return null;
  return { points, center: midpoint(shoulders, hips), size, pose, time };
}

function pickScore(body: Body, tap: Point) {
  const { points, center, size, pose } = body;
  const central = distance(tap, center) / size;
  let nearest = segmentDistance(tap, midpoint(points[11], points[12]), midpoint(points[23], points[24]));
  for (const [a, b] of limbs) {
    if (visible(pose.landmarks[a]) && visible(pose.landmarks[b]))
      nearest = Math.min(nearest, segmentDistance(tap, points[a], points[b]));
  }
  if (nearest > size * 0.53 + 0.012 || central > 1.32) return Infinity;
  return nearest / size + 0.29 * central;
}

function trackingScore(body: Body, last: Body, velocity: Point) {
  const dt = Math.max(0, body.time - last.time),
    prev = last.center;
  const scaleChange = Math.abs(Math.log(body.size / last.size));
  if (scaleChange > Math.min(0.72, 0.38 + dt)) return Infinity;
  const horizon = Math.min(dt, 0.26);
  const prediction = { x: prev.x + velocity.x * horizon, y: prev.y + velocity.y * horizon };
  const deviation = distance(body.center, prediction) / last.size;
  if (deviation > Math.min(1.6, 0.5 + dt * 5)) return Infinity;
  let offsetSum = 0,
    shared = 0;
  for (const i of [11, 12, 23, 24, 25, 26, 27, 28]) {
    if (!visible(body.pose.landmarks[i]) || !visible(last.pose.landmarks[i])) continue;
    const dx = (body.points[i].x - body.center.x) / body.size - (last.points[i].x - prev.x) / last.size;
    const dy = (body.points[i].y - body.center.y) / body.size - (last.points[i].y - prev.y) / last.size;
    offsetSum += Math.hypot(dx, dy);
    shared++;
  }
  const score = deviation + 0.8 * scaleChange + (0.52 * offsetSum) / Math.max(1, shared);
  return score > Math.min(1.85, 0.87 + 3.4 * dt) ? Infinity : score;
}

export class TargetTracker {
  private last: Body | null = null;
  private viewport?: SourceRect;
  private velocity: Point = { x: 0, y: 0 };
  private tap: Point | null;
  constructor(
    private aspect: number,
    private fps: number,
    private target?: PoseTarget,
    previous: PoseFrame[] = [],
  ) {
    this.tap = target ? { x: target.x * aspect, y: target.y } : null;
    if (target)
      for (const frame of previous) {
        if (!frame.detected || !frame.landmarks) continue;
        const body = describe(
          { landmarks: bodyById(frame.landmarks), worldLandmarks: null },
          frame.time,
          aspect,
        );
        if (body) this.update(body);
      }
  }

  private update(body: Body) {
    const prev = this.last,
      dt = body.time - (prev?.time ?? body.time);
    if (prev && dt > 0.01) {
      const blend = Math.min(0.8, dt * 7);
      this.velocity = {
        x: (1 - blend) * this.velocity.x + (blend * (body.center.x - prev.center.x)) / dt,
        y: (1 - blend) * this.velocity.y + (blend * (body.center.y - prev.center.y)) / dt,
      };
    }
    this.last = body;
    this.follow(body);
  }

  /** Hold the crop still during small movements. Following the torso only, with
   * limited lookahead, keeps a fast swing from dragging the entire viewport. */
  private follow(body: Body) {
    const size = Math.max(0.05, body.size);
    const dt = Math.min(0.12, 1 / this.fps);
    const x = (body.center.x + clamp(this.velocity.x * dt, -size * 0.5, size * 0.5)) / this.aspect;
    const y = body.center.y + clamp(this.velocity.y * dt, -size * 0.5, size * 0.5) + 0.12 * size;
    const prev = this.viewport;
    let width = Math.min(1, (3.9 * size) / this.aspect),
      height = Math.min(1, 5.4 * size);
    if (prev) {
      // Uniform scaling retains the input aspect ratio for the entire VIDEO graph.
      const ratio = Math.max(width / prev.width, height / prev.height);
      const zoom =
        ratio < 0.78 || ratio > 1.18 ? Math.min(1 / prev.width, 1 / prev.height, clamp(ratio, 0.93, 1.09)) : 1;
      width = prev.width * zoom;
      height = prev.height * zoom;
    }
    const followAxis = (goal: number, length: number, previous?: number) => {
      let center = goal;
      if (previous != null) {
        const delta = goal - previous;
        center =
          previous + (Math.abs(delta) < length * 0.07 ? 0 : clamp(delta * 0.76, -0.21 * length, 0.21 * length));
      }
      return clamp(center - length / 2, 0, 1 - length);
    };
    this.viewport = {
      x: followAxis(x, width, prev && prev.x + prev.width / 2),
      y: followAxis(y, height, prev && prev.y + prev.height / 2),
      width,
      height,
    };
  }

  get crop() {
    return this.viewport;
  }
  lost(time: number) {
    return !!this.last && time - this.last.time > Math.max(0.55, 1.55 / this.fps);
  }
  get locked() {
    return this.last !== null;
  }
  expired(time: number) {
    return Boolean(this.target && !this.last && time - this.target.time > 0.35);
  }

  select(result: Detection, time: number, crop?: SourceRect): Pose | null {
    if (!this.tap) return readPose(result, 0);
    if (this.expired(time) || this.lost(time)) return null;
    const candidates: Array<{ body: Body; score: number }> = [];
    for (let i = 0; i < result.landmarks.length; i++) {
      const pose = readPose(result, i, crop);
      const body = pose && describe(pose, time, this.aspect);
      if (!body) continue;
      const score = this.last ? trackingScore(body, this.last, this.velocity) : pickScore(body, this.tap);
      if (Number.isFinite(score)) candidates.push({ body, score });
    }
    candidates.sort((a, b) => a.score - b.score);
    const [best, next] = candidates;
    // Prefer a missing sample over a guess at a crossing. No indefinite re-lock.
    if (
      !best ||
      (next &&
        next.score - best.score < 0.075 &&
        distance(next.body.center, best.body.center) > 0.1 * best.body.size)
    )
      return null;
    this.update(best.body);
    return best.body.pose;
  }
}
