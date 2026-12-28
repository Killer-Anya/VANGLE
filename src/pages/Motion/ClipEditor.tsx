import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from 'react';
import { Icon } from '@/app/Icon';
import type { MotionAction } from '@/types/domain';
import { ACTIONS, clock } from './motion';
import {
  clamp,
  contentBounds,
  defaultRange,
  detailWindow,
  MAX_CLIP,
  MIN_CLIP,
  moveRange,
  parseClock,
  setEdge,
  typeEdge,
  type Edge,
  type Range,
} from './trim';
import s from './ClipEditor.module.css';

type Point = { x: number; y: number; time: number };
export type ClipDraft = Range & { action: MotionAction; number: string; target: Point };
type ClipProps = {
  file: File;
  meta: { duration: number; width: number; height: number };
  onCancel: () => void;
  onSubmit: (draft: ClipDraft) => void;
  busy: boolean;
  error: string | null;
  initial?: ClipDraft;
};
const fineTime = (seconds: number) => {
  const ticks = Math.round(seconds * 100);
  return (
    [Math.floor(ticks / 6000), Math.floor(ticks / 100) % 60].map((n) => String(n).padStart(2, '0')).join(':') +
    '.' +
    String(ticks % 100).padStart(2, '0')
  );
};

function TimeField({
  label,
  time,
  min,
  max,
  earliest,
  latest,
  onSet,
  onPreview,
}: {
  label: string;
  time: number;
  min: number;
  max: number;
  earliest: number;
  latest: number;
  onSet: (time: number, typed?: boolean) => void;
  onPreview: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setInvalid(false);
  }, [time]);
  function commit() {
    if (draft === null) return;
    const value = parseClock(draft);
    setDraft(null);
    if (value === null || value < earliest - 0.005 || value > latest + 0.005) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (Math.abs(value - time) > 0.005) onSet(value, true);
  }
  return (
    <div className={s.timeField}>
      <div className={s.timeLabel}>
        <label htmlFor={id}>{label}</label>
        <button type="button" onClick={onPreview} aria-label={'定位到' + label}>
          定位
        </button>
      </div>
      <div className={s.stepper}>
        <button
          type="button"
          aria-label={label + '提前 0.1 秒'}
          disabled={time <= min}
          onClick={() => onSet(time - 0.1)}
        >
          <Icon name="minus" size={15} />
        </button>
        <input
          id={id}
          aria-label={label}
          aria-invalid={invalid}
          autoComplete="off"
          spellCheck={false}
          value={draft ?? fineTime(time)}
          onFocus={(e) => {
            setInvalid(false);
            e.currentTarget.select();
          }}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              setDraft(null);
              setInvalid(false);
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              setDraft(null);
              onSet(time + (e.key === 'ArrowUp' ? 0.1 : -0.1));
            }
          }}
        />
        <button
          type="button"
          aria-label={label + '推迟 0.1 秒'}
          disabled={time >= max}
          onClick={() => onSet(time + 0.1)}
        >
          <Icon name="plus" size={15} />
        </button>
      </div>
      {invalid && (
        <span role="alert" className={s.error}>
          请输入 {fineTime(earliest)} 至 {fineTime(latest)} 之间的时间。
        </span>
      )}
    </div>
  );
}

/** One small strip of previews for the local window. Never decode the whole file. */
function Filmstrip({ url, start, end }: Range & { url: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current,
      ctx = node?.getContext('2d');
    if (!ctx || !node || !url) return;
    const count = clamp(Math.round(node.clientWidth / 70), 5, 12);
    node.width = count * 96;
    node.height = 72;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    let index = 0;
    function release() {
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
    }
    function sample() {
      if (index === count) {
        release();
        return;
      }
      try {
        video.currentTime = start + ((index + 0.5) / count) * (end - start);
      } catch {
        release();
      }
    }
    video.onloadeddata = sample;
    video.onerror = release;
    video.onseeked = () => {
      const w = video.videoWidth,
        h = video.videoHeight;
      const scale = Math.max(96 / w, 72 / h);
      try {
        ctx.drawImage(
          video,
          (w - 96 / scale) / 2,
          (h - 72 / scale) / 2,
          96 / scale,
          72 / scale,
          index * 96,
          0,
          96,
          72,
        );
      } catch {
        release();
        return;
      }
      index++;
      sample();
    };
    // Rapid scrubbing only updates the main player. Generate previews after settling.
    const timer = window.setTimeout(() => {
      video.src = url;
    }, 240);
    const expiry = window.setTimeout(release, 15000);
    return () => {
      clearTimeout(timer);
      clearTimeout(expiry);
      release();
    };
  }, [url, start, end]);
  return <canvas aria-hidden="true" ref={canvas} className={s.film} />;
}

