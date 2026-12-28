import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TargetTracker } from '../../src/features/pose/targetTracker';
import { bodyById } from '../../src/features/pose/body17';
import { buildAnalysisKey, runPoseAnalysis, type AnalyzePoseOptions } from '../../src/features/pose/poseEngine';

const create = vi.hoisted(() => vi.fn());
vi.mock('../../src/features/pose/compactPose', () => ({createPoseSession:create}));

// A deterministic, in-memory sequence. No user videos, model downloads or GPU required.
class MockVideo extends EventTarget {
  videoWidth = 640;
  videoHeight = 480;
  readyState = 4;
  duration = 2;
  paused = true;
  muted = false;
  playbackRate = 1.5;
  clock = 0;
  seeks = 0;
  callback?: VideoFrameRequestCallback;
  get currentTime() { return this.clock; }
  set currentTime(t: number) {
    this.seeks++;
    this.clock = t;
    queueMicrotask(() => { this.dispatchEvent(new Event('seeked')); this.present(); });
  }
  play() { this.paused = false; queueMicrotask(() => this.present()); return Promise.resolve(); }
  pause() { this.paused = true; }
  present() {
    const fn = this.callback;
    this.callback = undefined;
    if (!fn) return;
    if (!this.paused) this.clock += 0.05;
    fn(0, { mediaTime: this.clock } as VideoFrameCallbackMetadata);
  }
  requestVideoFrameCallback(fn: VideoFrameRequestCallback) {
    this.callback = fn;
    if (!this.paused) queueMicrotask(() => this.present());
    return 1;
  }
  cancelVideoFrameCallback() { this.callback = undefined; }
}

type Crop = { x: number; y: number; width: number; height: number };
function canvasStub() {
  let crop: Crop | undefined;
  const canvas = {
    width: 0, height: 0,
    get crop() { return crop; },
    getContext: (kind: string) => kind !== '2d' ? null : ({
      canvas,
      drawImage(video: MockVideo, x: number, y: number, width: number, height: number) {
        crop = { x: x / video.videoWidth, y: y / video.videoHeight, width: width / video.videoWidth, height: height / video.videoHeight };
      },
    }),
  };
  return canvas;
}
function detection(input?: { crop?: Crop }) {
  const crop = input?.crop;
  const landmarks = Array.from({ length: 33 }, (_, i) => ({
    x: 0.5 + (i % 2 ? -0.04 : 0.04), y: (i === 11 || i === 12) ? 0.35 : 0.6, z: -0.13, visibility: 1,
  }));
  const image = crop ? landmarks.map(p => ({
    ...p, x: (p.x - crop.x) / crop.width, y: (p.y - crop.y) / crop.height, z: p.z / crop.width,
  })) : landmarks;
  return { landmarks: [image], worldLandmarks: [landmarks.map(p => ({ ...p, z: -0.2 }))], close() {} };
}
function options(video: MockVideo): AnalyzePoseOptions {
  return { video: video as unknown as HTMLVideoElement, videoId: 'a', width: 640, height: 480,
    start: 0, end: 1.5, fps: 10, tier: 'lite', target: { x: 0.5, y: 0.47, time: 0 } };
}

