import type { CSSProperties, RefObject } from 'react';

export type VideoPlayerProps = {
  src: string; mediaRef: RefObject<HTMLVideoElement | null>; className?: string; style?: CSSProperties;
  onTimeUpdate?: (time: number) => void; onLoadedMetadata?: (meta: { duration: number; width: number; height: number }) => void;
  onPlay?: () => void; onPause?: () => void; onEnded?: () => void; onError?: (message: string) => void;
  muted?: boolean; ariaLabel?: string; preload?: 'auto' | 'metadata' | 'none';
};
export function VideoPlayer({ src, mediaRef, className = '', style, onTimeUpdate, onLoadedMetadata, onPlay, onPause, onEnded, onError, muted = true, ariaLabel = '动作视频', preload = 'auto' }: VideoPlayerProps) {
  return (
    <video ref={mediaRef} src={src} className={className} style={style} playsInline muted={muted} preload={preload} aria-label={ariaLabel}
      onTimeUpdate={(e) => onTimeUpdate?.(e.currentTarget.currentTime)}
      onLoadedMetadata={(e) => onLoadedMetadata?.({ duration: e.currentTarget.duration, width: e.currentTarget.videoWidth, height: e.currentTarget.videoHeight })}
      onPlay={onPlay} onPause={onPause} onEnded={onEnded}
      onError={() => onError?.('浏览器无法解码这个视频。请尝试 H.264/MP4 或 WebM，或重新关联可解码的文件。')} />
  );
}
