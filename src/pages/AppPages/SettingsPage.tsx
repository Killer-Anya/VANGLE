import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '@/app/Icon';
import type { ModelTier, ThemePreference } from '@/types/domain';
import { useSettings } from '@/state/SettingsContext';
import { clearAllLocalData, storageEstimate } from '@/storage/db';
import { formatBytes } from '@/features/video/videoUtils';
import { detectCapabilities } from '@/features/pose/capabilities';
import { Button, Dialog, ErrorState, SegmentedControl, Select, Switch, useToast } from '@/design-system';
import s from './SettingsPage.module.css';

function DeviceInfo() {
  const [caps] = useState(detectCapabilities);
  const support = [
    ['WebAssembly', caps.webassembly], ['IndexedDB', caps.indexedDB], ['WebGL 2', caps.webgl2],
    ['WebGPU', caps.webgpu], ['视频帧回调', caps.rvfc], ['片段录制', caps.mediaRecorder], ['离线缓存', caps.serviceWorker],
  ] as const;
  return <dl className={s.facts}>
    {support.map(([label, enabled]) => <div key={label}><dt>{label}</dt><dd>{enabled ? '支持' : '未检测到'}</dd></div>)}
    <div><dt>逻辑核心</dt><dd>{caps.hardwareConcurrency ?? '未知'}</dd></div>
    <div><dt>设备内存估算</dt><dd>{caps.deviceMemoryGb ? caps.deviceMemoryGb + ' GB' : '未知'}</dd></div>
    <div><dt>浏览器类型</dt><dd>{caps.mobileUA ? '移动端' : '桌面端'}</dd></div>
  </dl>;
}

export function SettingsPage() {
  const { settings, loaded, loadedError, updateSettings } = useSettings();
  const { toast } = useToast();
  const [storage, setStorage] = useState<Awaited<ReturnType<typeof storageEstimate>>>(null);
  const [deviceOpen, setDeviceOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => { storageEstimate().then(setStorage).catch(() => setStorage(null)); }, []);
  const clearEverything = async () => {
    if (clearing) return;
    setClearing(true);
    try { await clearAllLocalData(); window.location.assign('/'); }
    catch (error) {
      setClearing(false);
      setConfirmClear(false);
      toast(error instanceof Error ? error.message : '清理失败，请关闭其他标签页后重试。', 'error');
    }
  };
  return <div className={s.page}>
    <header>
      <h1>设置</h1>
      <nav className={s.shortcuts} aria-label="相关页面">
        <Link to="/app/profile"><Icon name="edit" size={18}/>本机资料</Link>
        <Link to="/docs"><Icon name="file" size={18}/>使用指南</Link>
        <Link to="/app/library"><Icon name="book" size={18}/>知识库</Link>
      </nav>
    </header>
    <div className={s.content}>
      {loadedError && <ErrorState title="无法读取设置" message={loadedError} />}
      <fieldset className={s.section} disabled={!loaded}>
        <legend>外观</legend>
        <div className={s.row}>
          <span>主题</span>
          <SegmentedControl<ThemePreference> label="主题" value={settings.theme} onChange={(theme) => void updateSettings({ theme })}
            options={[{value:'system', label:'跟随系统'}, {value:'light', label:'浅色'}, {value:'dark', label:'深色'}]} />
        </div>
        <Switch checked={settings.reduceMotion} onChange={(reduceMotion) => void updateSettings({ reduceMotion })} label="减少动效" description="系统已开启减少动态效果时，自动生效。" />
      </fieldset>
      <fieldset className={s.section} disabled={!loaded}>
        <legend>动作分析</legend>
        <div className={s.columns}>
          <Select<ModelTier> label="默认姿态模型" value={settings.defaultModelTier} onChange={(defaultModelTier) => void updateSettings({defaultModelTier})}
            options={[{value:'lite',label:'Lite · 快速'}, {value:'standard',label:'Standard · 均衡'}, {value:'precision',label:'Precision · 精细'}]} />
          <Select label="默认分析采样率" value={String(settings.defaultSamplingFps)}
            onChange={(value) => void updateSettings({defaultSamplingFps:Number(value)})}
            options={[4,6,8,12,16,24].map((fps) => ({value:String(fps), label:fps + ' Hz'}))} />
        </div>
        <p>新分析使用这里的设置，已有记录保持不变。扣球和拦网建议用 Standard。手机算力有限可选 Lite。8–15 Hz 下，快速上举和起跳会临时增加采样。</p>
      </fieldset>
      <section className={s.section}>
        <h2>本机存储</h2>
        {storage?.quota ? <div className={s.usage}>
          <div className={s.row}><span>已用 {formatBytes(storage.usage)}</span><small>预计配额 {formatBytes(storage.quota)}</small></div>
          <meter min={0} max={storage.quota} value={storage.usage} aria-label="本机存储用量" />
        </div> : <p>暂时无法估算此浏览器的存储空间。</p>}
        <p>训练记录只存在当前浏览器。清理前请先导出 JSON 备份，并另存视频。备份文件不含视频。</p>
        <div className={s.row}>
          <Link className={s.link} to="/app/projects"><Icon name="review" size={17}/>管理训练记录</Link>
          <Button variant="danger" size="sm" onClick={() => setConfirmClear(true)}>清理本机数据</Button>
        </div>
        <details className={s.device} onToggle={(event) => setDeviceOpen(event.currentTarget.open)}>
          <summary>设备与浏览器支持<Icon name="down" size={16}/></summary>
          {deviceOpen && <DeviceInfo/>}
        </details>
      </section>
      <section className={s.section}>
        <h2>隐私与授权</h2>
        <p>绑骨在本机进行。付费 AI 默认关闭，每次使用前都需要你核对发送范围、授权并确认报价。</p>
        <nav className={s.links} aria-label="隐私与服务">
          <Link to="/app/intelligence">付费 AI</Link>
          <Link to="/legal/privacy">隐私说明</Link>
          <Link to="/legal/terms">使用条款</Link>
          <Link to="/legal/copyright">素材权利</Link>
        </nav>
      </section>
    </div>
    <Dialog open={confirmClear} onClose={() => { if (!clearing) setConfirmClear(false); }} title="清理全部本机数据？" size="sm"
      footer={<><Button variant="secondary" disabled={clearing} onClick={() => setConfirmClear(false)}>取消</Button>
        <Button variant="danger" loading={clearing} onClick={() => void clearEverything()}>确认清理全部</Button></>}>
      <div className={s.warning}><strong>此操作无法撤销。</strong>
        <p>将永久删除当前浏览器内的全部训练记录、视频副本、标注、AI 结果、资料和设置。请先备份记录和视频。</p>
        <p>设备相册中的原文件不会受到影响。应用和模型缓存可能保留。</p>
      </div>
    </Dialog>
  </div>;
}
