import styles from './MeasurementLabel.module.css';

export function MeasurementLabel({ name, value, unit = '°', qualifier = 'Calculated' }: { name: string; value: number | null; unit?: string; qualifier?: string }) {
  return (
    <span className={styles.label} title={`${qualifier} · 2D 画面投影`}>
      <span className={styles.name}>{name}</span>
      {value === null ? <span className={styles.na}>N/A</span> : <span className={styles.value}>{value.toFixed(1)}{unit}</span>}
    </span>
  );
}
