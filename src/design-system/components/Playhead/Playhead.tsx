import styles from './Playhead.module.css';

export function Playhead({ position, visible = true }: { position: number; visible?: boolean }) {
  if (!visible) return null;
  return <div className={styles.playhead} style={{ left: `${Math.min(100, Math.max(0, position))}%` }} aria-hidden="true"><span className={styles.handle} /></div>;
}
