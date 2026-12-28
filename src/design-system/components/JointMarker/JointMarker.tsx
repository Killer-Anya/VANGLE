import styles from './JointMarker.module.css';

export function JointMarker({ x, y, r = 5, label, confidence = 1, selected = false }: { x: number; y: number; r?: number; label?: string; confidence?: number; selected?: boolean }) {
  const color = confidence < 0.5 ? 'var(--error)' : 'var(--primary)';
  return (
    <g className={styles.joint} style={{ color }} aria-label={label ? `${label} 关节点` : '关节点'}>
      <circle className={styles.halo} cx={x} cy={y} r={r + 3} />
      <circle className={styles.core} cx={x} cy={y} r={selected ? r + 1 : r} />
      {selected && <circle className={styles.ring} cx={x} cy={y} r={r + 5} />}
      {label && <text className={styles.text} x={x + r + 7} y={y + 3}>{label}</text>}
    </g>
  );
}
