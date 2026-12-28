import { bodyById } from '@/features/pose/body17';
import type { PoseFrame } from '@/types/domain';

type Location = { t: number; x: number; y: number };
export type Viewport = { left: number; top: number; width: number; height: number };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** A stabilised crop should follow approaches, never the path of the hand.
 * Keep zoom fixed, let the athlete rise through the frame during a jump.
 * After tracking stops the last valid camera stays put. */
export function followPlayer(frames: PoseFrame[], aspect: number) {
  const anchors: Location[] = [],
    spans: number[] = [];
  for (const f of frames) {
    if (!f.detected || !f.landmarks) continue;
    const p = bodyById(f.landmarks);
    if (![11, 12, 23, 24].every((k) => p[k] && p[k].visibility >= 0.5 && p[k].presence >= 0.5)) continue;
    const x = (p[11].x + p[12].x + p[23].x + p[24].x) / 4;
    const hip = (p[23].y + p[24].y) / 2;
    const dy = hip - (p[11].y + p[12].y) / 2;
    const dx = (aspect * (p[11].x + p[12].x - p[23].x - p[24].x)) / 2;
    spans.push(Math.hypot(dx, dy));
    anchors.push({ t: f.time, x, y: hip - 0.42 * dy });
  }
  spans.sort((a, b) => a - b);
  const height = clamp(5.25 * (spans[Math.floor(spans.length * 0.8)] ?? 1), 0.26, 1);
  const path = anchors.map(({ t }, i) => {
    let x = 0,
      y = 0,
      sum = 0;
    for (let j = Math.max(0, i - 30); j <= Math.min(anchors.length - 1, i + 30); j++) {
      const v = anchors[j],
        d = Math.abs(v.t - t);
      if (d > 0.44) continue;
      const w = (1 - (d / 0.44) ** 2) ** 2;
      x += v.x * w;
      y += v.y * w;
      sum += w;
    }
    return { x: x / sum, y: y / sum, t };
  });
  return (t: number, w: number, h: number, focus: boolean): Viewport => {
    const fit = Math.min(h, w / aspect);
    if (!focus || !path.length)
      return { left: (w - fit * aspect) / 2, top: (h - fit) / 2, width: fit * aspect, height: fit };
    let lo = 0,
      hi = path.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (path[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    const b = path[lo],
      a = path[Math.max(0, lo - 1)];
    const u = clamp((t - a.t) / (b.t - a.t || 1), 0, 1);
    const H = Math.max(fit, Math.min(h / height, (w / height) * 1.38)),
      W = H * aspect;
    const offset = (x: number, span: number, view: number) =>
      span <= view ? (view - span) / 2 : clamp(view / 2 - x * span, view - span, 0);
    return {
      left: offset(a.x + (b.x - a.x) * u, W, w),
      top: offset(a.y + (b.y - a.y) * u, H, h),
      width: W,
      height: H,
    };
  };
}
