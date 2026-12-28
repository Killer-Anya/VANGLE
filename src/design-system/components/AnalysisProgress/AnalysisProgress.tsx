import styles from './AnalysisProgress.module.css';
import { Progress } from '../Progress';
import { Button } from '../Button';

export function AnalysisProgress({ stage, progress, detail, onCancel, framesDone, framesTotal, model }: {
  stage: string; progress: number; detail?: string; onCancel?: () => void; framesDone?: number; framesTotal?: number; model?: string;
}) {
  return (
    <div className={styles.card} data-testid="analysis-progress" aria-live="polite">
      <div className={styles.head}><div><div className={styles.stage}>{stage}</div>{detail && <div className={styles.detail}>{detail}</div>}</div></div>
      <Progress value={progress} label="本机姿态分析" />
      <div className={styles.meta}><span>{framesDone !== undefined && framesTotal !== undefined ? `样本 ${framesDone} / ${framesTotal}` : '按真实解码时间戳采样'}</span><span>{model ?? ''}</span></div>
      {onCancel && <div className={styles.actions}><Button variant="ghost" size="sm" onClick={onCancel}>取消分析</Button></div>}
    </div>
  );
}
