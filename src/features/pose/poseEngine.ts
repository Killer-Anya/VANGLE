import { patchReader, trackLinks, solveMotion, needsBurst, type Patch, type Links } from './motionTrack';
import { TorsoContinuity } from './torsoContinuity';
import { TargetTracker, type PoseTarget } from './targetTracker';
import { packBodyFrame } from './body17';
import type { MetricId, MetricSample, ModelTier, PoseAnalysis, PoseBackend, PoseFrame } from '@/types/domain';
import modelConfig from '../../../config/models.json';
import { computeMetricsAsync } from '@/engine/biomechanics/asyncMetrics';
import { METRIC_IDS } from '@/engine/biomechanics/metrics';
import { nowIso } from '@/utils/ids';

type TierConfig = {
  label: string;
  role: string;
  detail: string;
  path: string;
  bytes: number;
  sha256: string;
  source: string;
};
const TIERS = modelConfig.tiers as Record<ModelTier, TierConfig>;
const ENGINE_CACHE_KEY = 'body16-sequence-v5';

export class PoseEngineError extends Error {
  code: string;
  constructor(message: string, code = 'POSE_ENGINE_ERROR') {
    super(message);
    this.name = 'PoseEngineError';
    this.code = code;
  }
}

export function buildAnalysisKey(
  videoId: string,
  start: number,
  end: number,
  fps: number,
  tier: ModelTier,
  target?: PoseTarget,
): string {
  const player = target ? `|target-roi-v2|${target.x}|${target.y}|${target.time}` : '';
  return `${videoId}|${start.toFixed(3)}|${end.toFixed(3)}|${fps.toFixed(3)}|${tier}|${TIERS[tier].sha256.slice(0, 16)}|${ENGINE_CACHE_KEY}${player}`;
}
export function modelVersionForTier(tier: ModelTier): string {
  return `LiteRT.js ${modelConfig.runtime.version} / VANGLE Body16 ${tier} / ${TIERS[tier].sha256.slice(0, 12)}`;
}
export async function loadPoseLandmarker(
  tier: ModelTier,
  onStage?: (stage: string, detail?: string) => void,
  numPoses = 1,
  target?: PoseTarget,
) {
  if (typeof WebAssembly === 'undefined')
    throw new PoseEngineError('当前浏览器不支持 WebAssembly，无法在本机运行姿态模型。', 'WASM_UNSUPPORTED');
  onStage?.('正在载入姿态模型', TIERS[tier].label + ' · 本机计算');
  try {
    const { createPoseSession } = await import('./compactPose');
    const landmarker = await createPoseSession(TIERS[tier].path, { numPoses, target });
    return { landmarker, backend: 'CPU' as PoseBackend };
  } catch {
    throw new PoseEngineError('无法载入本机模型，请检查模型文件与网络连接。', 'MODEL_LOAD_FAILED');
  }
}

function waitForVideoReady(video: HTMLVideoElement, signal?: AbortSignal, timeoutMs = 8000): Promise<void> {
  if (signal?.aborted || video.readyState >= 2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new PoseEngineError('视频帧尚未就绪，请等待画面加载后再分析。', 'VIDEO_NOT_READY'));
    }, timeoutMs);
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new PoseEngineError('视频无法解码，不能分析。', 'VIDEO_DECODE_FAILED'));
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onReady);
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onError);
    };
    signal?.addEventListener('abort', onReady, { once: true });
    video.addEventListener('loadeddata', onReady);
    video.addEventListener('error', onError);
    if (video.readyState >= 2) onReady();
  });
}

type PresentedFrame = { time: number; source: PoseFrame['timestampSource'] };

