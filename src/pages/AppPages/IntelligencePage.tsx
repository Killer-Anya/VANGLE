import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { AIAnalysisRecord, Project } from '@/types/domain';
import type { AiHealth, AiPricingPublic } from '@/features/intelligence/aiClient';
import { getAiHealth, getAiPricing } from '@/features/intelligence/aiClient';
import { AiResultView } from '@/features/intelligence/AiResultView';
import { listProjects } from '@/storage/db';
import { formatMicros } from '@/utils/money';
import { Badge, EmptyState, ErrorState } from '@/design-system';
import c from '../appCommon.module.css';
import s from './IntelligencePage.module.css';

const REASON_LABELS: Record<string, string> = {
  EMERGENCY_STOP: '紧急停用已开启', AI_DISABLED: '付费 AI 未开启', OPERATOR_NOT_CONFIRMED: '运营者尚未确认',
  FORMAL_BILLING_NOT_APPROVED: '正式收费审批未通过', LEGAL_OPERATOR_INCOMPLETE: '法律主体、联系、管辖或退款待填写',
  LEGAL_NOT_REVIEWED: '法律与收费条款未复核', PRICING_UNVERIFIED: '价格未核验', PROVIDER_KEY_MISSING: '服务器未配置厂商密钥',
};
const STATUS_LABEL: Record<string, string> = { disabled: '付费 AI 未启用', simulation: '模拟计费测试', live: '付费 AI 已配置' };
export function IntelligencePage() {
  const navigate = useNavigate();
  const [health, setHealth] = useState<AiHealth | null>(null); const [pricing, setPricing] = useState<AiPricingPublic | null>(null);
  const [gatewayError, setGatewayError] = useState<string | null>(null); const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<Project[]>([]); const [projectsError, setProjectsError] = useState<string | null>(null);
  const loadGateway = () => {
    setLoading(true); setGatewayError(null);
    Promise.all([getAiHealth(), getAiPricing()]).then(([h, p]) => { setHealth(h); setPricing(p); }).catch((e) => setGatewayError(e instanceof Error ? e.message : '无法连接 AI 网关')).finally(() => setLoading(false));
  };
  useEffect(() => { loadGateway(); listProjects().then(setProjects).catch((e) => setProjectsError(e instanceof Error ? e.message : '无法读取本机项目')); }, []);
  const records = useMemo(() => projects.flatMap((project) => (project.aiAnalyses ?? []).filter((a) => Boolean(a.result)).map((record) => ({ project, record }))).sort((a, b) => b.record.createdAt.localeCompare(a.record.createdAt)), [projects]);
  const mode = health?.ai.billingMode ?? (loading ? 'loading' : 'disabled');
  return (
    <div className={c.page}>
      <div className={c.head}>
        <div><span className={`eyebrow ${c.kicker}`}>Intelligence / 可选付费 AI</span><h1 className={c.title}>解释可以外包，<br />证据不能。</h1><p className={c.lead}>付费 AI 只辅助解读确定性测量，不替代原始视频、测量或教练判断。默认关闭；只有你主动授权、查看发送范围与报价并逐次点击“确认付费分析”后，浏览器才会向配置的网关发送结构化文本摘要——不上传视频或图片。</p></div>
        <div className={c.actions}><Badge tone={mode === 'simulation' ? 'orange' : mode === 'live' ? 'gold' : mode === 'loading' ? 'neutral' : 'neutral'} dot>{mode === 'loading' ? '正在检查网关…' : STATUS_LABEL[mode] ?? '付费 AI 未启用'}</Badge><Badge tone="green">基础功能永久免费</Badge></div>
      </div>
      {gatewayError && <div className={c.errorBox}><ErrorState title="AI 网关没有连接" message={gatewayError} onRetry={loadGateway} retryLabel="重新连接" /><p className={c.banner}>这不影响本地分析、保存和导出。可选的 AI 网关默认关闭；如果你没有启动它，不需要做任何事。要使用付费 AI，先按文档在本机启动网关并显式配置，当前不会产生真实收费。</p></div>}
      {loading && !health && !gatewayError && <div className={c.loadingLine}>正在检查可选 AI 网关…</div>}
      {health && pricing && <>
        <div className={`${c.banner} ${health.ai.simulated ? c.bannerWarn : c.bannerAccent}`}><span aria-hidden="true">{health.ai.simulated ? '◈' : '◇'}</span><div><strong>{health.ai.simulated ? '模拟计费测试 · 不调用任何厂商 API' : health.ai.canAnalyze ? '付费 AI / Paid AI' : '付费 AI 尚未启用'}</strong><br />{health.ai.simulated ? '网关会真实运行报价、预授权、预算、幂等和结算流程以验证计费代码，但输出是本地测试夹具，不是模型结论；不产生真实厂商费用或真实扣款。' : health.ai.notice}{!health.ai.canAnalyze && health.ai.reasons.length > 0 && <><br />原因：{health.ai.reasons.map((r) => REASON_LABELS[r] ?? r).join('；')}。</>}{health.ai.canAnalyze && !health.ai.simulated && <><br />当前仍无真实支付/充值渠道；法律与支付审核完成前不得把它当作公开收费服务。</>}</div></div>
        <div className={c.grid2}>
          <section className={c.card}>
            <h3>当前模型与公开价格</h3>
            <p>{health.ai.provider} · {health.ai.model}<br /><span className={c.mono}>{pricing.modelVersion ?? '版本未返回'}</span></p>
            <div className={s.rateGrid}>
              <div className={s.rate}><span>缓存命中输入 / 百万 Token</span><strong>{formatMicros(pricing.rates.cacheHitMicrosPerMillion)}</strong></div>
              <div className={s.rate}><span>缓存未命中输入 / 百万 Token</span><strong>{formatMicros(pricing.rates.cacheMissMicrosPerMillion)}</strong></div>
              <div className={s.rate}><span>输出 / 百万 Token</span><strong>{formatMicros(pricing.rates.outputMicrosPerMillion)}</strong></div>
            </div>
            <p className={s.pricingNote}>{pricing.markupExplanation}<br />价格来源：<a href={pricing.source} target="_blank" rel="noopener noreferrer">DeepSeek 官方定价页</a> · 更新于 {pricing.pricingUpdatedAt} · 币种 {pricing.currency}。汇率：{pricing.exchangeRate === null ? '未核实，不展示人民币折算/扣款' : pricing.exchangeRate}。</p>
          </section>
          <section className={c.card}>
            <h3>数据范围与你的控制</h3>
            <dl className={c.labelValue}>
              <dt>发送内容</dt><dd>你确认过的问题、可选备注、二维角度摘要与置信度、相对时间戳、手动事件、参考摘要与方法限制。发送前会显示字段范围。</dd>
              <dt>不发送</dt><dd>原始视频、图片/关键帧、音频、关键点坐标数组、原始文件名、浏览器存储或账号信息（本应用无账号）。</dd>
              <dt>授权方式</dt><dd>每次请求先勾选授权 → 查看报价 → 再勾选确认并点击“确认付费分析”。拒绝不影响基础功能。</dd>
              <dt>结果与费用</dt><dd>逐条时间/指标/证据可核对；输出按 JSON Schema 与来源引用校验。失败、超时或校验不通过不计费，预授权释放。模拟测试不会生成真实扣款。</dd>
            </dl>
            <div className={s.actionsRow}><Link to="/pricing" className={c.inlineLink}>完整价格说明 →</Link><Link to="/app/studio" className={c.inlineLink}>去工作台分析动作 →</Link></div>
          </section>
        </div>
      </>}
      <section className={c.section}>
        <div className={c.sectionHead}><h2 className={c.sectionTitle}>已保存的 AI 分析 <span className="fine">{records.length ? `${records.length} 条` : '暂无'}</span></h2><span className="fine">付费 AI 结果保存在项目里；模拟结果会一直标明</span></div>
        {projectsError && <ErrorState title="读取项目失败" message={projectsError} />}
        {records.length === 0 ? <EmptyState icon="◇" title="还没有已保存的 AI 分析" description="收费 AI 是可选功能。完成一段本机分析后，在工作台点击“付费 AI”打开说明与报价流程；基础功能不需要它。也可以查看上方网关状态与数据范围。" /> : <div className={s.history}>{records.map(({ project, record }: { project: Project; record: AIAnalysisRecord }) => (
          <details key={record.requestId} className={s.record}>
            <summary>
              <div className={s.recordTitle}><strong>{project.name}</strong><span>{new Date(record.createdAt).toLocaleString('zh-CN', { hour12: false })} · {record.provider} / {record.modelVersion} · 请求 {record.requestId}</span></div>
              <div className={s.recordMeta}><Badge tone={record.simulated ? 'orange' : 'gold'}>{record.simulated ? '模拟计费测试 · 非模型输出' : '付费 AI / Paid AI'}</Badge><Badge>{formatMicros(record.billing.totalMicros)}</Badge><Badge>输入 {record.billing.promptTokens.toLocaleString()} / 输出 {record.billing.completionTokens.toLocaleString()} Token</Badge></div>
            </summary>
            <div className={s.recordBody}><div className={s.recordInner}>
              <div className={s.actionsRow}><Link to={`/app/studio/${project.id}`} className={c.inlineLink}>打开项目工作台</Link><span className="fine">点击结果中的时间戳会打开该项目并定位到对应片段相对时间（当前视频绝对时间 = 片段起点 + 相对时间）。</span></div>
              {record.result && <AiResultView result={record.result} simulated={record.simulated} onSeek={(relativeTime) => navigate(`/app/studio/${project.id}?t=${(project.current.start + relativeTime).toFixed(3)}`)} />}
            </div></div>
          </details>
        ))}</div>}
      </section>
      <div className={`${c.banner} ${c.bannerAccent}`}><span aria-hidden="true">◇</span><div><strong>没有真实收费。</strong> 当前网关默认关闭，法律主体、联系方式、地区、管辖、退款、支付/税务与汇率均未确认。模拟计费记录不并入 <Link to="/transparency" className={c.inlineLink}>运营透明度</Link> 的真实收入/支出；我们也不会把模拟结果宣传为真实教练建议。</div></div>
    </div>
  );
}
