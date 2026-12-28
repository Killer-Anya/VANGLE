export class VideoDecodeError extends Error {
  code: string;
  constructor(message: string, code = 'VIDEO_DECODE_FAILED') { super(message); this.name = 'VideoDecodeError'; this.code = code; }
}

export function isLikelyVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|mkv)$/i.test(file.name);
}
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '—';
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
export type VideoMetadata = { duration: number; width: number; height: number };

export async function readVideoMetadata(file: Blob): Promise<VideoMetadata> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<VideoMetadata>((resolve, reject) => {
      const video = document.createElement('video');
      const timer = window.setTimeout(() => { cleanup(); reject(new VideoDecodeError('读取视频元数据超时。请确认文件未损坏，或换用 H.264/MP4 / WebM。', 'VIDEO_METADATA_TIMEOUT')); }, 15000);
      const cleanup = () => { window.clearTimeout(timer); video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); };
      video.preload = 'metadata'; video.muted = true; video.playsInline = true;
      video.onloadedmetadata = () => {
        const meta = { duration: video.duration, width: video.videoWidth, height: video.videoHeight };
        cleanup();
        if (!Number.isFinite(meta.duration) || meta.duration <= 0 || meta.width <= 0 || meta.height <= 0) reject(new VideoDecodeError('无法读取有效的时长或画面尺寸，视频可能损坏。', 'VIDEO_METADATA_INVALID'));
        else resolve(meta);
      };
      video.onerror = () => { cleanup(); reject(new VideoDecodeError('浏览器无法解码这个视频。请尝试 H.264/AAC 的 MP4 或 WebM。', 'VIDEO_DECODE_FAILED')); };
      video.src = url;
    });
  } catch (error) { URL.revokeObjectURL(url); throw error; }
}

export function videoFileNameWithoutExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '').trim() || '未命名动作';
}
