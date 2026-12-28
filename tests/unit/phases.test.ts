import { describe, expect, it } from 'vitest';
import type { EventType, KeyEvent } from '../../src/types/domain';
import { derivePhases, formatClock, phaseAt } from '../../src/features/timeline/phases';

function event(type: EventType, time: number): KeyEvent { return { id: type, type, time, createdAt: '2026-01-01T00:00:00Z' }; }
describe('phases from manual events', () => {
  const events = [event('approach-start', 0.2), event('penultimate-contact', 0.9), event('last-step-contact', 1.2), event('takeoff', 1.6), event('max-backswing', 1.9), event('contact', 2.2), event('first-landing', 3.0), event('deceleration-end', 3.5)];
  it('derives all six phases and allows overlap', () => {
    const phases = derivePhases(events, 0, 4);
    expect(phases.map((p) => p.label)).toEqual(['助跑', '制动', '起跳', '引臂', '击球', '落地']);
    expect(phases.find((p) => p.id === 'jump')).toMatchObject({ start: 1.2, end: 1.6 });
    expect(phases.find((p) => p.id === 'brake')).toMatchObject({ start: 0.9, end: 1.6 });
    expect(phaseAt(phases, 1.4)?.label).toBe('起跳');
    expect(phaseAt(phases, 2.2)?.label).toBe('击球');
    expect(phaseAt(phases, 3.2)?.label).toBe('落地');
    expect(phaseAt(phases, 4.5)).toBeNull();
  });
  it('omits phases whose end events are missing or outside the clip', () => {
    expect(derivePhases([], 0, 5)).toEqual([]);
    const onlyStart = derivePhases([event('approach-start', 0.2), event('takeoff', 1.0)], 0, 5);
    expect(onlyStart.every((p) => p.start >= 0 && p.end <= 5)).toBe(true);
    expect(onlyStart.some((p) => p.id === 'approach')).toBe(false);
    const outOfRangeLanding = derivePhases([event('first-landing', 10), event('deceleration-end', 11)], 0, 5);
    expect(outOfRangeLanding.some((p) => p.id === 'land')).toBe(false);
  });
  it('formats clocks and clamps negatives', () => { expect(formatClock(65.432)).toBe('01:05.43'); expect(formatClock(-3)).toBe('00:00.00'); });
});
