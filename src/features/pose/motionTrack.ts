import type { Landmark, PoseFrame } from '@/types/domain';
import type { SourceRect } from './targetTracker';
import { alignIsolatedSwaps, rejectWristSpikes } from './body17';

const visible = (p?: Landmark) => !!p && Math.min(p.visibility, p.presence) >= 0.5;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(x, b));
type XY = { x: number; y: number };
export type Patch = { data: Uint8Array; x: number; y: number; width: number; height: number };
const N = 192;

// Sample one square around the player, before awaiting inference. Keep just two
// luminance crops in memory. No full resolution frames or patches are persisted.
export function patchReader() {
  let ctx: CanvasRenderingContext2D | null = null;
  return (video: HTMLVideoElement, crop?: SourceRect): Patch | null => {
    if (!crop || !video.videoWidth || !video.videoHeight) return null;
    if (!ctx) {
      const el = document.createElement('canvas');
      el.width = el.height = N;
      ctx = el.getContext('2d', { willReadFrequently: true, alpha: false });
    }
    if (!ctx?.getImageData) return null;
    const w = video.videoWidth,
      h = video.videoHeight;
    const side = Math.max(crop.width * w, crop.height * h);
    const x = (crop.x + crop.width / 2) * w - side / 2;
    const y = (crop.y + crop.height / 2) * h - side * 0.55;
    ctx.clearRect(0, 0, N, N);
    ctx.drawImage(video, x, y, side, side, 0, 0, N, N);
    const pixels = ctx.getImageData(0, 0, N, N).data;
    const data = new Uint8Array(N * N);
    for (let i = 0, j = 0; i < data.length; i++, j += 4) {
      data[i] = (pixels[j] + 2 * pixels[j + 1] + pixels[j + 2]) >> 2;
    }
    return { data, x: x / w, y: y / h, width: side / w, height: side / h };
  };
}

const local = (p: XY, patch: Patch) => ({
  x: Math.round(((p.x - patch.x) * N) / patch.width),
  y: Math.round(((p.y - patch.y) * N) / patch.height),
});
const inside = (v: number) => v >= 5 && v < N - 5;
// Local block flow centred on the observed displacement. Check for texture,
// uniqueness and reverse consistency to reject the net and repeated patterns.
function match(a: Patch, b: Patch, from: XY, to: XY) {
  if (!inside(from.x) || !inside(from.y)) return;
  let sum = 0,
    sq = 0;
  for (let y = -4; y <= 4; y++)
    for (let x = -4; x <= 4; x++) {
      const l = a.data[(from.y + y) * N + from.x + x];
      sum += l;
      sq += l * l;
    }
  const norm = sq - (sum * sum) / 81;
  if (norm < 81 * 100) return;
  let best = 0.72,
    second = 0,
    point: XY | undefined;
  for (let j = to.y - 5; j <= to.y + 5; j++)
    for (let i = to.x - 5; i <= to.x + 5; i++) {
      if (!inside(i) || !inside(j)) continue;
      let s = 0,
        q = 0,
        cross = 0;
      for (let y = -4; y <= 4; y++) {
        const l = (from.y + y) * N + from.x,
          r = (j + y) * N + i;
        for (let x = -4; x <= 4; x++) {
          const v = b.data[r + x];
          s += v;
          q += v * v;
          cross += a.data[l + x] * v;
        }
      }
      const score = (cross - (sum * s) / 81) / Math.sqrt(norm * Math.max(1, q - (s * s) / 81));
      if (score > best) {
        second = point ? best : 0;
        best = score;
        point = { x: i, y: j };
      } else second = Math.max(score, second);
    }
  return point && best - second > 0.008 ? point : undefined;
}

export function flowDelta(a: Patch, b: Patch, start: XY, end: XY) {
  const from = local(start, a),
    to = local(end, b);
  const forward = match(a, b, from, to);
  if (!forward) return;
  const back = match(b, a, forward, from);
  if (!back || Math.hypot(back.x - from.x, back.y - from.y) > 1) return;
  return {
    x: b.x - a.x + (forward.x * b.width - from.x * a.width) / N,
    y: b.y - a.y + (forward.y * b.height - from.y * a.height) / N,
  };
}

export type Links = (XY | undefined)[];
export function trackLinks(
  a: Patch | null,
  b: Patch | null,
  prev: PoseFrame | undefined,
  now: PoseFrame,
): Links {
  const links: Links = [];
  if (!a || !b || !prev?.landmarks || !now.landmarks || now.time - prev.time > 0.14 || now.time <= prev.time)
    return links;
  for (let i = 0; i < 12; i++) {
    const p = prev.landmarks[i],
      q = now.landmarks[i];
    if (visible(p) && visible(q)) links[i] = flowDelta(a, b, p, q);
  }
  return links;
}

