import { describe, expect, it } from 'vitest';
import { BONES, JOINTS, prepareRig, project, poseAt } from '../../src/features/pose/rig';
import { packBodyFrame } from '../../src/features/pose/body17';
import { TargetTracker } from '../../src/features/pose/targetTracker';
import type { Landmark, PoseFrame } from '../../src/types/domain';

function person(x: number): Landmark[] {
  const lm = Array.from({ length: 33 }, () => ({ x, y: 0.5, z: 0, visibility: 1, presence: 1 }));
  for (const [index, dx, y] of [
    [11, -0.08, 0.32], [12, 0.08, 0.32],
    [23, -0.05, 0.57], [24, 0.05, 0.57], [25, -0.04, 0.73], [26, 0.04, 0.73],
    [13, -0.19, 0.32], [14, 0.19, 0.32], [15, -0.22, 0.48], [16, 0.22, 0.48],
    [27, -0.06, 0.86], [28, 0.06, 0.86],
    [29, -0.052, 0.89], [30, 0.052, 0.89], [31, -0.09, 0.9], [32, 0.09, 0.9],
  ]) Object.assign(lm[index], { x: x + dx, y });
  return lm;
}

const frame = (time: number, x: number): PoseFrame => ({
  detected: true, time, landmarks: person(x), worldLandmarks: person(x),
});

describe('球员锁定', () => {
  const mark = { x: 0.7, y: 0.43, time: 0 };
  it('keeps world coordinates paired with the selected player when model ordering changes', () => {
    const tracker = new TargetTracker(1.8, 12, mark);
    const detection = tracker.select({ landmarks: [person(0.25), person(0.7)], worldLandmarks: [person(1), person(2)] }, 0);
    expect(detection?.landmarks[11].x).toBeCloseTo(0.62);
    expect(detection?.worldLandmarks?.[11].x).toBeCloseTo(1.92);
    const second = tracker.select({ landmarks: [person(0.72), person(0.26)], worldLandmarks: [person(2), person(1)] }, 0.08);
    expect(second?.worldLandmarks?.[11].x).toBeCloseTo(1.92);
  });

  it('rejects distant players and times out instead of changing subjects', () => {
    const tracker = new TargetTracker(1.8, 12, mark);
    expect(tracker.select({ landmarks: [person(0.1)] }, 0)).toBeNull();
    expect(tracker.select({ landmarks: [person(0.7)] }, 0.45)).toBeNull();
    expect(tracker.locked).toBe(false);
  });

  it('resumes from previous detections and cannot relock after a long occlusion', () => {
    const tracker = new TargetTracker(1, 12, mark, [frame(0.8, 0.23), frame(0.9, 0.25)]);
    expect(tracker.select({ landmarks: [person(0.9)] }, 1)).toBeNull();
    expect(tracker.select({ landmarks: [person(0.28)] }, 1.1)?.landmarks[11].x).toBeCloseTo(0.20);
    expect(tracker.select({ landmarks: [person(0.3)] }, 2)).toBeNull();
  });

  it('rejects ambiguous taps and uses confidence gates', () => {
    const tracker = new TargetTracker(1, 12, mark);
    expect(tracker.select({ landmarks: [person(0.65), person(0.75)] }, 0)).toBeNull();
    const weak = person(0.7).map(p => ({ ...p, visibility: 0.2 }));
    expect(tracker.select({ landmarks: [weak] }, 0.1)).toBeNull();
  });
});

describe('三维回放', () => {
  it('uses only the same 17 landmarks for both current clips and legacy recordings', () => {
    const ids = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33];
    expect(JOINTS).toEqual(ids);
    expect([...new Set(BONES.flat())].sort((a, b) => a - b)).toEqual(ids);
    for (const [a, b] of [[27, 29], [28, 30], [29, 31], [30, 32]]) {
      expect(BONES).toContainEqual([a, b]);
    }
    const old = frame(0, 0.5);
    const fresh = packBodyFrame(old, [], 1);
    expect(fresh.landmarks).toHaveLength(17);
    expect(fresh.worldLandmarks).toHaveLength(17);
    for (const world of [false, true]) {
      const get = (item: PoseFrame) => poseAt(prepareRig({ frames: [item], samplingFps: 12 }, world, 1), 0)!;
      const points = get(old);
      expect(points.flatMap((p, index) => p ? [index] : [])).toEqual(ids);
      expect(get(fresh)).toEqual(points);
    }
  });

  it('keeps a rejected wrist hidden through interpolation, including when world visibility is high', () => {
    const frames = [frame(0, 0.4), frame(0.08, 0.5), frame(0.16, 0.6)];
    frames[1].landmarks![15].visibility = 0;
    frames[1].landmarks![16].presence = 0.45;
    for (const world of [false, true]) {
      const rig = prepareRig({ frames, samplingFps: 12 }, world, 1);
      for (const time of [0.07, 0.08, 0.09]) {
        const points = poseAt(rig, time)!;
        expect(points[15]).toBeNull();
        expect(points[16]).toBeNull();
        expect(points[13]).toBeTruthy();
        expect(points[14]).toBeTruthy();
      }
      expect(poseAt(rig, 0.16)?.[15]).toBeTruthy();
    }
  });

  it('never synthesizes depth for existing image-only poses', () => {
    const frames = [{ ...frame(0, 0.5), worldLandmarks: null }];
    const analysis = { frames, samplingFps: 12 };
    expect(poseAt(prepareRig(analysis, true, 1), 0)).toBeNull();
    expect(poseAt(prepareRig(analysis, false, 1), 0)?.[33]?.x).toBeCloseTo(0.5);
  });

  it('interpolates short spans, refuses to bridge a tracking loss and respects visibility', () => {
    const frames = [frame(0, 0.4), frame(0.1, 0.6), frame(0.5, 0.8)];
    frames[0].landmarks![11].visibility = 0.1;
    const rig = prepareRig({ frames, samplingFps: 10 }, false, 1);
    expect(poseAt(rig, 0.05)?.[33]?.x).toBeCloseTo(0.5);
    expect(poseAt(rig, 0)?.[11]).toBeNull();
    expect(poseAt(rig, 0.3)).toBeNull();
    expect(poseAt(rig, 0.7)).toBeNull();
  });

  it('applies stable world bone lengths without altering stored measurements', () => {
    const frames = [frame(0, 0.5), frame(0.1, 0.5), frame(0.2, 0.5)];
    frames[1].worldLandmarks![13].x -= 0.12;
    const before = structuredClone(frames);
    const rig = prepareRig({ frames, samplingFps: 10 }, true, 1);
    const pose = poseAt(rig, 0.1)!;
    expect(pose[11]!.x - pose[13]!.x).toBeCloseTo(0.11);
    expect(frames).toEqual(before);
  });

  it('orthographic rotation preserves 3D lengths while exposing depth', () => {
    const rotated = project({ x: 1, y: 2, z: -3 }, Math.PI / 2, 0.37);
    expect(rotated.x).toBeCloseTo(3);
    expect(Math.hypot(rotated.x, rotated.y, rotated.z)).toBeCloseTo(Math.sqrt(14));
  });
});
