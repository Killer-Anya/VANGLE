import type { Landmark, PoseFrame } from '../../types/domain';

// Stable anatomical IDs for metrics and old backups. Storage is dense (16 + hip centre).
export const BODY_IDS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33] as const;
const absent = (): Landmark => ({ x: 0, y: 0, z: 0, visibility: 0, presence: 0 });
const valid = (p?: Landmark): p is Landmark =>
  !!p && [p.x, p.y, p.z, p.visibility, p.presence ?? 1].every(Number.isFinite);
const visible = (p?: Landmark): p is Landmark => valid(p) && Math.min(p.visibility, p.presence ?? 1) >= 0.5;
function centre(a?: Landmark, b?: Landmark): Landmark {
  if (!valid(a) || !valid(b)) return absent();
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    z: (a.z + b.z) / 2,
    visibility: Math.min(a.visibility, b.visibility),
    presence: Math.min(a.presence ?? 1, b.presence ?? 1),
  };
}
export function bodyById(points: Landmark[]): Landmark[] {
  if (points.length === 34) return points;
  if (![16, 17, 33].includes(points.length)) return [];
  const out: Landmark[] = [];
  for (let i = 0; i < 16; i++) out[BODY_IDS[i]] = points[points.length === 33 ? BODY_IDS[i] : i];
  out[33] = points.length === 17 ? points[16] : centre(out[23], out[24]);
  return out;
}
function pack(points?: Landmark[] | null) {
  if (!points) return null;
  const lookup = bodyById(points);
  if (!lookup.length) return null;
  return BODY_IDS.map((id) => (valid(lookup[id]) ? lookup[id] : absent()));
}
function distance(a: Landmark, b: Landmark, aspect?: number) {
  return Math.hypot((a.x - b.x) * (aspect ?? 1), a.y - b.y, aspect === undefined ? a.z - b.z : 0);
}
function invalidate(frame: PoseFrame, index: number) {
  if (frame.landmarks) frame.landmarks[index] = absent();
  if (frame.worldLandmarks) frame.worldLandmarks[index] = absent();
}
// Gross geometric inconsistencies only. A wrist legitimately crosses the face during a serve.
export function packBodyFrame(frame: PoseFrame, history: PoseFrame[], aspect: number): PoseFrame {
  const p = pack(frame.landmarks),
    w = pack(frame.worldLandmarks);
  if (!frame.detected || !p) return { ...frame, detected: false, landmarks: null, worldLandmarks: null };
  const result = { ...frame, landmarks: p, worldLandmarks: w };
  for (let i = 0; i < 16; i++) {
    if (!visible(p[i]) || p[i].x < 0 || p[i].x > 1 || p[i].y < 0 || p[i].y > 1 || (w && !visible(w[i])))
      invalidate(result, i);
  }
  for (const s of [0, 1]) {
    const e = s + 2,
      r = s + 4,
      hip = s + 6;
    if (!visible(p[r]) || !visible(p[e]) || !visible(p[s])) continue;
    const torso = visible(p[hip]) ? distance(p[s], p[hip], aspect) : 0;
    if (torso > 0.04 && distance(p[e], p[r], aspect) > 1.35 * torso) {
      invalidate(result, r);
      continue;
    }
    if (!w) continue;
    const forearm = distance(w[e], w[r]),
      upper = distance(w[s], w[e]);
    if (upper > 0.01 && (forearm < 0.42 * upper || forearm > 1.65 * upper)) {
      invalidate(result, r);
      continue;
    }
    const lengths: number[] = [];
    for (let j = history.length - 1; j >= 0 && j >= history.length - 12; j--) {
      const prev = history[j].worldLandmarks;
      if (prev?.length === 17 && visible(prev[e]) && visible(prev[r])) lengths.push(distance(prev[e], prev[r]));
    }
    if (lengths.length >= 5) {
      const median = lengths.sort((a, b) => a - b)[Math.floor(lengths.length / 2)];
      if (median > 0.01 && (forearm < 0.55 * median || forearm > 1.55 * median)) invalidate(result, r);
    }
  }
  p[16] = centre(p[6], p[7]);
  if (w) w[16] = centre(w[6], w[7]);
  return result;
}

// In elbow-relative image coordinates reject a large excursion followed by an
// immediate return. A continuous swing, a long gap or missing neighbours don't count.
export function rejectWristSpikes(frames: PoseFrame[], aspect: number) {
  for (let i = 1; i + 1 < frames.length; i++) {
    const a = frames[i - 1],
      b = frames[i],
      c = frames[i + 1];
    if (a.time >= b.time || b.time >= c.time || c.time - a.time > 0.28) continue;
    for (const s of [0, 1]) {
      const r = s + 4,
        e = s + 2;
      const vectors = [a, b, c].map(({ landmarks: p }) => {
        if (p?.length !== 17 || ![s, e, r, s + 6].every((k) => visible(p[k]))) return null;
        const unit = distance(p[s], p[s + 6], aspect);
        if (unit < 0.035) return null;
        return { x: ((p[r].x - p[e].x) * aspect) / unit, y: (p[r].y - p[e].y) / unit };
      });
      const [u, v, w] = vectors;
      if (!u || !v || !w) continue;
      const jump = Math.min(Math.hypot(u.x - v.x, u.y - v.y), Math.hypot(w.x - v.x, w.y - v.y));
      if (jump > 0.52 && Math.hypot(u.x - w.x, u.y - w.y) < 0.24) invalidate(b, r);
    }
  }
}

// Reject a side-label reversal as a turn only when it is isolated and
// both the shoulder and hip axes reverse in the image AND in space.
// No point is synthesized. A genuine turn is left untouched.
export function alignIsolatedSwaps(frames: PoseFrame[]) {
  function agrees(a: PoseFrame, b: PoseFrame, sign: 1 | -1) {
    const pa = a.landmarks,
      pb = b.landmarks,
      wa = a.worldLandmarks,
      wb = b.worldLandmarks;
    if (!pa || !pb || !wa || !wb || [pa, pb, wa, wb].some((list) => list.length !== 17)) return false;
    for (const k of [0, 6]) {
      if (![pa, pb, wa, wb].every((list) => visible(list[k]) && visible(list[k + 1]))) return false;
      const x = pa[k].x - pa[k + 1].x,
        y = pb[k].x - pb[k + 1].x;
      if (sign * x * y <= 0 || Math.min(Math.abs(x), Math.abs(y)) < 0.008) return false;
      const u = wa[k].x - wa[k + 1].x,
        v = wa[k].z - wa[k + 1].z;
      const t = wb[k].x - wb[k + 1].x,
        w = wb[k].z - wb[k + 1].z;
      if (sign * (u * t + v * w) <= 0.69 * Math.hypot(u, v) * Math.hypot(t, w)) return false;
    }
    return true;
  }
  for (let j = 1; j + 1 < frames.length; j++) {
    const a = frames[j - 1],
      b = frames[j],
      c = frames[j + 1];
    if (c.time - a.time > 0.25 || a.time >= b.time || b.time >= c.time) continue;
    if (!agrees(a, c, 1) || !agrees(a, b, -1) || !agrees(b, c, -1)) continue;
    const flip = (list: Landmark[]) => list.map((_, index) => list[index < 16 ? index ^ 1 : 16]);
    frames[j] = {
      ...b,
      landmarks: flip(b.landmarks!),
      worldLandmarks: flip(b.worldLandmarks!),
      sidesRealigned: true,
    };
  }
}
