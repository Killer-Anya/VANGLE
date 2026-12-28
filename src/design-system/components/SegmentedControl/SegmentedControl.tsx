import type { ReactNode } from 'react';
import styles from './SegmentedControl.module.css';

export type SegmentOption<T extends string> = { value: T; label: string; icon?: ReactNode; disabled?: boolean };
export function SegmentedControl<T extends string>({ options, value, onChange, label, fullWidth = false, className = '' }: {
  options: SegmentOption<T>[]; value: T; onChange: (value: T) => void; label: string; fullWidth?: boolean; className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`${styles.group} ${fullWidth ? styles.full : ''} ${className}`}>
      {options.map((option) => (
        <button key={option.value} type="button" className={`${styles.option} ${value === option.value ? styles.selected : ''}`}
          aria-pressed={value === option.value} disabled={option.disabled} onClick={() => onChange(option.value)}>
          {option.icon}{option.label}
        </button>
      ))}
    </div>
  );
}
