import type { KeyboardEvent } from 'react';
import styles from './Tabs.module.css';

export type TabOption<T extends string> = { id: T; label: string; count?: number };
export function Tabs<T extends string>({ options, value, onChange, label, variant = 'line', idPrefix = 'tabs' }: {
  options: TabOption<T>[]; value: T; onChange: (id: T) => void; label: string; variant?: 'line' | 'pill'; idPrefix?: string;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % options.length;
    if (event.key === 'ArrowLeft') next = (index - 1 + options.length) % options.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = options.length - 1;
    onChange(options[next].id);
    document.getElementById(`${idPrefix}-tab-${options[next].id}`)?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className={`${styles.list} ${variant === 'pill' ? styles.pill : ''}`}>
      {options.map((option, index) => (
        <button key={option.id} id={`${idPrefix}-tab-${option.id}`} type="button" role="tab"
          aria-selected={value === option.id} tabIndex={value === option.id ? 0 : -1}
          className={`${styles.tab} ${value === option.id ? styles.selected : ''}`}
          onClick={() => onChange(option.id)} onKeyDown={(event) => onKeyDown(event, index)}>
          {option.label}{option.count !== undefined && <span className={styles.count}>{option.count}</span>}
        </button>
      ))}
    </div>
  );
}
