import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { metricDef } from '@/engine/biomechanics/metrics';
import type { MetricId, PoseAnalysis } from '@/types/domain';
import { prepareRig, poseAt } from '@/features/pose/rig';
import { drawOverlay, drawSelection, drawWorld } from '@/features/pose/drawRig';
import s from './RigView.module.css';

type RigViewProps = {
  analysis: Pick<PoseAnalysis, 'frames' | 'samplingFps'>;
  time: number;
  mode: '3d' | 'overlay';
  width: number;
  height: number;
  viewport?: import('./ReplayCamera').Viewport;
  stopped?: boolean;
  selected?: MetricId;
  value?: number | null;
};

const initial = { yaw: 0.08, pitch: 0.16 };
const clampPitch = (n: number) => Math.max(0.06, Math.min(0.95, n));

export function RigView({
  analysis,
  time,
  mode,
  width,
  height,
  selected,
  value,
  viewport,
  stopped,
}: RigViewProps) {
  const label = useRef<HTMLSpanElement>(null);
  const metric = selected && metricDef(selected);
  const measured = typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 180;
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; yaw: number; pitch: number } | null>(null);
  const [camera, setCamera] = useState(initial);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const world = mode === '3d';
  const aspect = width / height;
  const rig = useMemo(() => prepareRig(analysis, world, aspect), [analysis, world, aspect]);
  const pose = useMemo(() => (stopped ? null : poseAt(rig, time)), [rig, time, stopped]);

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = canvas.current,
      { w, h } = size;
    if (!el || !w || !h) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(w * ratio),
      ch = Math.round(h * ratio);
    if (el.width !== cw || el.height !== ch) {
      el.width = cw;
      el.height = ch;
    }
    const ctx = el.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(cw / w, 0, 0, ch / h, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const trail = [];
    if (!world && pose && viewport) {
      for (let i = 1; i <= 12; i++) {
        const sample = poseAt(rig, time - i / 50);
        if (!sample) break;
        trail.push(sample);
      }
    }
    const points = world
      ? drawWorld(ctx, pose, rig, w, h, camera)
      : pose && drawOverlay(ctx, pose, w, h, aspect, viewport, trail);
    const tag = label.current;
    const position = points && metric && drawSelection(ctx, points, metric.points[1], w, h, world, tag);
    if (tag) {
      tag.style.visibility = position ? 'visible' : 'hidden';
      if (position) tag.style.transform = `translate(${position.x}px, ${position.y}px)`;
    }
  }, [size, camera, rig, pose, aspect, world, metric, value, viewport, time]);

  const missing = stopped
    ? '无法确认球员'
    : world && !rig.samples.length
      ? '暂无三维数据'
      : '此帧未跟踪到球员';
  return (
    <div className={world ? `${s.frame} ${s.world}` : s.frame} onClick={(event) => event.stopPropagation()}>
      <canvas
        className={s.canvas}
        data-media-time={time.toFixed(4)}
        data-wrist={pose?.[16] ? 'tracked' : 'missing'}
        ref={canvas}
        tabIndex={world ? 0 : undefined}
        aria-label={world ? '三维骨架。拖动或按方向键旋转，按 Home 恢复视角' : '视频姿态叠加'}
        onPointerDown={(event) => {
          if (!world || !event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, ...camera };
        }}
        onPointerMove={(event) => {
          const d = drag.current;
          if (!world || d?.id !== event.pointerId) return;
          setCamera({
            yaw: d.yaw + ((event.clientX - d.x) * Math.PI) / Math.max(170, size.w * 0.62),
            pitch: clampPitch(d.pitch + (event.clientY - d.y) / Math.max(170, size.h * 0.65)),
          });
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onDoubleClick={() => setCamera(initial)}
        onKeyDown={(event) => {
          if (!world || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home'].includes(event.key))
            return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Home') setCamera(initial);
          else
            setCamera({
              yaw: camera.yaw + (event.key === 'ArrowRight' ? 0.15 : event.key === 'ArrowLeft' ? -0.15 : 0),
              pitch: clampPitch(
                camera.pitch + (event.key === 'ArrowUp' ? 0.08 : event.key === 'ArrowDown' ? -0.08 : 0),
              ),
            });
        }}
      />
      {metric && measured && (
        <span className={s.label} ref={label}>
          {metric.label} <b>{Math.round(value)}°</b>
        </span>
      )}
      {world && (
        <button
          type="button"
          className={s.reset}
          aria-label="恢复视角"
          title="恢复视角"
          onClick={() => setCamera(initial)}
        >
          <svg
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 4v6h6M3.4 9.6a9 9 0 1 1 .8 6.9" />
          </svg>
        </button>
      )}
      {(world || (!pose && !viewport)) && (
        <span className={world ? s.hint : `${s.hint} ${s.missing}`}>{pose ? '拖动旋转' : missing}</span>
      )}
    </div>
  );
}
