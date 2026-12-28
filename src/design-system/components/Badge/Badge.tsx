import type { ReactNode } from 'react';
import styles from './Badge.module.css';

export type BadgeTone = 'neutral' | 'gold' | 'blue' | 'green' | 'red' | 'orange';
export function Badge({ children, tone = 'neutral', dot = false, className = '' }: { children: ReactNode; tone?: BadgeTone; dot?: boolean; className?: string }) {
  return <span className={`${styles.badge} ${styles[tone]} ${className}`}>{dot && <span className={styles.dot} aria-hidden="true" />}{children}</span>;
}
