import { describe, it, expect } from 'vitest';
import { alignShortTurns, flowDelta, solveMotion, needsBurst } from '../../src/features/pose/motionTrack';
import { followPlayer } from '../../src/pages/Motion/ReplayCamera';
import type { PoseFrame } from '../../src/types/domain';

function make(t: number, sign = 1): PoseFrame {
  const p = Array.from({ length: 17 }, (_, i) => ({
    x: 0.5 + (i === 16 ? 0 : i % 2 ? 1 : -1) * 0.08 * sign,
    y: i < 6 ? 0.32 : 0.58,
    z: 0,
    visibility: 1,
    presence: 1,
  }));
  return { time: t, landmarks: p, worldLandmarks: structuredClone(p), detected: true };
}
describe('跨时间关节跟踪', () => {
  it('corrects two reversed frames with stable flanks, keeps a sustained turn', () => {
    const a = [1, 1, -1, -1, 1, 1].map((s, i) => make(i / 24, s));
    alignShortTurns(a, 1);
    expect(a.filter((x) => x.sidesRealigned)).toHaveLength(2);
    expect(a.every((f) => f.landmarks![5].x > 0.5)).toBe(true);
    const b = [1, 1, -1, -1, -1, -1].map((s, i) => make(i / 24, s));
    alignShortTurns(b, 1);
    expect(b.some((x) => x.sidesRealigned)).toBe(false);
  });
  it('excludes wrists during a brief ambiguous side reversal instead of scoring the opposite hand', () => {
    const a = [1, 1, -1, -1, 1, 1].map((s, i) => make(i / 24, s));
    a[3].worldLandmarks![1].x = a[3].worldLandmarks![0].x;
    solveMotion(a, 1);
    expect(a[2].landmarks![5].visibility).toBe(0);
    expect(a[3].worldLandmarks![4].visibility).toBe(0);
    expect(a[4].landmarks![5].visibility).toBe(1);
  });
  it('recovers forward-back patch motion, rejects flat areas', () => {
    const patch = () => ({ data: new Uint8Array(192 * 192), x: 0, y: 0, width: 1, height: 1 });
    const a = patch(),
      b = patch(),
      p = { x: 0.5, y: 0.5 };
    expect(flowDelta(a, b, p, p)).toBeUndefined();
    for (let i = 0; i < 192 * 192 - 3; i++)
      b.data[i + 3] = a.data[i] = Math.floor((1 + Math.sin(i * i)) * 127);
    expect(flowDelta(a, b, p, p)?.x).toBeCloseTo(3 / 192);
  });
  it('never smooths through an occlusion, keeps the camera in place after loss', () => {
    const a = [make(0), make(0.08), make(0.16), make(0.24), make(0.32)];
    a[1].worldLandmarks![0].z = 0.12;
    a[3].detected = false;
    a[3].landmarks = null;
    a[3].worldLandmarks = null;
    a[4].worldLandmarks![0].z = 0.65;
    solveMotion(a, 1);
    expect(a[1].worldLandmarks![0].z).toBeLessThan(0.12);
    expect(a[3].landmarks).toBeNull();
    expect(a[4].worldLandmarks![0].z).toBe(0.65);
    const cam = followPlayer(a, 16 / 9);
    expect(cam(1, 350, 300, true)).toEqual(cam(5, 350, 300, true));
  });
  it('only raises the rate on a moving overhead arm or drive', () => {
    const a = [make(0), make(0.08)];
    expect(needsBurst(a, 1)).toBe(false);
    a[1].landmarks![5].y = 0.15;
    expect(needsBurst(a, 1)).toBe(true);
  });
});
