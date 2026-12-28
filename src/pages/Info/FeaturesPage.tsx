import { Link } from 'react-router-dom';
import { Icon } from '@/app/Icon';
import s from './InfoPage.module.css';

const features = [
  ['剪辑与选人', '从整场录像里剪出一次动作，选择扣球、接一传、拦网或发球。填入球衣号码，在片段起点点选球员胸腹部。号码用于回顾，系统不会自动读号。'],
  ['本机 3D 绑骨', '设备连续跟踪球员，估算 16 个身体点并计算髋中心。回放时可以切换原片、骨骼叠加和可旋转的 3D 骨架。'],
  ['角度分析', '左右肩、肘、髋、膝共 8 项角度。选一个关节，点曲线回看对应时刻。遮挡或识别不清时，角度会留空。'],
  ['训练回顾', '按球员和动作筛选记录，查看历次训练的关节角度变化。训练记录保存在当前浏览器，支持导出 3D 角度 CSV 和 JSON 备份。'],
  ['高级工作台', '手动标记事件、添加时间标注，按起跳或击球等时刻对齐参考视频。二维画面角与 3D 估算角需分开比较。'],
  ['可选 AI', '本机分析无需付费 AI。若服务启用，申请报价前须单独授权发送文字摘要，正式调用前还需确认。当前没有真实扣款。'],
];

export function FeaturesPage() {
  return <article className={s.manual}>
    <header className={s.manualHead}>
      <h1>功能一览</h1>
      <Link to="/" className={s.launch}>去分析 <Icon name="arrow" size={16}/></Link>
    </header>
    <div className={s.manualGrid}>
      <aside className={s.manualAside}>
        <h2>如何理解结果</h2>
        <p>单机位估算受拍摄角度、距离和遮挡影响。请先对照原片核实球员和关节位置。</p>
        <p>标准库目前为空。系统不评分，也不会根据标准给出纠正方案。知识库里的教学索引供查阅，不能当作测量标准。</p>
      </aside>
      <div className={s.chapters}>
        <ol className={s.instructions}>{features.map(([title, text], i) => (
          <li key={title} id={i === 4 ? 'compare' : undefined}>
            <span aria-hidden="true">0{i + 1}</span>
            <div><h2>{title}</h2><p>{text}</p></div>
          </li>
        ))}</ol>
        <div className={s.manualLinks}>
          <Link to="/docs">使用指南 <Icon name="right" size={15}/></Link>
          <Link to="/methodology">测量方法 <Icon name="right" size={15}/></Link>
          <Link to="/download">安装与离线使用 <Icon name="right" size={15}/></Link>
        </div>
      </div>
    </div>
  </article>;
}
