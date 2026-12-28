import type { Landmark } from '../../types/domain';

type Sample = { size: number; x: number; y: number; rgb: Uint8ClampedArray; time: number };
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const middle = (values: number[]) => {
  const v = values.sort((a, b) => a - b);
  return (v[1] + v[2]) / 2;
};
// Small translation-tolerant normalized difference. Uses just the centre
// of a shirt patch, with no face matching, OCR, saved pixels or extra network.
export function patchDistance(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  let best = Infinity;
  for (let y = 0; y <= 6; y++)
    for (let x = 0; x <= 6; x++) {
      let err = 0,
        normA = 0,
        normB = 0;
      for (let j = 0; j < 12; j++)
        for (let i = 0; i < 12; i++) {
          const p = ((j + 3) * 18 + i + 3) * 4,
            q = ((j + y) * 18 + i + x) * 4;
          for (let c = 0; c < 3; c++) {
            const l = a[p + c],
              r = b[q + c];
            err += (l - r) ** 2;
            normA += l * l;
            normB += r * r;
          }
        }
      best = Math.min(best, err / Math.max(1, Math.sqrt(normA * normB)));
    }
  return best;
}
export function possibleChange(window: Sample[]) {
  if (window.length !== 10 || window[9].time - window[0].time > 1.3) return false;
  const left = window.slice(0, 4),
    right = window.slice(-4);
  const scale = (side: Sample[]) => middle(side.map((p) => p.size));
  // A jump or deep squat changes the apparent jersey area very quickly.
  // Compare similar standing heights only, not take-off against landing.
  const vertical = window.map((p) => p.y);
  // A running approach changes scale progressively, unlike a sudden
  // substitution between two nearly stationary players.
  const running = (s: Sample[]) => Math.abs(s[3].x - s[0].x) > 0.56 * scale(s);
  if (running(left) || running(right)) return false;
  if (Math.max(...vertical) - Math.min(...vertical) > 0.7 * scale(left)) return false;
  // An occluding foreground player appears larger. A retreating player
  // with a shrinking torso is common during an approach.
  if (Math.log(scale(right) / scale(left)) < 0.08) return false;
  const diff = (a: Sample, b: Sample) => patchDistance(a.rgb, b.rgb);
  const jump = Math.max(...[4, 5, 6].map((i) => diff(window[i - 1], window[i])));
  if (jump < 0.055) return false;
  const within = (side: Sample[]) => mean(side.slice(1).map((p) => diff(side[0], p)));
  const noise = Math.max(within(left), within(right));
  const between = mean(right.map((p) => diff(left[1], p)));
  return noise < 0.04 && between > Math.max(0.05, 2.45 * noise);
}
export class TorsoContinuity {
  private window: Sample[] = [];
  private ctx: CanvasRenderingContext2D | null = null;
  observe(video: HTMLVideoElement, p: Landmark[], time: number) {
    if (![11, 12, 23, 24].every((i) => p[i] && Math.min(p[i].visibility, p[i].presence) >= 0.5)) return;
    if (!this.ctx) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 18;
      this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    }
    const ctx = this.ctx;
    if (!ctx?.getImageData) return;
    const w = video.videoWidth,
      h = video.videoHeight;
    const ax = ((p[11].x + p[12].x) * w) / 2,
      ay = ((p[11].y + p[12].y) * h) / 2;
    const bx = ((p[23].x + p[24].x) * w) / 2,
      by = ((p[23].y + p[24].y) * h) / 2;
    const size = Math.hypot(ax - bx, ay - by),
      side = size * 1.1;
    if (size < 32) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, 18, 18);
    ctx.drawImage(
      video,
      0.66 * ax + 0.34 * bx - side / 2,
      0.66 * ay + 0.34 * by - side / 2,
      side,
      side,
      0,
      0,
      18,
      18,
    );
    this.window.push({
      size,
      x: 0.66 * ax + 0.34 * bx,
      y: 0.66 * ay + 0.34 * by,
      time,
      rgb: ctx.getImageData(0, 0, 18, 18).data,
    });
    if (this.window.length > 10) this.window.shift();
    return possibleChange(this.window) ? this.window[4].time : undefined;
  }
}
