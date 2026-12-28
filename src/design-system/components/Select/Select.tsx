import { useId } from 'react';
import styles from './Select.module.css';

export function Select<T extends string>({ label, value, options, onChange, hint, id, disabled }: {
  label?: string; value: T; options: Array<{ value: T; label: string; disabled?: boolean }>; onChange: (value: T) => void; hint?: string; id?: string; disabled?: boolean;
}) {
  const autoId = useId(); const selectId = id ?? autoId;
  return (
    <div className={styles.field}>
      {label && <label className={styles.label} htmlFor={selectId}>{label}</label>}
      <div className={styles.wrap}>
        <select disabled={disabled} id={selectId} className={styles.select} value={value} onChange={(e) => onChange(e.target.value as T)}>
          {options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
        </select>
        <span className={styles.arrow} aria-hidden="true">▾</span>
      </div>
      {hint && <span className={styles.hint}>{hint}</span>}
    </div>
  );
}
