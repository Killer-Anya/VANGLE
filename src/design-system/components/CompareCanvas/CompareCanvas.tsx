import type { ReactNode } from 'react';
import styles from './CompareCanvas.module.css';

export function CompareCanvas({ mode, current, reference, mirrorLabel = '参考' }: { mode: 'overlay' | 'side-by-side'; current: ReactNode; reference?: ReactNode; mirrorLabel?: string }) {
  if (mode === 'overlay') {
    return (
      <div className={styles.canvas}>
        <div className={styles.stageWrap}>
          <div className={styles.legend}><span className={styles.legendPill}><span className={`${styles.legendDot} ${styles.currentDot}`} />当前 · 秋叶金</span><span className={styles.legendPill}><span className={`${styles.legendDot} ${styles.referenceDot}`} />{mirrorLabel} · 暮空蓝</span></div>
          <div className={styles.overlayStage}>{current}</div>
          {reference && <div className={styles.hiddenRef} aria-hidden="true">{reference}</div>}
        </div>
      </div>
    );
  }
  return (
    <div className={styles.canvas}>
      <div className={styles.side}>
        <div className={styles.pane}><div className={styles.paneLabel}>当前 · 秋叶金</div>{current}</div>
        <div className={styles.pane}><div className={styles.paneLabel}>{mirrorLabel} · 暮空蓝</div>{reference}</div>
      </div>
    </div>
  );
}
