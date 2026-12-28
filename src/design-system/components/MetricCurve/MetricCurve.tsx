import type { MetricSample } from '@/types/domain';
import styles from './MetricCurve.module.css';

export function MetricCurve({ samples, color = 'var(--primary)', domain = [0, 180], height = '100%', showAxis = false, markerTime, ariaLabel = '指标曲线', timeRange }: {
  samples: MetricSample[]; color?: string; domain?: [number, number]; height?: number | string; showAxis?: boolean; markerTime?: number; ariaLabel?: string; timeRange?: [number, number];
}) {
  const valid = samples.filter((s): s is MetricSample & { value: number } => s.value !== null && Number.isFinite(s.value));
  if (!valid.length) return <div className={styles.wrap} style={{ height }}><div className={styles.empty} aria-label={`${ariaLabel}：无有效测量`}>N/A</div></div>;
  const first = timeRange?.[0] ?? samples[0]?.time ?? 0, last = timeRange?.[1] ?? samples[samples.length - 1]?.time ?? first + 1;
  const span = Math.max(0.001, last - first);
  const min = Math.min(domain[0], ...valid.map((s) => s.value)); const max = Math.max(domain[1], ...valid.map((s) => s.value));
  const range = Math.max(1, max - min);
  const x = (time: number) => ((time - first) / span) * 1000;
  const y = (value: number) => 94 - ((Math.min(max, Math.max(min, value)) - min) / range) * 88;
  const segments: string[] = []; let current = '';
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    if (sample.value === null) { if (current) { segments.push(current); current = ''; } continue; }
    const px = x(sample.time).toFixed(2), py = y(sample.value).toFixed(2);
    current += `${current ? ' L' : 'M'}${px},${py}`;
  }
  if (current) segments.push(current);
  let marker: { x: string; y: string } | null = null;
  if (markerTime !== undefined) {
    let best: MetricSample | null = null;
    for (const sample of samples) if (sample.value !== null && (!best || Math.abs(sample.time - markerTime) < Math.abs(best.time - markerTime))) best = sample;
    if (best && Math.abs(best.time - markerTime) <= 0.4) marker = { x: x(best.time).toFixed(2), y: y(best.value!).toFixed(2) };
  }
  return (
    <div className={styles.wrap} style={{ height }}>
      <svg className={styles.svg} viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label={ariaLabel}>
        {showAxis && <line className={styles.axis} x1="0" y1="94" x2="1000" y2="94" />}
        {segments.map((segment, i) => <path key={i} d={segment} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
        {marker && <circle className={styles.marker} cx={marker.x} cy={marker.y} r="4" />}
      </svg>
    </div>
  );
}
