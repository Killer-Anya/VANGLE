import { describe, expect, it } from 'vitest';
import { angleAtVertex, toPixelPoint } from '../../src/engine/biomechanics/angles';

describe('angleAtVertex (2D pixel plane)', () => {
  it('computes a right angle at vertex B', () => {
    const result = angleAtVertex({ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.degrees).toBeCloseTo(90, 8);
  });
  it('computes 0° and 180° for collinear vectors', () => {
    const zero = angleAtVertex({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 20, y: 0 });
    const flat = angleAtVertex({ x: -10, y: 0 }, { x: 0, y: 0 }, { x: 20, y: 0 });
    if (zero.ok) expect(zero.degrees).toBeCloseTo(0, 6);
    if (flat.ok) expect(flat.degrees).toBeCloseTo(180, 6);
  });
  it('uses pixel aspect ratio, not raw normalized coordinates', () => {
    const normalized = { a: { x: 0.25, y: 0.4 }, b: { x: 0.5, y: 0.5 }, c: { x: 0.6, y: 0.35 } };
    const raw = angleAtVertex(normalized.a, normalized.b, normalized.c);
    const pixel = angleAtVertex(toPixelPoint(normalized.a, 1920, 1080), toPixelPoint(normalized.b, 1920, 1080), toPixelPoint(normalized.c, 1920, 1080));
    expect(raw.ok && pixel.ok).toBe(true);
    if (raw.ok && pixel.ok) expect(Math.abs(raw.degrees - pixel.degrees)).toBeGreaterThan(1);
  });
  it('rejects degenerate zero-length vectors', () => {
    expect(angleAtVertex({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 })).toEqual({ ok: false, reason: 'degenerate' });
    expect(angleAtVertex({ x: 1, y: 1 }, { x: 0, y: 0 }, { x: 0, y: 0 })).toEqual({ ok: false, reason: 'degenerate' });
  });
  it('rejects non-finite values and clamps floating point noise', () => {
    expect(angleAtVertex({ x: NaN, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toEqual({ ok: false, reason: 'non-finite' });
    const huge = angleAtVertex({ x: 1e308, y: 1e308 }, { x: 0, y: 0 }, { x: 1e308, y: 1e308 });
    expect(huge.ok).toBe(true);
    if (huge.ok) { expect(huge.degrees).toBeGreaterThanOrEqual(0); expect(huge.degrees).toBeLessThanOrEqual(180); }
  });
});
