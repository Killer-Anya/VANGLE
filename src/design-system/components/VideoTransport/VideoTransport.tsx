import styles from './VideoTransport.module.css';

function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return `${String(minutes).padStart(2, '0')}:${rest.toFixed(2).padStart(5, '0')}`;
}
export function VideoTransport({ playing, onTogglePlay, currentTime, duration, onStep, nominalFps = 30, playbackRate = 1, onPlaybackRateChange, loop = false, onLoopChange, disabled = false, compact = false }: {
  playing: boolean; onTogglePlay: () => void; currentTime: number; duration: number;
  onStep?: (direction: -1 | 1) => void; nominalFps?: number; playbackRate?: number;
  onPlaybackRateChange?: (rate: number) => void; loop?: boolean; onLoopChange?: (loop: boolean) => void; disabled?: boolean; compact?: boolean;
}) {
  const stepSeconds = 1 / (nominalFps > 0 ? nominalFps : 30);
  return (
    <div className={styles.transport} role="group" aria-label="播放控制">
      {onStep && <button type="button" className={styles.step} aria-label={`后退一帧（标称 ${Math.round(nominalFps)} fps）`} title={`后退一帧（约 ${stepSeconds.toFixed(3)} s）`} onClick={() => onStep(-1)} disabled={disabled}>◀︎</button>}
      <button type="button" className={styles.play} aria-label={playing ? '暂停' : '播放'} onClick={onTogglePlay} disabled={disabled}>{playing ? '❚❚' : '▶'}</button>
      {onStep && <button type="button" className={styles.step} aria-label={`前进一帧（标称 ${Math.round(nominalFps)} fps）`} title={`前进一帧（约 ${stepSeconds.toFixed(3)} s）`} onClick={() => onStep(1)} disabled={disabled}>▶︎</button>}
      <span className={styles.time} aria-live="off">{formatTime(currentTime)} <small>/ {formatTime(duration)}</small></span>
      {!compact && <span className={styles.spacer} />}
      {onPlaybackRateChange && (
        <label className={styles.speed} title="播放速度">
          <span className="sr-only">播放速度</span>
          <select value={playbackRate} onChange={(e) => onPlaybackRateChange(Number(e.target.value))} aria-label="播放速度" style={{ background: 'transparent', border: 0, color: 'inherit', font: 'inherit' }}>
            {[0.25, 0.5, 0.75, 1, 1.25, 1.5].map((rate) => <option key={rate} value={rate} style={{ color: '#111' }}>{rate}×</option>)}
          </select>
        </label>
      )}
      {onLoopChange && <button type="button" className={`${styles.loop} ${loop ? styles.loopOn : ''}`} aria-pressed={loop} aria-label="循环播放" onClick={() => onLoopChange(!loop)}>↻ 循环</button>}
    </div>
  );
}
