import type { AIAnalysisResult } from '@/types/ai';
import styles from './AiResultView.module.css';
import { Badge, ConfidenceIndicator, SourceCitation } from '@/design-system';
import type { BadgeTone } from '@/design-system/components/Badge';

function formatRelative(timestampSec: number | null): string | null {
  if (timestampSec === null || !Number.isFinite(timestampSec)) return null;
  return `${timestampSec.toFixed(2)} s`;
}
const EVIDENCE_LABEL: Record<string, string> = { metric: '测量', event: '事件', reference: '参考', knowledge: '知识', limitation: '限制', user: '用户' };
const SEVERITY: Record<string, { label: string; tone: BadgeTone }> = { info: { label: '信息', tone: 'neutral' }, watch: { label: '观察', tone: 'gold' }, priority: { label: '优先复核', tone: 'red' } };

export function AiResultView({ result, simulated = false, onSeek, onClose }: {
  result: AIAnalysisResult; simulated?: boolean; onSeek?: (relativeTimeSec: number) => void; onClose?: () => void;
}) {
  const evidenceById = new Map(result.evidence.map((item) => [item.id, item]));
  const jumpEvidence = (id: string) => { document.getElementById(`ai-evidence-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
  const jumpSource = (id: string) => { document.getElementById(`ai-source-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
  const evidenceRefs = (refs: string[], sourceIds: string[] = []) => (
    <div className={styles.refs}>{refs.length === 0 && <span className={styles.tiny}>无直接证据引用（证据不足）</span>}{refs.map((ref) => <button key={ref} type="button" className={styles.refChip} onClick={() => jumpEvidence(ref)} title={evidenceById.get(ref)?.claim ?? '查看证据'}>{ref}</button>)}{sourceIds.map((id) => <button key={id} type="button" className={styles.refChip} onClick={() => jumpSource(id)} title="查看来源">{id}</button>)}</div>
  );
  const timestamp = (value: number | null, metricId?: string | null) => (value !== null && onSeek ? <button type="button" className={styles.timestamp} onClick={() => onSeek(value)} title="跳转到当前视频的对应时间">▶ {formatRelative(value)}{metricId ? ` · ${metricId}` : ''}</button> : value !== null ? <Badge>{formatRelative(value)}</Badge> : null);
  return (
    <div className={styles.result}>
      {simulated && <div className={styles.simBanner}>模拟计费测试 · 由本地测试夹具生成，未调用任何厂商 API，不是真实 AI 模型结论。金额仅用于验证计费逻辑，不产生真实扣款。</div>}
      <div className={styles.disclaimer}>由 AI 模型生成的辅助内容，不是医学诊断，不保证训练效果。请以原始视频、确定性测量和合格教练的人工判断为准。模型可能出错；事实、推断与建议分列如下。</div>
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>摘要</h3>
        <p className={styles.summary}>{result.summary}</p>
      </section>
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>置信度与证据充分性</h3>
        <div className={styles.card}>
          <div className={styles.confHead}><ConfidenceIndicator value={result.confidence.overall} showNumber /><span className={styles.muted}>{result.confidence.rationale}</span></div>
          {result.validation.insufficientData && <div className={styles.insufficient}>证据不足，不应据此下结论。{result.validation.reasons.join(' ')}</div>}
          {!result.validation.insufficientData && result.validation.reasons.length > 0 && <div className={styles.tiny}>{result.validation.reasons.join(' ')}</div>}
          {result.confidence.limitations.length > 0 && <ul className={styles.list}>{result.confidence.limitations.map((item, i) => <li key={i} className={styles.bullet}>{item}</li>)}</ul>}
          <div className={styles.tiny}>自检：{result.validation.checks.join('；') || '未提供'}</div>
        </div>
      </section>
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>观察 <span className={styles.tiny}>事实与推断分开标注</span></h3>
        {result.observations.length === 0 ? <p className={styles.empty}>没有观察项。</p> : <div className={styles.list}>{result.observations.map((item) => (
          <article key={item.id} className={styles.card}>
            <div className={styles.head}><h4>{item.text}</h4><Badge tone={item.kind === 'fact' ? 'blue' : 'gold'}>{item.kind === 'fact' ? '事实 · 给定测量' : '推断 · 需验证'}</Badge></div>
            <div className={styles.evidenceRow}>{timestamp(item.timestampSec, item.metricId)}{item.metricId && <Badge tone="neutral">{item.metricId}</Badge>}</div>
            {evidenceRefs(item.evidenceRefs)}
          </article>
        ))}</div>}
      </section>
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>需要关注的问题</h3>
        {result.issues.length === 0 ? <p className={styles.empty}>本次没有列出问题项；这不等于动作没有改进空间。</p> : <div className={styles.list}>{result.issues.map((issue) => {
          const severity = SEVERITY[issue.severity] ?? SEVERITY.info;
          return <article key={issue.id} className={`${styles.issue} ${issue.severity === 'priority' ? styles.priority : ''}`}>
            <div className={styles.head}><h4>{issue.title}</h4><Badge tone={severity.tone}>{severity.label}</Badge></div>
            <p className={styles.text}>{issue.description}</p>
            <div className={styles.evidenceRow}>{timestamp(issue.timestampSec)}</div>
            {evidenceRefs(issue.evidenceRefs)}
          </article>;
        })}</div>}
      </section>
      {result.hypotheses.length > 0 && <section className={styles.section}>
        <h3 className={styles.sectionTitle}>假设与验证方式</h3>
        <div className={styles.list}>{result.hypotheses.map((item, i) => <div key={i} className={styles.card}><div className={styles.head}><h4>{item.text}</h4><ConfidenceIndicator value={item.confidence} showNumber /></div><p className={styles.tiny}>如何验证：{item.test}</p></div>)}</div>
      </section>}
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>建议</h3>
        {result.recommendations.length === 0 ? <p className={styles.empty}>没有给出建议。</p> : <div className={styles.list}>{result.recommendations.map((item) => (
          <div key={item.id} className={styles.card}>
            <div className={styles.head}><h4>{item.text}</h4><Badge tone={item.kind === 'safety' ? 'green' : 'gold'}>{item.kind === 'safety' ? '安全提示' : '建议 · 非事实'}</Badge></div>
            {evidenceRefs(item.evidenceRefs)}
          </div>
        ))}</div>}
      </section>
      {result.drills.length > 0 && <section className={styles.section}>
        <h3 className={styles.sectionTitle}>练习建议</h3>
        <div className={styles.list}>{result.drills.map((drill) => (
          <div key={drill.id} className={styles.drill}>
            <strong>{drill.name}</strong><p className={styles.muted}>{drill.purpose}</p>
            <div className={styles.drillGrid}><span>组数：{drill.sets ?? '—'}</span><span>次数：{drill.reps ?? '—'}</span><span>提示：{drill.cue}</span><span>验证：{drill.validation}</span></div>
          </div>
        ))}</div>
      </section>}
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>证据 <span className={styles.tiny}>点击观察中的编号可跳转到这里</span></h3>
        <div className={styles.list}>{result.evidence.map((ev) => (
          <div key={ev.id} id={`ai-evidence-${ev.id}`} className={styles.evidenceCard}>
            <div className={styles.evidenceRow}><span className={styles.evidenceKind}>{EVIDENCE_LABEL[ev.kind] ?? ev.kind}</span><span className="mono" style={{ fontSize: 10 }}>{ev.id}</span>{ev.metricId && <Badge>{ev.metricId}</Badge>}{ev.timestampSec !== null && timestamp(ev.timestampSec)}</div>
            <p>{ev.claim}</p>
            {(ev.sourceId || ev.kind === 'limitation') && <div className={styles.refs}>{ev.sourceId && <button type="button" className={styles.refChip} onClick={() => jumpSource(ev.sourceId!)}>来源 {ev.sourceId}</button>}{ev.kind === 'limitation' && <span className={styles.tiny}>方法限制，不是动作缺陷</span>}</div>}
          </div>
        ))}</div>
      </section>
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>来源 <span className={styles.tiny}>只允许输入中已有的来源</span></h3>
        {result.sources.length === 0 ? <p className={styles.empty}>本次没有引用知识库条目（当前可能尚无审核通过的知识）。来源为空并不意味着内容一定正确，请查看证据与限制。</p> : <div className={styles.sources}>{result.sources.map((source) => <div key={source.id} id={`ai-source-${source.id}`}><SourceCitation source={source} /></div>)}</div>}
      </section>
      {onClose && <div><button type="button" onClick={onClose}>关闭并查看视频</button></div>}
    </div>
  );
}
