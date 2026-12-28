import { useMemo } from 'react';
import { METRIC_DEFS, nearestSample, summarizeMetric } from '@/engine/biomechanics/metrics';
import type { MetricId, PoseAnalysis } from '@/types/domain';
import { degrees, samplesFor, standards } from './angles3d';
import { clock } from './motion';
import s from './Analysis.module.css';

export function measureSeries(analysis: Pick<PoseAnalysis, 'frames' | 'samplingFps'>) {
  return METRIC_DEFS.map((def) => {
    const values = samplesFor(analysis, def.id);
    return { ...def, values, summary: summarizeMetric(values) };
  });
}

export function Measurements({
  analysis,
  range,
  time,
  seek,
  series,
  selected,
  setSelected,
}: {
  analysis: Pick<PoseAnalysis, 'frames' | 'samplingFps'>;
  range: { start: number; end: number };
  time: number;
  seek: (t: number) => void;
  series: ReturnType<typeof measureSeries>;
  selected: MetricId;
  setSelected: (id: MetricId) => void;
}) {
  const { start, end } = range;
  const metric = series.find((m) => m.id === selected)!;
  const { summary } = metric;
  const path = useMemo(() => {
    let d = '',
      last = -Infinity;
    for (const pt of metric.values) {
      if (pt.value === null) {
        last = -Infinity;
        continue;
      }
      d +=
        (pt.time - last > 1.8 / analysis.samplingFps ? 'M' : 'L') +
        (((pt.time - start) / (end - start)) * 320).toFixed(2) +
        ' ' +
        (95 - pt.value / 2).toFixed(2);
      last = pt.time;
    }
    return d;
  }, [metric, analysis, start, end]);
  const at = (values: typeof metric.values) => nearestSample(values, time, 0.68 / analysis.samplingFps)?.value;
  return (
    <aside className={s.metrics}>
      <div className={s.subhead}>
        <h2>关节角度</h2>
        <span>3D 估算</span>
      </div>
      <div className={s.joints}>
        {series.map((m) => (
          <button type="button" key={m.id} aria-pressed={selected === m.id} onClick={() => setSelected(m.id)}>
            <span>{m.label}</span>
            <b>{degrees(at(m.values))}</b>
          </button>
        ))}
      </div>
      <div className={s.subhead}>
        <h3>{metric.label}角度变化</h3>
        <span>有效 {Math.round(summary.coverage * 100)}%</span>
      </div>
      <div className={s.curve}>
        <svg viewBox="0 0 320 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 5H320 M0 50H320 M0 95H320" stroke="var(--border)" strokeDasharray="3 3" />
          <path
            d={path}
            stroke="var(--accent)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={'M' + Math.max(1, Math.min(319, ((time - start) / (end - start)) * 320)) + ' 0v100'}
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
        <input
          type="range"
          aria-label="在角度曲线上定位"
          min={start}
          max={end}
          step={0.001}
          value={time}
          onChange={(e) => seek(e.target.valueAsNumber)}
        />
        {!path && <span>未获得可靠的关节位置</span>}
      </div>
      <div className={s.extrema}>
        {(['min', 'max'] as const).map((key) => {
          const t = key === 'min' ? summary.minTime : summary.maxTime;
          return (
            <button key={key} disabled={t == null} onClick={() => t !== null && seek(t)}>
              {key === 'min' ? '最小' : '最大'} <b>{degrees(summary[key])}</b>
              <small>{t === null ? '' : clock(t - start)}</small>
            </button>
          );
        })}
      </div>
      <p className={s.fine}>
        {summary.coverage < 0.5
          ? '这个关节不到一半的时刻能看清，不计入训练趋势。可换一个关节查看。'
          : '点最小或最大值回看对应瞬间。曲线断开的地方没有可靠测量。'}
      </p>
      {standards.length === 0 && (
        <div className={s.standard}>
          <strong>标准对比</strong>
          <span>标准库暂无数据</span>
        </div>
      )}
    </aside>
  );
}