type Drag = { kind: Edge | 'move' | 'seek'; id: number; initialX: number; original: Range; moved: boolean };
function CutTimeline({
  url,
  range,
  windowRange,
  duration,
  current,
  onCut,
  onSeek,
}: {
  url: string;
  range: Range;
  windowRange: Range;
  duration: number;
  current: number;
  onCut: (range: Range, edge: Edge, done: boolean) => void;
  onSeek: (t: number) => void;
}) {
  const active = useRef<Drag | null>(null);
  const length = windowRange.end - windowRange.start;
  const percent = (value: number) => clamp((value - windowRange.start) / length, 0, 1) * 100 + '%';
  function move(e: PointerEvent<HTMLDivElement>, finish: boolean) {
    const drag = active.current;
    if (!drag || e.pointerId !== drag.id) return;
    const outer = e.currentTarget.getBoundingClientRect();
    const dx = ((e.clientX - drag.initialX) * length) / outer.width;
    if (Math.abs(e.clientX - drag.initialX) >= 3) drag.moved = true;
    if (drag.kind === 'seek' || (drag.kind === 'move' && !drag.moved)) {
      if (drag.kind === 'seek' || finish)
        onSeek(clamp(windowRange.start + ((e.clientX - outer.left) * length) / outer.width, 0, duration));
    } else if (drag.kind === 'move') {
      const span = drag.original.end - drag.original.start;
      const start = clamp(drag.original.start + dx, windowRange.start, windowRange.end - span);
      onCut(moveRange(drag.original, start, duration), 'start', finish);
    } else {
      const next = clamp(drag.original[drag.kind] + dx, windowRange.start, windowRange.end);
      onCut(setEdge(drag.original, drag.kind, next, duration), drag.kind, finish);
    }
    if (finish) active.current = null;
  }
  function keyboard(e: KeyboardEvent, edge: Edge) {
    let next = range[edge];
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next -= e.shiftKey ? 1 : 0.1;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next += e.shiftKey ? 1 : 0.1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = duration;
    else return;
    e.preventDefault();
    onCut(setEdge(range, edge, next, duration), edge, true);
  }
  return (
    <div className={s.timeline}>
      <div
        className={s.track}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          const kind = ((e.target as HTMLElement).dataset.drag ?? 'seek') as Drag['kind'];
          e.currentTarget.setPointerCapture(e.pointerId);
          active.current = { kind, id: e.pointerId, initialX: e.clientX, original: range, moved: false };
          if (kind === 'seek') move(e, false);
        }}
        onPointerMove={(e) => move(e, false)}
        onPointerUp={(e) => move(e, true)}
        onPointerCancel={() => {
          active.current = null;
        }}
      >
        <Filmstrip url={url} {...windowRange} />
        <span className={s.shade} style={{ width: percent(range.start) }} />
        <span className={s.shade} style={{ left: percent(range.end) }} />
        <div
          data-drag="move"
          className={s.selection}
          style={{ left: percent(range.start), right: 'calc(100% - ' + percent(range.end) + ')' }}
        />
        {(['start', 'end'] as Edge[]).map((edge) => (
          <span
            key={edge}
            role="slider"
            tabIndex={0}
            className={s.handle}
            data-drag={edge}
            aria-label={edge === 'start' ? '拖动起点' : '拖动终点'}
            aria-valuemin={setEdge(range, edge, 0, duration)[edge]}
            aria-valuemax={setEdge(range, edge, duration, duration)[edge]}
            aria-valuenow={range[edge]}
            aria-valuetext={fineTime(range[edge])}
            onKeyDown={(e) => keyboard(e, edge)}
            style={{ left: percent(range[edge]) }}
          />
        ))}
        {current >= windowRange.start && current <= windowRange.end && (
          <span className={s.head} style={{ left: percent(current) }} />
        )}
      </div>
      <div className={s.ticks} aria-hidden="true">
        {[0, 0.25, 0.5, 0.75, 1].map((n) => (
          <span key={n}>{clock(windowRange.start + length * n, length < 4)}</span>
        ))}
      </div>
    </div>
  );
}

