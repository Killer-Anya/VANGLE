import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AIAnalysisRecord, Project } from '@/types/domain';
import type { AIQuote, AIRequest } from '@/types/ai';
import type { AiHealth, AiPricingPublic } from '@/features/intelligence/aiClient';
import { cancelAiQuote, confirmAiQuote, createAiQuote, fetchAiRequest, getAiHealth, getAiPricing } from '@/features/intelligence/aiClient';
import { buildAiInput, aiInputSummary } from '@/features/intelligence/buildAiInput';
import { AiResultView } from '@/features/intelligence/AiResultView';
import { uid } from '@/utils/ids';
import { formatMicros } from '@/utils/money';
import styles from './PaidAnalysisDialog.module.css';
import { Dialog } from '../Dialog';
import { Button } from '../Button';
import { Badge } from '../Badge';
import { Checkbox } from '../Checkbox';
import { TextArea } from '../TextArea';
import { PricingBreakdown } from '../PricingBreakdown';
import { ErrorState } from '../ErrorState';
import { Progress } from '../Progress';

const REASON_LABELS: Record<string, string> = {
  EMERGENCY_STOP: '运营者已启用紧急停用',
  AI_DISABLED: '付费 AI 未开启（VANGLE_AI_ENABLED=false）',
  OPERATOR_NOT_CONFIRMED: '运营者尚未确认启用',
  FORMAL_BILLING_NOT_APPROVED: '正式收费审批未通过',
  LEGAL_OPERATOR_INCOMPLETE: '法律主体、联系方式、管辖或退款政策待填写',
  LEGAL_NOT_REVIEWED: '法律与收费条款尚未复核',
  PRICING_UNVERIFIED: '官方定价尚未核验',
  PROVIDER_KEY_MISSING: '厂商密钥未在服务器配置',
  EVIDENCE_INSUFFICIENT: '当前没有可用的二维测量，先完成本机姿态分析',
};
function messageOf(error: unknown): { code: string; message: string; extra?: Record<string, unknown> } {
  if (error && typeof error === 'object' && 'message' in error) {
    const e = error as { code?: string; message?: string; extra?: Record<string, unknown> };
    return { code: e.code ?? 'UNKNOWN', message: e.message ?? '未知错误', extra: e.extra };
  }
  return { code: 'UNKNOWN', message: '发生未知错误。' };
}
function recordFromRequest(request: AIRequest, quote: AIQuote): AIAnalysisRecord | null {
  if (!request.billing || !request.result) return null;
  return {
    requestId: request.requestId, createdAt: request.completedAt ?? new Date().toISOString(), provider: request.provider,
    model: request.model, modelVersion: request.modelVersion, simulated: request.simulated, billing: request.billing,
    result: request.result, quote,
  };
}

