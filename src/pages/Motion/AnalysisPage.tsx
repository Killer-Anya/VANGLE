import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button, Dialog, Progress, useToast } from '@/design-system';
import { Icon } from '@/app/Icon';
import { getProject, getVideo, putProject } from '@/storage/db';
import { DEFAULT_COMPARE, type Project, type VideoBlobRecord, type MetricId } from '@/types/domain';
import { nowIso, uid } from '@/utils/ids';
import { useSettings } from '@/state/SettingsContext';
import { runPoseAnalysis } from '@/features/pose/poseEngine';
import { downloadBlob, exportProjectJson, safeFilename } from '@/features/projects/exportUtils';
import { ACTIONS, clock, projectUrl, recordedAt } from './motion';
import { worldCSV } from './angles3d';
import { ClipEditor, type ClipDraft } from './ClipEditor';
import { Replay } from './Replay';

import { preferredMetric } from './angles3d';
import { measureSeries } from './Measurements';
import s from './Analysis.module.css';

type Source = { project: Project; video: VideoBlobRecord; url: string };
export function AnalysisPage() {
  const { projectId = '' } = useParams();
  return <LoadAnalysis key={projectId} id={projectId} />;
}

function LoadAnalysis({ id }: { id: string }) {
  const [source, setSource] = useState<Source | null>(null);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const { loaded } = useSettings();
  useEffect(() => {
    let active = true,
      url = '';
    (async () => {
      const project = await getProject(id);
      if (!project?.motion) throw new Error('找不到这条训练记录。请在保存它的浏览器里打开。');
      const video = await getVideo(project.current.videoId);
      if (!active) return;
      if (!video) {
        setMissing(true);
        setError('这份备份不含视频。请重新关联保存时的片段，再查看回放。');
        return;
      }
      url = URL.createObjectURL(video.blob);
      setSource({ project, video, url });
    })().catch((e) => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  if (error)
    return (
      <section className={s.message} role="alert">
        <p>{error}</p>
        {missing && <Link to={'/app/studio/' + id}>关联视频</Link>}
        <Link to="/app/projects">返回训练回顾</Link>
      </section>
    );
  if (!source || !loaded) return <p className={s.message}>正在打开片段…</p>;
  return <Analysis source={source} />;
}

function Analysis({ source }: { source: Source }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { settings } = useSettings();
  const { toast } = useToast();
  const [project, setProject] = useState(source.project);
  const { analysis, current: media } = project;
  const { number, action, target } = project.motion!;
  const { start, end } = media;
  const video = useRef<HTMLVideoElement>(null);
  const task = useRef<AbortController | null>(null);
  const auto = useRef(!!location.state?.startRig);
  const mounted = useRef(true);
  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState('');
  const [progress, setProgress] = useState(0);
  const [justBound, setJustBound] = useState(false);
  const [editing, setEditing] = useState<File | null>(null);
  const [exporting, setExporting] = useState(false);
  const [note, setNote] = useState(project.notes);
  const finished = analysis?.status === 'complete' && !running;
  const params = new URLSearchParams(location.search);
  const joint = params.get('metric') as MetricId;
  const peak = params.get('peak');
  const series = useMemo(() => (analysis?.status === 'complete' ? measureSeries(analysis) : []), [analysis]);
  const preferred = preferredMetric(action, project.athlete.hand);
  const selected = useMemo(() => {
    if (joint && series.some((m) => m.id === joint)) return joint;
    if (series.some((m) => m.id === preferred && m.summary.coverage >= 0.5)) return preferred;
    return [...series].sort((a, b) => b.summary.coverage - a.summary.coverage)[0]?.id ?? preferred;
  }, [series, preferred, joint]);
  const modeLabel = analysis?.status === 'partial' ? '继续绑骨' : '开始绑骨';
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      task.current?.abort();
    };
  }, []);
  async function bind() {
    const v = video.current;
    if (!v || !ready || task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setError('');
    setStep('正在准备模型');
    setRunning(true);
    setStopping(false);
    setProgress(0);

    const fps = analysis?.samplingFps ?? settings.defaultSamplingFps;
    const tier = analysis?.modelTier ?? settings.defaultModelTier;
    try {
      const result = await runPoseAnalysis({
        video: v,
        videoId: media.videoId,
        width: media.width,
        height: media.height,
        start,
        end,
        fps,
        tier,
        target,
        signal: controller.signal,
        existing: analysis,
        onStage: (stage) => setStep(stage),
        onProgress: ({ done, total }) => setProgress((100 * done) / Math.max(1, total)),
        onCheckpoint: (partial) => {
          if (!mounted.current || partial.status !== 'partial') return;
          const next = { ...project, analysis: partial, updatedAt: nowIso() };
          setProject(next);
          void putProject(next).catch(() => setError('本机暂时无法保存进度，请检查存储空间。'));
        },
      });
      if (!mounted.current) return;
      setStep(result.canceled ? '正在保存进度' : '正在生成分析');
      const next = { ...project, analysis: result, updatedAt: nowIso() };
      setProject(next);
      await putProject(next);
      setError('');
      if (!result.canceled) {
        setJustBound(true);
      }
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : '绑骨中断，请重试。');
    } finally {
      task.current = null;
      if (mounted.current) {
        setRunning(false);
        setStopping(false);
        if (controller.signal.aborted) {
          v.currentTime = start;
        }
      }
    }
  }
  useEffect(() => {
    if (!ready || !auto.current || editing) return;
    auto.current = false;
    navigate(location.pathname, { replace: true, state: null });
    if (!finished) void bind();
  }, [ready, editing]);

  function reselect() {
    video.current?.pause();
    setReady(false);
    setError('');
    setEditing(
      source.video.blob instanceof File
        ? source.video.blob
        : new File([source.video.blob], media.name, { type: media.mime }),
    );
  }
  async function revise(draft: ClipDraft) {
    if (!editing) return;
    const at = nowIso();
    const motion = {
      ...project.motion!,
      action: draft.action,
      number: draft.number,
      target: draft.target,
      sourceStart: project.motion!.sourceStart + (draft.start - start),
      sourceEnd: project.motion!.sourceStart + (draft.end - start),
    };
    const next: Project = {
      ...project,
      motion,
      current: { ...media, start: draft.start, end: draft.end },
      id: finished ? uid('prj_') : project.id,
      name: '#' + draft.number + ' ' + ACTIONS[draft.action] + ' · ' + media.name,
      analysis: undefined,
      events: [],
      annotations: [],
      aiAnalyses: [],
      notes: finished ? '' : note,
      reference: undefined,
      referenceAnalysis: undefined,
      referenceEvents: [],
      compare: { ...DEFAULT_COMPARE },
      createdAt: finished ? at : project.createdAt,
      updatedAt: at,
    };
    try {
      await putProject(next);
      if (finished) {
        navigate(projectUrl(next), { state: { startRig: true } });
        return;
      }
      auto.current = true;
      setProject(next);
      setEditing(null);

      setError('');
    } catch {
      setError('保存修改失败，请检查本机存储空间。');
    }
  }
  async function saveNotes() {
    if (note === project.notes) return;
    const next = { ...project, notes: note, updatedAt: nowIso() };
    try {
      await putProject(next);
      setProject(next);
      toast('备注已保存');
    } catch {
      setError('未能保存备注，请检查本机空间。');
    }
  }
  if (editing)
    return (
      <ClipEditor
        file={editing}
        meta={media}
        initial={{ start, end, action, number, target }}
        onCancel={() => {
          setEditing(null);
          setError('');
        }}
        onSubmit={(draft) => void revise(draft)}
        error={error}
        busy={false}
      />
    );
  const tracked = analysis
    ? analysis.frames.reduce((n, f) => n + Number(f.detected && !!f.worldLandmarks), 0)
    : 0;
  return (
    <article className={s.page}>
      <header className={s.top}>
        <Link className={s.back} to="/app/projects" aria-label="返回训练回顾">
          <Icon name="left" />
        </Link>
        <h1>
          #{number} <span>{ACTIONS[action]}</span>
        </h1>
        <span className={s.date}>
          {recordedAt(project.createdAt)} · {(end - start).toFixed(1)} 秒
        </span>
        {finished && (
          <Button
            variant="secondary"
            size="sm"
            icon={<Icon name="download" size={17} />}
            onClick={() => setExporting(true)}
          >
            导出
          </Button>
        )}
      </header>
      {finished ? (
        <>
          <Replay
            src={source.url}
            analysis={analysis}
            start={start}
            end={end}
            width={media.width}
            height={media.height}
            joint={selected}
            autoplay={justBound}
            peak={peak === 'max' || peak === 'min' ? peak : undefined}
          />
          {(analysis.trackingStoppedAt != null || tracked < analysis.frameCount * 0.8) && (
            <p className={s.caution}>
              部分动作无法跟踪。
              <button className={s.repick} onClick={reselect}>
                重新选取片段
              </button>
            </p>
          )}
        </>
      ) : (
        <div className={s.layout}>
          <div className={s.player}>
            <div className={s.stage} data-portrait={media.height > media.width}>
              <video
                muted
                playsInline
                preload="auto"
                ref={video}
                src={source.url}
                aria-label="绑骨预览"
                onLoadedMetadata={(e) => {
                  if (!task.current) e.currentTarget.currentTime = start;
                }}
                onLoadedData={() => setReady(true)}
                onError={() => setError('当前浏览器无法播放这个视频，请换一段 MP4 视频。')}
              />
              {running && <div className={s.scan} />}
            </div>
          </div>
          <aside className={s.status}>
            <Icon name="cube" size={40} />
            <h2>{running ? '3D 动态绑骨中' : error ? '绑骨未完成' : analysis ? '绑骨已暂停' : '准备绑骨'}</h2>
            {running ? (
              <>
                <Progress label={stopping ? '正在保存…' : step} value={progress} />
                <p>正在本机处理，请保持页面在前台。</p>
                <Button
                  variant="secondary"
                  disabled={stopping}
                  onClick={() => {
                    setStopping(true);
                    task.current?.abort();
                  }}
                >
                  暂停绑骨
                </Button>
              </>
            ) : (
              <>
                {!error && <p>只跟踪选定的球员，片段已保存在本机。</p>}
                <Button disabled={!ready} onClick={() => void bind()}>
                  {modeLabel}
                </Button>
                <Button variant="secondary" onClick={reselect}>
                  重新选择球员
                </Button>
              </>
            )}
          </aside>
        </div>
      )}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      {finished && (
        <>
          <div className={s.details}>
            <details>
              <summary>训练备注</summary>
              <textarea
                maxLength={4000}
                value={note}
                placeholder="记下这次训练想复盘的细节…"
                onChange={(e) => setNote(e.target.value)}
                onBlur={() => void saveNotes()}
              />
            </details>
            <details>
              <summary>测量说明与更多工具</summary>
              <p>
                单机位视频估算的三维角度，仅供训练回看。角度使用通过质量检查的关节坐标，回放会平滑短时抖动。片段内的最大值不一定出现在触球时。
              </p>
              <p>
                模型 {analysis.modelTier} · {analysis.backend} · 目标采样率 {analysis.samplingFps} Hz ·{' '}
                {project.motion!.extracted ? '已保存静音选段' : '已保存原视频'} · 原片{' '}
                {clock(project.motion!.sourceStart)} – {clock(project.motion!.sourceEnd)}
              </p>
              <div>
                <Button size="sm" variant="secondary" onClick={reselect}>
                  另选球员或片段
                </Button>
                <Link to={'/app/studio/' + project.id}>二维标注、参考对比与可选 AI</Link>
              </div>
            </details>
          </div>
          <div className={s.links}>
            <Link to="/">继续分析新视频</Link>
            <Link to="/app/projects">
              查看训练回顾 <Icon name="arrow" size={17} />
            </Link>
          </div>
          <Dialog open={exporting} onClose={() => setExporting(false)} title="导出记录" size="sm">
            <div className={s.exports}>
              <Button
                onClick={() => {
                  downloadBlob(
                    new Blob([worldCSV(analysis)], { type: 'text/csv;charset=utf-8' }),
                    safeFilename(project.name) + '.3d.csv',
                  );
                  setExporting(false);
                }}
              >
                导出 3D 角度 CSV
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  exportProjectJson(project);
                  setExporting(false);
                }}
              >
                导出 JSON 备份
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  downloadBlob(source.video.blob, source.video.name);
                  setExporting(false);
                }}
              >
                {project.motion!.extracted ? '保存静音片段' : '保存原视频'}
              </Button>
              <p className={s.fine}>JSON 备份包含动作数据和备注，不含视频。换设备时，请把视频也单独保存。</p>
            </div>
          </Dialog>
        </>
      )}
    </article>
  );
}
