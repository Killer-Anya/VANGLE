import { Link } from 'react-router-dom';
import { EmptyState } from '@/design-system';
import c from '../appCommon.module.css';

export function TrainingPage() {
  return (
    <div className={c.page}>
      <div className={c.head}><div><span className={`eyebrow ${c.kicker}`}>Training / 训练与复盘</span><h1 className={c.title}>先理解，再练习。</h1><p className={c.lead}>训练计划、动作库和日历在 MVP 中尚未实现。这里明确标注状态，不用空壳假装已经拥有专属训练系统。</p></div></div>
      <EmptyState icon="◇" title="训练模块尚未开放" description="当前你可以完成一次动作分析、对照参考并导出指标；付费 AI 在可用时可给出练习方向，但只是辅助建议，不保证效果，也不替代合格教练。" action={<Link to="/app/studio" className={c.inlineLink}>回到工作台分析动作 →</Link>} />
      <section className={c.section}>
        <h2 className={c.sectionTitle}>已规划 / 未实现</h2>
        <div className={c.grid3}>
          <div className={c.card}><span className="eyebrow">Not implemented</span><h3>训练计划编辑器</h3><p>按日期、负荷、组次数与动作目标编排计划，并记录完成情况。目前没有训练处方或效果保证。</p></div>
          <div className={c.card}><span className="eyebrow">Not implemented</span><h3>动作库与视频对照</h3><p>需要经过授权、人工审核的动作示范与教学片段。当前没有可公开的分发许可，不把待审核索引当作示范动作。</p></div>
          <div className={c.card}><span className="eyebrow">Not implemented</span><h3>日历、提醒与复盘历史</h3><p>计划到训练日的映射、提醒和长期趋势尚未实现。已有项目的更新时间和指标 CSV 可作为手动复盘起点。</p></div>
        </div>
      </section>
      <div className={`${c.banner} ${c.bannerWarn}`}><span aria-hidden="true">!</span><div><strong>如果你现在正在训练：</strong>请优先遵循场馆安全要求与合格教练的指导。出现疼痛、眩晕、胸闷或受伤迹象时应停止并寻求医疗专业人员。VANGLE 不做医学诊断，不保证训练效果。</div></div>
    </div>
  );
}
