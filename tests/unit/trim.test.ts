import { describe, expect, it } from 'vitest';
import { contentBounds, defaultRange, detailWindow, moveRange, parseClock, setEdge, typeEdge } from '../../src/pages/Motion/trim';

describe('cutting one action from a match', () => {
  it('defaults to the whole short clip and eight seconds of a match', () => {
    expect(defaultRange(6)).toEqual({ start: 0, end: 6 });
    expect(defaultRange(1800)).toEqual({ start: 0, end: 8 });
  });
  it('lets the playhead explore the match without losing the selected duration', () => {
    const cut = defaultRange(1800);
    expect(moveRange(cut, -4, 1800)).toEqual(cut);
    expect(moveRange(cut, 1796, 1800)).toEqual({ start: 1792, end: 1800 });
    expect(detailWindow({ start: 996, end: 1004 }, 1800)).toEqual({ start: 990, end: 1010 });
    expect(detailWindow({ start: 1792, end: 1800 }, 1800)).toEqual({ start: 1780, end: 1800 });
  });
  it('does not allow reversed, out-of-file or excessively long selections', () => {
    const range = { start: 200, end: 207 };
    expect(setEdge(range, 'end', 194, 1800).end).toBe(200.5);
    expect(setEdge(range, 'end', 1800, 1800).end).toBe(230);
    expect(setEdge(range, 'start', 240, 1800).start).toBe(206.5);
    expect(setEdge(range, 'start', 0, 1800).start).toBe(177);
    expect(setEdge(defaultRange(.22), 'end', 30, .22)).toEqual(defaultRange(.22));
  });
  it('can jump directly to a rally using exact start or end clocks', () => {
    const cut = defaultRange(1800);
    expect(typeEdge(cut, 'start', 1234.5, 1800)).toEqual({ start: 1234.5, end: 1242.5 });
    expect(typeEdge(cut, 'end', 1234.5, 1800)).toEqual({ start: 1226.5, end: 1234.5 });
    expect(typeEdge(cut, 'start', 1798, 1800)).toEqual({ start: 1798, end: 1800 });
    expect(typeEdge(cut, 'start', 3, 1800)).toEqual({ start: 3, end: 8 });
  });
  it('accepts either minute clocks or seconds with decimal precision', () => {
    expect(parseClock('29:31.05')).toBe(1771.05);
    expect(parseClock('０：５９.９')).toBe(59.9);
    expect(parseClock('１２５.７')).toBe(125.7);
    for (const text of ['1:61', '10:00:00', '-3', '', '0.20abc']) expect(parseClock(text)).toBeNull();
  });
  it('keeps normalized player coordinates independent of letterboxing', () => {
    expect(contentBounds(800, 600, 1920, 1080)).toEqual({ width: 800, height: 450, left: 0, top: 75 });
    expect(contentBounds(800, 640, 1080, 1920)).toEqual({ width: 360, height: 640, left: 220, top: 0 });
  });
});
