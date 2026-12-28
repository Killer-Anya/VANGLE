import { describe, expect, it } from 'vitest';
import type { Landmark, PoseFrame } from '../../src/types/domain';
import { findFrameAt, metricLabel, mirroredMetricId, normalizeReferenceLandmarks } from '../../src/engine/comparison/normalize';

function body(hipX: number, hipY: number, shoulderY: number): Landmark[] {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1, presence: 1 }));
  lm[23] = { x: hipX - 0.05, y: hipY, z: 0, visibility: 1, presence: 1 }; lm[24] = { x: hipX + 0.05, y: hipY, z: 0, visibility: 1, presence: 1 };
  lm[11] = { x: hipX - 0.05, y: shoulderY, z: 0, visibility: 1, presence: 1 }; lm[12] = { x: hipX + 0.05, y: shoulderY, z: 0, visibility: 1, presence: 1 };
  return lm;
}
describe('reference comparison helpers', () => {
  it('aligns hip midpoints and uniformly scales by torso length', () => {
    const reference = body(0.3, 0.6, 0.2); // torso 0.4 of height
    const current = body(0.5, 0.55, 0.25); // torso 0.3 of height
    const out = normalizeReferenceLandmarks(reference, current, 1000, 1000, false);
    expect(out).not.toBeNull();
    if (!out) return;
    const hipMid = (out[23].x + out[24].x) / 2, hipMidY = (out[23].y + out[24].y) / 2;
    const shoulderMidY = (out[11].y + out[12].y) / 2;
    expect(hipMid).toBeCloseTo(0.5, 6); expect(hipMidY).toBeCloseTo(0.55, 6);
    expect(hipMidY - shoulderMidY).toBeCloseTo(0.3, 6);
    // Uniform scale (x width == y height in this fixture) preserves the torso width 0.1 => 0.075.
    expect(out[24].x - out[23].x).toBeCloseTo(0.075, 6);
  });
  it('mirrors x and swaps displayed left/right metric names', () => {
    const reference = body(0.3, 0.6, 0.2); const current = body(0.5, 0.55, 0.25);
    reference[15] = { x: 0.2, y: 0.5, z: 0, visibility: 1, presence: 1 };
    const out = normalizeReferenceLandmarks(reference, current, 1000, 1000, true)!;
    expect(out[15].x).toBeGreaterThan(0.5); // original left wrist appears on displayed right side
    expect(mirroredMetricId('leftElbow')).toBe('rightElbow');
    expect(metricLabel('leftElbow', true)).toContain('右肘');
    expect(metricLabel('leftElbow', false)).toBe('左肘');
  });
  it('returns null for degenerate torso length', () => {
    const reference = body(0.3, 0.5, 0.5); const current = body(0.5, 0.55, 0.25);
    expect(normalizeReferenceLandmarks(reference, current, 1000, 1000, false)).toBeNull();
  });
  it('finds only samples within half a sampling interval', () => {
    const frames: PoseFrame[] = [{ time: 0.25, detected: true, landmarks: [] }, { time: 0.75, detected: true, landmarks: [] }];
    expect(findFrameAt(frames, 0.27, 8)?.time).toBe(0.25);
    expect(findFrameAt(frames, 0.5, 8)).toBeNull();
  });
});
