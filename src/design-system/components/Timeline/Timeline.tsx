import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type KeyboardEvent } from 'react';
import type { Annotation, KeyEvent, MetricId, MetricSample } from '@/types/domain';
import styles from './Timeline.module.css';
import { KeyframeMarker } from '../KeyframeMarker';
import { PhaseMarker, type PhaseTone } from '../PhaseMarker';
import { MetricCurve } from '../MetricCurve';
import { Playhead } from '../Playhead';
import { EVENT_LABELS, TIMELINE_METRICS, TIMELINE_METRIC_COLORS, derivePhases, metricShort } from '@/features/timeline/phases';

export type TimelineReference = { clipStart: number; clipEnd: number; events: KeyEvent[]; currentTime?: number; offsetSec: number };
const RULER_H = 22, VIDEO_H = 16, PHASE_H = 58, EVENT_H = 26, ANNOTATION_H = 18, METRIC_H = 46, REF_H = 22;

function toPercent(time: number, start: number, end: number): number {
  return ((time - start) / Math.max(0.0001, end - start)) * 100;
}
function clamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)); }
function niceStep(raw: number): number {
  const candidates = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];
  return candidates.find((c) => c >= raw) ?? 2400;
}
function tickLabel(time: number, step: number): string {
  const safe = Math.max(0, time);
  if (step >= 1) { const m = Math.floor(safe / 60); const s = Math.floor(safe % 60); return `${m}:${String(s).padStart(2, '0')}`; }
  return `${safe.toFixed(step >= 0.1 ? 1 : 2)}s`;
}

