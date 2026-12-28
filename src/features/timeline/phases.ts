import type { EventType, KeyEvent, MetricId, MetricSample } from '@/types/domain';
import { METRIC_DEFS } from '@/engine/biomechanics/metrics';

export const EVENT_LABELS: Record<EventType, string> = {
  'approach-start': '助跑开始', 'penultimate-contact': '倒数第二步触地', 'last-step-contact': '最后一步触地',
  takeoff: '离地', 'max-backswing': '最大引臂', contact: '击球', 'first-landing': '首次落地', 'deceleration-end': '缓冲结束',
};
export const EVENT_ORDER: EventType[] = ['approach-start', 'penultimate-contact', 'last-step-contact', 'takeoff', 'max-backswing', 'contact', 'first-landing', 'deceleration-end'];

export type DerivedPhase = { id: string; label: string; start: number; end: number };

/** Phases are derived only from manually marked events; no auto-detected claims. */
export function derivePhases(events: KeyEvent[], clipStart: number, clipEnd: number): DerivedPhase[] {
  const byType = new Map(events.map((event) => [event.type, event.time]));
  const at = (type: EventType) => byType.get(type);
  const candidates: Array<[string, string, number | undefined, number | undefined]> = [
    ['approach', '助跑', at('approach-start'), at('last-step-contact')],
    ['brake', '制动', at('penultimate-contact'), at('takeoff')],
    ['jump', '起跳', at('last-step-contact'), at('takeoff')],
    ['swing', '引臂', at('takeoff'), at('contact')],
    ['hit', '击球', at('contact'), at('contact') === undefined ? undefined : at('contact')! + 0.12],
    ['land', '落地', at('first-landing'), at('deceleration-end') ?? (at('first-landing') === undefined ? undefined : at('first-landing')! + 0.5)],
  ];
  const phases: DerivedPhase[] = [];
  for (const [id, label, start, end] of candidates) {
    if (start === undefined || end === undefined) continue;
    const clippedStart = Math.max(clipStart, start);
    const clippedEnd = Math.min(clipEnd, end);
    if (clippedEnd - clippedStart > 0.001) phases.push({ id, label, start: clippedStart, end: clippedEnd });
  }
  return phases;
}

export function phaseAt(phases: DerivedPhase[], time: number): DerivedPhase | null {
  // Later phases win at overlaps: landing/hit more specific than run-up.
  for (let i = phases.length - 1; i >= 0; i--) if (time >= phases[i].start && time <= phases[i].end) return phases[i];
  return null;
}

export function formatClock(seconds: number, decimals = 2): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return `${String(minutes).padStart(2, '0')}:${rest.toFixed(decimals).padStart(decimals + 3, '0')}`;
}

export const TIMELINE_METRICS: MetricId[] = ['leftElbow', 'rightElbow', 'leftKnee', 'rightKnee'];
export const TIMELINE_METRIC_COLORS: Record<MetricId, string> = {
  leftElbow: 'var(--primary)', rightElbow: 'var(--accent)', leftKnee: 'var(--reference)', rightKnee: 'var(--secondary)',
  leftShoulder: 'var(--primary)', rightShoulder: 'var(--accent)', leftHip: 'var(--reference)', rightHip: 'var(--secondary)',
};
export function metricShort(id: MetricId): string {
  return METRIC_DEFS.find((def) => def.id === id)?.short ?? id;
}
