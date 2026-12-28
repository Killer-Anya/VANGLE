import type { Landmark } from '../../types/domain';
import type { Detection, SourceRect, PoseTarget } from './targetTracker';
import { createRunner } from './liteRuntime';

type Box = { x: number; y: number; side: number; angle: number };
type Input = HTMLVideoElement | HTMLCanvasElement;
const sigmoid = (n: number) => 1 / (1 + Math.exp(-n));
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** The input RGB crops have one scale in both axes, even for a portrait video.
 * Draw from the source, so a small player in a wide 4K recording keeps detail. */
function sampler(size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
  const buffer = new Float32Array(size * size * 3);
  const offset = size === 224 ? 1 : 0,
    scale = (offset + 1) / 255;
  return (image: Input, box: Box) => {
    ctx.resetTransform();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2);
    ctx.scale(size / box.side, size / box.side);
    ctx.rotate(-box.angle);
    ctx.drawImage(image, -box.x, -box.y);
    const rgba = ctx.getImageData(0, 0, size, size).data;
    for (let i = 0, k = 0; i < rgba.length; i += 4) {
      buffer[k++] = rgba[i] * scale - offset;
      buffer[k++] = rgba[i + 1] * scale - offset;
      buffer[k++] = rgba[i + 2] * scale - offset;
    }
    return buffer;
  };
}

// The detector predicts a hip centre and a virtual point on the body circle.
// See Google's pose_detector_graph.cc. Anchors are cell centres, fixed scale.
const anchors: number[][] = [];
for (const [n, count] of [
  [28, 2],
  [14, 2],
  [7, 6],
])
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      for (let i = 0; i < count; i++) anchors.push([((x + 0.5) * 224) / n, ((y + 0.5) * 224) / n]);
export function decodeBoxes(
  boxes: Float32Array,
  scores: Float32Array,
  view: Box,
  point?: { x: number; y: number },
) {
  if (scores.length !== 2254 || boxes.length !== 2254 * 12) throw new Error('球员定位模型输出不匹配');
  const found: Array<Box & { weight: number }> = [];
  for (let i = 0; i < anchors.length; i++) {
    if (scores[i] < -0.4) continue;
    const [ax, ay] = anchors[i],
      k = 12 * i;
    const x = view.x + ((ax + boxes[k + 4] - 112) * view.side) / 224;
    const y = view.y + ((ay + boxes[k + 5] - 112) * view.side) / 224;
    const dx = boxes[k + 6] - boxes[k + 4],
      dy = boxes[k + 7] - boxes[k + 5];
    const side = (2.5 * Math.hypot(dx, dy) * view.side) / 224;
    if (!(side > view.side * 0.075 && side < view.side * 2.8)) continue;
    const angle = Math.atan2(dx, -dy);
    if (Math.abs(angle) > 1.3) continue;
    const error = point
      ? Math.hypot(x + Math.sin(angle) * side * 0.105 - point.x, y - Math.cos(angle) * side * 0.105 - point.y) /
        side
      : 0;
    if (error > 0.43) continue;
    found.push({ x, y, side, angle, weight: sigmoid(scores[i]) - 1.9 * error });
  }
  const kept: Box[] = [];
  for (const item of found.sort((a, b) => b.weight - a.weight)) {
    if (kept.every((p) => Math.hypot(p.x - item.x, p.y - item.y) > 0.135 * Math.min(item.side, p.side)))
      kept.push(item);
  }
  return kept;
}

function refine(heat: Float32Array, index: number, x: number, y: number) {
  let total = 0,
    sx = 0,
    sy = 0,
    best = 0;
  for (let j = Math.max(0, Math.floor(y / 4) - 3); j <= Math.min(63, Math.floor(y / 4) + 3); j++) {
    for (let i = Math.max(0, Math.floor(x / 4) - 3); i <= Math.min(63, Math.floor(x / 4) + 3); i++) {
      const channels = heat.length / (64 * 64);
      const q = sigmoid(heat[(j * 64 + i) * channels + index]);
      total += q;
      sx += i * q;
      sy += j * q;
      best = Math.max(q, best);
    }
  }
  return best >= 0.5 && total > 0 ? [(4 * sx) / total, (4 * sy) / total] : [x, y];
}

