import { useId } from 'react';
import styles from './Slider.module.css';

export function Slider({ label, value, min, max, step = 1, onChange, format, showTicks = false, disabled = false, id, valueText }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (value: number) => void;
  format?: (value: number) => string; showTicks?: boolean; disabled?: boolean; id?: string; valueText?: string;
}) {
  const autoId = useId(); const inputId = id ?? autoId;
  const clamped = Math.min(max, Math.max(min, value));
  const fill = max === min ? 0 : ((clamped - min) / (max - min)) * 100;
  const display = format ? format(clamped) : `${Number(clamped.toFixed(3))}${valueText ?? ''}`;
  return (
    <div className={styles.field}>
      <div className={styles.head}><label className={styles.label} htmlFor={inputId}>{label}</label><span className={styles.value}>{display}</span></div>
      <input id={inputId} className={styles.range} type="range" min={min} max={max} step={step} value={clamped} disabled={disabled}
        style={{ '--fill': `${fill}%` } as React.CSSProperties} aria-valuetext={display} onChange={(e) => onChange(Number(e.target.value))} />
      {showTicks && <div className={styles.ticks} aria-hidden="true"><span>{format ? format(min) : min}</span><span>{format ? format(max) : max}</span></div>}
    </div>
  );
}
