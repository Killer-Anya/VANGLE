import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button, Dialog } from '@/design-system';
import { Icon } from '@/app/Icon';
import { useSettings } from '@/state/SettingsContext';
import {
  formatBytes,
  isLikelyVideoFile,
  readVideoMetadata,
  type VideoMetadata,
} from '@/features/video/videoUtils';
import { isQuotaError, listSummaries } from '@/storage/db';
import { projectUrl, recordedAt, ACTIONS } from '../Motion/motion';
import { saveMotion } from '../Motion/saveMotion';
import type { ClipDraft } from '../Motion/ClipEditor';
import { Plays } from './Plays';
import s from './HomePage.module.css';

const ClipEditor = lazy(() => import('../Motion/ClipEditor').then((m) => ({ default: m.ClipEditor })));

import { Flight } from './Flight';

export function HomePage() {
  const { settings, loaded } = useSettings();
  const navigate = useNavigate();
  const { key } = useLocation();
  useEffect(() => {
    setSource(null);
    setError(null);
  }, [key]);
  const picker = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [source, setSource] = useState<{ file: File; meta: VideoMetadata } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [fallback, setFallback] = useState<ClipDraft | null>(null);
  const [recent, setRecent] = useState<Array<{
    title: string; path: string; date: string; status: string;
  }>>([]);
  const controller = useRef<AbortController | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    listSummaries((p) => ({
      title: p.motion ? '#' + p.motion.number + ' · ' + ACTIONS[p.motion.action] : p.name,
      path: projectUrl(p),
      date: p.updatedAt,
      status: p.analysis?.status === 'complete' ? '回放' : p.analysis?.status === 'partial' ? '继续分析' : '待分析',
    }))
      .then((rows) => {
        if (alive.current) setRecent(rows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3));
      })
      .catch(() => {});
    return () => {
      alive.current = false;
      controller.current?.abort();
    };
  }, []);
  async function choose(file?: File) {
    if (!file || reading) return;
    setError(null);
    if (!isLikelyVideoFile(file) || !file.size) {
      setError('请选择能正常播放的 MP4、MOV 或 WebM 视频。');
      return;
    }
    setReading(true);
    try {
      const meta = await readVideoMetadata(file);
      setSource({ file, meta });
      window.scrollTo(0, 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取视频失败，请换一个文件。');
    } finally {
      setReading(false);
    }
  }
  async function submit(draft: ClipDraft, keepOriginal = false) {
    if (!source || controller.current) return;
    setError(null);
    setFallback(null);
    const task = new AbortController();
    controller.current = task;
    const { signal } = task;
    const extract = !keepOriginal && (draft.start > 0 || draft.end < source.meta.duration - 0.001);
    setProgress(extract ? 0 : 1);
    try {
      let file = source.file;
      if (extract) {
        try {
          const { extractClip } = await import('@/features/video/extractClip');
          file = await extractClip(file, draft.start, draft.end, { signal, onProgress: setProgress });
        } catch (e) {
          if (!signal.aborted) setFallback(draft);
          return;
        }
      }
      if (signal.aborted) return;
      setProgress(1);
      const project = await saveMotion(file, draft, settings, extract, signal);
      if (!signal.aborted) navigate(projectUrl(project), { state: { startRig: true } });
    } catch (e) {
      if (!signal.aborted)
        setError(
          isQuotaError(e)
            ? '本机空间不足，请释放空间或缩短片段。'
            : e instanceof Error
              ? e.message
              : '保存片段失败。',
        );
    } finally {
      controller.current = null;
      setProgress(null);
    }
  }
  if (source)
    return (
      <Suspense fallback={<div className={s.loading}>正在准备剪辑…</div>}>
        <ClipEditor
          {...source}
          busy={progress !== null}
          error={error}
          onCancel={() => {
            setSource(null);
            setError(null);
          }}
          onSubmit={(draft) => void submit(draft)}
        />
        <Dialog
          open={progress !== null}
          title={progress === 1 ? '正在保存片段' : '正在提取片段'}
          hideClose
          onClose={() => {
            if (progress !== 1) controller.current?.abort();
          }}
          size="sm"
          footer={
            progress !== 1 ? (
              <Button variant="ghost" onClick={() => controller.current?.abort()}>
                取消
              </Button>
            ) : undefined
          }
        >
          <div className={s.help}>
            <progress value={progress ?? 0} max={1} />
            <p>保存在本机，原文件不会改变。请保持页面打开。</p>
          </div>
        </Dialog>
        <Dialog
          open={!!fallback}
          title="无法单独保存片段"
          onClose={() => setFallback(null)}
          size="sm"
          footer={
            <>
              <Button variant="ghost" onClick={() => setFallback(null)}>
                返回剪辑
              </Button>
              <Button onClick={() => fallback && void submit(fallback, true)}>保留整段并继续</Button>
            </>
          }
        >
          当前浏览器未能生成可回放的短片。可以在本机保留整段视频（{formatBytes(source.file.size)}
          ），只分析选中的时间范围。
        </Dialog>
      </Suspense>
    );
  return (
    <div className={s.home}>
      <section
        className={s.hero}
        data-drag={drag}
        onDragOver={(e) => {
          e.preventDefault();
          if (e.dataTransfer.types.includes('Files')) setDrag(true);
        }}
        onDragLeave={(e) => {
          if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDrag(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (e.dataTransfer.files.length > 1) setError('一次请选择一个视频。');
          else void choose(e.dataTransfer.files[0]);
        }}
      >
        <Flight />
        <div className={s.copy}>
          <div className={s.tag} lang="en">
            <i />
            Volleyball Motion
          </div>
          <h1>排球动作分析</h1>
          <p>用 3D 回放看清每一次起跳和挥臂。</p>
          <div className={s.action}>
            <input
              hidden
              type="file"
              ref={picker}
              data-testid="new-project-video-input"
              accept="video/*,.mp4,.webm,.mov,.m4v"
              onChange={(e) => {
                void choose(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button
              size="lg"
              icon={<Icon name="upload" size={22} />}
              className={s.importButton}
              onClick={() => picker.current?.click()}
              loading={reading}
              disabled={!loaded}
            >
              {reading ? '正在读取…' : '导入视频'}
            </Button>
            <Link to="/app/demo?clip=spike" className={s.example}>
              <Icon name="play" size={16} />
              查看示例
            </Link>
          </div>
        </div>
        <div className={s.local}>
          <Icon name="lock" size={16} />
          视频仅在本机处理<span>可直接拖入录像</span>
        </div>
        {drag && (
          <div className={s.drop}>
            <Icon name="upload" size={42} />
            松开以导入视频
          </div>
        )}
      </section>
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      {recent.length > 0 && (
        <section className={s.section} aria-labelledby="recent-title">
          <header>
            <h2 id="recent-title">最近训练</h2>
            <Link to="/app/projects">
              全部记录 <Icon name="right" size={15} />
            </Link>
          </header>
          <div className={s.recent}>
            {recent.map((item) => (
              <Link key={item.path} to={item.path}>
                <span className={s.resume}><Icon name={item.status === '回放' ? 'play' : 'focus'} size={17} /></span>
                <div>
                  <strong>{item.title}</strong>
                  <small>{recordedAt(item.date)}</small>
                </div>
                <span className={s.status}>{item.status}</span>
                <Icon name="right" size={15} />
              </Link>
            ))}
          </div>
        </section>
      )}
      <Plays />
    </div>
  );
}