export function decodeBody(outputs: Float32Array[], box: Box, width: number, height: number) {
  const [raw, score, xyz, heat] = outputs;
  if (
    raw.length !== 84 ||
    score.length !== 1 ||
    xyz.length !== 48 ||
    (heat && heat.length !== 65536 && heat.length !== 8192)
  )
    throw new Error('身体模型输出不匹配');
  if (!(score[0] >= 0.5)) return null;
  const cos = Math.cos(box.angle),
    sin = Math.sin(box.angle);
  const project = (x: number, y: number) => ({
    x: box.x + (((x - 128) * cos - (y - 128) * sin) * box.side) / 256,
    y: box.y + (((x - 128) * sin + (y - 128) * cos) * box.side) / 256,
  });
  const landmarks: Landmark[] = [],
    worldLandmarks: Landmark[] = [];
  for (let i = 0; i < 16; i++) {
    const k = i * 5,
      j = i * 3;
    const wristsOnly = heat?.length === 8192;
    const [u, v] =
      heat && (!wristsOnly || i === 4 || i === 5)
        ? refine(heat, wristsOnly ? i - 4 : i, raw[k], raw[k + 1])
        : [raw[k], raw[k + 1]];
    const { x, y } = project(u, v);
    const visibility = sigmoid(raw[k + 3]),
      presence = sigmoid(raw[k + 4]);
    landmarks.push({
      x: x / width,
      y: y / height,
      z: (raw[k + 2] * box.side) / (0.4 * 256 * width),
      visibility,
      presence,
    });
    worldLandmarks.push({
      x: xyz[j] * cos - xyz[j + 1] * sin,
      y: xyz[j] * sin + xyz[j + 1] * cos,
      z: xyz[j + 2],
      visibility,
      presence,
    });
  }
  const mid = project(raw[80], raw[81]),
    up = project(raw[82], raw[83]);
  const side = 2.5 * Math.hypot(up.x - mid.x, up.y - mid.y);
  // Reject runaway scales. These four numbers are used only to position the next crop.
  const next = {
    ...mid,
    side: clamp(side, box.side * 0.8, box.side * 1.23),
    angle: Math.atan2(up.x - mid.x, mid.y - up.y),
  };
  if (![next.x, next.y, next.angle, next.side].every(Number.isFinite)) return null;
  return { landmarks, worldLandmarks, next };
}

export async function createPoseSession(path: string, options: { numPoses: number; target?: PoseTarget }) {
  const coarse = await createRunner('/models/pose/detector.tflite');
  const body = await createRunner(path).catch((e) => {
    coarse.close();
    throw e;
  });
  const detectorInput = sampler(224),
    bodyInput = sampler(256);
  let previous: Box | undefined,
    pending: Box[] = [];
  let limit = options.numPoses;
  return {
    async setOptions(opts: { numPoses: number }) {
      limit = opts.numPoses;
    },
    // Commit only a pose accepted by the identity tracker.
    accept(index: number) {
      previous = pending[index];
    },
    async detectForVideo(image: Input, _timestamp: number, focus?: SourceRect): Promise<Detection> {
      const w = 'videoWidth' in image ? image.videoWidth : image.width;
      const h = 'videoHeight' in image ? image.videoHeight : image.height;
      const result: Detection = { landmarks: [], worldLandmarks: [] };
      pending = [];
      const predict = async (box: Box) => {
        const candidate = decodeBody(await body.run(bodyInput(image, box)), box, w, h);
        if (!candidate) return;
        const p = candidate.landmarks;
        if (p[6].y + p[7].y < p[0].y + p[1].y) return;
        result.landmarks.push(candidate.landmarks);
        result.worldLandmarks!.push(candidate.worldLandmarks);
        pending.push(candidate.next);
      };
      if (previous) {
        await predict(previous);
        if (result.landmarks.length) return result;
      }
      const point = focus
        ? { x: (focus.x + focus.width / 2) * w, y: (focus.y + focus.height / 2) * h }
        : options.target
          ? { x: options.target.x * w, y: options.target.y * h }
          : undefined;
      const full = { x: w / 2, y: h / 2, side: Math.max(w, h), angle: 0 };
      const views: Box[] = point
        ? [
            {
              ...point,
              side: focus ? Math.max(focus.width * w, focus.height * h) : Math.min(w, h) * 0.74,
              angle: 0,
            },
            full,
          ]
        : [full];
      for (const view of views) {
        const [boxes, scores] = await coarse.run(detectorInput(image, view));
        const candidates = decodeBoxes(boxes, scores, view, point);
        for (const box of candidates.slice(0, Math.min(3, limit))) await predict(box);
        if (result.landmarks.length) break;
      }
      // The full-frame detector can miss a distant player. Try a single
      // upright, user-centred crop before giving up. Identity checks still apply.
      if (point && !result.landmarks.length && !focus) {
        const side = Math.min(w, h) * 0.39;
        await predict({ x: point.x, y: point.y + 0.115 * side, side, angle: 0 });
      }
      return result;
    },
    close() {
      body.close();
      coarse.close();
      previous = undefined;
      pending = [];
    },
  };
}