/** Register before changing currentTime so the callback belongs to the newly presented frame. */
function waitForPresentedFrame(video: HTMLVideoElement): Promise<PresentedFrame> {
  type WithRvfc = HTMLVideoElement & {
    requestVideoFrameCallback?: (callback: (now: number, metadata: { mediaTime: number }) => void) => number;
    cancelVideoFrameCallback?: (handle: number) => void;
  };
  const rvfc = video as WithRvfc;
  return new Promise((resolve) => {
    if (typeof rvfc.requestVideoFrameCallback !== 'function') {
      window.setTimeout(() => resolve({ time: video.currentTime, source: 'seeked-fallback' }), 0);
      return;
    }
    let settled = false;
    let handle: number | null = null;
    const finish = (frame: PresentedFrame) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(frame);
    };
    const timer = window.setTimeout(() => {
      if (handle !== null) {
        try {
          rvfc.cancelVideoFrameCallback?.(handle);
        } catch {
          /* ignore */
        }
      }
      finish({ time: video.currentTime, source: 'seeked-fallback' });
    }, 320);
    try {
      handle = rvfc.requestVideoFrameCallback!((_now, metadata) => {
        handle = null;
        const mediaTime = metadata?.mediaTime;
        finish({
          time: typeof mediaTime === 'number' && Number.isFinite(mediaTime) ? mediaTime : video.currentTime,
          source: typeof mediaTime === 'number' && Number.isFinite(mediaTime) ? 'rvfc' : 'seeked-fallback',
        });
      });
    } catch {
      finish({ time: video.currentTime, source: 'seeked-fallback' });
    }
  });
}

function seekTo(video: HTMLVideoElement, target: number, signal?: AbortSignal): Promise<void> {
  const max = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : target;
  const safeTarget = Math.min(max, Math.max(0, target));
  if (!video.seeking && Math.abs(video.currentTime - safeTarget) < 0.0005 && video.readyState >= 2)
    return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new PoseEngineError('跳转到采样时间超时，视频可能不支持随机访问。', 'SEEK_TIMEOUT'));
    }, 8000);
    const cleanup = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onSeeked);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new PoseEngineError('视频定位时解码失败。', 'VIDEO_SEEK_FAILED'));
    };
    signal?.addEventListener('abort', onSeeked, { once: true });
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    try {
      video.currentTime = safeTarget;
    } catch {
      cleanup();
      reject(new PoseEngineError('浏览器拒绝对视频执行 seek。', 'SEEK_UNSUPPORTED'));
    }
  });
}

function makeTargets(start: number, end: number, fps: number): number[] {
  const step = 1 / fps;
  const span = Math.max(0, end - start);
  const count = Math.floor(span / step + 1e-7) + 1;
  const targets: number[] = [];
  for (let i = 0; i < count; i++) targets.push(Math.min(end, start + i * step));
  if (targets[targets.length - 1] < end - step * 0.3) targets.push(end);
  return targets;
}

function emptyMetrics(): Record<MetricId, MetricSample[]> {
  return Object.fromEntries(METRIC_IDS.map((id) => [id, []])) as unknown as Record<MetricId, MetricSample[]>;
}
async function decodeAt(
  video: HTMLVideoElement,
  target: number,
  signal?: AbortSignal,
): Promise<PresentedFrame> {
  if (!video.seeking && Math.abs(video.currentTime - target) < 0.0005 && video.readyState >= 2)
    return { time: video.currentTime, source: 'current-frame' };
  const framePromise = waitForPresentedFrame(video);
  await seekTo(video, target, signal);
  if (signal?.aborted) return { time: video.currentTime, source: 'current-frame' };
  const frame = await framePromise;
  // A pending callback from playback can arrive during a seek.
  if (frame.source !== 'rvfc' || Math.abs(frame.time - target) > 0.12)
    return { time: video.currentTime, source: 'seeked-fallback' };
  return frame;
}

/** Prefer consecutive presented frames; use an exact seek if playback skips a sample or cannot start. */
class SequenceDecoder {
  private rate = 0.8;
  private failures = 0;
  private initialRate: number;
  private muted: boolean;
  private started = false;
  constructor(
    private video: HTMLVideoElement,
    private fps: number,
    private signal?: AbortSignal,
  ) {
    this.initialRate = video.playbackRate;
    this.muted = video.muted;
    video.pause();
    video.muted = true;
  }

  pace(inferenceMs: number, burst: boolean) {
    // Leave one compositor interval between detections, especially on slower phones.
    const safeRate = Math.min(1, Math.max(0.25, (burst ? 315 : 740) / (this.fps * (inferenceMs + 16))));
    this.rate = Math.min(safeRate, this.rate * 1.1);
  }

  async read(target: number): Promise<PresentedFrame> {
    const v = this.video;
    if (
      this.started &&
      this.failures < 3 &&
      typeof v.requestVideoFrameCallback === 'function' &&
      target < v.duration - 0.015 &&
      target >= v.currentTime - 0.025 &&
      target < v.currentTime + 0.55
    ) {
      const frame = await this.next(target);
      if (frame) {
        this.failures = 0;
        return frame;
      }
      if (this.signal?.aborted) return { time: v.currentTime, source: 'current-frame' };
      this.failures++;
    }
    this.started = true;
    v.pause();
    return decodeAt(v, target, this.signal);
  }