/** The point picker covers only the *visible image*, excluding its letterbox. */
function TargetPicker({
  pickerRef,
  video,
  meta,
  target,
  number,
  time,
  onChange,
}: {
  pickerRef: Ref<HTMLButtonElement>;
  video: HTMLVideoElement;
  meta: ClipProps['meta'];
  target: Point | null;
  number: string;
  time: number;
  onChange: (point: Point) => void;
}) {
  const loupe = useRef<HTMLCanvasElement>(null);
  const [bounds, setBounds] = useState(() =>
    contentBounds(video.clientWidth, video.clientHeight, meta.width, meta.height),
  );
  const [dragging, setDragging] = useState(false);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() =>
      setBounds(contentBounds(video.clientWidth, video.clientHeight, meta.width, meta.height)),
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [video, meta.width, meta.height]);
  function mark(e: PointerEvent<HTMLButtonElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    onChange({ x, y, time });
    const ctx = loupe.current?.getContext('2d');
    if (!ctx) return;
    const region = (meta.width * 46) / rect.width;
    ctx.fillStyle = '#141414';
    ctx.fillRect(0, 0, 192, 192);
    ctx.drawImage(
      video,
      x * meta.width - region / 2,
      y * meta.height - region / 2,
      region,
      region,
      0,
      0,
      192,
      192,
    );
  }
  return (
    <>
      <button
        type="button"
        ref={pickerRef}
        className={s.picker}
        aria-label="点选球员胸口，方向键微调"
        style={bounds}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          mark(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) mark(e);
        }}
        onLostPointerCapture={() => setDragging(false)}
        onKeyDown={(e) => {
          if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Enter'].includes(e.key)) return;
          e.preventDefault();
          const step = e.shiftKey ? 0.05 : 0.005;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          onChange({ x: clamp((target?.x ?? 0.5) + dx, 0, 1), y: clamp((target?.y ?? 0.5) + dy, 0, 1), time });
        }}
      >
        {target && (
          <>
            <span className={s.marker} style={{ left: target.x * 100 + '%', top: target.y * 100 + '%' }} />
            {number && (
              <span
                className={s.badge}
                style={{
                  left: 'clamp(24px, ' + target.x * 100 + '%, 100% - 24px)',
                  top: target.y * 100 + '%',
                  transform: 'translate(-50%, ' + (target.y * bounds.height < 60 ? '22px' : '-50px') + ')',
                }}
              >
                #{number}
              </span>
            )}
          </>
        )}
      </button>
      <span
        className={s.loupe}
        hidden={!dragging}
        style={target && target.x < 0.5 ? { right: 12 } : { left: 12 }}
      >
        <canvas ref={loupe} width="192" height="192" />
      </span>
    </>
  );
}

/** Keep the selected player's crop visible when scrubbing away from the initial frame. */
function PlayerCrop({ video, point }: { video: HTMLVideoElement | null; point: Point }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx || !video) return;
    const draw = () => {
      if (video.seeking || video.readyState < 2 || Math.abs(video.currentTime - point.time) >= 0.015) return false;
      const size = Math.min(video.videoWidth, video.videoHeight) * 0.36;
      const x = clamp(point.x * video.videoWidth - size / 2, 0, video.videoWidth - size);
      const y = clamp(point.y * video.videoHeight - size / 2, 0, video.videoHeight - size);
      ctx.drawImage(video, x, y, size, size, 0, 0, 112, 112);
      return true;
    };
    if (draw()) return;
    video.addEventListener('seeked', draw);
    video.addEventListener('loadeddata', draw);
    return () => {
      video.removeEventListener('seeked', draw);
      video.removeEventListener('loadeddata', draw);
    };
  }, [video, point]);
  return <canvas ref={ref} width="112" height="112" aria-hidden="true" />;
}

