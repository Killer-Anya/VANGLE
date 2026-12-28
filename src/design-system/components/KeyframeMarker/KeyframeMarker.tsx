import styles from './KeyframeMarker.module.css';

export function KeyframeMarker({ position, label, onClick, compact = false, color, title }: {
  position: number; label: string; onClick: () => void; compact?: boolean; color?: string; title?: string;
}) {
  return (
    <button type="button" className={`${styles.marker} ${compact ? styles.compact : ''}`} style={{ left: `${position}%` }} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onClick(); }} title={title ?? label} aria-label={title ?? label}>
      <span className={styles.dot} style={color ? { background: color } : undefined} aria-hidden="true" /><span className={styles.label}>{label}</span>
    </button>
  );
}
