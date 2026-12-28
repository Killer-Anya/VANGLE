import type { ReactNode } from 'react';
import styles from './TimelineTrack.module.css';

export function TimelineTrack({ label, height, children, labelHint }: { label: string; height: number; children: ReactNode; labelHint?: string }) {
  return (
    <div className={styles.track} style={{ minHeight: height }}>
      <span className={styles.label} title={labelHint}>{label}</span>
      <div className={styles.content} style={{ height }}>{children}</div>
    </div>
  );
}
