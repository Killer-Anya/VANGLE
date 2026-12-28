import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AIModelSelector, AngleArc, AthleteSelector, Badge, BottomSheet, Button, Checkbox, CompareCanvas, ConfidenceIndicator, Dialog, Drawer, EmptyState,
  ErrorState, FileDropzone, Input, JointMarker, MeasurementLabel, MetricCurve, MetricInspector, NumberInput, PhaseMarker, Playhead, PricingBreakdown, Progress, SegmentedControl,
  Select, Slider, SourceCitation, Switch, Tabs, TextArea, Timeline, TimelineTrack, Toast, ToggleButton, Tooltip, VideoCanvas, VideoTransport,
  createAthlete, recommendModelTier, useToast,
} from '@/design-system';
import type { EventType, KeyEvent, MetricId, MetricSample, ModelTier } from '@/types/domain';
import type { AIQuote } from '@/types/ai';
import { uid } from '@/utils/ids';
import s from './DesignSystemPage.module.css';

const TOKENS: Record<'dark' | 'light', Record<string, string>> = {
  dark: { bg: '#191A16', surface: '#25271F', raised: '#30332A', border: '#42463A', primary: '#D7A64D', secondary: '#929B5B', accent: '#CF7840', reference: '#8EAAB8', text: '#EEECE2', muted: '#A7AA9B', success: '#9BAE73', error: '#DB796C' },
  light: { bg: '#E9E7DC', surface: '#F5F3EB', raised: '#FAF8F0', border: '#D2D2C5', primary: '#92601C', secondary: '#626E3C', accent: '#AD582A', reference: '#547789', text: '#34372B', muted: '#666B5D', success: '#526B35', error: '#AD433B' },
};
const DEMO_EVENT_ORDER: EventType[] = ['approach-start', 'penultimate-contact', 'last-step-contact', 'takeoff', 'max-backswing', 'contact', 'first-landing', 'deceleration-end'];
const DEMO_EVENT_LABELS: Record<EventType, string> = { 'approach-start': '助跑开始', 'penultimate-contact': '倒数第二步触地', 'last-step-contact': '最后一步触地', takeoff: '离地', 'max-backswing': '最大引臂', contact: '击球', 'first-landing': '首次落地', 'deceleration-end': '缓冲结束' };
function makeDemoSamples(): Record<MetricId, MetricSample[]> {
  const ids: MetricId[] = ['leftElbow', 'rightElbow', 'leftShoulder', 'rightShoulder', 'leftHip', 'rightHip', 'leftKnee', 'rightKnee'];
  const base = [100, 92, 120, 115, 145, 140, 150, 146];
  return Object.fromEntries(ids.map((id, index) => [id, Array.from({ length: 33 }, (_, i) => {
    const time = i * 0.125; const missing = (i === 14 && index === 0) || (i === 15 && index === 4);
    const value = base[index] + Math.sin(i * 0.45 + index) * 26 + Math.cos(i * 0.19) * 11;
    return { time, value: missing ? null : Number(Math.min(179, Math.max(5, value)).toFixed(2)), confidence: missing ? 0.31 : 0.86 - (index % 3) * 0.05, reason: missing ? 'low-confidence' as const : undefined };
  })])) as unknown as Record<MetricId, MetricSample[]>;
}
function demoEvents(): KeyEvent[] {
  const times: Partial<Record<EventType, number>> = { 'approach-start': 0.25, 'penultimate-contact': 0.9, 'last-step-contact': 1.25, takeoff: 1.6, 'max-backswing': 1.95, contact: 2.2, 'first-landing': 3.0, 'deceleration-end': 3.52 };
  return DEMO_EVENT_ORDER.map((type) => ({ id: `demo-${type}`, type, time: times[type] ?? 0, createdAt: '2026-01-01T00:00:00.000Z' }));
}
function source(text: string) { return <code className={s.source}>{text}</code>; }
function demoQuote(): AIQuote {
  return {
    requestId: 'aiq_demo_only_not_a_real_quote', status: 'quoted', provider: 'deepseek', model: 'deepseek-flash', modelVersion: 'DeepSeek-V4.1-Flash-1214', displayName: 'DeepSeek V4.1 Flash',
    currency: 'USD', inputTypes: ['结构化文本（不含视频/图片/音频）'],
    estimatedInputTokens: 6800, maxInputTokens: 20000, estimatedOutputTokens: 1400, maxOutputTokens: 1400,
    estimatedApiCostMicros: 3720, estimatedPlatformFeeMicros: 744, estimatedTotalMicros: 4464, maxBudgetMicros: 7680, markupBps: 2000,
    rates: { cacheHitMicrosPerMillion: 6000, cacheMissMicrosPerMillion: 300000, outputMicrosPerMillion: 1200000 }, pricingPeriod: 'peak',
    pricingSource: 'https://api-docs.deepseek.com/quick_start/pricing/', pricingUpdatedAt: '2026-12-22T00:00:00Z', createdAt: '2026-01-01T00:00:00Z', expiresAt: '2026-01-01T00:10:00Z', simulated: true,
  };
}

