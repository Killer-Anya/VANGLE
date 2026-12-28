import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/app/Icon';
import { nearestSample } from '@/engine/biomechanics/metrics';
import { bodyById } from '@/features/pose/body17';
import { prepareRig, poseAt } from '@/features/pose/rig';
import type { MetricId, PoseAnalysis } from '@/types/domain';
import { useSettings } from '@/state/SettingsContext';
import { RigView } from './RigView';
import { followPlayer } from './ReplayCamera';
import { Measurements, measureSeries } from './Measurements';
import s from './Replay.module.css';

type Props = {
  analysis: Pick<PoseAnalysis, 'frames' | 'samplingFps' | 'trackingStoppedAt'>;
  src: string;
  start: number;
  end: number;
  width: number;
  height: number;
  initial?: number;
  joint: MetricId;
  demo?: boolean;
  marks?: [string, number][];
  peak?: 'max' | 'min';
  autoplay?: boolean;
};
type View = 'split' | 'overlay' | 'original' | '3d';
function clock(t: number) {
  const cs = Math.round(Math.max(0, t) * 100);
  return (
    String(Math.floor(cs / 6000)).padStart(2, '0') +
    ':' +
    String(Math.floor(cs / 100) % 60).padStart(2, '0') +
    '.' +
    String(cs % 100).padStart(2, '0')
  );
}
const views: Record<View, string> = {
  split: '同步对照',
  original: '原片',
  overlay: '骨骼叠加',
  '3d': '3D 骨架',
};

