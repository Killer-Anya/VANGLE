import { describe, expect, it } from 'vitest';
import { BODY_IDS, bodyById, packBodyFrame, rejectWristSpikes } from '../../src/features/pose/body17';
import { computeMetrics, confidenceOf, measureFrame, nearestSample, summarizeMetric } from '../../src/engine/biomechanics/metrics';
import { motionSummary, samplesFor, worldCSV } from '../../src/pages/Motion/angles3d';
import type { Landmark, PoseAnalysis, PoseFrame, Project } from '../../src/types/domain';

// Synthetic observations in a square view. The forearm offset can change
// independently of the elbow, which is always 0.14 above the right shoulder.
function observation(time: number, dx = 0.14, dy = 0): PoseFrame {
  const point = (x: number, y: number): Landmark => ({ x, y, z: 0, visibility: 1, presence: 1 });
  const lm = Array.from({ length: 33 }, () => point(0.5, 0.28));
  lm[11] = point(0.36, 0.42); lm[12] = point(0.64, 0.42);
  lm[13] = point(0.22, 0.42); lm[14] = point(0.64, 0.28);
  lm[15] = point(0.22, 0.56); lm[16] = point(0.64 + dx, 0.28 + dy);
  lm[23] = point(0.36, 0.7); lm[24] = point(0.64, 0.7);
  lm[25] = point(0.35, 0.83); lm[26] = point(0.65, 0.83);
  lm[27] = point(0.37, 0.95); lm[28] = point(0.63, 0.95);
  lm[29] = point(0.38, 0.97); lm[30] = point(0.62, 0.97);
  lm[31] = point(0.3, 0.98); lm[32] = point(0.7, 0.98);
  return { detected: true, time, landmarks: lm, worldLandmarks: structuredClone(lm) };
}
const pack = (frame: PoseFrame) => packBodyFrame(frame, [], 1);
const analysis = (frames: PoseFrame[]): PoseAnalysis => ({
  status: 'complete', frames, frameCount: frames.length, samplingFps: 12,
  metrics: computeMetrics(frames, 720, 720),
  modelTier: 'lite', backend: 'CPU', analysisKey: 'test', modelPath: '', modelVersion: '',
  startedAt: '', updatedAt: '', elapsedMs: 0,
});
function historyPeaks(run: PoseAnalysis) {
  return motionSummary({
    motion: { action: 'spike', number: '7' }, athlete: { name: '', hand: 'right' }, analysis: run,
  } as Project).peaks;
}

describe('17 点骨架与旧记录', () => {
  it('只保留身体点和髋中点，去掉的点无效也不影响其余测量', () => {
    const raw = observation(0);
    raw.landmarks![0].x = NaN;
    raw.worldLandmarks![19].z = Infinity;
    raw.landmarks![23].visibility = 0.81;
    raw.landmarks![24].presence = 0.75;
    const before = structuredClone(raw);
    const packed = pack(raw);
    expect(BODY_IDS).toEqual([11,12,13,14,15,16,23,24,25,26,27,28,29,30,31,32,33]);
    expect(packed.landmarks).toHaveLength(17);
    expect(packed.worldLandmarks).toHaveLength(17);
    const expanded = bodyById(packed.landmarks!);
    expect(expanded.flatMap((p, i) => p ? [i] : [])).toEqual(BODY_IDS);
    expect(expanded[33]).toEqual({ x: 0.5, y: 0.7, z: 0, visibility: 0.81, presence: 0.75 });
    expect(bodyById(packed.landmarks!.slice(0, 16))).toEqual(expanded);
    expect(bodyById(raw.landmarks!)).toEqual(expanded);
    expect(bodyById(expanded)).toEqual(expanded);
    expect(packed).toEqual(pack(packed));
    expect(raw).toEqual(before);
    expect(computeMetrics([raw], 1280, 720)).toEqual(computeMetrics([packed], 1280, 720));
  });

  it('保留图像投影与空间角的差异，旧帧和紧凑帧可混合读取', () => {
    const raw = observation(0, 0.07, -0.07);
    raw.worldLandmarks![16].z = Math.sqrt(2) * 0.07;
    const record = analysis([raw, { ...pack(raw), time: 0.08 }]);
    for (const point of record.metrics.rightElbow) expect(point.value).toBeCloseTo(135);
    for (const point of samplesFor(record, 'rightElbow')) expect(point.value).toBeCloseTo(120);
    expect(confidenceOf(record.frames[1].landmarks!, [12, 14, 16])).toBe(1);
  });

  it('无姿态和格式异常的帧不产生角度', () => {
    const frames = [pack({ ...observation(0), detected: false }), pack({ ...observation(0.08), landmarks: [] })];
    expect(frames.every(frame => !frame.detected && !frame.landmarks && !frame.worldLandmarks)).toBe(true);
    const record = analysis(frames);
    expect(samplesFor(record, 'rightElbow')).toEqual(record.metrics.rightElbow);
    expect(record.metrics.rightElbow.every(p => p.value === null && p.reason === 'missing')).toBe(true);
  });
});

