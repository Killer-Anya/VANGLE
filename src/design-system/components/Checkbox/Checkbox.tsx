import { useId } from 'react';
import styles from './Checkbox.module.css';

export function Checkbox({ checked, onChange, label, description, disabled = false }: { checked: boolean; onChange: (checked: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <label htmlFor={id} className={`${styles.wrap} ${disabled ? styles.disabled : ''}`}>
      <input id={id} type="checkbox" className={styles.input} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className={styles.box} aria-hidden="true">{checked ? '✓' : ''}</span>
      <span className={styles.text}><span className={styles.label}>{label}</span>{description && <span className={styles.desc}>{description}</span>}</span>
    </label>
  );
}