// Smooth a whole contiguous joint trajectory. Minimise observation residual,
// flow displacement residual and changes of velocity, using actual timestamps.
// The normal matrix has only two off-diagonals and is solved in linear time.
type Observation = { t: number; point: Landmark; delta?: XY; speed: number };
function fit(track: Observation[], axis: 'x' | 'y' | 'z', world: boolean, distal: boolean) {
  const n = track.length;
  if (
    n < 3 ||
    track.every((o) => o.point[axis] === track[0].point[axis] && (axis === 'z' || !o.delta?.[axis]))
  )
    return;
  const d = new Float64Array(n),
    l = new Float64Array(n),
    ll = new Float64Array(n),
    b = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const { point, delta } = track[i];
    const w = clamp(1.6 * Math.min(point.presence, point.visibility) - 0.55, 0.24, 1);
    d[i] += w;
    b[i] += w * point[axis];
    if (i > 0 && !world && axis !== 'z' && delta) {
      const weight = 0.8;
      d[i] += weight;
      d[i - 1] += weight;
      l[i] -= weight;
      b[i] += weight * delta[axis];
      b[i - 1] -= weight * delta[axis];
    }
    if (i < 2) continue;
    const a = track[i - 2],
      m = track[i - 1],
      c = track[i];
    const h = c.t - a.t,
      u = (c.t - m.t) / h,
      v = 1 - u;
    const speed = Math.max(m.speed, c.speed);
    const smooth = world ? (axis === 'z' ? 2.8 : 1.5) : 0.56;
    const weight = (smooth * clamp((0.1667 / h) ** 2, 0.4, 3.5)) / (1 + (speed / (distal ? 1.4 : 2.5)) ** 2);
    d[i - 2] += weight * u * u;
    d[i - 1] += weight;
    d[i] += weight * v * v;
    ll[i] += weight * u * v;
    l[i - 1] -= weight * u;
    l[i] -= weight * v;
  }
  for (let i = 0; i < n; i++) {
    if (i >= 2) {
      ll[i] /= d[i - 2];
      l[i] -= ll[i] * l[i - 1];
      b[i] -= ll[i] * b[i - 2];
    }
    if (i >= 1) {
      l[i] /= d[i - 1];
      b[i] -= l[i] * b[i - 1];
    }
    d[i] = Math.sqrt(Math.max(1e-8, d[i] - l[i] * l[i] - ll[i] * ll[i]));
    b[i] /= d[i];
  }
  for (let i = n - 1; i >= 0; i--) {
    if (i + 1 < n) b[i] -= l[i + 1] * b[i + 1];
    if (i + 2 < n) b[i] -= ll[i + 2] * b[i + 2];
    b[i] /= d[i];
    track[i].point[axis] = !world && axis !== 'z' ? clamp(b[i], 0, 1) : b[i];
  }
}

// A short run of reversed anatomical labels is common when both arms go up.
// Require two flanking observations and wide, unambiguous shoulder AND hip
// projections. Exclude gradual turns, profile poses, gaps and sustained turns.
export function alignShortTurns(frames: PoseFrame[], aspect: number) {
  function direction(f: PoseFrame) {
    const p = f.landmarks,
      w = f.worldLandmarks;
    if (
      !f.detected ||
      !p ||
      !w ||
      p.length !== 17 ||
      w.length !== 17 ||
      ![0, 1, 6, 7].every((i) => visible(p[i]) && visible(w[i]))
    )
      return 0;
    const torso = p[16].y - (p[0].y + p[1].y) / 2;
    const sign = Math.sign(p[1].x - p[0].x);
    if (torso <= 0.025) return 0;
    for (const i of [0, 6]) {
      const x = w[i + 1].x - w[i].x,
        z = w[i + 1].z - w[i].z;
      if (
        (p[i + 1].x - p[i].x) * aspect * sign < (i ? 0.115 : 0.26) * torso ||
        x * sign < Math.max(0.04, (i ? 0.52 : 0.72) * Math.hypot(x, z))
      )
        return 0;
    }
    return sign;
  }
  const dirs = frames.map(direction);
  for (let i = 2; i < frames.length - 2; i++) {
    const a = dirs[i - 1];
    if (!a || dirs[i - 2] !== a || dirs[i] !== -a) continue;
    let j = i;
    while (j < frames.length && dirs[j] === -a) j++;
    if (dirs[j] !== a || dirs[j + 1] !== a || frames[j].time - frames[i - 1].time > 0.235) continue;
    for (let k = i; k < j; k++) {
      const f = frames[k];
      const flip = (p: Landmark[]) => p.map((_, n) => p[n < 16 ? n ^ 1 : n]);
      frames[k] = {
        ...f,
        landmarks: flip(f.landmarks!),
        worldLandmarks: flip(f.worldLandmarks!),
        sidesRealigned: true,
      };
      dirs[k] = a;
    }
  }
}

