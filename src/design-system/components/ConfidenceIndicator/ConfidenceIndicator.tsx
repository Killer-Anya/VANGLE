import styles from './ConfidenceIndicator.module.css';

export function ConfidenceIndicator({ value, showNumber = false, compact = false }: { value: number | null | undefined; showNumber?: boolean; compact?: boolean }) {
  const level = value === null || value === undefined || !Number.isFinite(value) ? 'none' : value >= 0.75 ? 'high' : value >= 0.5 ? 'medium' : 'low';
  const label = level === 'none' ? 'N/A' : level === 'high' ? '高置信' : level === 'medium' ? '中等置信' : '低置信';
  return (
    <span className={`${styles.confidence} ${level === 'none' ? '' : styles[level]}`} title={value === null || value === undefined ? '无置信度' : `置信度 ${(value * 100).toFixed(0)}%（可见性最小值）`}>
      <span className={styles.bars} aria-hidden="true"><span className={styles.bar} /><span className={styles.bar} /><span className={styles.bar} /></span>
      {!compact && <span>{label}</span>}
      {showNumber && value !== null && value !== undefined && <span className={styles.value}>{value.toFixed(2)}</span>}
      {compact && <span className="sr-only">{label}</span>}
    </span>
  );
}