export function ClipEditor({ file, meta, initial, busy, error, onSubmit, onCancel }: ClipProps) {
  const { duration } = meta;
  const [range, setRange] = useState<Range>(() =>
    initial ? { start: initial.start, end: initial.end } : defaultRange(duration),
  );
  const [detail, setDetail] = useState(() => detailWindow(range, duration));
  const [action, setAction] = useState<MotionAction>(initial?.action ?? 'spike');
  const [number, setNumber] = useState(initial?.number ?? '');
  // Only use points from this exact starting frame. Returning to a previous cut
  // restores the pick, without ever applying old coordinates to another frame.
  const [pick, setPick] = useState<Point | null>(initial?.target ?? null);
  const target = pick && Math.abs(pick.time - range.start) < 0.0005 ? pick : null;
  const [url, setUrl] = useState('');
  const [current, setCurrent] = useState(range.start);
  const [playing, setPlaying] = useState<'file' | 'clip' | null>(null);
  const [ready, setReady] = useState(false);
  const [decodedTime, setDecodedTime] = useState<number | null>(null);
  const atStart = !playing && Math.abs(current - range.start) < 0.0005;
  const canPick = atStart && decodedTime !== null && Math.abs(decodedTime - range.start) < 0.015;
  const [mediaError, setMediaError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const picker = useRef<HTMLButtonElement>(null);
  const focusAfterSeek = useRef(false);
  const seekFrame = useRef(0);
  const length = range.end - range.start;
  const long = duration > MAX_CLIP;
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => {
      cancelAnimationFrame(seekFrame.current);
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  // Keep the playhead responsive while coalescing decoder seeks during touch drags.
  function seek(raw: number, immediate = false) {
    const player = video.current;
    if (!player) return;
    player.pause();
    setPlaying(null);
    const t = clamp(raw, 0, duration);
    setCurrent(t);
    cancelAnimationFrame(seekFrame.current);
    const apply = () => {
      if (player.readyState < 1) return;
      if (Math.abs(player.currentTime - t) > 0.0005) {
        setDecodedTime(null);
        player.currentTime = t;
      } else if (!player.seeking && player.readyState >= 2) {
        setDecodedTime(player.currentTime);
      }
    };
    if (immediate) apply();
    else seekFrame.current = requestAnimationFrame(apply);
  }
  function locatePlayer() {
    if (picker.current) {
      picker.current.focus();
      return;
    }
    focusAfterSeek.current = true;
    seek(range.start, true);
  }
  useEffect(() => {
    if (canPick && focusAfterSeek.current) {
      picker.current?.focus();
      focusAfterSeek.current = false;
    }
  }, [canPick]);
  function changeRange(next: Range, edge: Edge, done: boolean) {
    setRange(next);
    if (done) setDetail(detailWindow(next, duration));
    seek(next[edge], done);
  }
  function find(t: number) {
    const time = clamp(t, 0, duration);
    if (long) {
      const next = moveRange(range, time - length / 2, duration);
      setRange(next);
      setDetail(detailWindow(next, duration));
    }
    seek(time);
  }
  async function play(kind: 'clip' | 'file') {
    const player = video.current;
    if (!player || busy || mediaError) return;
    cancelAnimationFrame(seekFrame.current);
    if (playing === kind) {
      player.pause();
      setCurrent(player.currentTime);
      setPlaying(null);
      return;
    }
    if (player.readyState >= 1)
      player.currentTime = kind === 'clip' ? range.start : current >= duration - 0.015 ? 0 : current;
    setDecodedTime(null);
    setPlaying(kind);
    try {
      await player.play();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setPlaying(null);
        setMediaError('播放失败，请尝试换用 MP4 视频。');
      }
    }
  }
  useEffect(() => {
    const player = video.current;
    if (!player || !playing) return;
    let frame = 0,
      last = -Infinity;
    const update = () => {
      const t = player.currentTime;
      if (playing === 'clip' && t >= range.end) {
        player.pause();
        player.currentTime = range.start;
        setCurrent(range.start);
        setPlaying(null);
        return;
      }
      if (Math.abs(t - last) > 0.033) {
        setCurrent(t);
        last = t;
      }
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [playing, range.start, range.end]);
  function submit() {
    if (busy || !number || !target || mediaError) return;
    video.current?.pause();
    onSubmit({ start: range.start, end: range.end, action, number: String(Number(number)), target });
  }
  const outside = current < range.start || current > range.end;
  const limits = (edge: Edge) => ({
    min: setEdge(range, edge, 0, duration)[edge],
    max: setEdge(range, edge, duration, duration)[edge],
    earliest: edge === 'start' ? 0 : Math.min(duration, MIN_CLIP),
    latest: edge === 'end' ? duration : Math.max(0, duration - MIN_CLIP),
  });
  return (
    <section className={s.editor} aria-label="剪辑与选人">
      <div className={s.top}>
        <button
          type="button"
          aria-label="返回导入"
          className={s.back}
          disabled={busy}
          onClick={onCancel}
        >
          <Icon name="left" />
        </button>
        <h1>剪辑与选人</h1>
        <span title={file.name} className={s.filename}>
          {file.name}
        </span>
        <span className={s.resolution}>{meta.width} × {meta.height}</span>
      </div>
      <div className={s.layout}>
        <div className={s.player} inert={busy}>
          <div className={s.stage} data-portrait={meta.height > meta.width}>
            <video
              ref={video}
              src={url || undefined}
              muted
              playsInline
              preload="auto"
              aria-label="视频预览"
              onLoadedMetadata={(e) => {
                if (range.start) e.currentTarget.currentTime = range.start;
              }}
              onLoadedData={(e) => {
                setReady(true);
                if (!e.currentTarget.seeking) setDecodedTime(e.currentTarget.currentTime);
              }}
              onSeeked={(e) => setDecodedTime(e.currentTarget.currentTime)}
              onEnded={(e) => {
                if (!e.currentTarget.ended) return;
                if (playing === 'clip') seek(range.start, true);
                else {
                  setPlaying(null);
                  setCurrent(duration);
                }
              }}
              onPause={(e) => {
                const player = e.currentTarget;
                // Native playback fires pause before ended at the last frame.
                // Let ended keep the preview mode until it can rewind the cut.
                if (player.ended || !player.paused) return;
                if (!player.seeking) setDecodedTime(player.currentTime);
                setPlaying(null);
              }}
              onError={() => setMediaError('读取画面失败，请返回并选择浏览器支持的视频。')}
            />
            {canPick && !busy && !mediaError && video.current && (
              <TargetPicker
                pickerRef={picker}
                video={video.current}
                meta={meta}
                target={target}
                onChange={setPick}
                number={number}
                time={range.start}
              />
            )}
            {!mediaError && !busy && (
              <>
                {playing && (
                  <button
                    className={s.cover}
                    type="button"
                    onClick={() => void play(playing)}
                    aria-label="暂停视频"
                  />
                )}
                {atStart && !canPick && <span className={s.wait}>正在定位片头…</span>}
                {canPick && !target && (
                  <span className={s.hint}>
                    <Icon name="target" size={16} />
                    {pick ? '片头已变化，请重新点选球员' : '点选球员胸腹部，按住放大'}
                  </span>
                )}
                {!playing && !atStart && (
                  <div className={s.locate}>
                    <button type="button" onClick={locatePlayer}>
                      <Icon name="target" size={16} />
                      {target ? '查看已选球员' : '在片头定位球员'}
                    </button>
                    {long && outside && (
                      <button type="button" onClick={() => find(current)}>
                        <Icon name="cut" size={16} />
                        在此截取 {length.toFixed(1)} 秒
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
            {mediaError && (
              <span className={s.wait} role="alert">
                {mediaError}
              </span>
            )}
          </div>
          <div className={s.transport}>
            <button
              type="button"
              className={s.play}
              aria-label={playing ? '暂停' : '播放'}
              onClick={() => void play(playing ?? 'file')}
              disabled={Boolean(mediaError)}
            >
              <Icon name={playing ? 'pause' : 'play'} size={16} />
            </button>
            <button
              type="button"
              aria-label={long ? '后退 5 秒' : '后退 1 秒'}
              onClick={() => find(current - (long ? 5 : 1))}
            >
              <Icon name="rewind" size={17} />
            </button>
            <button
              type="button"
              aria-label={long ? '前进 5 秒' : '前进 1 秒'}
              onClick={() => find(current + (long ? 5 : 1))}
            >
              <Icon name="forward" size={17} />
            </button>
            <span className={s.clock}>
              {clock(current)} <span>/ {clock(duration, false)}</span>
            </span>
            <button
              type="button"
              className={s.preview}
              aria-pressed={playing === 'clip'}
              disabled={!ready}
              onClick={() => void play('clip')}
            >
              <Icon name={playing === 'clip' ? 'pause' : 'focus'} size={17} />
              {playing === 'clip' ? '暂停预览' : '预览片段'}
            </button>
          </div>
          {long && (
            <label className={s.overview}>
              <span>全场</span>
              <input
                type="range"
                min="0"
                max={duration}
                step="0.01"
                value={current}
                aria-label="全场定位"
                aria-valuetext={clock(current)}
                style={{
                  background:
                    'linear-gradient(to right, var(--text) ' +
                    (100 * current) / duration +
                    '%, var(--border) 0) center / 100% 4px no-repeat',
                }}
                onChange={(e) => find(e.currentTarget.valueAsNumber)}
              />
            </label>
          )}
          <CutTimeline
            url={url}
            range={range}
            duration={duration}
            current={current}
            windowRange={detail}
            onCut={changeRange}
            onSeek={seek}
          />
        </div>
        <fieldset disabled={busy} className={s.panel}>
          <div className={s.summary}>
            <div className={s.heading}>
              <h2>动作片段</h2>
              <strong>
                {length.toFixed(2)} <small>秒</small>
              </strong>
            </div>
            <p className={s.note}>
              {long && <span>拖动全场定位，</span>}拖动两端剪辑，最长 {MAX_CLIP} 秒
            </p>
          </div>
          <div className={s.fields}>
            {(['start', 'end'] as Edge[]).map((edge) => (
              <TimeField
                key={edge}
                label={edge === 'start' ? '起点' : '终点'}
                time={range[edge]}
                {...limits(edge)}
                onSet={(t, typed) =>
                  changeRange((typed ? typeEdge : setEdge)(range, edge, t, duration), edge, true)
                }
                onPreview={() => seek(range[edge])}
              />
            ))}
          </div>
          <div>
            <h2 className={s.actionTitle}>动作类型</h2>
            <div className={s.actions} role="group" aria-label="动作类型">
              {(Object.keys(ACTIONS) as MotionAction[]).map((key) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={action === key}
                  onClick={() => setAction(key)}
                >
                  {ACTIONS[key]}
                </button>
              ))}
            </div>
          </div>
          <div className={s.identity}>
            <div className={s.person}>
              <button
                type="button"
                className={s.avatar}
                aria-label={target ? '回到片头重新选人' : '回到片头选人'}
                title={target ? '回到片头重新选人' : '回到片头选人'}
                onClick={locatePlayer}
                disabled={Boolean(mediaError)}
              >
                {target ? (
                  <PlayerCrop video={video.current} point={target} />
                ) : (
                  <Icon name="target" size={20} />
                )}
              </button>
              <div>
                <h2><label htmlFor="jersey">球衣号码</label></h2>
                <span role="status">
                  {target ? (number ? '已选中球员' : '请填写号码') : pick ? '需重新点选' : '待点选球员'}
                </span>
              </div>
            </div>
            <div className={s.jersey}>
              <button
                type="button"
                aria-label="减小号码"
                disabled={!number || Number(number) <= 0}
                onClick={() => setNumber(String(Number(number) - 1))}
              >
                <Icon name="minus" size={17} />
              </button>
              <div>
                <span>#</span>
                <input
                  id="jersey"
                  autoComplete="off"
                  inputMode="numeric"
                  placeholder="00"
                  maxLength={2}
                  value={number}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={() => {
                    if (number) setNumber(String(Number(number)));
                  }}
                  onChange={(e) =>
                    setNumber(
                      e.currentTarget.value
                        .normalize('NFKC')
                        .replace(/[^0-9]/g, '')
                        .slice(0, 2),
                    )
                  }
                />
              </div>
              <button
                type="button"
                aria-label="增大号码"
                disabled={Number(number) >= 99}
                onClick={() => setNumber(String(Number(number) + 1))}
              >
                <Icon name="plus" size={17} />
              </button>
            </div>
          </div>
          <div className={s.submit}>
            <p className={s.privacy}>
              <Icon name="lock" size={14} />
              仅在本机处理，请确保有权使用这段视频。
            </p>
            <button
              type="button"
              className={s.main}
              onClick={submit}
              disabled={busy || !number || !target || Boolean(mediaError)}
            >
              {busy ? '正在准备片段…' : '开始绑骨'}
              {!busy && <Icon name="arrow" size={18} />}
            </button>
          </div>
          {error && (
            <p className={s.error} role="alert">
              {error}
            </p>
          )}
        </fieldset>
      </div>
    </section>
  );
}
