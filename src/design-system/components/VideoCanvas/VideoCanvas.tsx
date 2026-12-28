import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent } from 'react';
import styles from './VideoCanvas.module.css';

export type StageTransform = { zoom: number; panX: number; panY: number; rotation: number };
export const DEFAULT_STAGE_TRANSFORM: StageTransform = { zoom: 1, panX: 0, panY: 0, rotation: 0 };
export const STAGE_ZOOM_RANGE = [0.5, 6] as const;

export function clampStageTransform(transform: StageTransform): StageTransform {
  return {
    zoom: Math.min(STAGE_ZOOM_RANGE[1], Math.max(STAGE_ZOOM_RANGE[0], Number.isFinite(transform.zoom) ? transform.zoom : 1)),
    panX: Math.max(-100000, Math.min(100000, Number.isFinite(transform.panX) ? transform.panX : 0)),
    panY: Math.max(-100000, Math.min(100000, Number.isFinite(transform.panY) ? transform.panY : 0)),
    rotation: Math.max(-360, Math.min(360, Number.isFinite(transform.rotation) ? transform.rotation : 0)),
  };
}

export function VideoCanvas({ videoWidth, videoHeight, transform, onTransformChange, interactive = true, children, className = '', hint = '滚轮缩放 · 拖动平移 · 双击切换比例' }: {
  videoWidth: number; videoHeight: number; transform: StageTransform; onTransformChange?: (next: StageTransform) => void;
  interactive?: boolean; children: ReactNode; className?: string; hint?: string | null;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ mode: 'pan' | 'pinch'; startX?: number; startY?: number; panX?: number; panY?: number; distance?: number; zoom?: number } | null>(null);
  useEffect(() => {
    const node = viewportRef.current; if (!node) return;
    const update = () => setSize({ width: node.clientWidth, height: node.clientHeight });
    update();
    const observer = new ResizeObserver(update); observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const pad = 10;
  const baseScale = size.width > 0 && size.height > 0 && videoWidth > 0 && videoHeight > 0
    ? Math.min((size.width - pad * 2) / videoWidth, (size.height - pad * 2) / videoHeight) : 0;
  const planeWidth = Math.max(1, videoWidth * baseScale);
  const planeHeight = Math.max(1, videoHeight * baseScale);
  const update = (patch: Partial<StageTransform>) => onTransformChange?.(clampStageTransform({ ...transform, ...patch }));
  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (!interactive || !onTransformChange) return;
    event.preventDefault();
    const factor = Math.exp(-event.deltaY * 0.0014);
    update({ zoom: transform.zoom * factor });
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interactive || !onTransformChange) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) {
      gesture.current = { mode: 'pan', startX: event.clientX, startY: event.clientY, panX: transform.panX, panY: transform.panY };
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { mode: 'pinch', distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: transform.zoom };
    }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interactive || !onTransformChange || !pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const current = gesture.current; if (!current) return;
    if (current.mode === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      update({ zoom: (current.zoom ?? 1) * (distance / (current.distance ?? 1)) });
    } else if (current.mode === 'pan') {
      update({ panX: (current.panX ?? 0) + event.clientX - (current.startX ?? event.clientX), panY: (current.panY ?? 0) + event.clientY - (current.startY ?? event.clientY) });
    }
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size === 0) gesture.current = null;
    else if (pointers.current.size === 1) {
      const [point] = [...pointers.current.values()];
      gesture.current = { mode: 'pan', startX: point.x, startY: point.y, panX: transform.panX, panY: transform.panY };
    }
  };
  return (
    <div ref={viewportRef} className={`${styles.viewport} ${interactive ? styles.interactive : ''} ${className}`}
      onWheel={onWheel} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onDoubleClick={() => { if (interactive) update({ zoom: transform.zoom > 1.4 ? 1 : 2, panX: 0, panY: 0 }); }}>
      <div className={styles.plane} style={{
        width: planeWidth, height: planeHeight,
        transform: `translate(${transform.panX}px, ${transform.panY}px) rotate(${transform.rotation}deg) scale(${transform.zoom})`,
      }}>
        {children}
      </div>
      {hint && <span className={styles.hint} aria-hidden="true">{hint}</span>}
    </div>
  );
}
