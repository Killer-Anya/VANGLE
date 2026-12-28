import { Link } from 'react-router-dom';
import s from './InfoPage.module.css';

const rows = [
  ['真实收入', '$0.00', '尚未公开部署、未收费、未接受付款或赞助；没有真实入账。'],
  ['AI API 支出', '暂无数据', '未启用真实付费 AI；模拟计费测试不调用厂商，不产生真实 API 支出。'],
  ['服务器 / 云资源', '暂无数据', '当前只在开发机本地验证；没有购买生产服务器、对象存储或 CDN。'],
  ['域名', '$0.00', '没有购买或公开部署域名（本地使用 127.0.0.1）。'],
  ['支付手续费', '$0.00', '未接入支付渠道，无交易与手续费。'],
  ['其他运营支出', '$0.00', '未发生已核验的运营支出。'],
  ['剩余运营资金', '未设立', '没有运营主体、资金账户或实收收入，无法计算剩余资金。'],
];
export function TransparencyPage() {
  return (
    <>
      <header className={s.hero}><div className="container"><div className={s.heroInner}>
        <span className={`eyebrow ${s.kicker}`}>Transparency / 运营透明度</span>
        <h1 className={s.title}>没有数据时，<br />就说<em>没有数据。</em></h1>
        <p className={s.lead}>这里只放真实、可核验的运营账目。模拟计费、测试夹具与开发机开销不会伪装成真实收入或支出。当数据来源尚未接入时，我们展示空态与原因，而不是用示例数字装饰。</p>
        <div className={s.heroMeta}><span className="badge-like">截至 2026-12-22</span><span className="badge-like">尚未公开部署</span><span className="badge-like">尚无真实交易</span></div>
      </div></div></header>
      <div className="container"><div className={s.body}>
        <section className={s.section}>
          <h2>真实运营账目</h2>
          <div className={s.tableWrap}><table className={s.table}><thead><tr><th>项目</th><th>金额 / 状态</th><th>说明与数据来源</th></tr></thead>
            <tbody>{rows.map(([item, amount, note]) => <tr key={item}><td>{item}</td><td className={s.moneyCol}>{amount}</td><td>{note}</td></tr>)}</tbody>
          </table></div>
          <div className={s.note}>数据为空的原因：没有任何真实付款、合同、发票或银行流水，且没有生产基础设施。将来接入真实财务数据时，本页必须由可核验的账本/发票汇总生成，并注明币种、统计周期与汇率来源。</div>
        </section>
        <section className={s.section}>
          <h2>资金如何用于基础免费功能</h2>
          <ul className={s.bullets}>
            <li><strong>预期成本结构：</strong>若未来公开部署，主要成本预计是服务器/对象存储、域名、TLS、备份与监控，以及可选的 AI API 成本。当前没有真实数据，因此不编造金额。</li>
            <li><strong>收费结构：</strong>计划只对可选付费 AI 收取“官方实际 API 成本 × 1.2”的费用。基础本机分析永久免费。没有自动订阅、充值或隐藏费用。</li>
            <li><strong>模拟测试：</strong>开发测试使用的微额账本与模拟 Token 不会计入本页真实收入/支出。模拟结果永远带“模拟计费测试”标识。</li>
            <li><strong>未完成：</strong>正式收费前需要确认运营法律主体、联系/投诉渠道、适用地区、管辖、退款与税务处理，并由合格专业人员复核；详见<Link to="/legal/pricing">价格与计费草案</Link>。</li>
          </ul>
        </section>
        <section className={s.section}>
          <h2>数据最小化与广告</h2>
          <ul className={s.checklist}>
            <li>没有登录、没有广告网络、没有分析/追踪像素或跨站行为画像。</li>
            <li>原始视频与姿态关键点默认留在本机；付费 AI 只接收你确认过的结构化文本摘要。</li>
            <li>不使用素材或用户视频训练模型，不公开用户项目，不把知识库中待审核内容宣传为已授权教练标准。</li>
            <li>删除本地数据会移除浏览器数据库中的项目、视频与设置；已发出的 AI 请求不能撤回，请求结果可由你删除。</li>
            <li>未来若使用任何第三方字体、图片、模型、SaaS 或支付，将更新 <Link to="/legal/licenses">第三方许可清单</Link>。</li>
          </ul>
          <div className={s.ctaRow}><Link to="/legal/privacy" className={s.ctaPrimary}>阅读隐私草案</Link><Link to="/pricing" className={s.ctaSecondary}>看付费 AI 价格</Link></div>
        </section>
      </div></div>
    </>
  );
}
