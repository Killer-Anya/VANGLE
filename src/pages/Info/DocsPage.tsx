import { Link } from 'react-router-dom';
import { Icon } from '@/app/Icon';
import s from './InfoPage.module.css';

const steps = [
  ['剪出一次动作', '导入整场录像，拖动「全场」进度条找到回合。拖动橙色手柄，保留准备、触球和收势。长视频默认选 8 秒，每段最长 30 秒。起点和终点也可以直接输入分秒。'],
  ['选动作和球员', '选择扣球、接一传、拦网或发球，填入球衣号码。在片段第一帧点选球员胸腹部，按住拖动可以微调。号码只用于归档，系统不会自动读号。'],
  ['开始绑骨', '点「开始绑骨」，设备会在本机连续跟踪这名球员，估算关节的三维位置。首次使用需要加载模型。处理时请保持页面在前台，必要时可暂停后继续。'],
  ['核对动作', '切到「骨骼叠加」，先确认骨架跟着正确的球员移动。切到「3D 骨架」后拖动旋转。选一个关节，点角度曲线或最小、最大值，慢放回看对应时刻。'],
  ['回顾训练', '在「训练回顾」里选择球员号码、动作和关节。点趋势线上的圆点，回到当次录像。尽量比较同一机位、相近动作阶段的画面，角度增大或减小都不能单独说明进步。'],
];

function CameraDiagram() {
  return <svg viewBox="0 0 284 142" className={s.sketch} aria-hidden="true" fill="none" strokeWidth="1.8" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 6H283M1 122H283M40 6V122M244 6V122" stroke="var(--border)" />
    <path d="M138 106L60 72L101 25Z" fill="var(--accent)" fillOpacity=".1" stroke="none" />
    <path d="M91 60H222" strokeDasharray="4 6" opacity=".45" />
    <path d="M91 60L141 60A50 50 0 0 1 126.36 95.36Z" fill="var(--accent)" fillOpacity=".12" stroke="none"/>
    <path d="M141 60A50 50 0 0 1 126.36 95.36 M91 60L138 107" stroke="var(--accent)" strokeWidth="2.4" />
    <rect x="80" y="37" width="22" height="46" rx="11" fill="var(--surface)" strokeWidth="2.5" />
    <circle cx="91" cy="60" r="13" fill="var(--primary)" />
    <path d="M108 55L113 60 108 65" />
    <text x="149" y="84" fill="currentColor" fontSize="16" stroke="none" fontWeight="660">45°</text>
    <g transform="translate(149 118) rotate(45)" strokeWidth="2.1">
      <path d="M-7 -5 -14 -10V10L-7 5Z" fill="var(--surface)" />
      <rect x="-5" y="-9" width="23" height="18" rx="4" fill="var(--surface)"/>
    </g>
  </svg>;
}

export function DocsPage() {
  return <article className={s.manual}>
    <header className={s.manualHead}>
      <h1>使用指南</h1>
      <Link to="/" className={s.launch}>去分析 <Icon name="arrow" size={16}/></Link>
    </header>
    <div className={s.manualGrid}>
      <aside className={s.manualAside}>
        <h2>怎么拍更清楚</h2>
        <CameraDiagram />
        <p>从球员斜前方或斜后方约 45° 试拍。优先避开球网和队友的遮挡，起跳后手腕和落地时双脚都要在画面内。</p>
        <p>可从 1080p 开始，没有硬性分辨率要求。球员在画面里太小，单纯提高分辨率也难看清。尽量靠近、固定机位，少变焦。</p>
      </aside>
      <div className={s.chapters}>
        <ol className={s.instructions}>
          {steps.map(([title, text], i) => <li key={title}>
            <span aria-hidden="true">0{i + 1}</span><div><h2>{title}</h2><p>{text}</p></div>
          </li>)}
        </ol>
        <section className={s.answers}>
          <h2>常见问题</h2>
          <details>
            <summary>跟错人或角度缺失怎么办？</summary>
            <p>先找到胸腹部清楚、与其他球员分开的起点。绑骨完成后，展开「测量说明与更多工具」，选「另选球员或片段」。换过起点请重新点选。遮挡或置信度不足时角度留空。</p>
            <Link to="/methodology">查看 3D 测量方法 <Icon name="right" size={15}/></Link>
          </details>
          <details>
            <summary>为什么没有评分和标准差值？</summary>
            <p>目前标准库留空。系统只展示你的测量和历史变化，暂不提供标准角度差、动作评分或基于标准的纠正方案。</p>
          </details>
          <details>
            <summary>视频和训练记录怎么备份？</summary>
            <p>视频和记录保存在当前浏览器。剪辑后会尽量单独保存静音片段，长边最多 1920 像素，最高 30 帧每秒。原文件不变。若浏览器无法提取片段，可以选择保留整段，但会多占用本机空间。</p>
            <p>点「导出」，分别保存 JSON 备份和对应视频。换设备后从「训练回顾」导入备份，再关联视频。3D 角度 CSV 适合用表格查看，不能恢复整个项目。</p>
            <Link to="/legal/privacy">查看数据处理说明 <Icon name="right" size={15}/></Link>
          </details>
          <details>
            <summary>高级工作台和可选 AI 在哪里？</summary>
            <p>展开「测量说明与更多工具」，点「二维标注、参考对比与可选 AI」。可以手动标记事件、对齐参考视频、导出叠加画面的 PNG。二维投影角与 3D 估算角需分开比较。</p>
            <p>付费 AI 默认关闭。本机绑骨无需调用 AI 服务。若启用，授权后点「查看报价」会先将文字摘要发到网关，再由你决定是否确认。模拟计费不会扣款。</p>
            <Link to="/pricing">查看计费说明 <Icon name="right" size={15}/></Link>
          </details>
          <details>
            <summary>电脑上可以用哪些快捷键？</summary>
            <p>回放时按空格播放或暂停，用左右方向键切换采样时刻。焦点在输入框或按钮上时，先点空白处。</p>
            <p>在高级工作台，按 M 标记事件，B 切换骨骼，F 切换最大化，Ctrl 或 ⌘ 加 S 保存。I 和 O 用于设置起止位置，重新裁剪会重置关联的测量和标注。</p>
          </details>
        </section>
        <div className={s.manualLinks}>
          <Link to="/methodology">测量方法 <Icon name="right" size={15}/></Link>
          <Link to="/download">安装与离线使用 <Icon name="right" size={15}/></Link>
          <Link to="/app/projects">训练回顾 <Icon name="right" size={15}/></Link>
        </div>
      </div>
    </div>
  </article>;
}
