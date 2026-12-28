import { videoFileNameWithoutExtension } from './videoUtils';

interface ClipOptions {
  signal: AbortSignal;
  onProgress: (fraction: number) => void;
}

const unsupported = '当前浏览器不支持单独保存选段。';
const invalid = '未能生成可以准确回放的片段。';

function cancelled() {
  return new DOMException('已取消提取片段', 'AbortError');
}

// Prefer AVC for mobile playback. Do not request chunks: streaming mode can
// produce WebM without a duration or a seek index even on a successful stop.
function recorderFor(stream: MediaStream, pixels: number) {
  const videoBitsPerSecond = Math.min(10_000_000, Math.max(1_500_000, pixels * 5));
  for (const mimeType of ['video/mp4', 'video/mp4;codecs=avc1.42E028', 'video/webm;codecs=vp8', 'video/webm']) {
    try {
      if (MediaRecorder.isTypeSupported(mimeType)) {
        return new MediaRecorder(stream, { mimeType, videoBitsPerSecond });
      }
    } catch { /* A supported container may lack a usable hardware encoder. */ }
  }
  throw new Error(unsupported);
}

function waitFor(video: HTMLVideoElement, name: 'loadedmetadata' | 'loadeddata' | 'seeked', signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(cancelled());
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(name, ready);
      video.removeEventListener('error', fail);
      signal.removeEventListener('abort', abort);
    };
    const ready = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error(invalid)); };
    const abort = () => { cleanup(); reject(cancelled()); };
    const timer = setTimeout(fail, 12_000);
    video.addEventListener(name, ready);
    video.addEventListener('error', fail);
    signal.addEventListener('abort', abort);
  });
}

async function seek(video: HTMLVideoElement, time: number, signal: AbortSignal) {
  if (signal.aborted) throw cancelled();
  if (video.seeking || Math.abs(video.currentTime - time) > 0.001) {
    video.currentTime = time;
    await waitFor(video, 'seeked', signal);
  }
  if (video.readyState < 2) await waitFor(video, 'loadeddata', signal);
  if (Math.abs(video.currentTime - time) > 0.1) throw new Error(invalid);
}

// WebKit can fire seeked before the compositor exposes the source to
// drawImage. Probe opacity, not brightness: a valid dark frame is opaque.
async function waitForImage(video: HTMLVideoElement, signal: AbortSignal) {
  const probe = document.createElement('canvas');
  probe.width = probe.height = 1;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error(unsupported);
  const deadline = performance.now() + 1500;
  while (!signal.aborted) {
    ctx.drawImage(video, 0, 0, 1, 1);
    if (ctx.getImageData(0, 0, 1, 1).data[3]) return;
    if (performance.now() > deadline || document.hidden) throw new Error(invalid);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw cancelled();
}

function record(video: HTMLVideoElement, start: number, end: number, options: ClipOptions): Promise<Blob> {
  const { signal, onProgress } = options;
  // Avoid shrinking a distant player twice. Bound both the longest edge
  // and total decoded pixels, including portrait and square recordings.
  const scale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight),
    Math.sqrt(1920 * 1080 / (video.videoWidth * video.videoHeight)));
  const canvas = document.createElement('canvas');
  // Draw in the video's presentation dimensions (including phone rotation).
  canvas.width = Math.max(2, Math.round(video.videoWidth * scale / 2) * 2);
  canvas.height = Math.max(2, Math.round(video.videoHeight * scale / 2) * 2);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error(unsupported);
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const stream = canvas.captureStream(30);
  const span = end - start;
  let cleanup = () => {};
  return new Promise<Blob>((resolve, reject) => {
    const recorder = recorderFor(stream, canvas.width * canvas.height);
    const data: Blob[] = [];
    let raf = 0, stopped = false, draws = 0, lastProgress = start, lastDraw = -1;
    const finish = (error?: Error) => {
      if (stopped) { if (error) reject(error); return; }
      stopped = true;
      cancelAnimationFrame(raf);
      video.pause();
      try { if (recorder.state !== 'inactive') recorder.stop(); }
      catch { reject(new Error(invalid)); }
      if (error) reject(error);
    };
    const abort = () => finish(cancelled());
    const fail = () => finish(new Error(invalid));
    const ended = () => finish();
    const hidden = () => { if (document.hidden) finish(new Error('提取时请保持页面在前台。')); };
    const tick = () => {
      if (stopped) return;
      const time = video.currentTime;
      if (time >= end || video.ended) return finish();
      if (video.readyState >= 2 && time - lastDraw >= 0.028) {
        try { ctx.drawImage(video, 0, 0, canvas.width, canvas.height); }
        catch { return fail(); }
        lastDraw = time;
        draws++;
      }
      if (time - lastProgress > 0.08) {
        lastProgress = time;
        onProgress(Math.min(0.99, Math.max(0, (time - start) / span)));
      }
      raf = requestAnimationFrame(tick);
    };

    recorder.ondataavailable = ({ data: chunk }) => { if (chunk.size) data.push(chunk); };
    recorder.onerror = fail;
    recorder.onstop = () => {
      if (!stopped || !data.length || draws < Math.max(2, span * 8)) reject(new Error(invalid));
      else resolve(new Blob(data, { type: data[0].type || recorder.mimeType }));
    };
    video.onended = ended;
    video.onerror = fail;
    signal.addEventListener('abort', abort, { once: true });
    document.addEventListener('visibilitychange', hidden);
    const timeout = setTimeout(fail, span * 1300 + 8000);
    cleanup = () => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      document.removeEventListener('visibilitychange', hidden);
      video.onended = video.onerror = null;
    };
    try {
      recorder.start();
      tick();
      if (!stopped) void video.play().catch((error) => {
        if (error?.name === 'NotAllowedError') finish(new Error('浏览器未允许播放，请重新点击开始绑骨。'));
        else fail();
      });
    } catch { fail(); }
  }).finally(() => {
    cleanup();
    stream.getTracks().forEach((track) => track.stop());
    canvas.width = canvas.height = 0;
  });
}

