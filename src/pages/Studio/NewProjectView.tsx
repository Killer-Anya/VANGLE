import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Athlete } from '@/types/domain';
import { useSettings } from '@/state/SettingsContext';
import { isQuotaError } from '@/storage/db';
import { createProjectFromFile } from '@/features/projects/projectStore';
import { formatBytes, formatDuration, readVideoMetadata, VideoDecodeError, type VideoMetadata } from '@/features/video/videoUtils';
import { createAthlete } from '@/design-system/components/AthleteSelector';
import { AthleteSelector, Button, ErrorState, FileDropzone, Input } from '@/design-system';
import s from './Studio.module.css';

export function NewProjectView() {
  const navigate = useNavigate(); const { settings, loaded } = useSettings();
  const [projectName, setProjectName] = useState('');
  const [athlete, setAthlete] = useState<Athlete>(() => createAthlete('', 'right'));
  const [file, setFile] = useState<File | null>(null); const [meta, setMeta] = useState<VideoMetadata | null>(null);
  const [metaBusy, setMetaBusy] = useState(false); const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const defaultsApplied = useRef(false);
  useEffect(() => {
    if (!loaded || defaultsApplied.current) return;
    defaultsApplied.current = true;
    setAthlete({ ...createAthlete(settings.defaultAthleteName, settings.defaultHand), level: settings.defaultAthleteLevel, position: settings.defaultAthletePosition });
  }, [loaded, settings]);
  const chooseFiles = async (files: File[]) => {
    const next = files[0]; if (!next) return;
    setFileError(null); setError(null); setFile(null); setMeta(null); setMetaBusy(true);
    try { const info = await readVideoMetadata(next); setFile(next); setMeta(info); }
    catch (e) { setFileError(e instanceof VideoDecodeError || e instanceof Error ? e.message : '无法读取这个视频。'); }
    finally { setMetaBusy(false); }
  };
  const create = async () => {
    if (!file || !meta || busy) return;
    setBusy(true); setError(null);
    try { const project = await createProjectFromFile({ file, projectName, athlete }); navigate(`/app/studio/${project.id}`); }
    catch (e) {
      setError(isQuotaError(e) ? { code: 'STORAGE_QUOTA', message: '浏览器本地存储空间不足，无法保存这段视频。请释放站点存储空间，或选择更短的本地测试片段后重试；原文件没有被修改。' } : { code: (e as { code?: string }).code, message: e instanceof Error ? e.message : '保存项目失败，请重试。' });
    } finally { setBusy(false); }
  };
  return (
    <div className={s.newPage}>
      <header className={s.newHead}>
        <span className={`eyebrow`}>New project / 新建一次动作分析</span>
        <h1 className={s.newTitle}>把一段扣球，<br />变成可复核的证据。</h1>
        <p className={s.newLead}>先选择一段你有权处理的本地视频。导入只在本机进行，不上传、不同步，也不需要登录。视频保存到浏览器 IndexedDB 后，下一步再裁剪出一次完整动作并开始姿态分析。</p>
      </header>
      <div className={s.newGrid}>
        <section className={s.newForm} aria-label="新建项目表单">
          <Input label="项目名称（可选）" placeholder="例如：周三后排扣球 · 第 3 组；留空会使用视频文件名" value={projectName} maxLength={80} onChange={(e) => setProjectName(e.target.value)} hint="项目名称只保存在本机；导出 JSON 时会包含它，请不要写敏感信息。" />
          <AthleteSelector value={athlete} onChange={setAthlete} />
          <FileDropzone accept="video/*,.mp4,.mov,.m4v,.webm" label={metaBusy ? '正在读取视频元数据…' : '选择本地排球视频，或拖到这里'} description="MP4 (H.264) / WebM 等浏览器可解码格式 · 只导入一个文件 · 原文件不会被修改" onFiles={(files) => void chooseFiles(files)} disabled={metaBusy || busy} inputTestId="new-project-video-input" />
          {fileError && <ErrorState title="视频没有导入" message={fileError} code="VIDEO_DECODE_FAILED" />}
          {file && meta && <div className={s.fileSummary}><span>已选择 <strong>{file.name}</strong> · {formatBytes(file.size)} · {formatDuration(meta.duration)} · {meta.width}×{meta.height}</span><span className="badge-like">解码检测通过</span></div>}
          {error && <ErrorState title="没有创建项目" message={error.message} code={error.code} onRetry={() => void create()} retryLabel="重试保存" />}
          <div className={s.newActions}>
            <Button onClick={() => void create()} disabled={!file || !meta || metaBusy} loading={busy}>{busy ? '正在保存到本机…' : '创建项目并进入工作台'}</Button>
            <Link to="/app/projects" style={{ color: 'var(--muted)', fontSize: 12 }}>返回项目库</Link>
          </div>
        </section>
        <aside className={s.newAside}>
          <div className={s.asideCard}><h3>接下来会发生什么</h3><ul><li>项目与视频保存到本机 IndexedDB；没有云端副本。</li><li>在工作台裁剪出一次完整动作，选择模型与采样率，再手动点击“开始姿态分析”。</li><li>模型首次使用某档需要联网下载（Lite 约 5.5 MB）；姿态推理只在本机进行。</li><li>逐帧解码、角度与置信会保留；低置信或遮挡显示 N/A，不编造数值。</li><li>项目自动保存；可导出 JSON 备份、指标 CSV 和带叠加的当前帧 PNG。</li></ul></div>
          <div className={s.asideCard}><h3>上传前的三个确认</h3><ul><li>你拥有处理这段视频的合法权利；如画面中有其他人、旁观者或未成年人，已取得必要授权。</li><li>你了解二维画面角不是三维测量，结果不用于医学诊断，也不保证训练效果。</li><li>浏览器可能清理本地存储；请保留原视频，并在完成后导出项目备份。</li></ul><p style={{ marginTop: 9 }}>查看 <Link to="/legal/privacy" target="_blank" rel="noopener noreferrer">隐私草案</Link> 与 <Link to="/legal/disclaimer" target="_blank" rel="noopener noreferrer">运动免责声明</Link>。</p></div>
          <div className={s.asideCard}><h3>技术提醒</h3><p>推荐使用支持 WebAssembly 与 IndexedDB 的现代桌面浏览器（Chromium 系已验证范围见 TEST_REPORT）。部分 iPhone/iPad 浏览器会暂停后台推理、限制存储或在尺寸变化时重载视频；不承诺后台完成或 60FPS。模型权重未下载时，分析会明确报错并提示修复。</p></div>
        </aside>
      </div>
    </div>
  );
}
