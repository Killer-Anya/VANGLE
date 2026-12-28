import type { MetricId, MetricSample, PoseFrame } from '../../types/domain';
import { computeMetrics } from './metrics';

let worker: Worker | null = null;
let sequence = 0;

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!worker) {
    worker = new Worker(new URL('../workers/kinematics.worker.ts', import.meta.url), { type: 'module' });
  }
  return worker;
}

/** Compute angles in a worker; fall back to the pure function if workers are unavailable. */
export async function computeMetricsAsync(
  frames: PoseFrame[], width: number, height: number, threshold = 0.5,
): Promise<Record<MetricId, MetricSample[]>> {
  const w = getWorker();
  if (!w) return computeMetrics(frames, width, height, threshold);
  const id = ++sequence;
  return new Promise((resolve) => {
    const onMessage = (event: MessageEvent<{ id: number; ok: boolean; metrics?: Record<MetricId, MetricSample[]> }>) => {
      if (event.data.id !== id) return;
      w.removeEventListener('message', onMessage);
      if (event.data.ok && event.data.metrics) resolve(event.data.metrics);
      else resolve(computeMetrics(frames, width, height, threshold));
    };
    w.addEventListener('message', onMessage);
    w.postMessage({ id, frames, width, height, threshold });
  });
}