  private next(target: number): Promise<PresentedFrame | null> {
    const v = this.video;
    return new Promise((resolve) => {
      let handle: number | undefined;
      const timer = window.setTimeout(() => finish(null), 1300);
      const stop = () => finish(null);
      const finish = (value: PresentedFrame | null) => {
        window.clearTimeout(timer);
        v.removeEventListener('ended', stop);
        this.signal?.removeEventListener('abort', stop);
        if (handle !== undefined) v.cancelVideoFrameCallback(handle);
        resolve(value);
      };
      const callback: VideoFrameRequestCallback = (_, { mediaTime }) => {
        handle = undefined;
        if (!Number.isFinite(mediaTime) || mediaTime > target + Math.min(0.027, 0.55 / this.fps))
          finish(null);
        else if (mediaTime >= target - Math.min(0.015, 0.45 / this.fps))
          finish({ time: mediaTime, source: 'rvfc' });
        else handle = v.requestVideoFrameCallback(callback);
      };
      v.addEventListener('ended', stop, { once: true });
      this.signal?.addEventListener('abort', stop, { once: true });
      try {
        if (Math.abs(v.playbackRate - this.rate) > 0.04) v.playbackRate = this.rate;
        handle = v.requestVideoFrameCallback(callback);
        if (v.paused) void v.play().catch(stop);
      } catch {
        stop();
      }
    });
  }

  close() {
    this.video.pause();
    this.video.playbackRate = this.initialRate;
    this.video.muted = this.muted;
  }
}

export type AnalyzePoseOptions = {
  video: HTMLVideoElement;
  videoId: string;
  width: number;
  height: number;
  start: number;
  end: number;
  fps: number;
  tier: ModelTier;
  target?: PoseTarget;
  existing?: PoseAnalysis | null;
  force?: boolean;
  signal?: AbortSignal;
  onStage?: (stage: string, detail?: string) => void;
  onProgress?: (progress: { done: number; total: number; frameCount: number }) => void;
  onCheckpoint?: (analysis: PoseAnalysis) => void;
};

