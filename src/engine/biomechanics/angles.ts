export type Point2D = { x: number; y: number };
export type AngleFailure = 'degenerate' | 'non-finite';

export type AngleResult =
  | { ok: true; degrees: number }
  | { ok: false; reason: AngleFailure };

/**
 * 2D angle ABC at vertex B. Inputs must be pixel coordinates with square pixels.
 * Never pass raw non-square normalised video coordinates here.
 */
export function angleAtVertex(a: Point2D, b: Point2D, c: Point2D): AngleResult {
  if (![a.x, a.y, b.x, b.y, c.x, c.y].every(Number.isFinite)) {
    return { ok: false, reason: 'non-finite' };
  }
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  // Scale each vector by its largest component before normalising so huge finite
  // coordinates do not overflow to Infinity and falsely become N/A.
  const s1 = Math.max(Math.abs(bax), Math.abs(bay));
  const s2 = Math.max(Math.abs(bcx), Math.abs(bcy));
  if (s1 === 0 || s2 === 0) return { ok: false, reason: 'degenerate' };
  if (!Number.isFinite(s1) || !Number.isFinite(s2)) return { ok: false, reason: 'non-finite' };
  const u1x = bax / s1, u1y = bay / s1, u2x = bcx / s2, u2y = bcy / s2;
  const cosine = (u1x * u2x + u1y * u2y) / (Math.hypot(u1x, u1y) * Math.hypot(u2x, u2y));
  const clamped = Math.min(1, Math.max(-1, cosine));
  const degrees = (Math.acos(clamped) * 180) / Math.PI;
  return Number.isFinite(degrees) ? { ok: true, degrees } : { ok: false, reason: 'non-finite' };
}

export function toPixelPoint(normalized: Point2D, width: number, height: number): Point2D {
  return { x: normalized.x * width, y: normalized.y * height };
}
