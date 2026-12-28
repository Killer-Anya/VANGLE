import { useEffect, useRef } from 'react';
import type { Landmark, MetricId, PoseAnalysis, PoseFrame } from '@/types/domain';
import { METRIC_DEFS, confidenceOf } from '@/engine/biomechanics/metrics';
import { angleAtVertex } from '@/engine/biomechanics/angles';
import { findFrameAt, normalizeReferenceLandmarks } from '@/engine/comparison/normalize';
import { bodyById } from '@/features/pose/body17';
import { BONES, JOINTS } from '@/features/pose/rig';
import styles from './PoseOverlay.module.css';

export type PoseLayers = { skeleton: boolean; joints: boolean; angles: boolean; trajectory: boolean; annotations: boolean; reference: boolean };
export const DEFAULT_POSE_LAYERS: PoseLayers = { skeleton: true, joints: true, angles: true, trajectory: false, annotations: true, reference: true };
export type PoseReferenceOverlay = { analysis: PoseAnalysis; time: number; mirror: boolean; opacity: number; normalized: boolean };
export type PoseOverlayProps = {
  analysis?: PoseAnalysis | null; time: number; width: number; height: number; layers: PoseLayers;
  reference?: PoseReferenceOverlay | null; annotationText?: string | null; angleMetricIds?: MetricId[];
};

const CURRENT = '#F2C369';
const CURRENT_SOFT = 'rgba(242,195,105,.34)';
const REFERENCE = '#90B4C6';
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", sans-serif';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}

function drawSkeleton(ctx: CanvasRenderingContext2D, landmarks: Landmark[], width: number, height: number, color: string, alpha: number, mirror: boolean) {
  const point = (i: number) => {
    const lm = landmarks[i]; if (!lm) return null;
    const visibility = Math.min(lm.visibility ?? 0, lm.presence ?? 1);
    if (!(visibility >= 0.5) || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return null;
    return { x: (mirror ? 1 - lm.x : lm.x) * width, y: lm.y * height, visibility };
  };
  const lw = Math.max(2, width * 0.0026);
  ctx.save(); ctx.globalAlpha = alpha; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [a, b] of BONES) {
    const pa = point(a), pb = point(b); if (!pa || !pb) continue;
    ctx.strokeStyle = color; ctx.lineWidth = lw * (Math.min(pa.visibility, pb.visibility) < 0.55 ? 0.6 : 1);
    if (Math.min(pa.visibility, pb.visibility) < 0.55) ctx.setLineDash([lw * 2.2, lw * 2.4]); else ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
  }
  ctx.restore();
}

function drawJoints(ctx: CanvasRenderingContext2D, landmarks: Landmark[], width: number, height: number, color: string, alpha: number, mirror: boolean) {
  const r = Math.max(3.4, width * 0.0042);
  ctx.save(); ctx.globalAlpha = alpha;
  for (const i of JOINTS) {
    const lm = landmarks[i]; if (!lm) continue;
    const visibility = Math.min(lm.visibility ?? 0, lm.presence ?? 1);
    if (!(visibility >= 0.5) || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) continue;
    const x = (mirror ? 1 - lm.x : lm.x) * width, y = lm.y * height;
    ctx.beginPath(); ctx.arc(x, y, r + 2, 0, Math.PI * 2); ctx.fillStyle = 'rgba(12,14,11,.72)'; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, visibility < 0.55 ? r * 0.7 : r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  }
  ctx.restore();
}

function drawAngles(ctx: CanvasRenderingContext2D, frame: PoseFrame, width: number, height: number, metricIds: MetricId[]) {
  const fontSize = Math.max(14, Math.round(Math.min(width, height) * 0.023));
  const radius = Math.max(22, Math.min(width, height) * 0.04);
  ctx.save();
  ctx.font = `650 ${fontSize}px ${FONT}`; ctx.textBaseline = 'middle';
  for (const def of METRIC_DEFS) {
    if (!metricIds.includes(def.id) || !frame.landmarks) continue;
    const confidence = confidenceOf(frame.landmarks, def.points);
    if (confidence < 0.5) continue;
    const points = def.points.map((index) => ({ x: frame.landmarks![index].x * width, y: frame.landmarks![index].y * height }));
    const [a, b, c] = points;
    const result = angleAtVertex(a, b, c); if (!result.ok) continue;
    const start = Math.atan2(a.y - b.y, a.x - b.x); const end = Math.atan2(c.y - b.y, c.x - b.x);
    let delta = end - start; while (delta > Math.PI) delta -= Math.PI * 2; while (delta < -Math.PI) delta += Math.PI * 2;
    ctx.save();
    ctx.beginPath(); ctx.arc(b.x, b.y, radius, start, start + delta, delta < 0);
    ctx.strokeStyle = 'rgba(12,14,11,.72)'; ctx.lineWidth = Math.max(4, width * 0.0052); ctx.stroke();
    ctx.strokeStyle = CURRENT; ctx.lineWidth = Math.max(2, width * 0.0026); ctx.stroke();
    ctx.restore();
    const label = `${def.short} ${Math.round(result.degrees)}°`;
    const textWidth = ctx.measureText(label).width;
    const padX = fontSize * 0.5, boxH = fontSize + 10, boxW = textWidth + padX * 2;
    const bisector = start + delta / 2;
    let lx = b.x + Math.cos(bisector) * (radius + fontSize * 1.25) - boxW / 2;
    let ly = b.y + Math.sin(bisector) * (radius + fontSize * 1.05) - boxH / 2;
    lx = Math.max(4, Math.min(width - boxW - 4, lx)); ly = Math.max(4, Math.min(height - boxH - 4, ly));
    roundRect(ctx, lx, ly, boxW, boxH, 7); ctx.fillStyle = 'rgba(14,16,12,.84)'; ctx.fill();
    ctx.strokeStyle = 'rgba(242,195,105,.42)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#FCE7BC'; ctx.fillText(label, lx + padX, ly + boxH / 2 + 1);
  }
  ctx.restore();
}

