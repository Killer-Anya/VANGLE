import { Link } from 'react-router-dom';
import pricing from '../../../config/pricing.json';
import policy from '../../../config/ai-policy.json';
import { formatMicros } from '@/utils/money';
import s from './InfoPage.module.css';

type RateSet = { cacheHitMicrosPerMillion: number; cacheMissMicrosPerMillion: number; outputMicrosPerMillion: number };
type Model = { displayName: string; modelVersion: string; peak: RateSet; offPeak: RateSet };
const deepseek = pricing.providers.deepseek;
const models = Object.entries(deepseek.models) as Array<[string, Model]>;
export function PricingPage() {
  return (
    <>
      <header className={s.hero}><div className="container"><div className={s.heroInner}>
        <span className={`eyebrow ${s.kicker}`}>Pricing / 基础免费，付费可选</span>
        <h1 className={s.title}>费用，<br />先算清楚再确认。</h1>
        <p className={s.lead}>本机剪辑、3D 绑骨、训练回顾、参考比较与导出免费。付费 AI 默认关闭。若服务启用，授权后点「查看报价」会把文字摘要发送给网关，点「确认付费分析」后才会发起模型调用。当前未正式收费。</p>
        <div className={s.heroMeta}><span className="badge-like">官方价格已核验（{pricing.pricingUpdatedAt.slice(0, 10)}）</span><span className="badge-like">运营加价 20%</span><span className="badge-like">当前：未正式收费</span></div>
      </div></div></header>
      <div className="container"><div className={s.body}>
        <section className={s.section}>
          <h2>目前能收费吗？</h2>
          <div className={`${s.note} ${s.warning}`}><strong>不能。</strong>当前 VANGLE 没有公开部署，没有接入真实支付/充值渠道，法律主体、联系邮箱、适用地区、管辖、退款政策与律师复核都待确认。服务端默认 <code>VANGLE_AI_ENABLED=false</code>、<code>VANGLE_OPERATOR_CONFIRMED=false</code>、<code>VANGLE_FORMAL_BILLING_APPROVED=false</code>，因此即使填了 API Key，付费调用也会被阻止。</div>
          <p className={s.sectionP}>你可以免费使用全部本机功能。开发环境可显式开启 <code>VANGLE_BILLING_TEST_MODE=true</code> 做模拟计费测试：该模式不调用任何厂商 API，不产生真实扣款，输出是测试夹具，并在界面与结果中明确标注“模拟计费测试”。生产环境会拒绝这个标志。</p>
        </section>
        <section className={s.section}>
          <h2>官方单价快照（USD / 每百万 Token）</h2>
          <p className={s.sectionP}>核验来源：<a href={pricing.source} target="_blank" rel="noopener noreferrer">DeepSeek 官方 Models & Pricing</a>，访问与配置日期 {pricing.sourceAccessedAt}。单价格式由官方美元/百万 Token 换算成整数微美元（1 USD = 1,000,000 micros）。价格可能变化；每次报价会锁定当时的速率快照，确认时若价格已变会要求重新报价。</p>
          <div className={s.tableWrap}><table className={s.table}>
            <thead><tr><th>模型</th><th>口径</th><th>缓存命中输入</th><th>缓存未命中输入</th><th>输出</th></tr></thead>
            <tbody>
              {models.flatMap(([id, model]) => [
                <tr key={`${id}-peak`}><td>{model.displayName}<br /><span className="fine mono">{id} · {model.modelVersion}</span></td><td>峰时</td><td className={s.moneyCol}>{formatMicros(model.peak.cacheHitMicrosPerMillion)}</td><td className={s.moneyCol}>{formatMicros(model.peak.cacheMissMicrosPerMillion)}</td><td className={s.moneyCol}>{formatMicros(model.peak.outputMicrosPerMillion)}</td></tr>,
                <tr key={`${id}-off`}><td>—</td><td>非峰时</td><td className={s.moneyCol}>{formatMicros(model.offPeak.cacheHitMicrosPerMillion)}</td><td className={s.moneyCol}>{formatMicros(model.offPeak.cacheMissMicrosPerMillion)}</td><td className={s.moneyCol}>{formatMicros(model.offPeak.outputMicrosPerMillion)}</td></tr>,
              ])}
            </tbody>
          </table></div>
          <p className={s.sectionP}>官方规则：峰时为 UTC 周一至周五 01:00–04:00、06:00–10:00（排除中国法定节假日），其余时段半价。MVP 为了不低估预授权，<strong>估算与模拟结算保守采用峰时价</strong>；由于中国节假日日历尚未维护，节假日可能按峰时保守口径计费。正式收费前需要补齐该日历与真实渠道审核。</p>
        </section>
        <section className={s.section}>
          <h2>费用怎么算</h2>
          <div className={s.kpiRow}>
            <div className={s.kpi}><strong>API 成本</strong><span>输入 Token × 对应输入单价（缓存命中/未命中分别计）+ 输出 Token × 输出单价。官方返回用量，向上取整到 1 微美元。</span></div>
            <div className={s.kpi}><strong>× 1.20</strong><span>运营加价 20% = 官方 API 成本 × 20%。它是加价，不是毛利率，也不是已核验的服务器/支付成本。</span></div>
            <div className={s.kpi}><strong>最高预算</strong><span>输入硬上限按 UTF-8 字节数保守计，输出上限={policy.maxOutputTokens} Token；预授权按最高预算冻结，结算按实际用量，差额释放。</span></div>
          </div>
          <div className={s.code}>{'费用 = 官方 API 成本 × (1 + 20%) = API 成本 + 运营加价\nAPI 成本 = ⌈(未缓存输入 tokens × 未命中单价 + 缓存输入 tokens × 命中单价) / 1,000,000⌉\n          + ⌈输出 tokens × 输出单价 / 1,000,000⌉\n金额单位：微美元（$0.000001）；整数运算，无浮点金额累计。'}</div>
          <ul className={s.bullets}>
            <li><strong>发送前确认：</strong>厂商、模型与版本、仅结构化文本（不含视频/图片/音频）、预计/最大输入 Token、输出上限、API 成本、运营加价、预计总额、最高预算、数据范围、价格来源与更新时间。</li>
            <li><strong>不会自动发生：</strong>没有自动续费、订阅、充值或未授权的厂商调用。每次报价都有有效期（默认 10 分钟），过期需重新获取。</li>
            <li><strong>失败不计费：</strong>厂商超时/错误、输出非 JSON、Schema/来源引用校验失败、用量超出预留上限时，请求失败、预授权释放，不向用户计费；已产生的平台开销由运营方承担并记录。</li>
            <li><strong>限流与紧急停用：</strong>匿名会话+设备日次数、设备日预算、全站日预算与紧急停用开关；运营者可在服务器环境变量中关闭付费 AI。</li>
            <li><strong>隐私：</strong>报价摘要包含球员称呼、惯用手、水平、问题、片段时长、二维角度与事件时间，如有参考视频还包含对比摘要。备注默认不发送。摘要不含原始文件名、音视频、图片或关键点数组。</li>
          </ul>
        </section>
        <section className={s.section}>
          <h2>为什么没有人民币价格？</h2>
          <p className={s.sectionP}>官方价以美元标价。人民币汇率、支付通道手续费、税费与结算币种本次未核实，因此价格配置中 <code>exchangeRate=null</code>，界面只展示 USD 微额，不展示可能误导的人民币折算，也不做人民币扣款。真实支付、税务、发票、退款与消费者权利需要上线前专项审核。</p>
          <div className={s.ctaRow}><Link to="/app/studio" className={s.ctaPrimary}>先免费使用本机分析</Link><Link to="/legal/pricing" className={s.ctaSecondary}>价格与计费条款草案</Link><Link to="/methodology" className={s.ctaSecondary}>方法与 AI 边界</Link></div>
        </section>
      </div></div>
    </>
  );
}