/**
 * Encode only the selected action, in real time and without audio. No full
 * source buffer or temporary copy is needed, even for a long phone recording.
 */
export async function extractClip(file: File, start: number, end: number, options: ClipOptions): Promise<File> {
  const { signal, onProgress } = options;
  if (signal.aborted) throw cancelled();
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
    throw new Error('片段起止时间无效。');
  }
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' ||
      typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
    throw new Error(unsupported);
  }
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const source = URL.createObjectURL(file);
  let output: string | undefined;
  try {
    onProgress(0);
    video.src = source;
    await waitFor(video, 'loadedmetadata', signal);
    if (!Number.isFinite(video.duration) || end > video.duration + 0.05 || !video.videoWidth || !video.videoHeight) {
      throw new Error('片段超出原视频范围。');
    }
    const aspect = video.videoWidth / video.videoHeight;
    await seek(video, start, signal);
    await waitForImage(video, signal);
    if (signal.aborted) throw cancelled();
    if (document.hidden) throw new Error('提取时请保持页面在前台。');
    const blob = await record(video, start, end, options);
    if (signal.aborted) throw cancelled();
    const mp4 = blob.type.includes('mp4');
    const clip = new File([blob], videoFileNameWithoutExtension(file.name) + '-选段.' + (mp4 ? 'mp4' : 'webm'),
      { type: mp4 ? 'video/mp4' : 'video/webm' });

    // Some browsers return an unindexed or truncated recording. Reject it
    // before any project is persisted, and leave the original File intact.
    output = URL.createObjectURL(clip);
    video.preload = 'metadata';
    video.src = output;
    await waitFor(video, 'loadedmetadata', signal);
    const { duration, videoWidth, videoHeight } = video;
    const tolerance = Math.min(0.25, (end - start) * 0.15);
    if (!Number.isFinite(duration) || Math.abs(duration - (end - start)) > tolerance ||
        !videoHeight || Math.abs(videoWidth / videoHeight / aspect - 1) > 0.02) throw new Error(invalid);
    video.preload = 'auto';
    await seek(video, duration * 0.8, signal);
    await seek(video, 0, signal);
    if (signal.aborted) throw cancelled();
    onProgress(1);
    return clip;
  } catch (error) {
    if (signal.aborted) throw cancelled();
    if (error instanceof DOMException) throw new Error(unsupported);
    throw error;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(source);
    if (output) URL.revokeObjectURL(output);
  }
}
