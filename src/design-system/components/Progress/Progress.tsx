import styles from './Progress.module.css';

export function Progress({ value, label, indeterminate = false, showValue = true }: { value?: number; label?: string; indeterminate?: boolean; showValue?: boolean }) {
  const clamped = Math.min(100, Math.max(0, value ?? 0));
  return (
    <div className={`${styles.wrap} ${indeterminate ? styles.indeterminate : ''}`}>
      {(label || showValue) && <div className={styles.head}>{label && <span>{label}</span>}{showValue && !indeterminate && <span className={styles.value}>{Math.round(clamped)}%</span>}</div>}
      <div className={styles.track} role="progressbar" aria-label={label ?? '进度'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={indeterminate ? undefined : Math.round(clamped)}>
        <div className={styles.bar} style={indeterminate ? undefined : { width: `${clamped}%` }} />
      </div>
    </div>
  );
}
