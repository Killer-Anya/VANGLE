import { useId, type TextareaHTMLAttributes } from 'react';
import styles from '../Input/Input.module.css';

export type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; hint?: string; error?: string; optional?: boolean };
export function TextArea({ label, hint, error, optional, id, className = '', ...rest }: TextAreaProps) {
  const autoId = useId(); const inputId = id ?? autoId;
  return (
    <div className={`${styles.field} ${styles.full} ${error ? styles.invalid : ''} ${className}`}>
      {label && <label className={styles.label} htmlFor={inputId}>{label}{optional && <span className={styles.optional}>（可选）</span>}</label>}
      <textarea id={inputId} className={styles.control} aria-invalid={error ? true : undefined} {...rest} />
      {error ? <span className={`${styles.hint} ${styles.errorText}`} role="alert">{error}</span> : hint ? <span className={styles.hint}>{hint}</span> : null}
    </div>
  );
}
