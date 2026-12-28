import { useEffect, useId, useState } from 'react';
import styles from '../Input/Input.module.css';

export type NumberInputProps = {
  label?: string; value: number | null; onChange: (value: number | null) => void;
  min?: number; max?: number; step?: number; suffix?: string; hint?: string; id?: string;
};
export function NumberInput({ label, value, onChange, min, max, step = 1, suffix, hint, id }: NumberInputProps) {
  const autoId = useId(); const inputId = id ?? autoId;
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => { setText(value === null ? '' : String(value)); }, [value]);
  const commit = () => {
    if (text.trim() === '') { onChange(min ?? null); return; }
    let next = Number(text);
    if (!Number.isFinite(next)) { setText(value === null ? '' : String(value)); return; }
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    next = Math.round(next / step) * step;
    const clean = Number(next.toFixed(6));
    setText(String(clean)); onChange(clean);
  };
  return (
    <div className={styles.field}>
      {label && <label className={styles.label} htmlFor={inputId}>{label}</label>}
      <div className={styles.control}>
        <input id={inputId} className={styles.input} type="number" inputMode="decimal" value={text} min={min} max={max} step={step}
          onChange={(e) => { const raw = e.target.value; setText(raw); if (raw.trim() !== '' && Number.isFinite(Number(raw))) onChange(Number(raw)); }}
          onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
        {suffix && <span className={styles.suffix}>{suffix}</span>}
      </div>
      {hint && <span className={styles.hint}>{hint}</span>}
    </div>
  );
}
