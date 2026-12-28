import { describe, expect, it } from 'vitest';
import type { Landmark, PoseFrame } from '../../src/types/domain';
import { computeMetrics, confidenceOf, measureFrame, nearestSample, summarizeMetric } from '../../src/engine/biomechanics/metrics';
import { angleAtVertex } from '../../src/engine/biomechanics/angles';

function landmarks(): Landmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9, presence: 0.95 }));
}
function frame(overrides: Partial<PoseFrame> = {}): PoseFrame {
  return { time: 0.5, requestedTime: 0.5, timestampSource: 'rvfc', detected: true, landmarks: landmarks(), ...overrides };
}
describe('2D biomechanics metrics', () => {
  it('computes the left elbow angle in an aspect-correct pixel plane', () => {
    const lm = landmarks();
    lm[11] = { x: 0.25, y: 0.4, z: 0, visibility: 0.9, presence: 1 };
    lm[13] = { x: 0.5, y: 0.5, z: 0, visibility: 0.8, presence: 1 };
    lm[15] = { x: 0.6, y: 0.35, z: 0, visibility: 0.7, presence: 1 };
    const out = measureFrame(frame({ landmarks: lm }), 1920, 1080, 0.5);
    const expected = angleAtVertex({ x: 480, y: 432 }, { x: 960, y: 540 }, { x: 1152, y: 378 });
    expect(expected.ok).toBe(true);
    if (expected.ok) expect(out.leftElbow.value).toBeCloseTo(Number(expected.degrees.toFixed(2)), 2);
    expect(out.leftElbow.confidence).toBe(0.7);
    expect(out.leftElbow.reason).toBeUndefined();
  });
  it('returns N/A for low confidence and missing pose, never guesses', () => {
    const lm = landmarks();
    lm[13].visibility = 0.49;
    const low = measureFrame(frame({ landmarks: lm }), 1280, 720);
    expect(low.leftElbow.value).toBeNull();
    expect(low.leftElbow.reason).toBe('low-confidence');
    const missing = measureFrame(frame({ detected: false, landmarks: null }), 1280, 720);
    expect(missing.leftElbow).toEqual({ time: 0.5, value: null, confidence: null, reason: 'missing' });
  });
  it('returns degenerate for a zero vector and handles fewer than 33 points as missing', () => {
    const lm = landmarks();
    lm[13] = { x: 0.25, y: 0.4, z: 0, visibility: 0.9, presence: 1 };
    lm[11] = { x: 0.25, y: 0.4, z: 0, visibility: 0.9, presence: 1 };
    expect(measureFrame(frame({ landmarks: lm }), 1280, 720).leftElbow.reason).toBe('degenerate');
    expect(measureFrame(frame({ landmarks: lm.slice(0, 20) }), 1280, 720).leftElbow.reason).toBe('missing');
  });
  it('aggregates confidence from the minimum of the three points', () => {
    const lm = landmarks(); lm[11].visibility = 0.6; lm[13].presence = 0.7; lm[15].visibility = 0.85;
    expect(confidenceOf(lm, [11, 13, 15])).toBe(0.6);
  });
  it('returns one sample per frame per metric, including N/A, and summarises valid values', () => {
    const lm = landmarks(); lm[11] = { x: 0.25, y: 0.4, z: 0, visibility: 0.9, presence: 1 }; lm[15] = { x: 0.6, y: 0.35, z: 0, visibility: 0.9, presence: 1 };
    const frames: PoseFrame[] = [frame({ time: 0.25, landmarks: lm }), frame({ time: 0.5, detected: false, landmarks: null }), frame({ time: 0.75, landmarks: lm })];
    const metrics = computeMetrics(frames, 1920, 1080);
    expect(metrics.leftElbow).toHaveLength(3);
    expect(metrics.leftElbow[1].value).toBeNull();
    const summary = summarizeMetric(metrics.leftElbow, 0.25);
    expect(summary.coverage).toBeCloseTo(2 / 3, 5);
    expect(summary.current).toBe(metrics.leftElbow[0].value);
    expect(summary.min).toBe(summary.max);
    expect(nearestSample(metrics.leftElbow, 0.5, 0.01)?.value).toBeNull();
    expect(nearestSample(metrics.leftElbow, 1.5, 0.01)).toBeNull();
  });
});