describe('遮挡和手腕跳点', () => {
  it.each(['low-image', 'low-world', 'outside', 'nonfinite', 'short-bone'] as const)('同步隐藏 2D 与 3D 的异常腕点，保留对侧和肩部 (%s)', (reason) => {
    const raw = observation(0);
    const image = raw.landmarks![16], world = raw.worldLandmarks![16];
    if (reason === 'low-image') image.visibility = 0.49;
    if (reason === 'low-world') world.presence = 0.1;
    if (reason === 'outside') image.x = 1.01;
    if (reason === 'nonfinite') world.z = NaN;
    if (reason === 'short-bone') world.x = 0.641;
    const packed = pack(raw);
    expect(bodyById(packed.landmarks!)[16].visibility).toBe(0);
    expect(bodyById(packed.worldLandmarks!)[16].visibility).toBe(0);
    const record = analysis([packed]);
    for (const sample of [record.metrics.rightElbow[0], samplesFor(record, 'rightElbow')[0]]) {
      expect(sample).toMatchObject({ value: null, reason: 'low-confidence' });
    }
    expect(samplesFor(record, 'leftElbow')[0].value).toBeCloseTo(90);
    expect(record.metrics.rightShoulder[0].value).toBeCloseTo(180);
  });

  it('按原视频宽高比检查图像上的前臂长度', () => {
    const raw = observation(0, 0.23);
    expect(bodyById(pack(raw).landmarks!)[16].visibility).toBe(1);
    expect(bodyById(packBodyFrame(raw, [], 16 / 9).landmarks!)[16].visibility).toBe(0);
  });

  it('使用已跟踪的前臂长度排除比例突变，单次测量本身仍符合宽松范围', () => {
    const prior = Array.from({ length: 6 }, (_, i) => pack(observation(i / 12, 0.1)));
    const next = observation(0.5, 0.18);
    expect(bodyById(pack(next).worldLandmarks!)[16].visibility).toBe(1);
    expect(bodyById(packBodyFrame(next, prior, 1).worldLandmarks!)[16].visibility).toBe(0);
  });

  it('单次回跳不会生成虚假的伸肘峰值、CSV 数字或回顾趋势', () => {
    const frames = [observation(0), observation(0.08, 0, -0.14), observation(0.16), observation(0.24), observation(0.32)].map(pack);
    expect(samplesFor(analysis(frames), 'rightElbow')[1].value).toBeCloseTo(180);
    rejectWristSpikes(frames, 1);
    const run = analysis(frames);
    for (const series of [run.metrics.rightElbow, samplesFor(run, 'rightElbow')]) {
      expect(series.map(p => p.time)).toEqual([0, 0.08, 0.16, 0.24, 0.32]);
      expect(nearestSample(series, 0.08)?.value).toBeNull();
      expect(summarizeMetric(series, 0.08)).toMatchObject({ current: null, coverage: 0.8 });
      expect(summarizeMetric(series).max).toBeCloseTo(90);
    }
    expect(historyPeaks(run).rightElbow).toBeCloseTo(90);
    expect(worldCSV(run)).toContain('0.0800,rightElbow,,0.000,low-confidence');
    expect(run.metrics.leftElbow.every(p => p.value !== null)).toBe(true);
  });

  it('连续快速挥臂经过头旁后继续向上，不会误删可见腕点', () => {
    const raised = observation(0.08, -0.14, 0);
    expect(raised.landmarks![16]).toEqual(raised.landmarks![0]);
    const frames = [observation(0, 0.1, 0.1), raised, observation(0.16, 0, -0.14)].map(pack);
    rejectWristSpikes(frames, 1);
    expect(samplesFor(analysis(frames), 'rightElbow').map(p => Math.round(p.value!))).toEqual([45, 90, 180]);
  });

  it('跨长间隔和丢失帧不判定跳腕，不在间隔内借用前一帧的角度', () => {
    for (const next of [observation(0.7), { ...observation(0.16), detected: false }]) {
      const frames = [observation(0), observation(0.08, 0, -0.14), next].map(pack);
      rejectWristSpikes(frames, 1);
      const values = samplesFor(analysis(frames), 'rightElbow');
      expect(values[1].value).toBeCloseTo(180);
      expect(nearestSample(values, 0.4, 0.68 / 12)).toBeNull();
    }
  });
});

describe('训练回顾的测量质量', () => {
  it('旧记录中不可见的手腕即使有高置信空间坐标也不能进入回顾', () => {
    const hidden = observation(0.08, 0, -0.14);
    hidden.landmarks![16].visibility = 0;
    const run = analysis([observation(0), hidden, observation(0.16), observation(0.24), observation(0.32)]);
    expect(measureFrame(hidden, 720, 720).rightElbow.value).toBeNull();
    expect(samplesFor(run, 'rightElbow')[1].value).toBeNull();
    expect(historyPeaks(run).rightElbow).toBeCloseTo(90);
  });

  it('原视频只有二维点时保留二维结果，三维测量和趋势留空', () => {
    const frames = [0, 0.08, 0.16].map(time => pack({ ...observation(time), worldLandmarks: null }));
    const run = analysis(frames);
    expect(run.metrics.rightElbow[0].value).toBeCloseTo(90);
    expect(samplesFor(run, 'rightElbow').every(s => s.value === null && s.reason === 'missing')).toBe(true);
    expect(historyPeaks(run)).toEqual({});
  });

  it('忽略未完成、样本过少或可见率过低的分析，仅保留有依据的关节', () => {
    const frames = [0, 0.08, 0.16, 0.24, 0.32].map(time => observation(time));
    const run = analysis(frames.map(pack));
    expect(historyPeaks({ ...run, status: 'partial' })).toEqual({});
    expect(historyPeaks({ ...run, trackingStoppedAt: .24 })).toEqual({});
    expect(historyPeaks(analysis(run.frames.slice(0, 2)))).toEqual({});
    for (const frame of frames.slice(1, 4)) frame.worldLandmarks![16].visibility = 0.2;
    const peaks = historyPeaks(analysis(frames.map(pack)));
    expect(peaks.rightElbow).toBeUndefined();
    expect(peaks.leftElbow).toBeCloseTo(90);
  });
});
