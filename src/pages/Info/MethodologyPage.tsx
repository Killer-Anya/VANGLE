import { Link } from 'react-router-dom';
import { Icon } from '@/app/Icon';
import s from './InfoPage.module.css';

const rows = [
  ['肘', '肩 · 肘 · 腕'],
  ['肩', '肘 · 肩 · 髋'],
  ['髋', '肩 · 髋 · 膝'],
  ['膝', '髋 · 膝 · 踝'],
];

export function MethodologyPage() {
  return <article className={s.manual}>
    <header className={s.manualHead}>
      <h1>测量方法</h1>
      <Link to="/docs" className={s.launch}>使用指南 <Icon name="right" size={16}/></Link>
    </header>
    <div className={s.manualGrid}>
      <aside className={s.manualAside}>
        <h2>8 个关节角度</h2>
        <p>左右各 4 项。每项取同一侧的三个点，中间的点是角的顶点。</p>
        <dl className={s.jointTable}>{rows.map(([joint, chain]) => <div key={joint}><dt>{joint}角</dt><dd>{chain}</dd></div>)}</dl>
        <p>例如，肩、肘、腕越接近一条直线，伸直时的肘角越接近 180°。</p>
      </aside>
      <div className={s.chapters}>
        <section>
          <h2>系统怎么跟住同一个人？</h2>
          <p>你在起点画面点选球员的胸腹部。设备上的姿态模型结合这个位置、躯干比例和连续运动寻找目标。球衣号码由你填写，只用于归档，不参与图像识别。</p>
          <p>球员交叉、快速转身或长时间被遮挡，都可能造成跟踪中断或跟错人。先看「骨骼叠加」核对位置，再看角度。</p>
        </section>
        <section>
          <h2>3D 骨架从哪里来？</h2>
          <p>设备通过 LiteRT.js 在本机 CPU 上运行姿态模型。每个采样时刻，模型直接预测 16 个身体点，分别是左右肩、肘、腕、髋、膝、踝、脚跟和前脚掌。再取两侧髋部的中点作为髋中心，共 17 个点。新骨架记录不采集头部和手指的关键点。</p>
          <p>模型根据单机位录像估算深度。旋转骨架可以换角度观察姿态，但不能还原被遮挡的真实细节，也无法据此精确测量跳高、球速或关节受力。</p>
        </section>
        <section>
          <h2>为什么骨架在动，曲线却有空白？</h2>
          <p>回放会平滑短时抖动，在相邻有效姿态之间过渡。角度曲线使用通过可见性、几何和连续性检查的三维坐标计算，不用平滑后的画面补数。</p>
          <p>三个点中任何一个缺失、置信度低于 0.5 或无法形成夹角，该时刻的角度就留空。「有效」表示能算出该角度的采样占比，不代表准确率。</p>
        </section>
        <section>
          <h2>怎样比较两次训练？</h2>
          <p>训练回顾按球衣号码、球员称呼和动作分组。趋势图取最近最多 10 次有效记录中该关节的片段最大角度。每段至少需 3 个有效角度值，且有效比例达到一半。疑似跟错人或持续失去跟踪的片段，整段不纳入趋势。</p>
          <p>最大角度可能出现在触球之前或之后。点开两次录像，核对动作阶段和机位是否一致。角度差只说明数值变化。标准库暂为空，不给动作打分，也不保证测量准确或训练效果。</p>
        </section>
        <section>
          <h2>高级工作台有什么不同？</h2>
          <p>高级工作台按视频画面中的二维坐标计算投影角，可手动标记事件、同步参考视频。相机方向和透视会影响二维数值，请避免拿它和 3D 角度直接相减。</p>
          <p>本机处理不依赖付费 AI。可选 AI 使用你授权的文字摘要，可能给出错误解释。请以原片和实际训练情况为准。</p>
        </section>
        <div className={s.manualLinks}>
          <Link to="/">动作分析 <Icon name="right" size={15}/></Link>
          <Link to="/legal/privacy">隐私说明 <Icon name="right" size={15}/></Link>
          <Link to="/pricing">可选 AI 与费用 <Icon name="right" size={15}/></Link>
        </div>
      </div>
    </div>
  </article>;
}
