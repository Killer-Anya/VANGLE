import type { ReactNode } from 'react';
import styles from './Tooltip.module.css';

export function Tooltip({ label, children, side = 'top', id }: { label: string; children: ReactNode; side?: 'top' | 'bottom' | 'left'; id?: string }) {
  return (
    <span className={`${styles.wrap} ${side !== 'top' ? styles[side] : ''}`} aria-describedby={id}>
      {children}<span role="tooltip" id={id} className={styles.bubble}>{label}</span>
    </span>
  );
}
