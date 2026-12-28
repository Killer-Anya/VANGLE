import styles from './AngleArc.module.css';

export function AngleArc({ cx, cy, radius = 22, startAngle, endAngle, label, color = 'var(--primary)' }: {
  cx: number; cy: number; radius?: number; startAngle: number; endAngle: number; label?: string; color?: string;
}) {
  let delta = endAngle - startAngle; while (delta > Math.PI) delta -= Math.PI * 2; while (delta < -Math.PI) delta += Math.PI * 2;
  const sx = cx + Math.cos(startAngle) * radius, sy = cy + Math.sin(startAngle) * radius;
  const ex = cx + Math.cos(startAngle + delta) * radius, ey = cy + Math.sin(startAngle + delta) * radius;
  const large = Math.abs(delta) > Math.PI ? 1 : 0;
  const sweep = delta >= 0 ? 1 : 0;
  const mid = startAngle + delta / 2;
  return (
    <g style={{ color }} aria-label={label}>
      <path className={styles.arc} stroke={color} d={`M ${sx} ${sy} A ${radius} ${radius} 0 ${large} ${sweep} ${ex} ${ey}`} />
      {label && <text className={styles.label} x={cx + Math.cos(mid) * (radius + 13)} y={cy + Math.sin(mid) * (radius + 13) + 3} textAnchor="middle">{label}</text>}
    </g>
  );
}
