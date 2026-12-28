import { Link, useParams } from 'react-router-dom';
import { getLegalDoc, LEGAL_DOCS } from '@/content/legal';
import { EmptyState } from '@/design-system';
import s from './InfoPage.module.css';

export function LegalPage() {
  const { doc: slug } = useParams();
  const doc = getLegalDoc(slug);
  return (
    <>
      <div className="container" style={{ paddingTop: 34, paddingBottom: 30 }}>
        <div className={s.legalLayout}>
          <aside className={s.legalNav} aria-label="法律与治理文档">
            <span className="eyebrow" style={{ padding: '6px 9px' }}>Legal drafts</span>
            {LEGAL_DOCS.map((item) => <Link key={item.slug} to={`/legal/${item.slug}`} className={item.slug === slug ? s.active : ''}>{item.title.replace('（草案）', '')}</Link>)}
            <Link to="/transparency">运营透明度</Link>
            <Link to="/design-system">设计系统</Link>
          </aside>
          <article className={s.legalBody}>
            {!doc ? <EmptyState title="找不到这份文件" description="请检查链接，或从左侧选择一份草案。" action={<Link to="/legal/privacy" className={s.ctaPrimary}>隐私草案</Link>} /> : <>
              <header>
                <span className={`eyebrow ${s.kicker}`}>{doc.eyebrow}</span>
                <h1>{doc.title}</h1>
                <div className={s.legalMeta}><span>版本更新：{doc.updated}</span><span className="badge-like">草案 · 非法律审查</span><span className="badge-like">未公开部署/收费</span></div>
              </header>
              <div className={s.draftBanner}><strong>请先读这一句：</strong>本页是产品与合规草案，不是法律意见，也不是已生效的合同。运营主体、联系方式、地区、管辖、退款政策与第三方授权仍待确认；在专业审查完成前不会进行真实收费或公开运营。</div>
              <p className={s.sectionP}>{doc.summary}</p>
              {doc.sections.map((section) => (
                <section key={section.heading}><h2>{section.heading}</h2>
                  {section.paragraphs?.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
                  {section.bullets && <ul>{section.bullets.map((item, i) => <li key={i}>{item}</li>)}</ul>}
                </section>
              ))}
              <div className={`${s.note} ${s.accent}`}>本机剪辑、绑骨和回顾无需启用付费 AI。若主动申请 AI 报价，请先核对要发送的文字摘要。</div>
            </>}
          </article>
        </div>
      </div>
    </>
  );
}