export function Replay({
  analysis,
  src,
  start,
  end,
  width,
  height,
  initial,
  joint,
  demo = false,
  marks,
  peak,
  autoplay,
}: Props) {
  const { settings } = useSettings();
  const series = useMemo(() => measureSeries(analysis), [analysis]);
  const [selected, setSelected] = useState(joint);
  const metric = series.find((m) => m.id === selected)!;
  const jump = peak === 'max' ? metric.summary.maxTime : peak === 'min' ? metric.summary.minTime : null;
  const [first] = useState(() => jump ?? initial ?? analysis.frames.find((f) => f.detected)?.time ?? start);
  const [time, setTime] = useState(first);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [speed, setSpeed] = useState(demo ? 0.5 : 1);
  const [view, setView] = useState<View>('split');
  const [focus, setFocus] = useState(true);
  const [overlay, setOverlay] = useState(true);
  const [offline, setOffline] = useState(!src);
  const [failed, setFailed] = useState(false);
  const [aligned, setAligned] = useState(false);
  const [ready, setReady] = useState(!src);
  const [zone, setZone] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null),
    video = useRef<HTMLVideoElement>(null);
  const range =
    zone && marks
      ? [Math.max(start, marks[0][1] - 0.28), Math.min(end, marks.at(-1)![1] + 0.22)]
      : [start, end];
  const [lo, hi] = range;
  const t = useRef(first);
  const sync = useCallback(
    (value: number) => {
      const at = Math.max(start, Math.min(end, value));
      t.current = at;
      setTime(at);
    },
    [start, end],
  );
  const stop = analysis.trackingStoppedAt;
  const lost = stop != null && time >= stop - 0.0005;
  const currentAngle = lost ? null : nearestSample(metric.values, time, 0.68 / analysis.samplingFps)?.value;
  const aspect = width / height;
  const camera = useMemo(() => followPlayer(analysis.frames, aspect), [analysis, aspect]);
  const viewport = useMemo(() => camera(time, size.w, size.h, focus), [camera, time, size, focus]);
  const rig = useMemo(() => prepareRig(analysis, false, aspect), [analysis, aspect]);
  const pose = lost ? null : poseAt(rig, time);
  const wrist = selected.startsWith('left') ? 15 : 16;
  const wristName = wrist === 15 ? '左腕' : '右腕';
  const visible = Boolean(pose?.[wrist]);
  const trace = useMemo(() => {
    const blocks: { x: number; span: number }[] = [];
    let last = -Infinity;
    for (const f of analysis.frames) {
      const p = f.detected && f.landmarks && bodyById(f.landmarks)[wrist];
      if (!p || Math.min(p.visibility, p.presence) < 0.5 || (stop != null && f.time >= stop)) {
        last = -Infinity;
        continue;
      }
      const x = (f.time - start) / (end - start);
      const prev = blocks.at(-1);
      if (prev && f.time - last < 1.65 / analysis.samplingFps) prev.span = x - prev.x;
      else blocks.push({ x, span: 0 });
      last = f.time;
    }
    return blocks;
  }, [analysis, wrist, start, end, stop]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const resize = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    return () => ro.disconnect();
  }, [offline, view]);

  useLayoutEffect(() => {
    // Lazy routes can prepare a detached video before React has installed
    // handlers. Start loading only after commit to avoid losing loadedmetadata.
    const el = video.current;
    if (!el) return;
    el.src = src;
    return () => {
      el.pause();
      el.removeAttribute('src');
      el.load();
    };
  }, [src]);
  const play = useCallback(() => {
    if (offline) {
      setPlaying(true);
      return;
    }
    const v = video.current;
    if (!v) return;
    setFailed(false);
    v.playbackRate = speed;
    void v.play().catch((e) => {
      if (e.name !== 'AbortError') {
        setPlaying(false);
        setFailed(true);
      }
    });
  }, [offline, speed]);
  const seek = useCallback(
    (at: number, resume = false) => {
      const value = Math.min(end, Math.max(start, at));
      if (value < lo || value > hi) setZone(false);
      const v = video.current;
      if (!resume) {
        v?.pause();
        setPlaying(false);
      }
      if (v && !offline) {
        v.currentTime = value;
      }
      sync(value);
      if (resume) play();
    },
    [lo, hi, start, end, offline, sync, play],
  );
  const toggle = useCallback(() => {
    if (playing) {
      video.current?.pause();
      setPlaying(false);
      return;
    }
    if (t.current >= hi - 0.01 || t.current < lo) seek(lo, true);
    else play();
  }, [playing, hi, lo, seek, play]);
  useEffect(() => {
    if (!playing) return;
    const v = video.current;
    let id = 0,
      last = performance.now(),
      pending: number | undefined,
      shown: number | undefined;
    // The presented video frame anchors both renderers. currentTime allows
    // sub-frame motion at slow speeds, capped at one source-frame duration.
    // Never advance past a stalled decoder. Wall-clock time is only used
    // for bone-only playback if no local example file is available.
    const presented: VideoFrameRequestCallback = (_, meta) => {
      if (!v) return;
      if (!v.seeking) shown = meta.mediaTime;
      pending = v.requestVideoFrameCallback(presented);
    };
    if (v?.requestVideoFrameCallback && !offline) pending = v.requestVideoFrameCallback(presented);
    const tick = (now: number) => {
      if (!v && !offline) return;
      if (!v?.seeking) {
        const media = offline ? t.current + Math.min(0.1, (now - last) / 1000) * speed : v!.currentTime;
        if (media >= hi) {
          shown = undefined;
          if (loop) seek(lo, true);
          else {
            seek(hi);
            return;
          }
        } else if (offline || !v?.paused) {
          sync(
            shown != null && Math.abs(shown - media) < 0.14
              ? Math.max(shown, Math.min(shown + 1 / 30, media))
              : media,
          );
        }
      } else shown = undefined;
      last = now;
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(id);
      if (pending != null) v?.cancelVideoFrameCallback(pending);
    };
  }, [playing, lo, hi, speed, loop, offline, sync, seek]);

  const step = demo ? 1 / 30 : 1 / analysis.samplingFps;
  const move = useCallback(
    (by: number) => {
      const next = demo ? (Math.round(t.current * 30) + by) / 30 + 0.0001 : t.current + by * step;
      seek(next);
    },
    [seek, step, demo],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        document.querySelector('dialog[open]') ||
        (e.target as HTMLElement)?.closest('button,input,textarea,a,select,summary,canvas,[contenteditable]')
      )
        return;
      if (e.code === 'Space') {
        e.preventDefault();
        toggle();
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        move(e.key === 'ArrowLeft' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle, move]);

  const showVideo = view !== '3d' && !offline;
  const show3d = view === '3d' || view === 'split' || offline;
  const restricted = settings.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const split = showVideo && show3d;
  const status = lost
    ? '遮挡后已停止跟踪'
    : !pose
      ? '未定位到球员'
      : visible
        ? wristName + '已跟踪'
        : wristName + '不清晰';
  return (
    <>
      <section className={s.deck} aria-label="同步回放">
        <div className={s.stage} data-split={split} data-full={!focus}>
          {!offline && (
            <div className={s.source} ref={box} hidden={!showVideo}>
              <video
                ref={video}
                muted
                playsInline
                preload="auto"
                aria-label="动作回放"
                style={viewport}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  v.playbackRate = speed;
                  v.currentTime = first;
                }}
                onLoadedData={(e) => {
                  setReady(true);
                  if (!e.currentTarget.seeking) setAligned(true);
                }}
                onCanPlay={() => {
                  if (!ready) setReady(true);
                }}
                onPlay={() => setPlaying(true)}
                onPause={(e) => {
                  const v = e.currentTarget;
                  if (!v.ended && v.paused) {
                    setPlaying(false);
                    if (!v.seeking) sync(v.currentTime);
                  }
                }}
                onSeeked={(e) => {
                  const v = e.currentTarget;
                  if (!v.seeking) {
                    setAligned(true);
                    if (v.paused) sync(v.currentTime);
                  }
                }}
                onEnded={() => (loop ? seek(lo, true) : seek(hi))}
                onError={() => {
                  setPlaying(false);
                  setOffline(true);
                  setReady(true);
                }}
                onClick={toggle}
                autoPlay={!!autoplay && !restricted && !stop}
              />
              {aligned && (view === 'overlay' || (view === 'split' && overlay)) && (
                <RigView
                  analysis={analysis}
                  width={width}
                  height={height}
                  mode="overlay"
                  time={time}
                  stopped={lost}
                  viewport={viewport}
                />
              )}
              <div className={s.cameraTools}>
                <button onClick={() => setFocus(!focus)} aria-label={focus ? '查看全场' : '聚焦球员'}>
                  <Icon name={focus ? 'expand' : 'target'} size={15} />
                  {focus ? '全场' : '聚焦'}
                </button>
                {view === 'split' && (
                  <button onClick={() => setOverlay(!overlay)} aria-pressed={overlay}>
                    骨架
                  </button>
                )}
              </div>
              <span className={s.videoTag} data-hidden={!visible}>
                <i />
                {status}
              </span>
            </div>
          )}
          {show3d && (
            <div className={s.world}>
              <RigView
                analysis={analysis}
                width={width}
                height={height}
                mode="3d"
                time={time}
                stopped={lost}
                selected={selected}
                value={currentAngle}
              />
              <span className={s.worldLabel}>
                <Icon name="cube" size={16} />
                3D 估算
              </span>
            </div>
          )}
        </div>
        <div className={s.transport}>
          <div className={s.line}>
            <div className={s.rail} aria-hidden="true">
              {trace.map((b) => (
                <i key={b.x} style={{ left: b.x * 100 + '%', width: b.span * 100 + '%' }} />
              ))}
              {stop != null && <b style={{ left: (100 * (stop - start)) / (end - start) + '%' }} />}
              <em style={{ left: (100 * (time - start)) / (end - start) + '%' }} />
            </div>
            <input
              type="range"
              aria-label="回放进度"
              min={start}
              max={end}
              value={time}
              step={0.001}
              onChange={(e) => seek(e.target.valueAsNumber)}
            />
          </div>
          <div className={s.bar}>
            <div className={s.buttons}>
              <button aria-label="上一个时刻" onClick={() => move(-1)}>
                <Icon name="rewind" size={17} />
              </button>
              <button
                className={s.play}
                aria-label={playing ? '暂停' : '播放'}
                onClick={toggle}
                disabled={!ready}
              >
                <Icon name={playing ? 'pause' : 'play'} size={16} />
              </button>
              <button aria-label="下一个时刻" onClick={() => move(1)}>
                <Icon name="forward" size={17} />
              </button>
            </div>
            <span className={s.clock}>
              {clock(time - start)}
              <small> / {clock(end - start)}</small>
            </span>
            <span className={s.key}>
              <i />
              {wristName}有数据
            </span>
            <select
              value={speed}
              aria-label="播放速度"
              onChange={(e) => {
                const rate = Number(e.target.value);
                setSpeed(rate);
                if (video.current) video.current.playbackRate = rate;
              }}
            >
              {[0.25, 0.5, 0.75, 1, 1.5].map((v) => (
                <option key={v} value={v}>
                  {v}×
                </option>
              ))}
            </select>
            <button aria-label="循环播放" title="循环播放" aria-pressed={loop} onClick={() => setLoop(!loop)}>
              <Icon name="loop" size={19} />
            </button>
          </div>
        </div>
      </section>
      {offline && (
        <p className={s.notice} role="status">
          {demo
            ? '公开示例仅展示骨架轨迹。导入自己的视频后，可同步对照原片和 3D 动作。'
            : '片段无法解码，当前仅回放保存的 3D 轨迹。'}
        </p>
      )}
      {failed && (
        <p role="alert" className={s.notice}>
          播放受阻，请重新点播放或检查视频格式。
        </p>
      )}
      {marks && (
        <div className={s.marks}>
          {marks.map(([label, at], i) => (
            <button
              key={label}
              onClick={() => seek(at)}
              aria-pressed={time >= at - 0.001 && time < (marks[i + 1]?.[1] ?? at + 0.45) - 0.001}
            >
              <small aria-hidden="true">{String(i + 1).padStart(2, '0')}</small>
              {label}
            </button>
          ))}
          <button
            className={s.zone}
            aria-pressed={zone}
            onClick={() => {
              if (zone) {
                setZone(false);
                return;
              }
              setZone(true);
              setLoop(true);
              seek(Math.max(start, marks[0][1] - 0.28), !restricted);
            }}
          >
            <Icon name="loop" size={17} />
            {zone ? '返回整段' : '循环关键动作'}
          </button>
        </div>
      )}
      {stop != null && (
        <p className={s.notice} role="status">
          {clock(stop - start)} 起无法确认球员身份，已停止绑骨。后续角度留空，整段不计入训练趋势。
          <button onClick={() => seek(Math.max(start, stop - 0.55), !restricted)}>回看遮挡</button>
        </p>
      )}
      <div className={s.strip}>
        {!offline && (
          <nav aria-label="回放模式">
            {(Object.keys(views) as View[]).map((k) => (
              <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>
                {views[k]}
              </button>
            ))}
          </nav>
        )}
        <span>
          {demo ? '27 号实战 · 不计入个人训练' : '本机回放'}　橙线表示{wristName}有数据，空缺时不计角度
        </span>
      </div>
      <Measurements
        analysis={analysis}
        series={series}
        selected={selected}
        setSelected={setSelected}
        time={time}
        seek={seek}
        range={{ start, end }}
      />
    </>
  );
}
