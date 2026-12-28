import { useId } from 'react';
import styles from './Switch.module.css';

export function Switch({ checked, onChange, label, description, disabled = false }: { checked: boolean; onChange: (checked: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className={styles.row}>
      <div className={styles.text}><label htmlFor={id} className={styles.label}>{label}</label>{description && <span className={styles.desc}>{description}</span>}</div>
      <button id={id} type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
        className={`${styles.switch} ${checked ? styles.on : ''}`} onClick={() => onChange(!checked)}><span className={styles.thumb} /></button>
    </div>
  );
}