export function DesignSystemPage() {
  const { toast } = useToast();
  const [theme, setTheme] = useState<'dark' | 'light'>('dark'); const [device, setDevice] = useState<'auto' | '390' | '768' | '1440'>('auto');
  const [loading, setLoading] = useState(false); const [disabled, setDisabled] = useState(false); const [progress, setProgress] = useState(62); const [slider, setSlider] = useState(8);
  const [dialogOpen, setDialogOpen] = useState(false); const [drawerOpen, setDrawerOpen] = useState(false); const [sheetOpen, setSheetOpen] = useState(false);
  const [tabs, setTabs] = useState<'metrics' | 'notes'>('metrics'); const [segment, setSegment] = useState<'analyze' | 'compare'>('analyze'); const [toggle, setToggle] = useState(true);
  const [inputValue, setInputValue] = useState('周三后排扣球'); const [numberValue, setNumberValue] = useState<number | null>(8); const [selectValue, setSelectValue] = useState<'lite' | 'standard' | 'precision'>('lite');
  const [check, setCheck] = useState(true); const [sw, setSw] = useState(false); const [modelAuto, setModelAuto] = useState(true); const [modelTier, setModelTier] = useState<ModelTier>('lite');
  const [athlete, setAthlete] = useState(() => createAthlete('演示运动员', 'right')); const [demoTime, setDemoTime] = useState(1.3);
  const recommended = useMemo(recommendModelTier, []); const samples = useMemo(makeDemoSamples, []); const events = useMemo(demoEvents, []); const quote = useMemo(demoQuote, []);
  const tokens = TOKENS[theme];
  return (
    <div className={s.page}>
      <header className={s.head}>
        <span className={`eyebrow`}>Design system / Canopy · Organic Precision</span>
        <h1>不是皮肤，<br />是<em>一套判断方式。</em></h1>
        <p>VANGLE 的设计语言从林冠的层叠、秋叶的琥珀与暮空的冷蓝出发，但服务于证据：等宽数字、清晰状态文字、克制的动效与可验证的触控目标。以下预览全部由真实的生产组件渲染；演示数据仅用于展示，不是真实运动员测量。</p>
      </header>
      <div className={s.toolbar} role="group" aria-label="预览参数">
        <div className={s.toolbarGroup}><span className={s.toolbarLabel}>预览主题</span><SegmentedControl<'dark' | 'light'> label="预览主题" value={theme} onChange={setTheme} options={[{ value: 'dark', label: 'Forest 深色' }, { value: 'light', label: 'Paper 浅色' }]} /></div>
        <div className={s.toolbarGroup}><span className={s.toolbarLabel}>预览宽度</span><SegmentedControl<'auto' | '390' | '768' | '1440'> label="预览设备宽度" value={device} onChange={setDevice} options={[{ value: 'auto', label: '自适应' }, { value: '390', label: '390 手机' }, { value: '768', label: '768 平板' }, { value: '1440', label: '1440 桌面' }]} /></div>
        <div className={s.paramGrid}><div className={s.paramBox}><Slider label="进度参数" value={progress} min={0} max={100} step={1} onChange={setProgress} valueText="%" /></div><div className={s.toolbarGroup}><span className={s.toolbarLabel}>按钮状态</span><div className={s.row}><Checkbox checked={loading} onChange={setLoading} label="加载中" /><Checkbox checked={disabled} onChange={setDisabled} label="禁用" /></div></div></div>
        <span className={s.toolbarHint}>主题只作用于下方预览框，不会覆盖你的应用设置。可切换 390/768/1440 宽度检查换行、触控目标与层级；页面不渲染假的真实数据。</span>
      </div>
      <div className={s.previewOuter}>
        <div className={s.previewFrame} style={{ width: device === 'auto' ? '100%' : `${device}px` }}>
          <div className={s.preview} data-theme={theme} data-testid="design-preview">
            <div className={s.previewInner}>
              <div className={s.previewHero}><span className="eyebrow">Canopy / Organic Precision</span><h2>先测量，<em>再解释。</em></h2><p>这是组件库预览，不是首页。颜色、字体、控件与专业组件都来自 <code>src/design-system</code> 的真实源码。</p></div>
              <div className={s.previewBody}>
                <div className={s.block}>
                  <div className={s.blockHead}><h3>01 · 颜色与字体 Tokens</h3>{source('src/styles/global.css')}</div>
                  <div className={s.swatches}>{(['bg', 'surface', 'raised', 'border', 'primary', 'secondary', 'accent', 'reference', 'text', 'muted', 'success', 'error'] as const).map((token) => <div key={token} className={s.swatch}><div className={s.chip} style={{ background: tokens[token] }} /><span>{token}<small>{tokens[token]}</small></span></div>)}</div>
                  <div className={s.typeSample}><div className="display" style={{ fontFamily: 'var(--font-display)', fontWeight: 560 }}>一帧，一次进步。</div><div className="body" style={{ color: 'var(--muted)', maxWidth: '62ch' }}>正文使用系统中文字体栈（PingFang SC / Microsoft YaHei 等），标题使用本地衬线系统字体。没有打包或复制授权不明的 SeasonInter；数字与时间使用等宽栈。<span style={{ color: 'var(--primary)', fontFamily: 'var(--font-mono)' }}> 128.45° · 00:04.62</span></div></div>
                </div>
                <div className={s.block}>
                  <div className={s.blockHead}><h3>02 · 基础控件 Button / IconButton / ToggleButton</h3>{source('src/design-system/components/Button/Button.tsx')}</div>
                  <div className={s.row}><Button loading={loading} disabled={disabled}>主按钮</Button><Button variant="secondary" loading={loading} disabled={disabled}>次按钮</Button><Button variant="outline" disabled={disabled}>描边</Button><Button variant="ghost" disabled={disabled}>Ghost</Button><Button variant="danger" disabled={disabled}>危险操作</Button></div>
                  <div className={s.row}><ToggleButton pressed={toggle} onPressedChange={setToggle}>骨骼图层</ToggleButton><ToggleButton pressed={!toggle} onPressedChange={(pressed) => setToggle(!pressed)}>参考骨骼</ToggleButton><ToggleButton pressed={false} onPressedChange={() => undefined} disabled>不可用</ToggleButton><span className={s.inlineCodeNote}>徽标与置信：</span><Badge tone="gold" dot>Calculated · 2D</Badge><Badge tone="green">分析完成</Badge><Badge tone="red">低置信</Badge><Badge tone="blue">参考 · 暮空蓝</Badge></div>
                  <div className={s.row}><Tabs options={[{ id: 'metrics', label: '测量', count: 8 }, { id: 'notes', label: '备注' }]} value={tabs} onChange={setTabs} label="示例标签页" /><SegmentedControl<'analyze' | 'compare'> label="工作模式示例" value={segment} onChange={setSegment} options={[{ value: 'analyze', label: '分析' }, { value: 'compare', label: '对比' }]} /><Tooltip label="这里是 Tooltip 提示；悬停或键盘聚焦显示。"><Button variant="ghost" size="sm">悬停看提示</Button></Tooltip></div>
                </div>
                <div className={s.block}>
                  <div className={s.blockHead}><h3>03 · 表单输入 Input / NumberInput / Slider / Select / Checkbox / Switch</h3>{source('src/design-system/components/Input/Input.tsx · Slider · Select · Checkbox · Switch')}</div>
                  <div className={s.stack}>
                    <Input label="项目名称" hint="输入聚焦时，快捷键不会触发播放。" value={inputValue} maxLength={80} onChange={(e) => setInputValue(e.target.value)} />
                    <div className={s.twoCol}><NumberInput label="采样率" value={numberValue} min={2} max={30} step={1} suffix="Hz" hint="可清空；失焦时夹紧范围。" onChange={setNumberValue} /><Select label="默认模型" value={selectValue} onChange={setSelectValue} options={[{ value: 'lite', label: 'Lite · 快速' }, { value: 'standard', label: 'Standard · 平衡' }, { value: 'precision', label: 'Precision · 精细但更慢' }]} hint="更高不保证更准确。" /></div>
                    <Slider label="示例滑块" value={slider} min={2} max={30} step={1} valueText=" Hz" onChange={setSlider} showTicks />
                    <Checkbox checked={check} onChange={setCheck} label="明确授权将结构化摘要发送给厂商" description="拒绝不影响基础功能；授权与付费确认分开。" />
                    <Switch checked={sw} onChange={setSw} label="减少动效" description="动效参数可被用户或系统偏好关闭；不依赖动画表达状态。" />
                    <TextArea label="项目备注" optional value={inputValue} maxLength={1200} onChange={(e) => setInputValue(e.target.value)} hint="演示用：不会上传或保存到服务器。" />
                  </div>
                </div>
                <div className={s.block}>
                  <div className={s.blockHead}><h3>04 · 状态与反馈</h3>{source('src/design-system/components/{Progress,EmptyState,ErrorState,FileDropzone,Toast}/')}</div>
                  <div className={s.twoCol}><div className={s.stack}><Progress value={progress} label="进度参数驱动" /><EmptyState title="还没有动作项目" description="导入一段你有权处理的本地视频，就可以开始第一次本机分析。" icon="◇" /><ErrorState title="视频没有导入" message="浏览器无法解码这个视频。请尝试 H.264/AAC 的 MP4 或 WebM。" code="VIDEO_DECODE_FAILED" onRetry={() => toast('演示：重试回调已触发', 'info')} /></div>
                    <div className={s.stack}><FileDropzone label="选择本地排球视频，或拖到这里" description="演示：不会读取文件，不上传" onFiles={(files) => toast(`演示收到文件：${files[0]?.name ?? '未知'}（未保存）`, 'info')} /><div className={s.row}><Button size="sm" variant="secondary" onClick={() => toast('这是一条成功 Toast：项目已保存在本机。', 'success')}>成功 Toast</Button><Button size="sm" variant="ghost" onClick={() => toast('这是一条信息 Toast；不会自动关闭得太快。', 'info')}>信息 Toast</Button></div><Toast message="独立 Toast 组件（由调用方控制）" tone="info" /><div className={s.row}><Button size="sm" variant="secondary" onClick={() => setDialogOpen(true)}>打开 Dialog</Button><Button size="sm" variant="ghost" onClick={() => setDrawerOpen(true)}>打开 Drawer</Button><Button size="sm" variant="ghost" onClick={() => setSheetOpen(true)}>打开 BottomSheet</Button></div></div></div>
                </div>
                <div className={s.block}>
                  <div className={s.blockHead}><h3>05 · 专业测量与时间轴（演示夹具，不是运动员数据）</h3>{source('src/design-system/components/{MetricInspector,MetricCurve,Timeline,VideoTransport}/')}</div>
                  <div className={s.row}><ConfidenceIndicator value={0.92} showNumber /><ConfidenceIndicator value={0.61} showNumber /><ConfidenceIndicator value={0.31} showNumber /><ConfidenceIndicator value={null} /></div>
                  <div className={s.metricDemo}>
                    <div className={s.demoCard}><div className={s.demoCardTitle}><span>MetricCurve · 左肘与右膝（演示）</span><span>0–180° 域</span></div><div className={s.curveBox}><MetricCurve samples={samples.leftElbow} markerTime={demoTime} ariaLabel="演示左肘曲线" /></div><div className={s.curveBox}><MetricCurve samples={samples.rightKnee} color="var(--reference)" markerTime={demoTime} ariaLabel="演示右膝曲线" /></div><p className={s.sectionNote}>断线表示 N/A；图表不插值。标记点是当前时间最接近的有效样本。</p></div>
                    <div className={s.demoCard}><MetricInspector samples={samples} currentTime={demoTime} samplingFps={8} title="演示二维测量" /></div>
                  </div>
                  <div className={s.timelineDemo}><div><Timeline currentTime={demoTime} clipStart={0} clipEnd={4} events={events} metricSamples={samples} onSeek={setDemoTime} fps={30} /></div></div>
                  <div className={s.row}><VideoTransport playing={false} onTogglePlay={() => toast('演示 Transport：这里不播放真实视频。', 'info')} currentTime={demoTime} duration={4} onStep={(direction) => setDemoTime((t) => Math.min(4, Math.max(0, t + direction / 30)))} nominalFps={30} playbackRate={1} onPlaybackRateChange={() => undefined} loop={false} onLoopChange={() => undefined} /><span className={s.inlineCodeNote}>当前演示时间 {demoTime.toFixed(2)} s</span></div>
                  <div className={s.row}><span className={s.inlineCodeNote}>SVG 基础件：</span><svg width="230" height="82" viewBox="0 0 230 82" role="img" aria-label="JointMarker 与 AngleArc 演示"><rect width="230" height="82" rx="10" fill="var(--sunken)" /><AngleArc cx={118} cy={42} radius={22} startAngle={-2.7} endAngle={-0.2} label="128°" /><JointMarker x={68} y={22} label="A" confidence={1} /><JointMarker x={118} y={42} label="B" confidence={1} selected /><JointMarker x={184} y={26} label="C" confidence={0.42} /></svg><div className={s.row}><MeasurementLabel name="左肘" value={128.4} /><MeasurementLabel name="右膝" value={null} /></div></div>
                </div>
                <div className={s.block}>
                  <div className={s.blockHead}><h3>06 · 专业业务组件（生产组件，真实用法见工作台）</h3>{source('src/design-system/components/{VideoCanvas,VideoPlayer,PoseOverlay,Timeline,TimelineTrack,Playhead,KeyframeMarker,PhaseMarker,CompareCanvas,AthleteSelector,AIModelSelector,AnalysisProgress,PricingBreakdown,PaidAnalysisDialog,SourceCitation,ConfidenceIndicator}/')}</div>
                  <div className={s.stack}><AIModelSelector auto={modelAuto} onAutoChange={setModelAuto} tier={modelTier} onTierChange={setModelTier} recommended={recommended} /><AthleteSelector value={athlete} onChange={setAthlete} compact /></div>
                  <div className={s.row}><SourceCitation source={{ id: 'demo-source', title: '演示限制说明（非真实知识来源）', sourceType: 'limitation', locator: '—', reviewStatus: 'pending' }} /></div>
                  <div className={s.stage}><div className={s.stageBg}>VideoCanvas 演示：真实视频与姿态叠加请到工作台查看</div></div>
                  <p className={s.sectionNote}>VideoCanvas 与 PoseOverlay 需要真实视频 Blob 与本机姿态模型；此处不造假视频或假关键点。下面是一个静态时间轴轨道、标记与播放头及一个演示报价，均明确标注为夹具。</p>
                  <div className={s.stage} style={{ height: 122, padding: 18, background: 'var(--surface)' }}><TimelineTrack label="阶段" height={68}><PhaseMarker left={12} width={38} label="助跑" tone="approach" /><span style={{ position: 'absolute', left: '52%', top: 0, display: 'block', width: '34%', height: 10 }}><PhaseMarker left={0} width={100} label="起跳" tone="jump" /></span><span style={{ position: 'absolute', left: '62%', top: 14, display: 'block', width: '25%', height: 10 }}><PhaseMarker left={0} width={100} label="击球" tone="hit" /></span><Playhead position={42} /></TimelineTrack></div>
                  <div className={s.twoCol}><div className={s.demoCard}><div className={s.demoCardTitle}><span>PricingBreakdown · 演示报价</span><span>非真实报价</span></div><PricingBreakdown quote={quote} /></div><CompareCanvas mode="overlay" current={<div style={{ height: 180, display: 'grid', placeItems: 'center', background: '#10130F', color: '#bbb9a9', fontSize: 11 }}>CompareCanvas 演示容器（非真实画面）</div>} /></div>
                </div>
                <div className={s.block}>
                  <div className={s.blockHead}><h3>07 · 使用代码与真实源路径</h3><span className={s.inlineCodeNote}>生产组件从 <code>@/design-system</code> 导入；样式全部是 CSS Modules。</span></div>
                  <pre className={s.code}>{`import { Button, Slider, MetricInspector } from '@/design-system';

<Button variant="primary" onClick={startAnalysis}>开始姿态分析</Button>
<Slider label="入点" min={0} max={duration} step={0.01}
  value={start} onChange={(v) => setStart(v)} format={(v) => v.toFixed(2) + ' s'} />
<MetricInspector samples={analysis.metrics} currentTime={currentTime}
  samplingFps={analysis.samplingFps} />`}</pre>
                  <ul className={s.pathList}>
                    {['Button', 'IconButton', 'ToggleButton', 'SegmentedControl', 'Tabs', 'Input', 'TextArea', 'NumberInput', 'Slider', 'Select', 'Checkbox', 'Switch', 'Tooltip', 'Badge', 'Progress', 'Dialog', 'Drawer', 'BottomSheet', 'Toast', 'EmptyState', 'ErrorState', 'FileDropzone', 'VideoPlayer', 'VideoCanvas', 'VideoTransport', 'PoseOverlay', 'JointMarker', 'AngleArc', 'MeasurementLabel', 'Timeline', 'TimelineTrack', 'Playhead', 'KeyframeMarker', 'PhaseMarker', 'MetricCurve', 'MetricInspector', 'AthleteSelector', 'CompareCanvas', 'AnalysisProgress', 'AIModelSelector', 'PricingBreakdown', 'PaidAnalysisDialog', 'SourceCitation', 'ConfidenceIndicator'].map((name) => <li key={name}><span>{name}</span><code>src/design-system/components/{name}/{name}.tsx</code><code>src/design-system/components/{name}/{name}.module.css</code></li>)}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className={s.row}><Link to="/app/studio" className={s.inlineCodeNote}>去工作台看真实组件 →</Link><Link to="/docs" className={s.inlineCodeNote}>文档索引 →</Link><span className={s.inlineCodeNote}>设计系统页面可从生产构建路由排除；本 MVP 保留供审阅。</span></div>

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="Dialog 示例" description="原生 dialog 提供焦点管理、Esc 关闭与遮罩。" size="sm" footer={<><Button variant="secondary" onClick={() => setDialogOpen(false)}>取消</Button><Button onClick={() => { setDialogOpen(false); toast('已确认（演示）', 'success'); }}>确认</Button></>}><p className={s.sectionNote}>关闭后焦点应回到触发按钮。点击遮罩或 Esc 也可以关闭。</p></Dialog>
      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Drawer 示例" description="侧边面板，移动端宽度受限。"><p className={s.sectionNote}>Drawer 可用于详情检查；Studio 的移动端检查器采用可拖拽 BottomSheet，而不是把桌面三栏强行压缩成手机布局。</p></Drawer>
      <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="BottomSheet 示例"><p className={s.sectionNote}>按住顶部把手向下拖动超过 110px，或点击遮罩 / Esc 关闭。触控把手区域、安全区底部内边距均真实实现。打开后可用键盘 Tab 在面板内导航。</p></BottomSheet>
    </div>
  );
}