export async function runPoseAnalysis(options: AnalyzePoseOptions): Promise<PoseAnalysis> {
  const { video, videoId, width, height, fps, tier, signal, existing, force = false } = options;
  if (!Number.isFinite(fps) || fps < 1 || fps > 60)
    throw new PoseEngineError('分析采样率必须在 1–60 Hz 之间。', 'BAD_SAMPLING_FPS');
  if (
    ![options.start, options.end].every(Number.isFinite) ||
    options.start < 0 ||
    !(options.end > options.start)
  )
    throw new PoseEngineError('分析区间无效：结束时间必须大于开始时间。', 'BAD_RANGE');
  const mark = options.target;
  if (
    mark &&
    (![mark.x, mark.y, mark.time].every(Number.isFinite) ||
      mark.x < 0 ||
      mark.x > 1 ||
      mark.y < 0 ||
      mark.y > 1 ||
      Math.abs(mark.time - options.start) > 0.05)
  )
    throw new PoseEngineError('请在片段起点重新点选球员。', 'INVALID_TARGET');
  const key = buildAnalysisKey(videoId, options.start, options.end, fps, tier, mark);
  if (existing && existing.analysisKey === key && existing.status === 'complete' && !force) return existing;
  const resumable = Boolean(
    existing &&
      existing.analysisKey === key &&
      existing.status === 'partial' &&
      existing.frames.length &&
      !force,
  );
  const previousFrames: PoseFrame[] = resumable ? existing!.frames : [];
  const startedAt = resumable ? existing!.startedAt : nowIso();
  const priorElapsed = resumable ? existing!.elapsedMs : 0;
  const startedMs = performance.now();
  options.onStage?.('准备姿态分析…', '正在本机读取动作片段');
  await waitForVideoReady(video, signal);
  if (signal?.aborted) {
    const abortedAt = nowIso();
    return {
      status: 'partial',
      analysisKey: key,
      modelTier: tier,
      modelPath: TIERS[tier].path,
      modelVersion: modelVersionForTier(tier),
      samplingFps: fps,
      backend: resumable ? existing!.backend : 'unknown',
      startedAt,
      updatedAt: abortedAt,
      elapsedMs: priorElapsed,
      frameCount: previousFrames.length,
      frames: previousFrames,
      metrics: resumable ? existing!.metrics : emptyMetrics(),
      canceled: true,
    };
  }
  const mobile =
    !!mark && (/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1);
  const continuity = mark ? new TorsoContinuity() : null;
  let trackingStoppedAt = resumable ? existing?.trackingStoppedAt : undefined;
  const tracker = new TargetTracker(width / height, fps, mark, previousFrames);
  let single = !mark || tracker.locked;
  let { landmarker, backend } = await loadPoseLandmarker(
    tier,
    options.onStage,
    single ? 1 : mobile ? 2 : 3,
    mark,
  );
  const decoder = mark ? new SequenceDecoder(video, fps, signal) : null;
  const targets = makeTargets(options.start, options.end, fps);
  const lastRequested = previousFrames.reduce(
    (max, frame) => Math.max(max, frame.requestedTime ?? frame.time),
    -Infinity,
  );
  const pendingTargets = resumable ? targets.filter((t) => t > lastRequested + 0.001) : targets;
  const frames: PoseFrame[] = previousFrames.map((frame) => ({
    ...frame,
    landmarks: frame.landmarks?.slice() ?? null,
    worldLandmarks: frame.worldLandmarks?.slice() ?? null,
  }));
  let metrics = resumable && existing ? existing.metrics : emptyMetrics();
  const total = targets.length;
  let doneBefore = Math.max(0, targets.length - pendingTargets.length);
  const readPatch = patchReader();
  const flow: Links[] = [];
  let previousPatch: Patch | null = null;
  let burstUntil = -1;
  const chunkSize = Math.max(1, Math.round(fps)); // checkpoint roughly every decoded second
  let sinceCheckpoint = 0;
  let detectTimestamp = 0;
  let canceled = false;
  options.onStage?.(
    mark ? '正在跟踪球员' : '正在提取姿态…',
    `${TIERS[tier].label} · ${backend} 后端 · 目标 ${fps} Hz`,
  );
  const build = (status: PoseAnalysis['status'], canceledFlag = false): PoseAnalysis => ({
    status,
    analysisKey: key,
    modelTier: tier,
    modelPath: TIERS[tier].path,
    modelVersion: modelVersionForTier(tier),
    samplingFps: fps,
    backend,
    startedAt,
    updatedAt: nowIso(),
    elapsedMs: priorElapsed + Math.round(performance.now() - startedMs),
    frameCount: frames.length,
    frames: [...frames],
    metrics,
    trackingStoppedAt,
    canceled: canceledFlag || undefined,
  });
  try {
    for (let index = 0; index < pendingTargets.length; index++) {
      if (signal?.aborted) {
        canceled = true;
        break;
      }
      if (tracker.locked && !single) {
        // After locking, predict just the selected player.
        video.pause();
        try {
          await landmarker.setOptions({ numPoses: 1 });
        } catch {
          landmarker.close();
          ({ landmarker, backend } = await loadPoseLandmarker(tier, options.onStage, 1, mark));
        }
        single = true;
        if (signal?.aborted) {
          canceled = true;
          break;
        }
      }
      const target = pendingTargets[index];
      const presented = decoder ? await decoder.read(target) : await decodeAt(video, target, signal);
      if (signal?.aborted) {
        canceled = true;
        break;
      }
      const frameTime = Number.isFinite(presented.time) ? Math.max(0, presented.time) : target;
      // A decoder can deliver the same frame on a seek, including an older
      // presentation callback. Never feed it twice or move the tracker backwards.
      if (mark && frameTime <= (frames.at(-1)?.time ?? -1) + 0.0005) continue;
      detectTimestamp = Math.max(detectTimestamp + 1, Math.round(frameTime * 1000));
      const patch = mark && trackingStoppedAt === undefined ? readPatch(video, tracker.crop) : null;
      let selected = null;
      if (trackingStoppedAt === undefined && tracker.lost(frameTime))
        trackingStoppedAt = [...frames].reverse().find((f) => f.detected)?.time ?? frameTime;
      if (trackingStoppedAt === undefined) {
        const before = performance.now();
        try {
          const result = await landmarker.detectForVideo(video, detectTimestamp, tracker.crop);
          selected = tracker.select(result, frameTime);
          landmarker.accept(selected?.candidate ?? -1);
          const uncertain = selected && continuity?.observe(video, selected.landmarks, frameTime);
          if (uncertain != null) {
            trackingStoppedAt = uncertain;
            selected = null;
            for (let k = frames.length - 1; k >= 0 && frames[k].time >= uncertain; k--) {
              frames[k] = { ...frames[k], detected: false, landmarks: null, worldLandmarks: null };
            }
            metrics = await computeMetricsAsync(frames, width, height, 0.5);
            sinceCheckpoint = 0;
          }
        } catch {
          throw new PoseEngineError(
            '姿态检测中断，请尝试重新打开视频或切换到 Lite 模型。',
            'INFERENCE_FAILED',
          );
        }
        decoder?.pace(performance.now() - before, target < burstUntil);
      }
      if (mark && !tracker.locked && (tracker.expired(frameTime) || index === pendingTargets.length - 1))
        throw new PoseEngineError('未能锁定球员，请在片段开头点选清晰可见的胸腹部。', 'TARGET_NOT_FOUND');
      frames.push(
        packBodyFrame(
          {
            time: frameTime,
            requestedTime: target,
            timestampSource: presented.source,
            detected: !!selected,
            landmarks: selected?.landmarks ?? null,
            worldLandmarks: selected?.worldLandmarks ?? null,
          },
          frames,
          width / height,
        ),
      );
      if (mark) {
        const n = frames.length;
        flow[n - 1] = trackLinks(previousPatch, patch, frames[n - 2], frames[n - 1]);
        previousPatch = patch;
        // Densify only the following interval. Keep the user's nominal sampling
        // grid for checkpoints and stable progress across pause / resume.
        if (fps >= 8 && fps <= 15 && trackingStoppedAt === undefined && needsBurst(frames, width / height))
          burstUntil = target + 0.3;
        const nextTarget = pendingTargets[index + 1];
        if (target < burstUntil && nextTarget - target >= 0.065 && nextTarget - frameTime > 0.052)
          pendingTargets.splice(index + 1, 0, (target + nextTarget) / 2);
      }
      sinceCheckpoint++;
      doneBefore = mark
        ? index === pendingTargets.length - 1
          ? total
          : Math.min(total - 1, 1 + Math.floor((target - options.start) * fps + 0.00001))
        : doneBefore + 1;
      options.onProgress?.({ done: Math.min(total, doneBefore), total, frameCount: frames.length });
      if (sinceCheckpoint >= chunkSize && index < pendingTargets.length - 1) {
        const changes = await computeMetricsAsync(frames.slice(-sinceCheckpoint), width, height, 0.5);
        metrics = Object.fromEntries(
          METRIC_IDS.map((id) => [id, [...metrics[id], ...changes[id]]]),
        ) as typeof metrics;
        sinceCheckpoint = 0;
        options.onCheckpoint?.(build('partial'));
        options.onStage?.(
          mark ? '正在跟踪球员' : '正在计算二维关节角…',
          `已缓存 ${frames.length} 个姿态帧，可断点续算`,
        );
        if (signal?.aborted) {
          canceled = true;
          break;
        }
      }
    }
  } catch (error) {
    if (frames.length && (!mark || tracker.locked)) {
      metrics = await computeMetricsAsync(frames, width, height, 0.5).catch(() => metrics);
      options.onCheckpoint?.(build('partial'));
    }
    throw error;
  } finally {
    decoder?.close();
    landmarker.close();
  }
  if (!canceled && mark) {
    options.onStage?.('正在拟合连续动作', '校验关节轨迹和遮挡');
    solveMotion(frames, width / height, flow);
  }
  metrics = await computeMetricsAsync(frames, width, height, 0.5);
  const analysis = build(canceled ? 'partial' : 'complete', canceled);
  options.onCheckpoint?.(analysis);
  options.onStage?.(
    canceled ? '已取消，已保存进度以便续算' : '姿态分析完成',
    `${frames.length} 个真实解码时间戳样本`,
  );
  return analysis;
}

/** Resumability helper for UI: last requested sample time in seconds. */
export function lastAnalyzedRequestedTime(analysis: PoseAnalysis | null | undefined): number | null {
  if (!analysis?.frames.length) return null;
  return analysis.frames.reduce((max, frame) => Math.max(max, frame.requestedTime ?? frame.time), -Infinity);
}