function drawTrajectory(ctx: CanvasRenderingContext2D, analysis: PoseAnalysis, width: number, height: number) {
  const joints = [15, 16, 27, 28];
  const lw = Math.max(1.6, width * 0.002);
  ctx.save(); ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.strokeStyle = CURRENT_SOFT;
  const maxGap = 1.9 / Math.max(1, analysis.samplingFps);
  const previous = new Map<number, { x: number; y: number; time: number }>();
  ctx.beginPath();
  for (const frame of analysis.frames) {
    if (!frame.detected || !frame.landmarks) { previous.clear(); continue; }
    const landmarks = bodyById(frame.landmarks);
    for (const joint of joints) {
      const lm = landmarks[joint];
      if (!lm || !(Math.min(lm.visibility, lm.presence ?? 1) >= 0.5) || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) {
        previous.delete(joint);
        continue;
      }
      const point = { x: lm.x * width, y: lm.y * height, time: frame.time };
      const last = previous.get(joint);
      if (last && point.time - last.time <= maxGap) { ctx.moveTo(last.x, last.y); ctx.lineTo(point.x, point.y); }
      previous.set(joint, point);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function drawAnnotation(ctx: CanvasRenderingContext2D, text: string, width: number, height: number) {
  const fontSize = Math.max(14, Math.round(Math.min(width, height) * 0.023));
  ctx.save(); ctx.font = `600 ${fontSize}px ${FONT}`; ctx.textBaseline = 'middle';
  const padding = fontSize * 0.6, boxH = fontSize + 14;
  const lines = text.split('\n').slice(0, 2); const boxW = Math.max(...lines.map((line) => ctx.measureText(line).width)) + padding * 2;
  const x = 16, y = 16;
  roundRect(ctx, x, y, boxW, boxH * lines.length + 6, 9); ctx.fillStyle = 'rgba(14,16,12,.78)'; ctx.fill();
  ctx.fillStyle = '#E5E5D9'; lines.forEach((line, i) => ctx.fillText(line, x + padding, y + 3 + boxH * i + boxH / 2));
  ctx.restore();
}

export function PoseOverlay({ analysis, time, width, height, layers, reference, annotationText, angleMetricIds }: PoseOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas || width <= 0 || height <= 0) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    const frame = analysis?.frames?.length ? findFrameAt(analysis.frames, time, analysis.samplingFps) : null;
    const currentFrame = frame?.detected && frame.landmarks ? { ...frame, landmarks: bodyById(frame.landmarks) } : null;
    const metricIds = angleMetricIds ?? METRIC_DEFS.map((def) => def.id);
    let refFrame: PoseFrame | null = null; let refLandmarks: Landmark[] | null = null;
    if (reference && layers.reference) {
      refFrame = findFrameAt(reference.analysis.frames, reference.time, reference.analysis.samplingFps);
      if (refFrame?.detected && refFrame.landmarks) {
        const expanded = bodyById(refFrame.landmarks);
        if (reference.normalized) {
          if (currentFrame) refLandmarks = normalizeReferenceLandmarks(expanded, currentFrame.landmarks, width, height, reference.mirror);
        } else {
          refLandmarks = reference.mirror ? expanded.map(lm => lm && ({ ...lm, x: 1 - lm.x })) : expanded;
        }
      }
    }
    if (layers.trajectory && analysis) drawTrajectory(ctx, analysis, width, height);
    if (refLandmarks && refFrame) {
      const displayFrame: PoseFrame = { ...refFrame, landmarks: refLandmarks };
      if (layers.skeleton) drawSkeleton(ctx, refLandmarks, width, height, REFERENCE, reference?.opacity ?? 0.72, false);
      if (layers.joints) drawJoints(ctx, refLandmarks, width, height, REFERENCE, reference?.opacity ?? 0.72, false);
      if (layers.angles && reference?.normalized) {
        // Angles are invariant under the uniform normalisation and mirror; draw only when explicitly normalized.
        ctx.save(); ctx.globalAlpha = reference.opacity; drawAngles(ctx, displayFrame, width, height, metricIds); ctx.restore();
      }
    }
    if (currentFrame?.landmarks) {
      if (layers.skeleton) drawSkeleton(ctx, currentFrame.landmarks, width, height, CURRENT, 1, false);
      if (layers.joints) drawJoints(ctx, currentFrame.landmarks, width, height, CURRENT, 1, false);
      if (layers.angles) drawAngles(ctx, currentFrame, width, height, metricIds);
    }
    if (layers.annotations && annotationText) drawAnnotation(ctx, annotationText, width, height);
  }, [analysis, time, width, height, layers, reference, annotationText, angleMetricIds]);
  return <canvas ref={canvasRef} className={styles.overlay} width={width} height={height} aria-hidden="true" data-testid="pose-overlay" />;
}