describe('连续分析与断点续算', () => {
  beforeEach(() => {
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('navigator', { userAgent: 'desktop' });
    vi.stubGlobal('document', { createElement: canvasStub });
    create.mockReset().mockImplementation(() => ({
      detectForVideo: vi.fn(detection), setOptions: vi.fn().mockResolvedValue(undefined), accept: vi.fn(), close: vi.fn(),
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps legacy and per-target sample caches separate', () => {
    const key = (x?: number) => buildAnalysisKey('a', 0, 1, 10, 'lite', x ? { x, y: 0.42, time: 0 } : undefined);
    expect(new Set([key(), key(0.2), key(0.6)]).size).toBe(3);
  });

  it('uses playback, stores world data and isolates VIDEO graphs between jobs', async () => {
    const video = new MockVideo();
    const result = await runPoseAnalysis(options(video));
    expect(result.frameCount).toBe(16);
    expect(result.frames[3].timestampSource).toBe('rvfc');
    expect(result.frames[3].worldLandmarks).toHaveLength(17);
    expect(result.frames[3].landmarks).toHaveLength(17);
    expect(bodyById(result.frames[3].worldLandmarks!)[11].z).toBe(-0.2);
    const shoulder = bodyById(result.frames[3].landmarks!)[11];
    expect(shoulder.x).toBeCloseTo(0.46);
    expect(shoulder.y).toBeCloseTo(0.35);
    expect(shoulder.z).toBeCloseTo(-0.13);
    const firstGraph = create.mock.results[0].value;
    expect(create.mock.calls[0][1].numPoses).toBeGreaterThan(1);
    expect(firstGraph.setOptions).toHaveBeenCalledExactlyOnceWith({ numPoses: 1 });
    expect(firstGraph.detectForVideo.mock.calls[0][0]).toBe(video);
    expect(firstGraph.detectForVideo.mock.calls[1][2].width).toBeLessThan(1);
    expect(firstGraph.detectForVideo.mock.calls[15][0]).toBe(video);
    expect(firstGraph.accept).toHaveBeenCalledWith(0);
    expect(video.seeks).toBe(0);
    expect(video.paused).toBe(true);
    expect(video.muted).toBe(false);
    expect(video.playbackRate).toBe(1.5);
    await runPoseAnalysis({ ...options(video), existing: result });
    expect(create).toHaveBeenCalledTimes(1);
    await runPoseAnalysis({ ...options(video), existing: result, force: true });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.results[0].value.close).toHaveBeenCalledOnce();
    expect(create.mock.results[1].value.close).toHaveBeenCalledOnce();
  });

  it('cancels, checkpoints and resumes without creating duplicate samples', async () => {
    const video = new MockVideo();
    const controller = new AbortController();
    const partial = await runPoseAnalysis({ ...options(video), signal: controller.signal,
      onProgress: ({ done }) => { if (done === 7) controller.abort(); },
    });
    expect(partial.status).toBe('partial');
    expect(partial.frameCount).toBe(7);
    const resumed = await runPoseAnalysis({ ...options(video), existing: partial });
    expect(resumed.status).toBe('complete');
    expect(create.mock.calls[1][1].numPoses).toBe(1);
    expect(create.mock.results[1].value.setOptions).not.toHaveBeenCalled();
    expect(create.mock.results[1].value.detectForVideo.mock.calls[0][2].width).toBeLessThan(1);
    expect(resumed.frames.every(frame => frame.detected)).toBe(true);
    expect(resumed.metrics.leftElbow).toHaveLength(16);
    expect(new Set(resumed.frames.map(f => f.requestedTime)).size).toBe(16);
  });

  it('ignores face and arm movement in target picking and crop positioning', () => {
    const tracker = new TargetTracker(16 / 9, 10, { x: 0.5, y: 0.47, time: 0 });
    const first = detection();
    expect(tracker.select(first, 0)).toBeTruthy();
    const crop = tracker.crop;
    const jump = detection();
    for (const id of [0, 7, 8, 13, 14, 15, 16, 19, 20]) jump.landmarks[0][id].x = 0.1;
    expect(tracker.select(jump, 0.1)).toBeTruthy();
    expect(tracker.crop).toEqual(crop);
    expect(new TargetTracker(16 / 9, 10, { x: 0.1, y: 0.6, time: 0 }).select(jump, 0)).toBeNull();
  });

  it('constrains a moving crop to the source and rejects a distant substitute', () => {
    const tracker = new TargetTracker(16 / 9, 10, { x: 0.5, y: 0.47, time: 0 });
    for (let i = 0; i <= 8; i++) {
      const frame = detection();
      frame.landmarks[0].forEach(p => { p.x += i * 0.05; });
      expect(tracker.select(frame, i / 10)).toBeTruthy();
      const crop = tracker.crop!;
      expect(crop.x + crop.width).toBeLessThanOrEqual(1);
      expect(crop.y + crop.height).toBeLessThanOrEqual(1);
      expect(crop.x).toBeGreaterThanOrEqual(0);
    }
    expect(tracker.crop!.x).toBeGreaterThan(0.3);
    expect(tracker.select(detection(), 0.9)).toBeNull();
    expect(tracker.lost(1.5)).toBe(true);
  });

  it('keeps the single-person limit on a replacement graph when reconfiguration fails', async () => {
    const first = { detectForVideo: vi.fn(detection), setOptions: vi.fn().mockRejectedValue(new Error('unsupported')), accept: vi.fn(), close: vi.fn() };
    create.mockImplementationOnce(() => first);
    const result = await runPoseAnalysis(options(new MockVideo()));
    expect(first.detectForVideo).toHaveBeenCalledOnce();
    expect(first.close).toHaveBeenCalledOnce();
    expect(create.mock.calls[1][1].numPoses).toBe(1);
    expect(result.frames.every(f => f.detected)).toBe(true);
  });

  it('stops inferencing after prolonged tracking loss and keeps gaps unmeasured', async () => {
    const detectForVideo = vi.fn().mockReturnValue({ landmarks: [], worldLandmarks: [], close() {} })
      .mockReturnValueOnce(detection());
    create.mockImplementationOnce(() => ({ detectForVideo, setOptions: vi.fn(), accept: vi.fn(), close: vi.fn() }));
    const result = await runPoseAnalysis(options(new MockVideo()));
    expect(detectForVideo.mock.calls.length).toBeLessThan(result.frameCount);
    expect(result.frames.slice(1).every(f => !f.detected && !f.landmarks && !f.worldLandmarks)).toBe(true);
  });

  it('can cancel before the video is ready and does not load a model', async () => {
    const video = new MockVideo();
    video.readyState = 0;
    const controller = new AbortController();
    const pending = runPoseAnalysis({ ...options(video), signal: controller.signal });
    controller.abort();
    expect((await pending).canceled).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });

  it('does not return another player or store a complete result for an invalid mark', async () => {
    const video = new MockVideo();
    await expect(runPoseAnalysis({ ...options(video), target: { x: 0, y: 0, time: 0 } }))
      .rejects.toMatchObject({ code: 'TARGET_NOT_FOUND' });
    expect(video.paused).toBe(true);
    expect(video.muted).toBe(false);
    expect(create.mock.results[0].value.close).toHaveBeenCalledOnce();
  });
});
