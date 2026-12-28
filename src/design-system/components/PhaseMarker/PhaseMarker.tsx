import styles from './PhaseMarker.module.css';

export type PhaseTone = 'approach' | 'brake' | 'jump' | 'swing' | 'hit' | 'land';
export function PhaseMarker({ left, width, label, tone = 'jump', title, showLabel = true }: { left: number; width: number; label: string; tone?: PhaseTone; title?: string; showLabel?: boolean }) {
  return (
    <span className={`${styles.phase} ${styles[tone]}`} style={{ left: `${left}%`, width: `${Math.max(0, width)}%` }} title={title ?? label}>
      {showLabel && width > 5 ? label : ''}
    </span>
  );
}