export function Timeline({ currentTime, clipStart, clipEnd, events, annotations = [], metricSamples, selectedMetrics = TIMELINE_METRICS, reference = null, onSeek, fps = 30, compact = false }: {
  currentTime: number; clipStart: number; clipEnd: number; events: KeyEvent[]; annotations?: Annotation[];
  metricSamples?: Record<MetricId, MetricSample[]> | null; selectedMetrics?: MetricId[]; reference?: TimelineReference | null;
  onSeek: (time: number) => void; fps?: number; compact?: boolean;
}) {
  const clipSpan = Math.max(0.01, clipEnd - clipStart);
  const [view, setView] = useState({ start: clipStart, end: clipEnd });
  const viewRef = useRef(view); viewRef.current = view;
  const lanesRef = useRef<HTMLDivElement>(null); const draggingRef = useRef(false);
  useEffect(() => { setView({ start: clipStart, end: clipEnd }); }, [clipStart, clipEnd]);
  useEffect(() => {
    if (currentTime < view.start - 1e-6 || currentTime > view.end + 1e-6) {
      const span = Math.min(clipSpan, Math.max(0.1, view.end - view.start));
      const maxStart = Math.max(clipStart, clipEnd - span);
      const start = clamp(currentTime - span / 2, clipStart, maxStart);
      setView({ start, end: start + span });
    }
  }, [currentTime, clipStart, clipEnd, clipSpan, view.start, view.end]);
  const span = view.end - view.start;
  const phases = useMemo(() => derivePhases(events, clipStart, clipEnd), [events, clipStart, clipEnd]);
  const visibleEvents = events.filter((event) => event.time >= view.start - 1e-6 && event.time <= view.end + 1e-6).sort((a, b) => a.time - b.time);
  const visibleAnnotations = annotations.filter((item) => item.time >= view.start - 1e-6 && item.time <= view.end + 1e-6);
  const ticks = useMemo(() => {
    const step = niceStep(span / 6); const result: number[] = [];
    for (let t = Math.ceil((view.start - 1e-9) / step) * step; t <= view.end + 1e-6; t += step) result.push(t);
    return { step, times: result.slice(0, 60) };
  }, [view.start, view.end, span]);
  const pct = (time: number) => clamp(toPercent(time, view.start, view.end), 0, 100);
  const seekFromEvent = (clientX: number) => {
    const node = lanesRef.current; if (!node) return;
    const rect = node.getBoundingClientRect(); if (rect.width <= 0) return;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    onSeek(clamp(view.start + ratio * span, clipStart, clipEnd));
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== undefined && event.button !== 0) return;
    draggingRef.current = true; event.currentTarget.setPointerCapture(event.pointerId); seekFromEvent(event.clientX);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => { if (draggingRef.current) seekFromEvent(event.clientX); };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => { draggingRef.current = false; try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ } };
  const zoom = (factor: number) => {
    const minSpan = Math.max(0.12, Math.min(clipSpan, 0.5 / Math.max(1, fps)));
    const nextSpan = clamp(span * factor, minSpan, clipSpan);
    const center = clamp(currentTime, clipStart + nextSpan / 2, clipEnd - nextSpan / 2);
    setView({ start: clamp(center - nextSpan / 2, clipStart, clipEnd - nextSpan), end: clamp(center + nextSpan / 2, clipStart + nextSpan, clipEnd) });
  };
  const onRulerKey = (event: KeyboardEvent<HTMLDivElement>) => {
    let next = currentTime;
    const frame = 1 / Math.max(1, fps);
    if (event.key === 'ArrowRight') next += event.shiftKey ? 1 : frame;
    else if (event.key === 'ArrowLeft') next -= event.shiftKey ? 1 : frame;
    else if (event.key === 'Home') next = clipStart;
    else if (event.key === 'End') next = clipEnd;
    else return;
    event.preventDefault(); event.stopPropagation(); onSeek(clamp(next, clipStart, clipEnd));
  };
  const selected = selectedMetrics.slice(0, 4);
  const drawableSelected = metricSamples
    ? selected.filter((id) => (metricSamples[id] ?? []).some((sample) => sample.value !== null && Number.isFinite(sample.value)))
    : [];
  const labels: Array<[string, number]> = [['视频', VIDEO_H], ['阶段', PHASE_H], ['事件', EVENT_H], ['标注', ANNOTATION_H], ['指标', METRIC_H], ...(reference ? [['参考', REF_H] as [string, number]] : [])];
  return (
    <section className={styles.timeline} aria-label="统一时间轴">
      <div className={styles.toolbar}>
        <span className={styles.title}>时间轴</span>
        <span className={styles.window}>窗口 {span.toFixed(2)} s</span>
        <div className={styles.legend}>
          {metricSamples && selected.map((id) => <span key={id} className={styles.legendItem}><span className={styles.legendLine} style={{ background: TIMELINE_METRIC_COLORS[id] }} />{metricShort(id)}</span>)}
        </div>
        <div className={styles.zoom} role="group" aria-label="时间轴缩放">
          <button type="button" className={styles.zoomButton} onClick={() => zoom(1.7)} aria-label="放大时间轴" title="放大时间轴">＋</button>
          <button type="button" className={styles.zoomButton} onClick={() => zoom(1 / 1.7)} aria-label="缩小时间轴" title="缩小时间轴">−</button>
          <button type="button" className={`${styles.zoomButton} ${styles.fit}`} onClick={() => setView({ start: clipStart, end: clipEnd })} aria-label="适应完整片段">适应</button>
        </div>
      </div>
      <div className={styles.frame}>
        <div className={styles.labels} aria-hidden="true">
          <span className={styles.label} style={{ height: RULER_H }} />
          {labels.map(([label, height]) => <span key={label} className={styles.label} style={{ height }}>{label}</span>)}
        </div>
        <div ref={lanesRef} className={styles.lanes} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <div className={styles.ruler} role="slider" tabIndex={0} aria-label="时间轴定位" aria-valuemin={clipStart} aria-valuemax={clipEnd} aria-valuenow={Number(currentTime.toFixed(3))}
            aria-valuetext={`${currentTime.toFixed(2)} 秒`} onKeyDown={onRulerKey}>
            {ticks.times.map((t) => <span key={t.toFixed(4)} className={styles.tick} style={{ left: `${toPercent(t, view.start, view.end)}%` }}>{tickLabel(t, ticks.step)}</span>)}
          </div>
          <div className={styles.lane} style={{ height: VIDEO_H }}>
            <div className={styles.clipBar} title={`当前动作片段 ${clipStart.toFixed(2)}–${clipEnd.toFixed(2)} s`}>当前动作 · {clipStart.toFixed(2)}–{clipEnd.toFixed(2)} s</div>
          </div>
          <div className={`${styles.lane} ${styles.phaseLane}`} style={{ height: PHASE_H }} aria-label="阶段（可由标记重叠）">
            {phases.length === 0 && <span className={styles.phaseEmpty}>手动标记事件后生成阶段</span>}
            {(['approach', 'brake', 'jump', 'swing', 'hit', 'land'] as PhaseTone[]).map((tone) => {
              const phase = phases.find((item) => item.id === tone); if (!phase) return <div key={tone} className={styles.phaseRow} />;
              const left = pct(phase.start), right = pct(phase.end);
              if (right <= left) return <div key={tone} className={styles.phaseRow} />;
              return <div key={tone} className={styles.phaseRow}><PhaseMarker left={left} width={right - left} label={phase.label} tone={tone} title={`${phase.label} · ${phase.start.toFixed(2)}–${phase.end.toFixed(2)} s`} showLabel={!compact} /></div>;
            })}
          </div>
          <div className={`${styles.lane} ${styles.eventsLane}`} style={{ height: EVENT_H }}>
            {visibleEvents.length === 0 && <span className={styles.emptyHint}>尚未标记关键事件</span>}
            {visibleEvents.map((event) => <KeyframeMarker key={event.id} position={pct(event.time)} label={EVENT_LABELS[event.type]} compact
              title={`${EVENT_LABELS[event.type]} · ${event.time.toFixed(2)} s`} onClick={() => onSeek(event.time)} />)}
          </div>
          <div className={styles.lane} style={{ height: ANNOTATION_H }}>
            {visibleAnnotations.map((item) => <button key={item.id} type="button" className={styles.annotationDot} style={{ left: `${pct(item.time)}%` }} title={`标注 · ${item.time.toFixed(2)} s：${item.text}`} aria-label={`标注 ${item.time.toFixed(2)} 秒：${item.text}`}
              onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onSeek(item.time); }} />)}
          </div>
          <div className={`${styles.lane}`} style={{ height: METRIC_H }}>
            <div className={styles.curves}>
              <div className={styles.curveGuide} />
              {!metricSamples && <span className={styles.curveEmpty}>完成姿态分析后显示指标曲线</span>}
              {metricSamples && drawableSelected.map((id) => <div key={id} className={styles.curveLayer}><MetricCurve samples={metricSamples[id] ?? []} color={TIMELINE_METRIC_COLORS[id]} timeRange={[view.start, view.end]} markerTime={currentTime} ariaLabel={`${metricShort(id)}曲线`} /></div>)}
              {metricSamples && drawableSelected.length === 0 && <span className={styles.curveEmpty}>N/A · 当前指标没有有效样本</span>}
            </div>
          </div>
          {reference && <div className={styles.lane} style={{ height: REF_H }}>
            {(() => {
              const start = reference.clipStart + reference.offsetSec, end = reference.clipEnd + reference.offsetSec;
              if (end < view.start || start > view.end) return <span className={styles.noRef}>参考时间窗不在当前视图</span>;
              const left = pct(start), right = pct(end);
              return <><div className={styles.refBar} style={{ left: `${left}%`, width: `${Math.max(0, right - left)}%` }} title={`参考片段（已按 ${reference.offsetSec.toFixed(2)} s 偏移映射）`}>参考片段</div>
                {reference.events.filter((event) => event.time + reference.offsetSec >= view.start && event.time + reference.offsetSec <= view.end).map((event) => {
                  const at = pct(event.time + reference.offsetSec);
                  return <button key={event.id} type="button" className={styles.refMarker} style={{ left: `${at}%` }} title={`参考 ${EVENT_LABELS[event.type]} · ${event.time.toFixed(2)} s`} aria-label={`参考 ${EVENT_LABELS[event.type]}`}
                    onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onSeek(clamp(event.time + reference.offsetSec, clipStart, clipEnd)); }} />;
                })}
                {reference.currentTime !== undefined && reference.currentTime + reference.offsetSec >= view.start && reference.currentTime + reference.offsetSec <= view.end
                  && <span className={styles.refCursor} style={{ left: `${toPercent(reference.currentTime + reference.offsetSec, view.start, view.end)}%` }} />}</>;
            })()}
          </div>}
          <Playhead position={toPercent(clamp(currentTime, view.start, view.end), view.start, view.end)} />
        </div>
      </div>
    </section>
  );
}
