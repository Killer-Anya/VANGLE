/// <reference lib="webworker" />
import { computeMetrics } from '../biomechanics/metrics';

type Input = { id: number; frames: unknown; width: number; height: number; threshold: number };
self.onmessage = (event: MessageEvent<Input>) => {
  const { id, frames, width, height, threshold } = event.data;
  try {
    const metrics = computeMetrics(frames as never, width, height, threshold);
    self.postMessage({ id, ok: true, metrics });
  } catch (error) {
    self.postMessage({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
