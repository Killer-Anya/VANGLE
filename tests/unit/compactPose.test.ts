import { describe, it, expect, vi } from 'vitest';
import { decodeBody, decodeBoxes } from '../../src/features/pose/compactPose';
import { possibleChange, patchDistance } from '../../src/features/pose/torsoContinuity';
import { alignIsolatedSwaps } from '../../src/features/pose/body17';
import type { PoseFrame } from '../../src/types/domain';
vi.mock('../../src/features/pose/liteRuntime', () => ({ createRunner: vi.fn() }));

const box = { x: 500, y: 250, side: 256, angle: 0 };
function tensors() {
  const image = new Float32Array(84);
  for (let i = 0; i < 16; i++) image.set([128, 128, 0, 5, 5], i * 5);
  image.set([128, 128, 128, 28], 80);
  return [image, new Float32Array([0.99]), new Float32Array(48), new Float32Array(8192).fill(-30)];
}
function frame(i: number, reverse = false): PoseFrame {
  const points = Array.from({ length: 17 }, (_, j) => ({
    x: j === 16 ? 0.5 : (j % 2 === 0) !== reverse ? 0.36 : 0.64,
    y: 0.5,
    z: 0,
    visibility: 1,
    presence: 1,
  }));
  return { time: i * 0.08, detected: true, landmarks: points, worldLandmarks: structuredClone(points) };
}
describe('Body16 model outputs', () => {
  it('expects exactly 16 points plus 4 crop scalars, keeps both feeds aligned', () => {
    const t = tensors();
    t[0][0] += 32;
    t[2][0] = 0.2;
    const body = decodeBody(t, { ...box, angle: Math.PI / 2 }, 1000, 500)!;
    expect(body.landmarks).toHaveLength(16);
    expect(body.worldLandmarks).toHaveLength(16);
    expect(body.worldLandmarks[0].y).toBeCloseTo(0.2);
    expect(body.landmarks[0].x).toBeCloseTo(0.5);
    expect(body.landmarks[0].y).toBeCloseTo(0.564);
    expect(body.next.side).toBeCloseTo(250);
    expect(() => decodeBody([new Float32Array(195), ...t.slice(1)], box, 1000, 500)).toThrow();
  });
  it('refines just the wrists with Lite heatmaps, never 3D or other joints', () => {
    const t = tensors();
    t[3][(32 * 64 + 34) * 2] = 22;
    const body = decodeBody(t, box, 1000, 500)!;
    expect(body.landmarks[4].x).toBeCloseTo(0.508, 5);
    expect(body.landmarks[5].x).toBeCloseTo(0.5, 5);
    expect(body.worldLandmarks[4].x).toBe(0);
    expect(body.landmarks[0].x).toBe(0.5);
    t[1][0] = 0.2;
    expect(decodeBody(t, box, 1000, 500)).toBeNull();
  });
  it('suppresses duplicates at the same player, ignores distant detections', () => {
    const boxes = new Float32Array(2254 * 12),
      scores = new Float32Array(2254).fill(-10);
    for (const i of [0, 1]) {
      scores[i] = 3;
      boxes.set([108, 108, 108, 63], 12 * i + 4);
    }
    expect(decodeBoxes(boxes, scores, box, { x: 500, y: 235 })).toHaveLength(1);
    expect(decodeBoxes(boxes, scores, box, { x: 100, y: 100 })).toHaveLength(0);
  });
  it('realigns an isolated reversal but leaves turns and gaps alone', () => {
    const frames = [frame(0), frame(1, true), frame(2)];
    alignIsolatedSwaps(frames);
    expect(frames[1].sidesRealigned).toBe(true);
    expect(frames[1].landmarks).toEqual(frames[0].landmarks);
    expect(frames[1].worldLandmarks).toEqual(frames[0].worldLandmarks);
    for (const end of [frame(2, true), frame(6)]) {
      const turn = [frame(0), frame(1, true), end];
      alignIsolatedSwaps(turn);
      expect(turn[1].sidesRealigned).toBeUndefined();
    }
  });
});
describe('jersey transition guard', () => {
  const patch = (n: number) => new Uint8ClampedArray(18 * 18 * 4).fill(n);
  const seq = Array.from({ length: 10 }, (_, i) => ({
    x: 100,
    y: 180,
    time: i / 12,
    size: i < 5 ? 70 : 83,
    rgb: patch(i < 5 ? 120 : 210),
  }));
  it('stops on an abrupt foreground substitution between stable views', () => {
    expect(patchDistance(patch(200), patch(200))).toBe(0);
    expect(possibleChange(seq)).toBe(true);
  });
  it('does not treat a jump, running approach, gap, or a single flicker as a new player', () => {
    expect(possibleChange(seq.map((v, i) => ({ ...v, y: i * 12 })))).toBe(false);
    expect(possibleChange(seq.map((v, i) => ({ ...v, x: i * 25 })))).toBe(false);
    expect(possibleChange(seq.map((v, i) => ({ ...v, time: i * 0.2 })))).toBe(false);
    expect(possibleChange(seq.map((v, i) => ({ ...v, rgb: patch(i === 5 ? 210 : 120) })))).toBe(false);
  });
});