export function PaidAnalysisDialog({ open, project, currentTimeAbs, onClose, onCompleted, onSeek }: {
  open: boolean; project: Project; currentTimeAbs: number;
  onClose: () => void; onCompleted: (record: AIAnalysisRecord) => void; onSeek: (absoluteTimeSec: number) => void;
}) {
  const [health, setHealth] = useState<AiHealth | null>(null); const [pricing, setPricing] = useState<AiPricingPublic | null>(null);
  const [gatewayError, setGatewayError] = useState<string | null>(null); const [serviceLoading, setServiceLoading] = useState(false);
  const [step, setStep] = useState<'setup' | 'quoted' | 'running' | 'done' | 'error'>('setup');
  const [question, setQuestion] = useState(''); const [includeNotes, setIncludeNotes] = useState(false);
  const [consent, setConsent] = useState(false); const [confirmed, setConfirmed] = useState(false);
  const [quote, setQuote] = useState<AIQuote | null>(null); const [request, setRequest] = useState<AIRequest | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null); const [busy, setBusy] = useState(false);
  const [polling, setPolling] = useState(false);
  const clientIdRef = useRef(''); const idemRef = useRef('');

  const resetFlow = useCallback(() => {
    setStep('setup'); setQuote(null); setRequest(null); setError(null); setConfirmed(false); setConsent(false);
    setIncludeNotes(false); setBusy(false); setPolling(false); setQuestion('');
    clientIdRef.current = uid('cli_'); idemRef.current = '';
  }, []);
  const loadService = useCallback(async () => {
    setServiceLoading(true); setGatewayError(null);
    try {
      const [h, p] = await Promise.all([getAiHealth(), getAiPricing()]);
      setHealth(h); setPricing(p);
    } catch (err) { setGatewayError(messageOf(err).message); }
    finally { setServiceLoading(false); }
  }, []);
  useEffect(() => { if (open) { resetFlow(); void loadService(); } }, [open, resetFlow, loadService]);
  const validMeasurements = useMemo(() => {
    if (!project.analysis) return 0;
    return Object.values(project.analysis.metrics).reduce((count, samples) => count + samples.filter((sample) => sample.value !== null && (sample.confidence ?? 0) >= 0.5).length, 0);
  }, [project.analysis]);
  const hasMeasurements = validMeasurements > 0;
  const inputProject = useMemo(() => ({ ...project, notes: includeNotes ? project.notes : '' }), [project, includeNotes]);
  const input = useMemo(() => buildAiInput(inputProject, currentTimeAbs, question), [inputProject, currentTimeAbs, question]);
  const summary = useMemo(() => aiInputSummary(input), [input]);
  const handleClose = () => {
    if (step === 'running') return;
    if (step === 'quoted' && quote) void cancelAiQuote(quote.requestId).catch(() => undefined);
    onClose();
  };
  const editQuestion = (value: string) => { setQuestion(value); clientIdRef.current = uid('cli_'); };
  const toggleNotes = (value: boolean) => { setIncludeNotes(value); clientIdRef.current = uid('cli_'); };
  const refreshService = () => { void loadService(); };
  const requestQuote = async () => {
    if (!consent || !health?.ai.canAnalyze || !hasMeasurements) return;
    setBusy(true); setError(null);
    try {
      const result = await createAiQuote(input, consent, clientIdRef.current);
      if (result.quote.status !== 'quoted') { setError({ code: 'QUOTE_NOT_AVAILABLE', message: '无法创建新的报价，请重试。' }); return; }
      setQuote(result.quote); idemRef.current = uid('pay_'); setConfirmed(false); setStep('quoted');
    } catch (err) { const m = messageOf(err); setError({ code: m.code, message: m.message }); }
    finally { setBusy(false); }
  };
  const backToSetup = async () => {
    if (quote) { try { await cancelAiQuote(quote.requestId); } catch { /* quote may have expired; no charge occurred */ } }
    clientIdRef.current = uid('cli_'); idemRef.current = ''; setQuote(null); setConfirmed(false); setError(null); setStep('setup');
  };
  const applyRequest = (next: AIRequest) => {
    setRequest(next);
    if (next.status === 'succeeded' && next.result && next.billing) {
      const record = quote ? recordFromRequest(next, quote) : null;
      if (record) onCompleted(record);
      setStep('done'); setError(null); setConfirmed(false);
    } else {
      setError(next.error ?? { code: 'NO_RESULT', message: '请求已提交，但没有可显示的结果。请稍后查询状态。' });
      setStep('error');
    }
  };
  const confirm = async () => {
    if (!quote || !confirmed || busy) return;
    setBusy(true); setError(null); setStep('running');
    try { const result = await confirmAiQuote(quote.requestId, idemRef.current); applyRequest(result.request); }
    catch (err) {
      const m = messageOf(err);
      const fromServer = m.extra?.request && typeof m.extra.request === 'object' ? m.extra.request as AIRequest : null;
      setError({ code: m.code, message: m.message });
      if (fromServer) setRequest(fromServer);
      setStep('error');
    } finally { setBusy(false); }
  };
  const pollStatus = async () => {
    if (!quote || polling) return;
    setPolling(true); setError(null);
    try {
      const result = await fetchAiRequest(quote.requestId);
      if (result.request.status === 'succeeded') applyRequest(result.request);
      else if (result.request.status === 'running' || result.request.status === 'authorized') setError({ code: 'REQUEST_IN_PROGRESS', message: '服务端仍在等待厂商结果。请稍候再查询，不会重复扣费。' });
      else if (result.request.status === 'quoted') setError({ code: 'QUOTE_NOT_CONFIRMED', message: '该请求尚未确认，可能还未开始。请返回重新获取报价。' });
      else if (result.request.status === 'canceled') setError({ code: 'REQUEST_CANCELED', message: '该请求未确认并已结束，没有扣费。' });
      else { setRequest(result.request); setError(result.request.error ?? { code: 'REQUEST_FAILED', message: '请求失败，未向用户计费。请重新获取报价。' }); }
    } catch (err) { const m = messageOf(err); setError({ code: m.code, message: m.message }); }
    finally { setPolling(false); }
  };

  const serviceMode = health?.ai.billingMode;
  const disabledReasons = health?.ai.reasons ?? [];
  const canUse = Boolean(health?.ai.canAnalyze) && hasMeasurements;
  let footer: ReactNode;
  if (step === 'setup') footer = (
    <>
      <Button variant="ghost" onClick={handleClose} disabled={busy}>暂不使用</Button>
      <Button onClick={() => void requestQuote()} loading={busy} disabled={!consent || !canUse}>查看报价</Button>
    </>
  );
  else if (step === 'quoted') footer = (
    <>
      <Button variant="secondary" onClick={() => void backToSetup()} disabled={busy}>返回修改</Button>
      <Button onClick={() => void confirm()} loading={busy} disabled={!confirmed}>确认付费分析</Button>
    </>
  );
  else if (step === 'error') footer = (
    <>
      <Button variant="ghost" onClick={handleClose}>关闭</Button>
      {quote && <Button variant="secondary" onClick={() => void pollStatus()} loading={polling}>查询请求状态</Button>}
      <Button onClick={() => { clientIdRef.current = uid('cli_'); idemRef.current = ''; setQuote(null); setRequest(null); setError(null); setConfirmed(false); setStep('setup'); }}>重新开始</Button>
    </>
  );
  else if (step === 'done') footer = <Button onClick={handleClose}>关闭</Button>;
  else footer = undefined;

  return (
    <Dialog open={open} onClose={handleClose} title={step === 'done' ? '付费分析结果' : '付费 AI 辅助分析'} description="可选增强，不替代确定性测量、原始视频或教练判断。基础分析、保存和导出永久免费，不用登录。" size="xl" footer={footer} hideClose={step === 'running'}>
      <div className={styles.flow} data-testid="paid-analysis-dialog">
        {gatewayError && <div className={styles.errorWrap}><ErrorState title="AI 网关没有连接" message={gatewayError} onRetry={refreshService} retryLabel="重试连接" /><p className={styles.inlineNote}>本地功能不受影响。网关是可选的，不开启时你不会被要求付费。</p></div>}
        {!gatewayError && serviceLoading && !health && <Progress label="正在读取 AI 网关状态…" indeterminate />}
        {!gatewayError && health && step !== 'done' && <>
          {health.ai.simulated ? <div className={`${styles.banner} ${styles.bannerSim}`}><span aria-hidden="true">◈</span><span><strong>模拟计费测试 · 不调用任何厂商</strong>本流程会真实写入本地测试账本并校验报价、预授权、预算与结算，但输出来自测试夹具，不产生真实厂商调用或真实扣款。</span></div>
            : <div className={styles.banner}><span aria-hidden="true">◈</span><span><strong>付费 AI / Paid AI</strong>{health.ai.notice}</span></div>}
          {!health.ai.canAnalyze && <div className={`${styles.banner} ${styles.bannerOff}`}><span aria-hidden="true">!</span><span><strong>付费 AI 尚未启用，当前不会发送任何数据</strong>{disabledReasons.length ? disabledReasons.map((reason) => REASON_LABELS[reason] ?? reason).join('；') : health.ai.notice}</span></div>}
          {health.ai.canAnalyze && !hasMeasurements && <div className={styles.warning}>当前项目还没有有效的高置信度二维测量。请先完成本机姿态分析，再考虑付费 AI；这样可以避免为不充分的数据付费。</div>}
          {health.ai.canAnalyze && hasMeasurements && health.ai.simulated && <div className={styles.inlineNote}>模拟测试同样受每日预算与次数限制，会消耗测试账本额度；关闭对话框不会重置当日测试额度。</div>}
          {step === 'setup' && <>
            <section className={styles.scope} aria-label="发送范围">
              <div className={styles.scopeTitle}><Badge tone="blue">数据范围</Badge>只发结构化文本摘要，不上传视频或图片</div>
              <dl className={styles.scopeGrid}>
                <dt>接收方</dt><dd>{health.ai.provider} · {health.ai.model}（{health.ai.simulated ? '模拟适配器，无网络调用' : '经运营者配置的服务端网关' }）</dd>
                <dt>目的</dt><dd>一次性动作分析辅助，不用于训练模型、身份识别或公开。AI 网关不保存原始视频。</dd>
                <dt>将发送</dt><dd>片段时间长度；{summary.eventCount} 个手动事件及时间戳；{summary.metricCount} 项二维角度当前/最小/最大值、时间与置信度；{summary.hasReference ? '参考片段摘要；' : '无参考；'}你的问题{includeNotes ? '与备注' : ''}；方法限制。若已有审核通过的知识条目，只发送其标题、定位与节选。</dd>
                <dt>不会发送</dt><dd>原始视频、关键帧/图片/音频、关键点坐标、原始文件名、对象 URL、浏览器存储、任何账号（本应用无需登录）。</dd>
                <dt>数据性质</dt><dd>只允许结构化文本（JSON 摘要）。关键帧上传需要单独授权，本 MVP 未启用。AI 输出是辅助信息，可能出错。</dd>
              </dl>
            </section>
            <TextArea label="你想让 AI 重点核对什么？（可选）" optional value={question} maxLength={700} rows={3}
              placeholder="例如：请说明倒二步到起跳之间哪些测量值得回看，以及哪些结论证据不足。"
              hint={`${question.length}/700 字。不要填写与训练无关的敏感个人信息。`} onChange={(e) => editQuestion(e.target.value)} disabled={!canUse} />
            {project.notes.trim() && <Checkbox checked={includeNotes} onChange={toggleNotes} disabled={!canUse} label="把项目备注一起发送" description="默认不发送你的自由备注；勾选后最多 1200 字的备注会进入摘要。" />}
            {health.ai.canAnalyze && <div className={styles.checks}>
              <Checkbox checked={consent} onChange={setConsent} disabled={!canUse} label="我明确授权将以上列出的结构化摘要发送给该厂商进行一次分析"
                description="这是可选择的权利；拒绝或关闭不会影响本地姿态分析、手动事件、比较、保存与导出。" />
              <p className={styles.inlineNote}>点击“查看报价”不会扣款，也不会调用厂商。只有在确认页点击“确认付费分析”后才可能发起一次调用。基础功能永久免费。定价与费用由网关按官方价格计算，当前币种为 {pricing?.currency ?? 'USD'}。</p>
            </div>}
          </>}
          {step === 'quoted' && quote && <>
            <div className={styles.priceTop}><h3>锁定本次报价</h3><Badge tone={quote.simulated ? 'orange' : 'gold'}>{quote.simulated ? '模拟计费 · 无真实扣款' : '付费 AI / Paid AI'}</Badge></div>
            <div className={styles.statusLine}><span>报价有效期至 {new Date(quote.expiresAt).toLocaleTimeString('zh-CN', { hour12: false })}</span><span>·</span><span>最高预算 {formatMicros(quote.maxBudgetMicros)}</span><span>·</span><span>不会自动续费或订阅</span></div>
            <PricingBreakdown quote={quote} />
            <div className={styles.scope}>
              <div className={styles.scopeTitle}>确认发送范围</div>
              <p className={styles.inlineNote}>接收方：{quote.provider} · {quote.modelVersion}。输入类型：{quote.inputTypes.join('、')}。本次发送：{summary.metricCount} 项二维角度摘要、{summary.eventCount} 个事件{summary.hasReference ? '、参考摘要' : ''}、问题{includeNotes ? '与备注' : ''}。不会发送视频、图片、关键点坐标或原始文件名。价格按{quote.pricingPeriod === 'peak' ? '官方峰时价保守估算' : '官方非峰时价'}计算，实际按调用时锁定单价与厂商返回用量结算。</p>
              <p className={styles.inlineNote}>若厂商调用失败、超时或输出未通过结构/引用校验，本次不会向你计费（最高预算预授权会释放）。运营加价 {quote.markupBps / 100}% 是费用的一部分，不是毛利率。</p>
            </div>
            <div className={styles.checks}>
              <Checkbox checked={confirmed} onChange={setConfirmed} label="我已核对厂商、模型、输入类型、Token 上限、费用与最高预算，并授权仅本次付费分析" />
              <p className={styles.inlineNote}>按钮“确认付费分析”会向网关提交一次不可自动重复扣费的请求（幂等保护）。{quote.simulated ? '当前为模拟计费测试，按钮不会触发任何付费 API；结果会是明确标注的测试夹具。' : '请确认你有权支付该金额。'}</p>
            </div>
          </>}
          {step === 'running' && <div className={styles.running} role="status" aria-live="assertive">
            <div className={styles.spinner} aria-hidden="true" />
            <h3>正在等待结构化分析结果…</h3>
            <p>{quote?.simulated ? '模拟计费测试正在本地生成并校验测试结果，不调用任何厂商。' : '请求已提交给已配置的 AI 网关。请不要重复确认或关闭页面。服务端已做预授权、幂等和输出校验；若超时未返回，错误页可查询状态。'}</p>
            <Progress value={undefined} indeterminate label="等待厂商返回" showValue={false} />
            <Badge tone={quote?.simulated ? 'orange' : 'gold'}>{quote?.simulated ? '模拟计费测试' : '付费 AI / Paid AI'}</Badge>
          </div>}
          {step === 'error' && <div className={styles.errorWrap}>
            <ErrorState title="本次付费分析没有完成" code={error?.code} message={error?.message ?? '请求失败。'} onRetry={quote ? () => void pollStatus() : undefined} retryLabel={polling ? '查询中…' : '查询请求状态'} />
            <p className={styles.inlineNote}>失败或未通过校验的请求不会向用户计费，预授权会释放。若你刚提交后网络中断，请先查询请求状态，避免重复付费。若需重新尝试，请重新获取报价并再次明确确认。</p>
            <p className={styles.inlineNote}>厂商/模型：{quote?.provider ?? health.ai.provider} · {quote?.model ?? health.ai.model}。请求 ID：<code>{quote?.requestId ?? '—'}</code>。</p>
          </div>}
          {step !== 'error' && pricing && step === 'setup' && <details className={styles.details}><summary>查看公开计费规则与价格来源</summary><p>{pricing.markupExplanation} 价格来源：<a href={pricing.source} target="_blank" rel="noopener noreferrer">{pricing.source}</a>；更新时间 {pricing.pricingUpdatedAt}。当前币种：{pricing.currency}；人民币汇率：{pricing.exchangeRate === null ? '未核实，不展示折算或扣款' : pricing.exchangeRate}。{String(pricing.peakPolicy.description ?? '')}</p></details>}
        </>}
        {step === 'done' && request?.result && <>
          <div className={styles.resultHeader}>
            <h3>分析完成</h3>
            <div className={styles.statusLine}><Badge tone={request.simulated ? 'orange' : 'gold'}>{request.simulated ? '模拟计费测试 · 非模型输出' : '付费 AI / Paid AI'}</Badge>{request.billing && <span>实际合计 {formatMicros(request.billing.totalMicros)} · {request.billing.promptTokens.toLocaleString()} 输入 / {request.billing.completionTokens.toLocaleString()} 输出 Token</span>}</div>
          </div>
          <div className={styles.metadata}><span>请求 <span className="mono">{request.requestId}</span></span><span>{request.provider} · {request.modelVersion}</span><span>{request.completedAt ? new Date(request.completedAt).toLocaleString('zh-CN', { hour12: false }) : ''}</span></div>
          {quote && <details className={styles.details}><summary>查看本次实际账单与价格来源</summary><div style={{ marginTop: 10 }}><PricingBreakdown quote={quote} actual={request.billing} /></div></details>}
          <AiResultView result={request.result} simulated={request.simulated} onSeek={(relativeTime) => onSeek(project.current.start + relativeTime)} />
        </>}
      </div>
    </Dialog>
  );
}
