export type Range = { start: number; end: number };
export type Edge = keyof Range;
export const MAX_CLIP = 30;
export const MIN_CLIP = 0.5;
export const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));
const snap = (n: number) => Math.round(n * 100) / 100;

export function defaultRange(duration: number): Range {
  return { start: 0, end: duration > MAX_CLIP ? 8 : duration };
}

/** Moving the window on the full-game scrubber preserves the cut's length. */
export function moveRange(range: Range, proposedStart: number, duration: number): Range {
  const length = range.end - range.start;
  const start = clamp(snap(proposedStart), 0, Math.max(0, duration - length));
  return { start, end: Math.min(duration, start + length) };
}

/** Precise trimming never moves the opposite handle. */
export function setEdge(range: Range, edge: Edge, value: number, duration: number): Range {
  if (duration <= MIN_CLIP) return defaultRange(duration);
  return edge === 'start'
    ? { start: clamp(snap(value), Math.max(0, range.end - MAX_CLIP), range.end - MIN_CLIP), end: range.end }
    : {
        start: range.start,
        end: clamp(snap(value), range.start + MIN_CLIP, Math.min(duration, range.start + MAX_CLIP)),
      };
}

/** A typed absolute clock can jump to a different rally without dragging through half a match. */
export function typeEdge(range: Range, edge: Edge, value: number, duration: number): Range {
  if (duration <= MIN_CLIP) return defaultRange(duration);
  const precise = setEdge(range, edge, value, duration);
  if (Math.abs(precise[edge] - value) < 0.006) return precise;
  const length = range.end - range.start;
  if (edge === 'start') {
    const start = clamp(snap(value), 0, duration - MIN_CLIP);
    return { start, end: Math.min(duration, start + length) };
  }
  const end = clamp(snap(value), MIN_CLIP, duration);
  return { start: Math.max(0, end - length), end };
}

/** Leave editing room on either side of a short selection, even on long matches. */
export function detailWindow(range: Range, duration: number): Range {
  const length = Math.min(duration, Math.max(20, (range.end - range.start) * 2));
  if (duration <= MAX_CLIP) return { start: 0, end: duration };
  const start = clamp((range.start + range.end - length) / 2, 0, duration - length);
  return { start, end: start + length };
}

export function parseClock(value: string): number | null {
  const text = value.trim().normalize('NFKC');
  if (/^\d{1,6}(?:[.]\d{1,2})?$/.test(text)) return Number(text);
  const parsed = /^(\d{1,4}):([0-5]?\d(?:[.]\d{1,2})?)$/.exec(text);
  return parsed ? Number(parsed[1]) * 60 + Number(parsed[2]) : null;
}

/** Bounds of the actual image within the black object-fit: contain stage. */
export function contentBounds(width: number, height: number, sourceWidth: number, sourceHeight: number) {
  const scale = Math.min(width / sourceWidth, height / sourceHeight);
  const w = sourceWidth * scale,
    h = sourceHeight * scale;
  return { width: w, height: h, left: (width - w) / 2, top: (height - h) / 2 };
}