// If the camera projection flips briefly but the depth cue is inconclusive,
// do not assign either arm to a side. Do not bridge an actual tracking gap.
export function suppressUncertainArms(frames: PoseFrame[], aspect: number) {
  const signs = frames.map((f) => {
    const p = f.landmarks;
    if (!p || !f.detected || !visible(p[0]) || !visible(p[1])) return 0;
    const dx = (p[1].x - p[0].x) * aspect;
    return Math.abs(dx) > 0.006 ? Math.sign(dx) : 0;
  });
  for (let i = 1; i < frames.length - 1; i++) {
    const sign = signs[i - 1];
    if (!sign || signs[i] !== -sign) continue;
    let j = i;
    while (j < frames.length && frames[j].detected && signs[j] !== sign) j++;
    if (signs[j] !== sign || frames[j].time - frames[i - 1].time > 0.22) continue;
    for (let k = i; k < j; k++) {
      for (const points of [frames[k].landmarks, frames[k].worldLandmarks]) {
        if (points?.length !== 17) continue;
        for (const id of [2, 3, 4, 5]) points[id] = { x: 0, y: 0, z: 0, visibility: 0, presence: 0 };
      }
    }
    i = j;
  }
}

export function solveMotion(frames: PoseFrame[], aspect: number, links: Links[] = []) {
  alignShortTurns(frames, aspect);
  alignIsolatedSwaps(frames);
  suppressUncertainArms(frames, aspect);
  rejectWristSpikes(frames, aspect);
  for (const world of [false, true]) {
    const field = world ? 'worldLandmarks' : 'landmarks';
    for (let j = 0; j < 16; j++) {
      const arm = j >= 2 && j < 6;
      let track: Observation[] = [];
      const finish = () => {
        for (const axis of ['x', 'y', 'z'] as const) fit(track, axis, world, arm);
        track = [];
      };
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i],
          list = f[field],
          p = list?.[j];
        if (!f.detected || !list || !p || !visible(p) || !visible(f.landmarks?.[j])) {
          finish();
          continue;
        }
        const dt = i ? f.time - frames[i - 1].time : 0;
        if (dt <= 0 || dt > 0.15) finish();
        const prev = track.at(-1)?.point;
        const speed = prev
          ? Math.hypot((p.x - prev.x) * (world ? 1 : aspect), p.y - prev.y, world ? p.z - prev.z : 0) /
            (dt * (world ? 0.55 : 0.11))
          : 0;
        const delta = f.sidesRealigned || frames[i - 1]?.sidesRealigned ? undefined : links[i]?.[j];
        list[j] = { ...p };
        track.push({ t: f.time, point: list[j], delta, speed });
      }
      finish();
    }
    for (const f of frames) {
      const list = f[field];
      if (list?.length !== 17 || !visible(list[6]) || !visible(list[7])) continue;
      const a = list[6],
        b = list[7];
      list[16] = { ...list[16], x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
    }
  }
}

// Only spend extra network calls during an upward drive or an overhead action.
// Require movement, otherwise a player waiting at the net would keep it on.
export function needsBurst(frames: PoseFrame[], aspect: number) {
  const now = frames.at(-1),
    last = frames.at(-2);
  const p = now?.landmarks,
    q = last?.landmarks;
  if (!p || !q || !now || !last || now.time <= last.time || now.time - last.time > 0.16) return false;
  const dt = now.time - last.time;
  const torso = Math.max(0.04, p[16].y - (p[0].y + p[1].y) / 2);
  if (visible(p[16]) && visible(q[16]) && q[16].y - p[16].y > torso * dt * 2.35) return true;
  return [2, 3, 4, 5].some(
    (i) =>
      visible(p[i]) &&
      visible(q[i]) &&
      visible(p[i % 2]) &&
      p[i].y < p[i % 2].y + 0.16 * torso &&
      Math.hypot(aspect * (p[i].x - q[i].x), p[i].y - q[i].y) > dt * torso * 2.1,
  );
}
