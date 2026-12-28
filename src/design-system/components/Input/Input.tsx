import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import styles from './Input.module.css';

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  label?: string; hint?: string; error?: string; suffix?: ReactNode; optional?: boolean; fullWidth?: boolean;
};
export function Input({ label, hint, error, suffix, optional, fullWidth = true, id, className = '', ...rest }: InputProps) {
  const autoId = useId(); const inputId = id ?? autoId;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;
  return (
    <div className={`${styles.field} ${fullWidth ? styles.full : ''} ${error ? styles.invalid : ''} ${className}`}>
      {label && <label className={styles.label} htmlFor={inputId}>{label}{optional && <span className={styles.optional}>（可选）</span>}</label>}
      <div className={styles.control}>
        <input id={inputId} className={styles.input} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...rest} />
        {suffix && <span className={styles.suffix}>{suffix}</span>}
      </div>
      {error ? <span id={`${inputId}-error`} className={`${styles.hint} ${styles.errorText}`} role="alert">{error}</span>
        : hint ? <span id={`${inputId}-hint`} className={styles.hint}>{hint}</span> : null}
    </div>
  );
}
