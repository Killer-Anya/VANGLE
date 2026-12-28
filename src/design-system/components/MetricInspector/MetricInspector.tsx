import type { MetricId, MetricSample } from '@/types/domain';
import { METRIC_DEFS, nearestSample, summarizeMetric } from '@/engine/biomechanics/metrics';
import { metricLabel } from '@/engine/comparison/normalize';
import styles from './MetricInspector.module.css';
import { ConfidenceIndicator } from '../ConfidenceIndicator';

const REASON: Record<string, string> = { missing: '未检测到姿态', 'low-confidence': '置信度不足', degenerate: '零向量/退化', 'non-finite': '数值无效' };
export function MetricInspector({ samples, currentTime, samplingFps = 8, mirrored = false, title = '二维关节角度', reference = false, emptyText = '尚无测量。完成姿态分析后会显示左右肩、肘、髋、膝的角度。' }: {
  samples?: Record<MetricId, MetricSample[]> | null; currentTime: number; samplingFps?: number; mirrored?: boolean; title?: string; reference?: boolean; emptyText?: string;
}) {
  if (!samples || !Object.values(samples).some((list) => list.length)) return <div className={styles.empty}>{emptyText}</div>;
  const tolerance = 0.55 / Math.max(1, samplingFps);
  return (
    <div className={styles.inspector} aria-label={title}>
      <div className={styles.head}><span className={styles.title}>{title}{mirrored && ' · 已镜像'}</span><span className={styles.type}>Calculated · 2D 投影</span></div>
      {METRIC_DEFS.map((def) => {
        const list = samples[def.id] ?? [];
        const current = nearestSample(list, currentTime, tolerance);
        const summary = summarizeMetric(list, currentTime);
        const label = metricLabel(def.id, mirrored);
        const rightSide = def.id.startsWith('right') !== mirrored;
        return (
          <div key={def.id} className={styles.row} data-metric={def.id}>
            <div className={styles.top}>
              <span className={styles.name}><span className={`${styles.side} ${rightSide ? styles.sideRight : ''}`} style={{ background: reference ? 'var(--reference)' : undefined }} aria-hidden="true" />{label}</span>
              {current?.value !== null && current?.value !== undefined
                ? <span className={styles.value}>{current.value.toFixed(1)}°</span>
                : <span className={`${styles.value} ${styles.na}`}>N/A</span>}
            </div>
            {current && current.value === null
              ? <div className={styles.meta}><span>{REASON[current.reason ?? 'missing'] ?? '无有效测量'} · {current.time.toFixed(2)} s</span><ConfidenceIndicator value={current.confidence} compact showNumber /></div>
              : current
                ? <div className={styles.meta}><span>区间 <span className={styles.range}>{summary.min?.toFixed(1)}–{summary.max?.toFixed(1)}°</span></span><ConfidenceIndicator value={current.confidence} showNumber /></div>
                : <div className={styles.meta}><span>此时间无采样<ConfidenceIndicator value={summary.confidence} compact /></span></div>}
            <div className={styles.times}>
              <span>当前采样 {current ? `${current.time.toFixed(2)} s` : '—'}</span>
              {summary.min !== null && <span>最小 {summary.minTime?.toFixed(2)} s</span>}
              {summary.max !== null && <span>最大 {summary.maxTime?.toFixed(2)} s</span>}
              <span>有效 {Math.round(summary.coverage * 100)}%</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
