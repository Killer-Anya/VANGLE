import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { AIAnalysisRecord, EventType, KeyEvent, MetricId, ModelTier, PoseAnalysis, Project, VideoMeta } from '@/types/domain';
import { getProject, putProject, getVideo } from '@/storage/db';
import { useSettings } from '@/state/SettingsContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { METRIC_DEFS, summarizeMetric } from '@/engine/biomechanics/metrics';
import { buildAnalysisKey, runPoseAnalysis, PoseEngineError } from '@/features/pose/poseEngine';
import { addReferenceFromFile, relinkVideo, deleteVideoBlobIfUnused } from '@/features/projects/projectStore';
import { exportMetricsCsv, exportProjectJson, composeCurrentFramePng } from '@/features/projects/exportUtils';
import { formatBytes, formatDuration } from '@/features/video/videoUtils';
import { EVENT_LABELS, EVENT_ORDER, TIMELINE_METRICS, formatClock, derivePhases, phaseAt } from '@/features/timeline/phases';
import { AiResultView } from '@/features/intelligence/AiResultView';
import { nowIso, uid } from '@/utils/ids';
import {
  AIModelSelector, AnalysisProgress, AthleteSelector, Badge, BottomSheet, Button, CompareCanvas, DEFAULT_POSE_LAYERS,
  DEFAULT_STAGE_TRANSFORM, Dialog, ErrorState, FileDropzone, IconButton, Input, MetricInspector, NumberInput, PaidAnalysisDialog,
  PoseOverlay, PricingBreakdown, SegmentedControl, Select, Slider, Tabs, TextArea, Timeline, ToggleButton, VideoCanvas, VideoPlayer,
  VideoTransport, clampStageTransform, recommendModelTier, useToast, type PoseLayers, type PoseReferenceOverlay, type StageTransform,
} from '@/design-system';
import s from './Studio.module.css';

type WorkMode = 'analyze' | 'compare';
type InspectorTab = 'properties' | 'metrics' | 'diagnosis' | 'notes';
type MobileSheetTab = 'analyze' | 'events' | 'metrics' | 'diagnosis' | 'notes';
type AnalysisRunState = { running: boolean; stage: string; detail: string; progress: number; done: number; total: number };
type AnalysisErrorState = { message: string; code?: string; role: 'current' | 'reference' } | null;
const IDLE_RUN: AnalysisRunState = { running: false, stage: '', detail: '', progress: 0, done: 0, total: 0 };
const LAYER_LABELS: Array<[keyof PoseLayers, string]> = [
  ['skeleton', '骨骼'], ['joints', '关节'], ['angles', '角度弧线'], ['trajectory', '腕/踝轨迹'], ['annotations', '阶段标注'], ['reference', '参考骨骼'],
];
const MOBILE_TITLES: Record<MobileSheetTab, string> = { analyze: '分析与素材', events: '阶段与事件', metrics: '二维测量', diagnosis: '诊断与 AI 结果', notes: '备注与标注' };
function clamp(value: number, min: number, max: number) { return Math.min(max, Math.max(min, value)); }
function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }

function withCurrentTrim(project: Project, rawStart: number, rawEnd: number): Project {
  const media = project.current; const start = clamp(Math.min(rawStart, rawEnd - 0.05), 0, Math.max(0, media.duration - 0.05));
  const end = clamp(Math.max(rawEnd, start + 0.05), start + 0.05, media.duration);
  if (Math.abs(start - media.start) < 1e-4 && Math.abs(end - media.end) < 1e-4) return project;
  return {
    ...project, current: { ...media, start: Number(start.toFixed(3)), end: Number(end.toFixed(3)) }, analysis: undefined, events: [], annotations: [], aiAnalyses: [],
    compare: { ...project.compare, offsetSec: 0, anchorType: null }, updatedAt: nowIso(),
  };
}
function withReferenceTrim(project: Project, rawStart: number, rawEnd: number): Project {
  const media = project.reference; if (!media) return project;
  const start = clamp(Math.min(rawStart, rawEnd - 0.05), 0, Math.max(0, media.duration - 0.05));
  const end = clamp(Math.max(rawEnd, start + 0.05), start + 0.05, media.duration);
  if (Math.abs(start - media.start) < 1e-4 && Math.abs(end - media.end) < 1e-4) return project;
  return {
    ...project, reference: { ...media, start: Number(start.toFixed(3)), end: Number(end.toFixed(3)) }, referenceAnalysis: undefined, referenceEvents: [], aiAnalyses: [],
    compare: { ...project.compare, offsetSec: 0, anchorType: null }, updatedAt: nowIso(),
  };
}
function anchorOffset(project: Project, type: EventType): number | null {
  const a = project.events.find((e) => e.type === type), b = project.referenceEvents.find((e) => e.type === type);
  if (!a || !b) return null;
  return Number((a.time - b.time).toFixed(3));
}
function currentAnnotationText(project: Project, time: number): string | null {
  const phases = derivePhases(project.events, project.current.start, project.current.end);
  const phase = phaseAt(phases, time);
  let near: KeyEvent | null = null;
  for (const event of project.events) if (Math.abs(event.time - time) <= 0.11 && (!near || Math.abs(event.time - time) < Math.abs(near.time - time))) near = event;
  const lines = [phase?.label ?? null, near ? `● ${EVENT_LABELS[near.type]}` : null].filter(Boolean);
  return lines.length ? lines.join('\n') : null;
}

export function StudioWorkspace({ projectId }: { projectId: string }) {
  const navigate = useNavigate(); const { toast } = useToast(); const { settings } = useSettings(); const isMobile = useMediaQuery('(max-width: 900px)');
  const [project, setProject] = useState<Project | null>(null); const projectRef = useRef<Project | null>(null);
  const [loading, setLoading] = useState(true); const [loadError, setLoadError] = useState<string | null>(null); const [loadNonce, setLoadNonce] = useState(0);
  const [currentUrl, setCurrentUrl] = useState<string | null>(null); const [referenceUrl, setReferenceUrl] = useState<string | null>(null);
  const [missingCurrent, setMissingCurrent] = useState(false); const [missingReference, setMissingReference] = useState(false);
  const [videoReady, setVideoReady] = useState(false); const [refVideoReady, setRefVideoReady] = useState(false); const [videoError, setVideoError] = useState<string | null>(null); const [refVideoError, setRefVideoError] = useState<string | null>(null);
  const currentVideoRef = useRef<HTMLVideoElement | null>(null); const referenceVideoRef = useRef<HTMLVideoElement | null>(null); const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const urlsRef = useRef<Set<string>>(new Set()); const pendingInitialTimeRef = useRef<number | null>(null);
  const makeUrl = useCallback((blob: Blob) => { const url = URL.createObjectURL(blob); urlsRef.current.add(url); return url; }, []);
  const revokeUrl = useCallback((url: string | null) => { if (url) { URL.revokeObjectURL(url); urlsRef.current.delete(url); } }, []);
  useEffect(() => () => { for (const url of urlsRef.current) URL.revokeObjectURL(url); urlsRef.current.clear(); }, []);
  const [mode, setMode] = useState<WorkMode>('analyze'); const [compareView, setCompareView] = useState<'overlay' | 'side-by-side'>('overlay');
  const [currentTime, setCurrentTime] = useState(0); const currentTimeRef = useRef(0);
  const [refTime, setRefTime] = useState(0); const refTimeRef = useRef(0);
  const [playing, setPlaying] = useState(false); const [refPlaying, setRefPlaying] = useState(false);
  const [loop, setLoop] = useState(false); const [playbackRate, setPlaybackRate] = useState(1);
  const [stageTransform, setStageTransform] = useState<StageTransform>(DEFAULT_STAGE_TRANSFORM);
  const [refTransform, setRefTransform] = useState<StageTransform>(DEFAULT_STAGE_TRANSFORM);
  const [layers, setLayers] = useState<PoseLayers>({ ...DEFAULT_POSE_LAYERS });
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('metrics'); const [metricsRole, setMetricsRole] = useState<'current' | 'reference'>('current');
  const [autoModel, setAutoModel] = useState(true); const [manualTier, setManualTier] = useState<ModelTier>(settings.defaultModelTier); const [samplingFps, setSamplingFps] = useState(settings.defaultSamplingFps);
  const recommendedTier = useMemo(recommendModelTier, []); const tier: ModelTier = autoModel ? recommendedTier : manualTier;
  const [analysisRun, setAnalysisRun] = useState<AnalysisRunState>(IDLE_RUN); const [analysisRole, setAnalysisRole] = useState<'current' | 'reference' | null>(null); const [analysisError, setAnalysisError] = useState<AnalysisErrorState>(null);
  const analysisRunningRef = useRef(false); const abortRef = useRef<AbortController | null>(null);
  const [maximized, setMaximized] = useState(false); const [mobileSheet, setMobileSheet] = useState<MobileSheetTab | null>(null);
  const [aiOpen, setAiOpen] = useState(false); const [quickMarkOpen, setQuickMarkOpen] = useState(false); const [exportOpen, setExportOpen] = useState(false);
  const [viewAiRecord, setViewAiRecord] = useState<AIAnalysisRecord | null>(null); const [removeRefOpen, setRemoveRefOpen] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null); const [saveError, setSaveError] = useState<string | null>(null);
  const [relinkBusy, setRelinkBusy] = useState(false); const [annotationDraft, setAnnotationDraft] = useState('');

  const commitProject = useCallback((updater: (previous: Project) => Project) => {
    const previous = projectRef.current; if (!previous) return null;
    const next = updater(previous); if (next === previous) return previous;
    projectRef.current = next; setProject(next); return next;
  }, []);
  const replaceProject = useCallback((next: Project) => { projectRef.current = next; setProject(next); return next; }, []);
  const persist = useCallback(async (next: Project) => { await putProject(next); setSavedAt(nowIso()); setSaveError(null); }, []);
  const persistQuiet = useCallback((next: Project) => { putProject(next).then(() => setSavedAt(nowIso())).catch((error) => setSaveError(errorMessage(error))); }, []);

  // Load project and video blobs from this browser's IndexedDB.
  useEffect(() => {
    let alive = true;
    const rawT = new URLSearchParams(window.location.search).get('t');
    pendingInitialTimeRef.current = rawT !== null && Number.isFinite(Number(rawT)) ? Number(rawT) : null;
    const previousCurrentUrl = currentUrl, previousRefUrl = referenceUrl;
    revokeUrl(previousCurrentUrl); revokeUrl(previousRefUrl); setCurrentUrl(null); setReferenceUrl(null);
    setLoading(true); setLoadError(null); setCurrentUrl(null); setReferenceUrl(null); setVideoError(null); setRefVideoError(null); setVideoReady(false); setRefVideoReady(false); setMissingCurrent(false); setMissingReference(false);
    setPlaying(false); setRefPlaying(false); setMaximized(false); setMobileSheet(null); setAnalysisError(null); setAnalysisRun(IDLE_RUN); setAnalysisRole(null);
    (async () => {
      try {
        const stored = await getProject(projectId);
        if (!stored) { if (alive) setLoadError('找不到这个本机项目。它可能已被删除，或这份链接来自另一台设备 / 另一个浏览器。'); return; }
        if (!alive) return;
        projectRef.current = stored; setProject(stored);
        const start = clamp(stored.current.start, 0, stored.current.end); currentTimeRef.current = start; setCurrentTime(start); refTimeRef.current = stored.reference?.start ?? 0; setRefTime(stored.reference?.start ?? 0);
        if (stored.analysis) { setAutoModel(false); setManualTier(stored.analysis.modelTier); setSamplingFps(stored.analysis.samplingFps); }
        else { setAutoModel(true); setManualTier(settings.defaultModelTier); setSamplingFps(settings.defaultSamplingFps); }
        setMode('analyze'); setInspectorTab('metrics'); setMetricsRole('current'); setSavedAt(null); setSaveError(null);
        const currentRecord = await getVideo(stored.current.videoId);
        if (!alive) return;
        if (currentRecord) { const url = makeUrl(currentRecord.blob); setCurrentUrl(url); } else setMissingCurrent(true);
        if (stored.reference) {
          const refRecord = await getVideo(stored.reference.videoId);
          if (!alive) return;
          if (refRecord) { const url = makeUrl(refRecord.blob); setReferenceUrl(url); } else setMissingReference(true);
        }
        setLoading(false);
      } catch (error) { if (alive) { setLoadError(errorMessage(error)); setLoading(false); } }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, loadNonce]);

  // Debounced autosave for ordinary edits.
  useEffect(() => {
    if (!project || loading) return;
    const timer = window.setTimeout(() => { putProject(project).then(() => { setSavedAt(nowIso()); setSaveError(null); }).catch((error) => setSaveError(errorMessage(error))); }, 220);
    return () => window.clearTimeout(timer);
  }, [project, loading]);
  useEffect(() => {
    const flush = () => { const latest = projectRef.current; if (latest) void putProject(latest).catch(() => undefined); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('beforeunload', flush); document.addEventListener('visibilitychange', onVisibility);
    return () => { window.removeEventListener('beforeunload', flush); document.removeEventListener('visibilitychange', onVisibility); flush(); };
  }, []);

  const currentKey = useMemo(() => project ? buildAnalysisKey(project.current.videoId, project.current.start, project.current.end, samplingFps, tier, project.motion?.target) : '', [project?.current.videoId, project?.current.start, project?.current.end, samplingFps, tier, project?.motion?.target]);
  const referenceKey = useMemo(() => project?.reference ? buildAnalysisKey(project.reference.videoId, project.reference.start, project.reference.end, samplingFps, tier) : '', [project?.reference?.videoId, project?.reference?.start, project?.reference?.end, samplingFps, tier]);
  const currentCacheMatches = Boolean(project?.analysis && project.analysis.analysisKey === currentKey);
  const referenceCacheMatches = Boolean(project?.referenceAnalysis && project.referenceAnalysis.analysisKey === referenceKey);
  const linked = project?.compare.linked ?? true;
  const nominalFps = project?.current.nominalFps ?? 30;

  const seekToCurrent = useCallback((time: number) => {
    const p = projectRef.current; if (!p) return;
    const target = clamp(time, p.current.start, p.current.end); const video = currentVideoRef.current;
    if (video) { try { video.currentTime = target; } catch { /* browser handles seek errors */ } }
    currentTimeRef.current = target; setCurrentTime(target);
    if (p.reference && p.compare.linked) {
      const rt = clamp(target - p.compare.offsetSec, p.reference.start, p.reference.end);
      refTimeRef.current = rt; setRefTime(rt); const rv = referenceVideoRef.current;
      if (rv) { try { rv.currentTime = rt; } catch { /* ignore */ } }
    }
  }, []);
  const seekToReference = useCallback((time: number) => {
    const p = projectRef.current; if (!p?.reference) return;
    const target = clamp(time, p.reference.start, p.reference.end); const rv = referenceVideoRef.current;
    if (rv) { try { rv.currentTime = target; } catch { /* ignore */ } }
    refTimeRef.current = target; setRefTime(target);
    if (p.compare.linked) {
      const currentTarget = clamp(target + p.compare.offsetSec, p.current.start, p.current.end);
      const video = currentVideoRef.current; if (video) { try { video.currentTime = currentTarget; } catch { /* ignore */ } }
      currentTimeRef.current = currentTarget; setCurrentTime(currentTarget);
    }
  }, []);
  const togglePlay = useCallback(() => {
    const video = currentVideoRef.current; const p = projectRef.current; if (!video || !p || !currentUrl || !videoReady) return;
    if (!video.paused) { video.pause(); return; }
    let target = video.currentTime;
    if (!Number.isFinite(target) || target < p.current.start || target >= p.current.end - 0.02) { target = p.current.start; try { video.currentTime = target; } catch { /* ignore */ } seekToCurrent(target); }
    video.playbackRate = playbackRate;
    void video.play().catch((error) => toast(`无法播放视频：${errorMessage(error)}。请确认视频已在本机正确加载。`, 'error'));
  }, [currentUrl, videoReady, playbackRate, seekToCurrent, toast]);
  const stepCurrent = useCallback((direction: -1 | 1) => {
    const video = currentVideoRef.current; const p = projectRef.current; if (!video || !p) return;
    video.pause(); referenceVideoRef.current?.pause();
    const fps = p.current.nominalFps ?? 30;
    seekToCurrent((Number.isFinite(video.currentTime) ? video.currentTime : currentTimeRef.current) + direction / fps);
  }, [seekToCurrent]);
  const stepReference = useCallback((direction: -1 | 1) => {
    const p = projectRef.current; const rv = referenceVideoRef.current; if (!p?.reference) return;
    rv?.pause();
    const fps = p.reference.nominalFps ?? 30; const base = rv && Number.isFinite(rv.currentTime) ? rv.currentTime : refTimeRef.current;
    const target = clamp(base + direction / fps, p.reference.start, p.reference.end);
    if (rv) { try { rv.currentTime = target; } catch { /* ignore */ } }
    refTimeRef.current = target; setRefTime(target);
  }, []);
  const toggleRefPlay = useCallback(() => {
    const p = projectRef.current; const rv = referenceVideoRef.current; if (!p?.reference || !rv || !referenceUrl) return;
    if (!rv.paused) { rv.pause(); return; }
    let target = rv.currentTime;
    if (!Number.isFinite(target) || target < p.reference.start || target >= p.reference.end - 0.02) { target = p.reference.start; try { rv.currentTime = target; } catch { /* ignore */ } refTimeRef.current = target; setRefTime(target); }
    rv.playbackRate = playbackRate;
    void rv.play().catch((error) => toast(`参考视频无法播放：${errorMessage(error)}`, 'error'));
  }, [referenceUrl, playbackRate, toast]);

  // Smooth playhead for the current video + linked reference clock.
  useEffect(() => {
    if (!playing) return;
    let raf = 0; let lastPaint = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - lastPaint < 32) return; lastPaint = now;
      const p = projectRef.current; const video = currentVideoRef.current; if (!p || !video) return;
      let t = video.currentTime;
      if (t >= p.current.end - 0.015) {
        if (loop) { t = p.current.start; try { video.currentTime = t; } catch { /* ignore */ } }
        else { video.pause(); try { video.currentTime = p.current.end; } catch { /* ignore */ } t = p.current.end; setPlaying(false); }
      }
      currentTimeRef.current = t; setCurrentTime(t);
      if (p.reference && p.compare.linked) {
        const rt = clamp(t - p.compare.offsetSec, p.reference.start, p.reference.end);
        refTimeRef.current = rt; setRefTime(rt);
        const rv = referenceVideoRef.current;
        if (rv && !rv.paused && !rv.seeking && Math.abs(rv.currentTime - rt) > 0.15) { try { rv.currentTime = rt; } catch { /* ignore */ } }
      }
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [playing, loop]);

  const linkedRef = project?.compare.linked ?? true;
  // Pause when leaving / changing linkage; sync the reference video to the linked time.
  useEffect(() => {
    currentVideoRef.current?.pause(); referenceVideoRef.current?.pause(); setPlaying(false); setRefPlaying(false);
    const p = projectRef.current;
    if (p?.reference && p.compare.linked) {
      const rt = clamp(currentTimeRef.current - p.compare.offsetSec, p.reference.start, p.reference.end);
      refTimeRef.current = rt; setRefTime(rt);
      if (referenceVideoRef.current) { try { referenceVideoRef.current.currentTime = rt; } catch { /* ignore */ } }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, linkedRef]);
  // Start or pause the reference video with the master video in linked compare mode.
  useEffect(() => {
    const p = projectRef.current; const rv = referenceVideoRef.current;
    if (!p?.reference || !rv || !referenceUrl) return;
    rv.playbackRate = playbackRate;
    if (mode === 'compare' && p.compare.linked) {
      if (playing) {
        if (rv.paused) {
          const rt = clamp(currentTimeRef.current - p.compare.offsetSec, p.reference.start, p.reference.end);
          if (Math.abs(rv.currentTime - rt) > 0.08) { try { rv.currentTime = rt; } catch { /* ignore */ } }
          try { rv.currentTime = rt; } catch { /* ignore */ }
          void rv.play().catch(() => undefined);
        }
      } else if (!rv.paused) rv.pause();
    } else if (mode !== 'compare' && !rv.paused) rv.pause();
  }, [playing, mode, referenceUrl, playbackRate]);
  useEffect(() => {
    if (currentVideoRef.current) currentVideoRef.current.playbackRate = playbackRate;
    if (referenceVideoRef.current) referenceVideoRef.current.playbackRate = playbackRate;
  }, [playbackRate, currentUrl, referenceUrl]);

  const handleCurrentMetadata = () => {
    const p = projectRef.current; const video = currentVideoRef.current; setVideoReady(true); setVideoError(null); if (!p || !video) return;
    const initial = clamp(pendingInitialTimeRef.current ?? currentTimeRef.current ?? p.current.start, p.current.start, p.current.end);
    pendingInitialTimeRef.current = null;
    try { video.currentTime = initial; } catch { /* ignore */ }
    currentTimeRef.current = initial; setCurrentTime(initial);
    if (p.reference && p.compare.linked) {
      const rt = clamp(initial - p.compare.offsetSec, p.reference.start, p.reference.end);
      refTimeRef.current = rt; setRefTime(rt);
      if (referenceVideoRef.current) { try { referenceVideoRef.current.currentTime = rt; } catch { /* ignore */ } }
    }
  };
  const handleReferenceMetadata = () => {
    const p = projectRef.current; const rv = referenceVideoRef.current; setRefVideoReady(true); setRefVideoError(null); if (!p?.reference || !rv) return;
    const target = clamp(p.compare.linked ? currentTimeRef.current - p.compare.offsetSec : refTimeRef.current, p.reference.start, p.reference.end);
    try { rv.currentTime = target; } catch { /* ignore */ }
    refTimeRef.current = target; setRefTime(target);
  };
  const handleCurrentTimeUpdate = (time: number) => {
    if (analysisRunningRef.current || playing) return;
    const p = projectRef.current; if (!p) return;
    const t = clamp(time, p.current.start, p.current.end);
    currentTimeRef.current = t; setCurrentTime(t);
  };
  const handleReferenceTimeUpdate = (time: number) => {
    if (analysisRunningRef.current) return;
    const p = projectRef.current; if (!p?.reference || p.compare.linked) return;
    if (time >= p.reference.end - 0.015) { referenceVideoRef.current?.pause(); refTimeRef.current = p.reference.end; setRefTime(p.reference.end); return; }
    const t = clamp(time, p.reference.start, p.reference.end); refTimeRef.current = t; setRefTime(t);
  };
  const handleCurrentEnded = () => {
    const p = projectRef.current; const video = currentVideoRef.current; if (!p || !video) return;
    if (loop) { try { video.currentTime = p.current.start; } catch { /* ignore */ } seekToCurrent(p.current.start); void video.play().catch(() => undefined); }
    else setPlaying(false);
  };

  const runAnalysis = useCallback(async (role: 'current' | 'reference', force = false) => {
    const p = projectRef.current; if (!p || analysisRunningRef.current) return;
    const media: VideoMeta | undefined = role === 'current' ? p.current : p.reference;
    const video = role === 'current' ? currentVideoRef.current : referenceVideoRef.current;
    const url = role === 'current' ? currentUrl : referenceUrl;
    if (!media || !video || !url) { toast(role === 'current' ? '当前项目没有可用的本机视频。请先重新关联视频。' : '还没有可用的本机参考视频。请先添加参考视频。', 'error'); return; }
    const existing = role === 'current' ? p.analysis : p.referenceAnalysis;
    const key = buildAnalysisKey(media.videoId, media.start, media.end, samplingFps, tier, role==='current'?p.motion?.target:undefined);
    if (!force && existing?.analysisKey === key && existing.status === 'complete') { setMetricsRole(role); setInspectorTab('metrics'); if(isMobile)setMobileSheet('metrics'); return; }
    const controller = new AbortController(); abortRef.current = controller; analysisRunningRef.current = true;
    currentVideoRef.current?.pause(); referenceVideoRef.current?.pause(); setPlaying(false); setRefPlaying(false);
    const prevTime = role === 'current' ? currentTimeRef.current : refTimeRef.current;
    setAnalysisRole(role); setAnalysisError(null); setAnalysisRun({ running: true, stage: '准备姿态分析…', detail: '视频只在当前设备内逐帧解码', progress: 0, done: 0, total: 0 });
    // Old AI results were based on the previous analysis; remove them before replacing it.
    if ((p.aiAnalyses?.length ?? 0) > 0) { const cleared = commitProject((prev) => prev ? { ...prev, aiAnalyses: [], updatedAt: nowIso() } : prev); if (cleared) await putProject(cleared).catch(() => undefined); }
    try {
      const result = await runPoseAnalysis({
        video, target: role==='current'?p.motion?.target:undefined, videoId: media.videoId, width: media.width, height: media.height, start: media.start, end: media.end, fps: samplingFps, tier, existing, force, signal: controller.signal,
        onStage: (stage, detail) => { if (!controller.signal.aborted) setAnalysisRun((prev) => ({ ...prev, stage, detail: detail ?? prev.detail })); },
        onProgress: ({ done, total }) => setAnalysisRun((prev) => ({ ...prev, done, total, progress: total > 0 ? (done / total) * 100 : 0 })),
        onCheckpoint: (analysis: PoseAnalysis) => {
          const next = commitProject((prev) => prev ? { ...prev, [role === 'current' ? 'analysis' : 'referenceAnalysis']: analysis, updatedAt: nowIso() } as Project : prev);
          if (next) persistQuiet(next);
        },
      });
      if (result.canceled) toast(`已取消${role === 'current' ? '当前' : '参考'}分析；已保存 ${result.frames.length} 个样本，可点“继续分析”断点续算。`, 'info');
      else { setMetricsRole(role); setInspectorTab('metrics'); if(isMobile)setMobileSheet('metrics'); toast(`${role === 'current' ? '当前' : '参考'}姿态分析完成：${result.frameCount} 个样本（${result.modelTier} · ${result.backend} 后端，${(result.elapsedMs / 1000).toFixed(1)} s）。可用下方测量与时间轴复核。`, 'success'); }
    } catch (error) {
      const message = errorMessage(error); const code = error instanceof PoseEngineError ? error.code : 'ANALYSIS_FAILED';
      setAnalysisError({ message, code, role }); toast(`分析没有完成：${message}`, 'error');
    } finally {
      analysisRunningRef.current = false; abortRef.current = null; setAnalysisRole(null); setAnalysisRun((prev) => ({ ...prev, running: false, stage: '', progress: prev.progress }));
      const latest = projectRef.current;
      if (latest && role === 'current') {
        const target = clamp(prevTime, latest.current.start, latest.current.end); currentTimeRef.current = target; setCurrentTime(target);
        if (currentVideoRef.current) { try { currentVideoRef.current.currentTime = target; } catch { /* ignore */ } }
        if (latest.reference && latest.compare.linked) {
          const rt = clamp(target - latest.compare.offsetSec, latest.reference.start, latest.reference.end); refTimeRef.current = rt; setRefTime(rt);
          if (referenceVideoRef.current) { try { referenceVideoRef.current.currentTime = rt; } catch { /* ignore */ } }
        }
      } else if (latest?.reference) {
        const target = latest.compare.linked ? clamp((currentVideoRef.current?.currentTime ?? currentTimeRef.current) - latest.compare.offsetSec, latest.reference.start, latest.reference.end) : clamp(prevTime, latest.reference.start, latest.reference.end);
        refTimeRef.current = target; setRefTime(target);
        if (referenceVideoRef.current) { try { referenceVideoRef.current.currentTime = target; } catch { /* ignore */ } }
      }
    }
  }, [commitProject, currentUrl, referenceUrl, samplingFps, tier, toast, persistQuiet, currentKey, referenceKey, isMobile]);

  const cancelAnalysis = () => { if (!abortRef.current) return; setAnalysisRun((prev) => ({ ...prev, stage: '正在取消并保存已完成样本…', detail: '已完成的真实采样会保留，可稍后续算' })); abortRef.current.abort(); };
  const saveNow = useCallback(async () => { const latest = projectRef.current; if (!latest) return; try { await persist(latest); toast('项目已保存到本机。', 'success'); } catch (error) { setSaveError(errorMessage(error)); toast(`保存失败：${errorMessage(error)}`, 'error'); } }, [persist, toast]);

  const updateTrim = (role: 'current' | 'reference', rawStart: number, rawEnd: number) => {
    const p = projectRef.current; if (!p || analysisRunningRef.current) return;
    const media = role === 'current' ? p.current : p.reference; if (!media) return;
    if(role==='current'&&p.motion){toast('请回到 3D 回放，在更多工具中另选片段。','info');return}
    const start = clamp(Math.min(rawStart, rawEnd - 0.05), 0, Math.max(0, media.duration - 0.05));
    const end = clamp(Math.max(rawEnd, start + 0.05), start + 0.05, media.duration);
    if (Math.abs(start - media.start) < 1e-4 && Math.abs(end - media.end) < 1e-4) return;
    const hadArtifacts = role === 'current'
      ? Boolean(p.analysis || p.events.length || p.annotations.length || (p.aiAnalyses?.length ?? 0))
      : Boolean(p.referenceAnalysis || p.referenceEvents.length || (p.aiAnalyses?.length ?? 0));
    if(hadArtifacts && !window.confirm('调整区间会删除对应的测量、事件、标注和 AI 结果。确认调整？')) return;
    currentVideoRef.current?.pause(); referenceVideoRef.current?.pause(); setPlaying(false); setRefPlaying(false);
    const next = role === 'current' ? withCurrentTrim(p, start, end) : withReferenceTrim(p, start, end);
    updateProject(next);
    if (role === 'current') {
      const target = clamp(currentTimeRef.current, next.current.start, next.current.end); currentTimeRef.current = target; setCurrentTime(target);
      if (currentVideoRef.current) { try { currentVideoRef.current.currentTime = target; } catch { /* ignore */ } }
      if (next.reference && next.compare.linked) { const rt = clamp(target - next.compare.offsetSec, next.reference.start, next.reference.end); refTimeRef.current = rt; setRefTime(rt); }
    } else if (next.reference) {
      const target = clamp(refTimeRef.current, next.reference.start, next.reference.end); refTimeRef.current = target; setRefTime(target);
      if (referenceVideoRef.current) { try { referenceVideoRef.current.currentTime = target; } catch { /* ignore */ } }
    }
    if (hadArtifacts) toast('裁剪区间已改变：相关的旧姿态分析、手动事件、标注与 AI 结果已清空，避免时间戳错位。', 'info');
  };
  const updateProject = (next: Project) => { replaceProject(next); };
  const changeCurrentRange = (start: number, end: number) => updateTrim('current', start, end);
  const changeReferenceRange = (start: number, end: number) => updateTrim('reference', start, end);

  const markEvent = (role: 'current' | 'reference', type: EventType) => {
    const p = projectRef.current; if (!p || analysisRunningRef.current) return;
    const media = role === 'current' ? p.current : p.reference; if (!media) return;
    const time = clamp(role === 'current' ? currentTimeRef.current : refTimeRef.current, media.start, media.end);
    const listKey = role === 'current' ? 'events' : 'referenceEvents';
    const existing = p[listKey].find((event) => event.type === type);
    const event: KeyEvent = { id: existing?.id ?? uid('evt_'), type, time, createdAt: existing?.createdAt ?? nowIso() };
    const list = [...p[listKey].filter((item) => item.type !== type), event].sort((a, b) => a.time - b.time);
    let next: Project = { ...p, [listKey]: list, aiAnalyses: [], updatedAt: nowIso() } as Project;
    if (next.compare.anchorType === type) { const offset = anchorOffset(next, type); if (offset !== null) next = { ...next, compare: { ...next.compare, offsetSec: offset } }; }
    updateProject(next);
    toast(`已${existing ? '更新' : '标记'}「${EVENT_LABELS[type]}」@ ${formatClock(time)}${role === 'reference' ? '（参考）' : ''}。`, 'success');
  };
  const deleteEvent = (role: 'current' | 'reference', type: EventType) => {
    const p = projectRef.current; if (!p || analysisRunningRef.current) return;
    const listKey = role === 'current' ? 'events' : 'referenceEvents';
    let next: Project = { ...p, [listKey]: p[listKey].filter((item) => item.type !== type), aiAnalyses: [], updatedAt: nowIso() } as Project;
    if (next.compare.anchorType === type) { const offset = anchorOffset(next, type); next = { ...next, compare: offset !== null ? { ...next.compare, offsetSec: offset } : { ...next.compare, anchorType: null } }; }
    updateProject(next);
    toast(`已删除${role === 'reference' ? '参考' : ''}事件「${EVENT_LABELS[type]}」。`, 'info');
  };

  const setComparePatch = (patch: Partial<Project['compare']>) => { const p = projectRef.current; if (!p) return; updateProject({ ...p, compare: { ...p.compare, ...patch }, updatedAt: nowIso() }); };
  const setAnchor = (value: string) => {
    const p = projectRef.current; if (!p) return;
    if (value === '') { setComparePatch({ anchorType: null }); return; }
    const type = value as EventType; const offset = anchorOffset(p, type);
    if (offset === null) { toast(`需要先在当前和参考中都标记「${EVENT_LABELS[type]}」，才能按该锚点对齐。`, 'error'); return; }
    setComparePatch({ anchorType: type, offsetSec: offset });
    toast(`已按「${EVENT_LABELS[type]}」锚点对齐：参考时间 = 当前时间 − (${offset.toFixed(2)}) s。`, 'success');
  };
  const nudgeOffset = (delta: number) => { const p = projectRef.current; if (!p) return; setComparePatch({ offsetSec: Number((p.compare.offsetSec + delta).toFixed(3)), anchorType: null }); };
  const setOffset = (value: number) => { const p = projectRef.current; if (!p) return; setComparePatch({ offsetSec: Number(value.toFixed(3)), anchorType: null }); };

  const handleAddReference = async (file: File | undefined) => {
    const p = projectRef.current; if (!p || !file || analysisRunningRef.current) return; setRelinkBusy(true);
    try {
      const added = await addReferenceFromFile(p, file); const next = { ...added, aiAnalyses: [] };
      await putProject(next); replaceProject(next); setSavedAt(nowIso()); setSaveError(null);
      if (referenceUrl) revokeUrl(referenceUrl);
      const url = makeUrl(file); setReferenceUrl(url); setMissingReference(false); setRefVideoReady(false); setRefVideoError(null); setRefPlaying(false);
      const start = next.reference?.start ?? 0; refTimeRef.current = start; setRefTime(start);
      toast('参考视频已保存在本机。原参考分析与事件已清空（如果之前有），请先设置参考裁剪再分析参考。', 'success');
    } catch (error) { toast(`无法添加参考视频：${errorMessage(error)}`, 'error'); } finally { setRelinkBusy(false); }
  };
  const handleRelink = async (role: 'current' | 'reference', file: File | undefined) => {
    const p = projectRef.current; if (!p || !file || analysisRunningRef.current) return; setRelinkBusy(true);
    try {
      const next = await relinkVideo(p, role, file); replaceProject(next); setSavedAt(nowIso()); setSaveError(null);
      const kept = role === 'current' ? Boolean(next.analysis) : Boolean(next.referenceAnalysis);
      if (role === 'current') {
        if (currentUrl) revokeUrl(currentUrl); setCurrentUrl(makeUrl(file)); setMissingCurrent(false); setVideoReady(false); setVideoError(null); setPlaying(false);
        currentTimeRef.current = next.current.start; setCurrentTime(next.current.start);
      } else {
        if (referenceUrl) revokeUrl(referenceUrl); setReferenceUrl(makeUrl(file)); setMissingReference(false); setRefVideoReady(false); setRefVideoError(null); setRefPlaying(false);
        const start = next.reference?.start ?? 0; refTimeRef.current = start; setRefTime(start);
      }
      toast(kept ? '视频已重新关联；原项目分析、事件与备注保留。' : '视频与项目记录不一致：已更新元数据并清空旧分析、事件与 AI 结果，请重新分析。', kept ? 'success' : 'info');
    } catch (error) { toast(`重新关联失败：${errorMessage(error)}`, 'error'); } finally { setRelinkBusy(false); }
  };
  const confirmRemoveReference = async () => {
    const p = projectRef.current; if (!p?.reference) return;
    setMetricsRole('current');
    const oldId = p.reference.videoId; const next: Project = { ...p, reference: undefined, referenceEvents: [], referenceAnalysis: undefined, aiAnalyses: [], compare: { ...p.compare, offsetSec: 0, anchorType: null, mirror: false, normalized: false }, updatedAt: nowIso() };
    referenceVideoRef.current?.pause(); setRefPlaying(false);
    updateProject(next);
    try { await putProject(next); if (oldId) await deleteVideoBlobIfUnused(oldId); } catch (error) { toast(`移除参考时保存失败：${errorMessage(error)}`, 'error'); }
    if (referenceUrl) revokeUrl(referenceUrl); setReferenceUrl(null); setMissingReference(false); setRemoveRefOpen(false); refTimeRef.current = 0; setRefTime(0);
    toast('参考视频与参考分析已从本项目移除。', 'info');
  };

  const mutateStage = (mutator: (previous: StageTransform) => StageTransform) => {
    setStageTransform((previous) => clampStageTransform(mutator(previous)));
    if (mode === 'compare') setRefTransform((previous) => clampStageTransform(mutator(previous)));
  };
  const zoomStage = (factor: number) => mutateStage((previous) => ({ ...previous, zoom: previous.zoom * factor }));
  const rotateStage = (degrees: number) => mutateStage((previous) => ({ ...previous, rotation: previous.rotation + degrees }));
  const resetStage = () => { setStageTransform(DEFAULT_STAGE_TRANSFORM); setRefTransform(DEFAULT_STAGE_TRANSFORM); };
  const enterFullscreen = async () => {
    const node = stageWrapRef.current; if (!node) return;
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await node.requestFullscreen(); }
    catch { toast('当前浏览器或此环境不允许进入全屏。可以使用最大化（F）或设备全屏。', 'info'); }
  };
  const exportPng = async () => {
    const p = projectRef.current; const video = currentVideoRef.current; if (!p || !video) { toast('当前没有可导出的解码视频帧。', 'error'); return; }
    const overlay = stageWrapRef.current?.querySelector('[data-testid="current-stage"] [data-testid="pose-overlay"]') as HTMLCanvasElement | null;
    try { await composeCurrentFramePng(video, overlay, p.name); setExportOpen(false); toast('已生成当前帧 PNG（包含当前显示的视频帧与姿态叠加层）。', 'success'); }
    catch (error) { toast(`PNG 导出失败：${errorMessage(error)}`, 'error'); }
  };
  const addAnnotation = () => {
    const p = projectRef.current; const text = annotationDraft.trim(); if (!p || !text || analysisRunningRef.current) return;
    if (text.length > 200) { toast('标注请控制在 200 字以内。', 'error'); return; }
    const next: Project = { ...p, annotations: [...p.annotations, { id: uid('ann_'), time: Number(currentTimeRef.current.toFixed(3)), text, createdAt: nowIso() }].sort((a, b) => a.time - b.time), updatedAt: nowIso() };
    updateProject(next); setAnnotationDraft('');
  };
  const deleteAnnotation = (id: string) => { const p = projectRef.current; if (!p) return; updateProject({ ...p, annotations: p.annotations.filter((item) => item.id !== id), updatedAt: nowIso() }); };

  // Keyboard shortcuts (ignored while typing or any modal dialog is open).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable = Boolean(target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(target.tagName)));
      if (document.querySelector('dialog[open]') || isEditable) {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && !document.querySelector('dialog[open]') && target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) event.preventDefault();
        return;
      }
      if (analysisRunningRef.current) return;
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === 's') { event.preventDefault(); void saveNow(); return; }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.code === 'Space') { event.preventDefault(); togglePlay(); return; }
      if (event.key === 'ArrowLeft') { event.preventDefault(); stepCurrent(-1); return; }
      if (event.key === 'ArrowRight') { event.preventDefault(); stepCurrent(1); return; }
      if (key === 'b') { setLayers((prev) => ({ ...prev, skeleton: !prev.skeleton })); return; }
      if (key === 'f') { setMaximized((prev) => !prev); return; }
      if (event.key === 'Escape') { if (maximized) setMaximized(false); return; }
      const p = projectRef.current; if (!p) return;
      if (key === 'i') { if (currentTimeRef.current >= p.current.end - 0.06) toast('当前时间太靠近出点，不能作为入点。请先向前定位。', 'error'); else updateTrim('current', currentTimeRef.current, p.current.end); }
      if (key === 'o') { if (currentTimeRef.current <= p.current.start + 0.06) toast('当前时间太靠近入点，不能作为出点。请先向后定位。', 'error'); else updateTrim('current', p.current.start, currentTimeRef.current); }
      if (key === 'm') setQuickMarkOpen(true);
    };
    window.addEventListener('keydown', onKeyDown); return () => window.removeEventListener('keydown', onKeyDown);
  }, [maximized, togglePlay, stepCurrent, saveNow]);

  // Derived UI values.
  if (loading && !project) return <div className={s.loadingPage}><h1 className={s.projectName}>正在读取本机项目…</h1><AnalysisProgress stage="读取项目与本机视频记录" progress={40} detail="只在当前浏览器读取，不上传任何数据。" /></div>;
  if (loadError && !project) return <div className={s.loadingPage}><ErrorState title="无法打开这个项目" message={loadError} onRetry={() => setLoadNonce((n) => n + 1)} /><div><Button variant="secondary" onClick={() => navigate('/app/projects')}>返回项目库</Button></div></div>;
  if (!project) return <div className={s.loadingPage}><p className={s.panelNote}>没有可显示的项目。</p></div>;
  const currentMedia = project.current; const refMedia = project.reference; const analysis = project.analysis; const refAnalysis = project.referenceAnalysis;
  const isRunningCurrent = analysisRun.running && analysisRole === 'current'; const isRunningRef = analysisRun.running && analysisRole === 'reference';
  const phaseList = derivePhases(project.events, currentMedia.start, currentMedia.end);
  const annotationText = currentAnnotationText(project, currentTime);
  const currentSpan = Math.max(0.1, currentMedia.end - currentMedia.start);
  const currentStartMax = Math.max(0, currentMedia.end - 0.05); const currentEndMin = Math.min(currentMedia.duration, currentMedia.start + 0.05);
  const referenceOverlay: PoseReferenceOverlay | null = mode === 'compare' && refMedia && refAnalysis
    ? { analysis: refAnalysis, time: refTime, mirror: project.compare.mirror, opacity: project.compare.referenceOpacity, normalized: project.compare.normalized } : null;
  const currentAnalyzeLabel = !analysis ? '开始姿态分析' : !currentCacheMatches ? '按当前参数重新分析' : analysis.status === 'partial' ? '继续姿态分析（断点续算）' : '查看缓存结果';
  const referenceAnalyzeLabel = !refAnalysis ? '分析参考' : !referenceCacheMatches ? '按当前参数重新分析参考' : refAnalysis.status === 'partial' ? '继续分析参考' : '查看参考缓存';
  const selectedAiCount = project.aiAnalyses?.length ?? 0;
  const detectionSummary = analysis ? {
    detected: analysis.frames.filter((frame) => frame.detected).length,
    valid: Object.values(analysis.metrics).reduce((total, list) => total + list.filter((sample) => sample.value !== null).length, 0),
    total: analysis.frames.length * METRIC_DEFS.length,
  } : null;
  const showCurrentMissing = !loading && !currentUrl;
  const showReferenceMissing = !loading && Boolean(refMedia) && !referenceUrl;
  const mobileSheetClose = () => setMobileSheet(null);

  const layerGrid = (
    <div className={s.sectionBlock}>
      <div className={s.panelTitle}>显示图层 <span>不改变测量</span></div>
      <div className={s.layerGrid}>{LAYER_LABELS.map(([key, label]) => (
        <ToggleButton key={key} pressed={layers[key]} onPressedChange={(pressed) => setLayers((prev) => ({ ...prev, [key]: pressed }))}>{label}</ToggleButton>
      ))}</div>
      <p className={s.panelNote}>参考层只在对比模式显示。角度标签、骨骼与轨迹都画在叠加 Canvas 上；当前秋叶金、参考暮空蓝。隐藏图层不会修改关键点或角度。</p>
    </div>
  );
  const eventEditor = (role: 'current' | 'reference', currentForSeek = true) => {
    const list = role === 'current' ? project.events : project.referenceEvents;
    return <div className={s.eventList}>{EVENT_ORDER.map((type) => {
      const event = list.find((item) => item.type === type);
      return <div key={type} className={s.eventRow} data-testid={`event-row-${role}-${type}`}>
        <span className={s.eventType}>{EVENT_LABELS[type]}</span>
        {event ? <button type="button" className={s.eventTime} onClick={() => { if (role === 'current') seekToCurrent(event.time); else { const rv = referenceVideoRef.current; if (rv) { try { rv.currentTime = event.time; } catch { /* ignore */ } } refTimeRef.current = event.time; setRefTime(event.time); } }} title="定位到该事件时间">{formatClock(event.time)}</button> : <span className={s.eventEmpty} style={{ whiteSpace: 'nowrap' }}>未标记</span>}
        {event ? <Button variant="ghost" size="sm" onClick={() => deleteEvent(role, type)} aria-label={`删除 ${role === 'reference' ? '参考' : ''}${EVENT_LABELS[type]}`} disabled={analysisRun.running}>删除</Button> : <Button variant="ghost" size="sm" onClick={() => { markEvent(role, type); if (!isMobile) return; }} disabled={analysisRun.running}>标记</Button>}
      </div>;
    })}</div>;
  };

  const propertiesContent = (
    <>
      {layerGrid}
      <div className={s.sectionBlock}>
        <div className={s.panelTitle}>手动关键事件 <span>{project.events.length} / 8</span></div>
        <p className={s.panelNote}>在当前位置标记事件；没有自动识别。事件是阶段推导与参考对齐的唯一依据。</p>
        {eventEditor('current')}
        <div className={s.actionsRow}><Button variant="secondary" size="sm" onClick={() => setQuickMarkOpen(true)} disabled={analysisRun.running}>在当前 {formatClock(currentTime)} 选择事件</Button></div>
      </div>
      {refMedia && <div className={s.sectionBlock}>
        <div className={s.panelTitle}>参考手动事件 <span>{project.referenceEvents.length} / 8</span></div>
        <p className={s.panelNote}>参考时间 {formatClock(refTime)}（左上“参考”当前时间）。在参考对应位置标记后，可在对比栏按同名事件一键对齐；相同事件类型各一个。</p>
        {eventEditor('reference', false)}
      </div>}
      <div className={s.sectionBlock}>
        <div className={s.panelTitle}>项目与运动员 <span>只保存在本机</span></div>
        <Input label="项目名称" value={project.name} maxLength={80} onChange={(e) => updateProject({ ...project, name: e.target.value, updatedAt: nowIso() })} />
        <AthleteSelector value={project.athlete} onChange={(athlete) => updateProject({ ...project, athlete, updatedAt: nowIso() })} compact />
      </div>
      <div className={s.sectionBlock}>
        <div className={s.panelTitle}>视频与时间基准</div>
        <dl className={s.metaList}>
          <div className={s.metaRow}><dt>当前视频</dt><dd>{currentMedia.width}×{currentMedia.height} · {formatDuration(currentMedia.duration)} · {formatBytes(currentMedia.size)}</dd></div>
          <div className={s.metaRow}><dt>动作区间</dt><dd>{currentMedia.start.toFixed(2)}–{currentMedia.end.toFixed(2)} s（{currentSpan.toFixed(2)} s）</dd></div>
        </dl>
        <NumberInput label="标称帧率（仅用于逐帧步进）" value={nominalFps} min={1} max={240} step={1} suffix="fps" onChange={(value) => { if (value !== null) updateProject({ ...project, current: { ...currentMedia, nominalFps: clamp(value, 1, 240) }, updatedAt: nowIso() }); }} />
        <p className={s.panelNote}>步进按钮按 ±1/标称帧率 执行真实 seek；VFR 视频的真实解码时间戳另行记录在样本中，不用“帧号 × 标称 fps”冒充精确帧号。当前按 {nominalFps} fps 显示。</p>
      </div>
    </>
  );
  const metricsContent = (
    <>
      {refMedia && refAnalysis && <div className={s.sectionBlock}><div className={s.panelTitle}>测量对象</div>
        <SegmentedControl<'current' | 'reference'> label="测量对象" value={metricsRole} onChange={setMetricsRole} options={[{ value: 'current', label: '当前视频' }, { value: 'reference', label: '参考视频' }]} fullWidth />
      </div>}
      {metricsRole === 'reference' ? (
        <MetricInspector samples={refAnalysis?.metrics} currentTime={refTime} samplingFps={refAnalysis?.samplingFps ?? samplingFps} mirrored={project.compare.mirror} reference title="参考二维关节角度" emptyText="添加参考并完成分析后，这里会显示参考的肩、肘、髋、膝角度。" />
      ) : (
        <MetricInspector samples={analysis?.metrics} currentTime={currentTime} samplingFps={analysis?.samplingFps ?? samplingFps} title="当前二维关节角度" emptyText="尚无测量。裁剪到一次动作并点击“开始姿态分析”；结果会显示左右肩、肘、髋、膝的当前值、区间、时间与置信度。" />
      )}
      {metricsRole === 'reference' && project.compare.mirror && <p className={s.panelNote}>参考已开启镜像显示：左右名称按镜像后的显示侧对调，原始方向测量不变。</p>}
      <p className={s.panelNote}>数据类型：Calculated（2D 画面投影）。置信度为三个关键点 min(visibility, presence) 的最小值，低于 0.5 显示 N/A。不计算三维关节角。</p>
    </>
  );
  const diagnosisContent = (
    <>
      {!analysis ? <p className={s.inspectorEmpty}>先完成姿态分析。“诊断”只展示确定性测量统计和已保存的 AI 摘要，不提供自动医学或技术诊断。</p> : <>
        <div className={s.sectionBlock}>
          <div className={s.panelTitle}>确定性测量摘要 <span>{analysis.modelTier} · {analysis.backend}</span></div>
          <div className={s.diagGrid}>
            <div className={s.diagStat}><strong>{detectionSummary!.detected}/{analysis.frameCount}</strong><span>检测到姿态的解码样本</span></div>
            <div className={s.diagStat}><strong>{detectionSummary!.valid}/{detectionSummary!.total}</strong><span>有效的二维角度样本（所有项）</span></div>
            <div className={s.diagStat}><strong>{analysis.samplingFps} Hz</strong><span>目标分析采样率 · 标称视频 {nominalFps} fps</span></div>
            <div className={s.diagStat}><strong>{(analysis.elapsedMs / 1000).toFixed(1)} s</strong><span>本机分析耗时 · {analysis.modelVersion}</span></div>
          </div>
          <div className={s.diagList}>{METRIC_DEFS.map((def) => { const summary = summarizeMetric(analysis.metrics[def.id]); return <div key={def.id}><span>{def.label}</span><span>{summary.min === null || summary.max === null ? 'N/A' : `${summary.min.toFixed(1)}–${summary.max.toFixed(1)}° · 有效 ${(summary.coverage * 100).toFixed(0)}%`}</span></div>; })}</div>
          <p className={s.panelNote}>{analysis.backend === 'CPU' ? '本次使用本机 CPU。' : analysis.backend === 'GPU' ? '本次使用 GPU 后端。' : '后端未记录。'}分析密钥 <span className="mono">{analysis.analysisKey.slice(0, 24)}…</span>。这些都是画面角度，不等于三维测量。</p>
        </div>
        <div className={s.sectionBlock}>
          <div className={s.panelTitle}>证据质量与提醒</div>
          <ul className={s.diagList}>
            {detectionSummary!.detected === 0 && <li>没有检测到可用的姿态帧；不要据此判断动作。</li>}
            {detectionSummary!.valid === 0 && <li>没有高于置信阈值的角度样本；测量显示 N/A。</li>}
            {detectionSummary!.detected > 0 && detectionSummary!.valid < detectionSummary!.total && <li>若某项角度为 N/A，可能是遮挡、置信不足或零向量。请回看原始帧。</li>}
            <li>阶段来自手动事件：当前已标记 {project.events.length}/8 个事件；没有自动事件识别，也没有球追踪。</li>
            <li>参考比较是手工锚点同步；不同视角不可直接比较，归一化只是比例估算。</li>
            <li>这不是医学诊断，不保证训练效果；不输出 GRF、力矩、肌力、精确速度或身高。</li>
          </ul>
        </div>
      </>}
      <div className={s.sectionBlock}>
        <div className={s.panelTitle}>已保存的 AI 分析 <span>{selectedAiCount} 条</span></div>
        {selectedAiCount === 0 ? <p className={s.panelNote}>尚无付费 AI 结果。本地测量与导出不依赖 AI；如需要，点击顶部“付费 AI · 可选”查看说明与报价。</p> : <div className={s.savedAiList}>{project.aiAnalyses!.map((record) => record.result ? (
          <div key={record.requestId} className={s.savedAiRow}><span>{new Date(record.createdAt).toLocaleString('zh-CN', { hour12: false })}<br />{record.provider} · {record.model} {record.simulated ? '· 模拟测试' : ''}</span><Button variant="secondary" size="sm" onClick={() => { setMobileSheet(null); setViewAiRecord(record); }}>查看结果</Button></div>
        ) : null)}</div>}
        <p className={s.panelNote}>AI 结果是生成时的快照，可能不再反映之后更改的备注或显示设置；它不是事实或医疗建议。事件、参考、区间或姿态分析被替换时，相关旧 AI 结果会被清空。</p>
      </div>
    </>
  );
  const notesContent = (
    <>
      <div className={s.sectionBlock}>
        <div className={s.panelTitle}>项目备注 <span>只在本机</span></div>
        <TextArea label="自由备注（不上传，除非你在付费 AI 中单独勾选）" optional value={project.notes} maxLength={4000} className={s.notesArea} placeholder="例如：拍摄机位、当天训练内容、想和教练确认的问题。" onChange={(e) => updateProject({ ...project, notes: e.target.value, updatedAt: nowIso() })} hint="备注保存在本机项目里并随项目 JSON 导出；AI 流程默认不发送备注，需单独勾选。" />
      </div>
      <div className={s.sectionBlock}>
        <div className={s.panelTitle}>时间标注 <span>{project.annotations.length} 条</span></div>
        <div className={s.annotationCompose}><Input label={`在当前位置 ${formatClock(currentTime)} 添加标注`} placeholder="例如：教练建议看这一帧的落地" value={annotationDraft} maxLength={200} onChange={(e) => setAnnotationDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addAnnotation(); }} disabled={analysisRun.running} /><Button variant="secondary" size="sm" onClick={addAnnotation} disabled={!annotationDraft.trim() || analysisRun.running}>添加标注</Button></div>
        {project.annotations.length === 0 ? <p className={s.panelNote}>还没有时间标注。标注会出现在时间轴“标注”轨，可点击定位；它不进入付费 AI 输入。</p> : <div className={s.annotationList}>{[...project.annotations].sort((a, b) => a.time - b.time).map((item) => (
          <div key={item.id} className={s.annotationItem}><button type="button" className={s.eventTime} onClick={() => seekToCurrent(item.time)}>{formatClock(item.time)}</button><p>{item.text}</p><Button variant="ghost" size="sm" aria-label={`删除 ${formatClock(item.time)} 的标注`} onClick={() => deleteAnnotation(item.id)}>删除</Button></div>
        ))}</div>}
      </div>
    </>
  );
  const inspectorContent = inspectorTab === 'properties' ? propertiesContent : inspectorTab === 'metrics' ? metricsContent : inspectorTab === 'diagnosis' ? diagnosisContent : notesContent;
  const mobileContent = mobileSheet === 'analyze' ? null : mobileSheet === 'events' ? propertiesContent : mobileSheet === 'metrics' ? metricsContent : mobileSheet === 'diagnosis' ? diagnosisContent : mobileSheet === 'notes' ? notesContent : null;
  const overlayCompareStage = (
    <div className={s.fullStage} data-testid="compare-overlay">
      <CompareCanvas mode="overlay" mirrorLabel={project.compare.mirror ? '参考（镜像）' : '参考'} current={
        <div className={s.fullStage} data-testid="current-stage"><VideoCanvas videoWidth={currentMedia.width} videoHeight={currentMedia.height} transform={stageTransform} onTransformChange={setStageTransform} hint="滚轮缩放 · 拖动平移 · 双击 1×/2×">
          <VideoPlayer src={currentUrl ?? ''} mediaRef={currentVideoRef} onLoadedMetadata={handleCurrentMetadata} onTimeUpdate={handleCurrentTimeUpdate} onPlay={() => setPlaying(true)} onPause={() => { setPlaying(false); if (projectRef.current?.compare.linked) referenceVideoRef.current?.pause(); }} onEnded={handleCurrentEnded} onError={(message) => { setVideoError(message); setVideoReady(false); }} />
          <PoseOverlay analysis={analysis} time={currentTime} width={currentMedia.width} height={currentMedia.height} layers={layers} reference={referenceOverlay} annotationText={annotationText} />
        </VideoCanvas></div>
      } reference={referenceUrl ? <VideoPlayer src={referenceUrl} mediaRef={referenceVideoRef} onLoadedMetadata={handleReferenceMetadata} onTimeUpdate={handleReferenceTimeUpdate} onPlay={() => setRefPlaying(true)} onPause={() => setRefPlaying(false)} onEnded={() => setRefPlaying(false)} onError={(message) => { setRefVideoError(message); setRefVideoReady(false); }} /> : undefined} />
      {!referenceUrl && refAnalysis && <div className={s.missingStage} style={{ position: 'absolute', inset: 'auto 12px 12px auto', width: 'auto', height: 'auto', borderRadius: 12, padding: '7px 10px', display: 'block', background: 'rgba(13,15,11,.78)', textAlign: 'left', zIndex: 7 }}><span className="fine">参考视频 Blob 缺失：仍显示已缓存参考骨骼，独立播放不可用。</span></div>}
    </div>
  );
  const sideCurrentStage = (
    <div className={s.fullStage} data-testid="current-stage"><VideoCanvas videoWidth={currentMedia.width} videoHeight={currentMedia.height} transform={stageTransform} onTransformChange={setStageTransform} hint="当前 · 滚轮缩放 / 拖动">
      <VideoPlayer src={currentUrl ?? ''} mediaRef={currentVideoRef} onLoadedMetadata={handleCurrentMetadata} onTimeUpdate={handleCurrentTimeUpdate} onPlay={() => setPlaying(true)} onPause={() => { setPlaying(false); if (projectRef.current?.compare.linked) referenceVideoRef.current?.pause(); }} onEnded={handleCurrentEnded} onError={(message) => { setVideoError(message); setVideoReady(false); }} />
      <PoseOverlay analysis={analysis} time={currentTime} width={currentMedia.width} height={currentMedia.height} layers={layers} annotationText={annotationText} />
    </VideoCanvas></div>
  );
  const sideReferenceStage = referenceUrl && refMedia ? (
    <div className={s.fullStage} data-testid="reference-stage"><VideoCanvas videoWidth={refMedia.width} videoHeight={refMedia.height} transform={refTransform} onTransformChange={setRefTransform} hint="参考 · 滚轮缩放 / 拖动">
      <VideoPlayer src={referenceUrl} mediaRef={referenceVideoRef} style={{ transform: project.compare.mirror ? 'scaleX(-1)' : undefined }} onLoadedMetadata={handleReferenceMetadata} onTimeUpdate={handleReferenceTimeUpdate} onPlay={() => setRefPlaying(true)} onPause={() => setRefPlaying(false)} onEnded={() => setRefPlaying(false)} onError={(message) => { setRefVideoError(message); setRefVideoReady(false); }} />
      <PoseOverlay analysis={null} time={refTime} width={refMedia.width} height={refMedia.height} layers={{ ...layers, reference: true }} reference={refAnalysis ? { analysis: refAnalysis, time: refTime, mirror: project.compare.mirror, opacity: 1, normalized: false } : null} annotationText={null} />
    </VideoCanvas></div>
  ) : (
    <div className={s.missingStage} style={{ position: 'absolute', inset: 0, borderRadius: 0 }}><h3 style={{ fontSize: 19 }}>{refMedia ? '参考视频 Blob 缺失' : '还没有参考视频'}</h3><p>{refMedia ? '并排模式需要参考原视频。请在左侧重新关联，或切回骨骼叠加查看已缓存的参考骨骼。' : '在左侧“参考视频”添加一段你有权使用的历史/合法参考视频。'}</p>{refMedia && <div style={{ width: 'min(100%, 360px)' }}><FileDropzone compact label="重新关联参考视频" description="只在本地读取" onFiles={(files) => void handleRelink('reference', files[0])} disabled={relinkBusy} inputTestId="relink-reference-stage-input" /></div>}</div>
  );
  const sideCompareStage = (
    <div className={s.fullStage}>
      <CompareCanvas mode="side-by-side" mirrorLabel={project.compare.mirror ? '参考（镜像）' : '参考'} current={sideCurrentStage} reference={sideReferenceStage} />
    </div>
  );

  return (
    <div className={s.studioPage}>
      <header className={s.bar}>
        <div className={s.barLeft}>
          <Link to={project.motion?'/app/analysis/'+project.id:'/app/projects'} className={s.backLink}>{project.motion?'← 3D 回放':'← 训练回顾'}</Link>
          <span className={s.projectName} title={project.name}>{project.name}</span>
          <span className={`${s.saveState} ${saveError ? s.saveError : ''}`}>{saveError ? `保存失败：${saveError}` : savedAt ? `已自动保存 ${new Date(savedAt).toLocaleTimeString('zh-CN', { hour12: false })}` : '自动保存已开启'}</span>
        </div>
        <div className={s.barActions}>
          <SegmentedControl<WorkMode> label="工作模式" value={mode} onChange={(value) => { if (analysisRun.running) return; setMode(value); }} options={[{ value: 'analyze', label: '分析' }, { value: 'compare', label: '对比' }]} />
          <Button variant="secondary" size="sm" onClick={() => setExportOpen(true)}>导出</Button>
          <Button variant="ghost" size="sm" onClick={() => void saveNow()}>保存</Button>
          <Button variant="secondary" size="sm" onClick={() => setAiOpen(true)}>付费 AI · 可选</Button>
        </div>
      </header>
      <div className={`${s.workspace} ${maximized ? s.workspaceMax : ''}`}>
        <aside className={s.leftPanel} aria-label="素材与分析设置">
          <section className={s.sectionBlock}>
            <div className={s.panelTitle}>当前视频 <span>{formatDuration(currentMedia.end - currentMedia.start)} 动作</span></div>
            {showCurrentMissing ? <>
              <ErrorState title="当前视频 Blob 不在本机" message="这通常发生在导入项目备份后，或浏览器清除了视频数据。请重新选择同一个原视频文件。" code="VIDEO_BLOB_MISSING" />
              <div className={s.relinkBox}><FileDropzone compact label="重新关联当前视频" description="不上传；本地读取并保存到本项目" onFiles={(files) => void handleRelink('current', files[0])} disabled={relinkBusy} inputTestId="relink-current-input" /></div>
            </> : !currentUrl ? <p className={s.panelNote}>正在加载本机视频…</p> : <>
              <div className={s.fileName}>{currentMedia.name}</div>
              <dl className={s.metaList}><div className={s.metaRow}><dt>尺寸 / 时长</dt><dd>{currentMedia.width}×{currentMedia.height} · {formatDuration(currentMedia.duration)}</dd></div><div className={s.metaRow}><dt>文件大小</dt><dd>{formatBytes(currentMedia.size)} · {currentMedia.mime || 'video'}</dd></div><div className={s.metaRow}><dt>解码画面</dt><dd>{videoReady ? '已就绪' : videoError ? '解码失败' : '加载中…'}</dd></div></dl>
              {videoError && <ErrorState title="视频解码出错" message={videoError} onRetry={() => { setVideoError(null); setLoadNonce((n) => n + 1); }} />}
              <details className={s.inlineDetails}><summary>重新关联（替换同一视频）</summary><div><FileDropzone compact label="重新关联当前视频" description="同尺寸与时长会保留分析；不一致会清空旧结果" onFiles={(files) => void handleRelink('current', files[0])} disabled={relinkBusy || analysisRun.running} inputTestId="relink-current-other-input" /></div></details>
            </>}
          </section>
          {!project.motion && <section className={s.sectionBlock}>
            <div className={s.panelTitle}>裁剪动作区间 <span>{currentSpan.toFixed(2)} s</span></div>
            <Slider label="入点（当前片段开始）" min={0} max={currentStartMax} step={0.01} value={currentMedia.start} onChange={(value) => changeCurrentRange(value, currentMedia.end)} format={(value) => `${value.toFixed(2)} s`} disabled={analysisRun.running || showCurrentMissing} />
            <Slider label="出点（当前片段结束）" min={currentEndMin} max={currentMedia.duration} step={0.01} value={currentMedia.end} onChange={(value) => changeCurrentRange(currentMedia.start, value)} format={(value) => `${value.toFixed(2)} s`} disabled={analysisRun.running || showCurrentMissing} />
            <div className={s.clipNumbers}>
              <NumberInput label="入点" value={currentMedia.start} min={0} max={currentStartMax} step={0.01} suffix="s" onChange={(value) => { if (value !== null) changeCurrentRange(value, currentMedia.end); }} />
              <NumberInput label="出点" value={currentMedia.end} min={currentEndMin} max={currentMedia.duration} step={0.01} suffix="s" onChange={(value) => { if (value !== null) changeCurrentRange(currentMedia.start, value); }} />
            </div>
            <p className={s.panelNote}>改变裁剪会清空旧姿态分析、事件、标注与 AI 结果；原视频不被修改。快捷键 I / O 使用当前播放头设置入/出点。</p>
          </section>}
          <section className={s.sectionBlock}>
            <div className={s.panelTitle}>姿态模型与采样 <span>本机推理</span></div>
            <AIModelSelector auto={autoModel} onAutoChange={setAutoModel} tier={tier} onTierChange={setManualTier} recommended={recommendedTier} disabled={analysisRun.running} />
            <Select label="分析采样率" disabled={analysisRun.running} value={String(samplingFps)} onChange={(value) => setSamplingFps(Number(value))} options={[4, 6, 8, 12, 16, 24, 30].map((fps) => ({ value: String(fps), label: `${fps} Hz` }))} hint="目标采样率，不是视频帧率；采样之间不插值。更高并不保证更准。" />
            <Select label="逐帧步进标称帧率" value={String(nominalFps)} onChange={(value) => updateProject({ ...project, current: { ...currentMedia, nominalFps: Number(value) }, updatedAt: nowIso() })} options={[24, 25, 30, 50, 60, 120, 240].map((fps) => ({ value: String(fps), label: `${fps} fps` }))} hint="仅用于标称逐帧步长和显示；真实样本时间来自解码时间戳。" />
            {analysis && !currentCacheMatches && <p className={s.panelNote}><strong className={s.saveError}>当前显示的是缓存结果。</strong> 它的参数是 {analysis.modelTier} / {analysis.samplingFps} Hz，而当前选择是 {tier} / {samplingFps} Hz。点击分析会按新参数重新计算并替换。</p>}
            <div className={s.aiButtonRow}>
              <Button onClick={() => void runAnalysis('current')} disabled={!currentUrl || !videoReady || analysisRun.running} loading={isRunningCurrent}>{isRunningCurrent ? '正在分析当前视频…' : currentAnalyzeLabel}</Button>
              {analysis && currentCacheMatches && analysis.status === 'complete' && <Button variant="secondary" size="sm" onClick={() => void runAnalysis('current', true)} disabled={!currentUrl || !videoReady || analysisRun.running}>重新分析</Button>}
            </div>
            {analysisRun.running && <div className={s.progressWrap}><AnalysisProgress stage={`${analysisRole === 'reference' ? '参考视频' : '当前视频'} · ${analysisRun.stage}`} progress={analysisRun.progress} detail={analysisRun.detail} framesDone={analysisRun.done} framesTotal={analysisRun.total} model={`${tier === 'lite' ? 'Lite' : tier === 'standard' ? 'Standard' : 'Precision'} · ${samplingFps} Hz`} onCancel={cancelAnalysis} /></div>}
            {analysisError && !analysisRun.running && <ErrorState title="姿态分析没有完成" message={analysisError.message} code={analysisError.code} onRetry={() => void runAnalysis(analysisError.role, false)} retryLabel="重试 / 继续未完成的分析" />}
            {analysis && <p className={s.panelNote}>已记录：{analysis.modelVersion} · {analysis.backend} 后端 · {analysis.frameCount} 个样本 · 采样 {analysis.samplingFps} Hz · {(analysis.elapsedMs / 1000).toFixed(1)} s。可取消、可断点续算；同一密钥可复用缓存。</p>}
          </section>
          <section className={s.sectionBlock}>
            <div className={s.panelTitle}>参考视频 <span>{refMedia ? '可选' : '未添加'}</span></div>
            {!refMedia ? <FileDropzone compact accept="video/*,.mp4,.mov,.webm" label="添加参考视频（可选）" description="历史 / 训练前后 / 你有权使用的合法参考" onFiles={(files) => void handleAddReference(files[0])} disabled={relinkBusy || analysisRun.running} inputTestId="add-reference-input" />
              : <div className={s.referenceCard}>
                <div className={s.referenceName}>{refMedia.name}</div>
                <dl className={s.metaList}><div className={s.metaRow}><dt>参考片段</dt><dd>{refMedia.start.toFixed(2)}–{refMedia.end.toFixed(2)} s · {formatDuration(refMedia.end - refMedia.start)}</dd></div><div className={s.metaRow}><dt>尺寸</dt><dd>{refMedia.width}×{refMedia.height} · {refVideoReady ? '已就绪' : referenceUrl ? '加载中…' : '缺失 Blob'}</dd></div><div className={s.metaRow}><dt>姿态分析</dt><dd>{refAnalysis ? `${refAnalysis.status === 'complete' ? '完成' : '部分完成'} · ${refAnalysis.modelTier} · ${refAnalysis.backend}` : '尚未分析'}</dd></div></dl>
                {showReferenceMissing ? <><ErrorState title="参考视频 Blob 不在本机" message="请重新关联同一个参考原视频；当前已有的参考骨骼分析仍可用于叠加，但独立播放不可用。" code="VIDEO_BLOB_MISSING" /><FileDropzone compact label="重新关联参考视频" description="本地读取，不上传" onFiles={(files) => void handleRelink('reference', files[0])} disabled={relinkBusy} inputTestId="relink-reference-input" /></> : referenceUrl && refVideoError && <ErrorState title="参考视频解码出错" message={refVideoError} onRetry={() => { setRefVideoError(null); setRelinkBusy(false); setLoadNonce((n) => n + 1); }} />}
                <div className={s.referenceActions}>
                  <Button variant="secondary" size="sm" onClick={() => void runAnalysis('reference')} disabled={!referenceUrl || !refVideoReady || analysisRun.running} loading={isRunningRef}>{isRunningRef ? '正在分析参考…' : referenceAnalyzeLabel}</Button>
                  {refAnalysis && referenceCacheMatches && refAnalysis.status === 'complete' && <Button variant="ghost" size="sm" onClick={() => void runAnalysis('reference', true)} disabled={!referenceUrl || !refVideoReady || analysisRun.running}>重新分析</Button>}
                </div>
                <details className={s.inlineDetails}><summary>参考裁剪</summary><div className={s.clipNumbers}>
                  <NumberInput label="参考入点" value={refMedia.start} min={0} max={Math.max(0, refMedia.end - 0.05)} step={0.01} suffix="s" onChange={(value) => { if (value !== null) changeReferenceRange(value, refMedia.end); }} />
                  <NumberInput label="参考出点" value={refMedia.end} min={Math.min(refMedia.duration, refMedia.start + 0.05)} max={refMedia.duration} step={0.01} suffix="s" onChange={(value) => { if (value !== null) changeReferenceRange(refMedia.start, value); }} />
                </div><p className={s.panelNote}>改变参考裁剪会清空参考分析、参考事件与旧 AI 结果。原视频不被修改。</p></details>
                <details className={s.inlineDetails}><summary>更换参考视频</summary><div><FileDropzone compact label="选择新的参考视频" description="替换参考会清空参考分析与参考事件" onFiles={(files) => void handleAddReference(files[0])} disabled={relinkBusy || analysisRun.running} inputTestId="replace-reference-input" /></div></details>
                <div className={s.referenceActions}><Button variant="ghost" size="sm" onClick={() => { setMobileSheet(null); setRemoveRefOpen(true); }} disabled={analysisRun.running}>移除参考</Button></div>
              </div>}
            <p className={s.panelNote}>当前金色、参考蓝色。参考不同视角不可直接比较；对齐只是手动锚点同步，不是高精度时间对齐。</p>
          </section>
          <section className={s.sectionBlock}>
            <div className={s.panelTitle}>AI 辅助 <span>可选 · 默认关闭</span></div>
            <div className={s.aiButtonRow}><Button variant="secondary" size="sm" onClick={() => setAiOpen(true)}>付费 AI · 查看说明与报价</Button></div>
            <p className={s.panelNote}>不发送视频或图片。只有主动授权、查看范围与报价、逐次确认后才发送结构化文本摘要；基础功能不依赖它。当前没有真实扣款。</p>
          </section>
        </aside>

        <section className={s.center} aria-label="视频画布">
          <div className={`${s.canvasCard}`} ref={stageWrapRef}>
            <div className={s.canvasToolbar}>
              <div className={s.toolGroup}>
                <IconButton label="缩小画布" size="sm" onClick={() => zoomStage(1 / 1.25)}><span aria-hidden="true">−</span></IconButton>
                <IconButton label="放大画布" size="sm" onClick={() => zoomStage(1.25)}><span aria-hidden="true">＋</span></IconButton>
                <span className={s.toolMeta}>{Math.round(stageTransform.zoom * 100)}% · {Math.round(stageTransform.rotation)}°</span>
                <IconButton label="适应画布并重置平移与旋转" size="sm" onClick={resetStage}><span aria-hidden="true">⌂</span></IconButton>
                <IconButton label="向左旋转 90 度" size="sm" onClick={() => rotateStage(-90)}><span aria-hidden="true">↺</span></IconButton>
                <IconButton label="向右旋转 90 度" size="sm" onClick={() => rotateStage(90)}><span aria-hidden="true">↻</span></IconButton>
                <IconButton label="全屏画布" size="sm" onClick={() => void enterFullscreen()}><span aria-hidden="true">⛶</span></IconButton>
                <IconButton label="最大化画布（F）" size="sm" active={maximized} onClick={() => setMaximized((prev) => !prev)}><span aria-hidden="true">▣</span></IconButton>
                <button type="button" className={s.maximizeExit} onClick={() => setMaximized(false)}>退出最大化 · Esc</button>
              </div>
              <div className={s.toolGroup}><span className={s.toolMeta}>{mode === 'compare' ? '参考对比' : '单视频分析'} · {analysis ? `${analysis.frameCount} 样本` : '尚未分析'} · 2D</span></div>
            </div>
            {mode === 'compare' && <div className={s.compareBar} aria-label="参考对比设置">
              <SegmentedControl<'overlay' | 'side-by-side'> label="对比画布布局" value={compareView} onChange={setCompareView} options={[{ value: 'overlay', label: '骨骼叠加' }, { value: 'side-by-side', label: '并排' }]} />
              <ToggleButton pressed={project.compare.linked} onPressedChange={(pressed) => { if (!analysisRun.running) setComparePatch({ linked: pressed }); }} disabled={analysisRun.running}>联动播放</ToggleButton>
              <ToggleButton pressed={project.compare.mirror} onPressedChange={(pressed) => setComparePatch({ mirror: pressed })} disabled={analysisRun.running}>镜像参考</ToggleButton>
              <ToggleButton pressed={project.compare.normalized} onPressedChange={(pressed) => setComparePatch({ normalized: pressed })} disabled={analysisRun.running || compareView === 'side-by-side'}>人体比例归一化</ToggleButton>
              <details className={s.compareAdvanced}>
                <summary>对齐与透明度 · {project.compare.offsetSec.toFixed(2)} s{project.compare.anchorType ? ` · ${EVENT_LABELS[project.compare.anchorType]}` : ''}</summary>
                <div className={s.advancedPanel}>
                  <label className={s.compareField}>锚点
                    <select aria-label="对齐锚点" value={project.compare.anchorType ?? ''} onChange={(e) => setAnchor(e.target.value)} disabled={analysisRun.running} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }}>
                      <option value="">手动偏移</option>{EVENT_ORDER.map((type) => <option key={type} value={type}>{EVENT_LABELS[type]}</option>)}
                    </select>
                  </label>
                  <span className={s.compareField}>偏移 <NumberInput value={Number(project.compare.offsetSec.toFixed(3))} step={0.01} suffix="s" onChange={(value) => { if (value !== null) setOffset(value); }} /></span>
                  <span className={s.compareField}><button type="button" className={s.miniBtn} onClick={() => nudgeOffset(-0.05)}>-0.05s</button><button type="button" className={s.miniBtn} onClick={() => nudgeOffset(0.05)}>+0.05s</button></span>
                  <span className={s.compareField}>透明度 <input type="range" aria-label="参考叠加透明度" min={0.15} max={1} step={0.05} value={project.compare.referenceOpacity} onChange={(e) => setComparePatch({ referenceOpacity: Number(e.target.value) })} /></span>
                  <span className={s.compareNote}>偏移 = 当前时间 − 参考时间（绝对媒体秒）。锚点对齐：{project.compare.anchorType ? `${EVENT_LABELS[project.compare.anchorType]} · ${project.compare.anchorType && anchorOffset(project, project.compare.anchorType) === null ? '缺少一侧事件' : '已对齐'}` : '未设置（手动）'}。{project.compare.mirror ? '参考已镜像：显示侧左右名称对调，原始测量不变。' : '未镜像。'}{project.compare.normalized ? ' 归一化仅对齐髋中点与躯干长度（Estimated），不旋转、不声称三维对齐。' : ''}</span>
                </div>
              </details>
            </div>}
            <div className={s.canvasArea}>
              {showCurrentMissing ? <div className={s.missingStage}>
                <span className="badge-like">VIDEO BLOB MISSING</span><h3>这个项目还缺当前视频</h3><p>如果是导入的项目备份，原来只保存了元数据、测量与关键点，没有视频 Blob。请重新选择你保存的原视频文件；文件只在本地读取。</p>
                <div style={{ width: 'min(100%, 460px)' }}><FileDropzone compact label="重新关联当前视频" description="不上传 · 保存到本机 IndexedDB" onFiles={(files) => void handleRelink('current', files[0])} disabled={relinkBusy} inputTestId="relink-current-stage-input" /></div>
                {relinkBusy && <span className="fine">正在校验并关联…</span>}
              </div> : null}
              {!showCurrentMissing && currentUrl && mode === 'analyze' && <div className={`${s.fullStage}`} data-testid="current-stage">
                <VideoCanvas videoWidth={currentMedia.width} videoHeight={currentMedia.height} transform={stageTransform} onTransformChange={setStageTransform} hint="滚轮缩放 · 拖动平移 · 双击 1×/2×">
                  <VideoPlayer src={currentUrl} mediaRef={currentVideoRef} onLoadedMetadata={handleCurrentMetadata} onTimeUpdate={handleCurrentTimeUpdate} onPlay={() => setPlaying(true)} onPause={() => { setPlaying(false); if (projectRef.current?.compare.linked) referenceVideoRef.current?.pause(); }} onEnded={handleCurrentEnded} onError={(message) => { setVideoError(message); setVideoReady(false); }} />
                  <PoseOverlay analysis={analysis} time={currentTime} width={currentMedia.width} height={currentMedia.height} layers={layers} annotationText={annotationText} />
                </VideoCanvas>
              </div>}
              {mode === 'analyze' && referenceUrl && <div className={s.hiddenVideo} aria-hidden="true">
                <VideoPlayer src={referenceUrl} mediaRef={referenceVideoRef} onLoadedMetadata={handleReferenceMetadata} onTimeUpdate={handleReferenceTimeUpdate} onPlay={() => setRefPlaying(true)} onPause={() => setRefPlaying(false)} onEnded={() => setRefPlaying(false)} onError={(message) => { setRefVideoError(message); setRefVideoReady(false); }} />
              </div>}
              {!showCurrentMissing && currentUrl && mode === 'compare' && (compareView === 'overlay' ? overlayCompareStage : sideCompareStage)}
              {videoError && <div className={s.videoError}><ErrorState title="视频无法解码" message={videoError} code="VIDEO_DECODE_FAILED" onRetry={() => { setVideoError(null); setLoadNonce((n) => n + 1); }} /></div>}
            </div>
            <div className={s.transportRow}>
              <VideoTransport compact={isMobile} playing={playing} onTogglePlay={togglePlay} currentTime={currentTime} duration={currentMedia.end} onStep={stepCurrent} nominalFps={nominalFps} playbackRate={playbackRate} onPlaybackRateChange={setPlaybackRate} loop={loop} onLoopChange={setLoop} disabled={!currentUrl || !videoReady || analysisRun.running} />
              {mode === 'compare' && refMedia && !project.compare.linked && <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}><Badge tone="blue">参考独立播放</Badge><VideoTransport compact playing={refPlaying} onTogglePlay={toggleRefPlay} currentTime={refTime} duration={refMedia.duration} onStep={stepReference} nominalFps={refMedia.nominalFps ?? 30} playbackRate={playbackRate} onPlaybackRateChange={setPlaybackRate} disabled={!referenceUrl || !refVideoReady || analysisRun.running} /><input type="range" aria-label="参考时间定位" min={refMedia.start} max={refMedia.end} step={0.01} value={clamp(refTime, refMedia.start, refMedia.end)} onChange={(e) => seekToReference(Number(e.target.value))} disabled={!referenceUrl || !refVideoReady || analysisRun.running} style={{ width: 112, accentColor: 'var(--reference)' }} /></div>}
              {mode === 'analyze' && <span className={s.transportHint}>逐帧 = ±1/{nominalFps} s 的真实 seek（标称 {nominalFps} fps）。VFR 的真实时间戳另记于样本，不用帧号乘 fps 冒充。空格播放 · ←/→ 步进 · I/O 入出点 · M 标记 · B 骨骼 · F 最大化 · Ctrl/Cmd+S 保存</span>}
            </div>
          </div>
          <div className={s.timelineWrap}>
            <Timeline currentTime={currentTime} clipStart={currentMedia.start} clipEnd={currentMedia.end} events={project.events} annotations={project.annotations} metricSamples={analysis?.metrics ?? null} selectedMetrics={TIMELINE_METRICS}
              reference={refMedia ? { clipStart: refMedia.start, clipEnd: refMedia.end, events: project.referenceEvents, currentTime: refTime, offsetSec: project.compare.offsetSec } : null}
              onSeek={seekToCurrent} fps={nominalFps} compact={isMobile} />
          </div>
        </section>

        <aside className={s.rightPanel} aria-label="检查器">
          <div className={s.tabsWrap}><Tabs<InspectorTab> options={[{ id: 'properties', label: '属性' }, { id: 'metrics', label: '测量' }, { id: 'diagnosis', label: '诊断' }, { id: 'notes', label: '备注' }]} value={inspectorTab} onChange={setInspectorTab} label="检查器" idPrefix="studio-inspector" /></div>
          <div className={s.inspectorBody}>{inspectorContent}</div>
        </aside>
      </div>

      {isMobile && <>
        <nav className={s.mobileDock} aria-label="工作台工具栏">
          <button type="button" className={s.dockButton} onClick={() => setMobileSheet('analyze')}><span aria-hidden="true">◈</span><span>分析</span></button>
          <button type="button" className={s.dockButton} onClick={() => setMobileSheet('events')}><span aria-hidden="true">◎</span><span>事件</span></button>
          <button type="button" className={s.dockButton} onClick={() => setMobileSheet('metrics')}><span aria-hidden="true">∠</span><span>测量</span></button>
          <button type="button" className={s.dockButton} onClick={() => setMobileSheet('diagnosis')}><span aria-hidden="true">◇</span><span>诊断</span></button>
          <button type="button" className={s.dockButton} onClick={() => setMobileSheet('notes')}><span aria-hidden="true">✎</span><span>标注</span></button>
        </nav>
        <BottomSheet open={mobileSheet !== null} onClose={mobileSheetClose} title={mobileSheet ? MOBILE_TITLES[mobileSheet] : ''}>
          <div className={s.mobileSheetBody}>{mobileSheet === 'analyze' ? <>
            <section className={s.sectionBlock}><div className={s.panelTitle}>当前视频</div>{showCurrentMissing ? <><ErrorState title="当前视频 Blob 不在本机" message="请重新关联同一个原视频文件。" code="VIDEO_BLOB_MISSING" /><FileDropzone compact label="重新关联当前视频" description="本地读取，不上传" onFiles={(files) => void handleRelink('current', files[0])} disabled={relinkBusy} inputTestId="relink-current-mobile-input" /></> : <><div className={s.fileName}>{currentMedia.name}</div><dl className={s.metaList}><div className={s.metaRow}><dt>尺寸 / 时长</dt><dd>{currentMedia.width}×{currentMedia.height} · {formatDuration(currentMedia.duration)}</dd></div><div className={s.metaRow}><dt>动作区间</dt><dd>{currentMedia.start.toFixed(2)}–{currentMedia.end.toFixed(2)} s</dd></div></dl></>}</section>
            {!project.motion && <section className={s.sectionBlock}><div className={s.panelTitle}>裁剪动作区间 <span>{currentSpan.toFixed(2)} s</span></div>
              <Slider label="入点" min={0} max={currentStartMax} step={0.01} value={currentMedia.start} onChange={(value) => changeCurrentRange(value, currentMedia.end)} format={(value) => `${value.toFixed(2)} s`} disabled={analysisRun.running || showCurrentMissing} />
              <Slider label="出点" min={currentEndMin} max={currentMedia.duration} step={0.01} value={currentMedia.end} onChange={(value) => changeCurrentRange(currentMedia.start, value)} format={(value) => `${value.toFixed(2)} s`} disabled={analysisRun.running || showCurrentMissing} />
              <div className={s.clipNumbers}><NumberInput label="入点" value={currentMedia.start} min={0} max={currentStartMax} step={0.01} suffix="s" onChange={(value) => { if (value !== null) changeCurrentRange(value, currentMedia.end); }} /><NumberInput label="出点" value={currentMedia.end} min={currentEndMin} max={currentMedia.duration} step={0.01} suffix="s" onChange={(value) => { if (value !== null) changeCurrentRange(currentMedia.start, value); }} /></div>
            </section>}
            <section className={s.sectionBlock}><div className={s.panelTitle}>姿态模型与采样</div>
              <AIModelSelector auto={autoModel} onAutoChange={setAutoModel} tier={tier} onTierChange={setManualTier} recommended={recommendedTier} disabled={analysisRun.running} />
              <Select label="分析采样率" disabled={analysisRun.running} value={String(samplingFps)} onChange={(value) => setSamplingFps(Number(value))} options={[4, 6, 8, 12, 16, 24, 30].map((fps) => ({ value: String(fps), label: `${fps} Hz` }))} />
              <Select label="标称帧率（只用于逐帧步进）" value={String(nominalFps)} onChange={(value) => updateProject({ ...project, current: { ...currentMedia, nominalFps: Number(value) }, updatedAt: nowIso() })} options={[24, 25, 30, 50, 60, 120, 240].map((fps) => ({ value: String(fps), label: `${fps} fps` }))} />
              {analysis && !currentCacheMatches && <p className={s.panelNote}><strong className={s.saveError}>当前显示的是缓存结果（{analysis.modelTier} / {analysis.samplingFps} Hz）。</strong> 点击分析会按新参数替换。</p>}
              <div className={s.aiButtonRow}><Button onClick={() => void runAnalysis('current')} disabled={!currentUrl || !videoReady || analysisRun.running} loading={isRunningCurrent}>{isRunningCurrent ? '正在分析…' : currentAnalyzeLabel}</Button>{analysis && currentCacheMatches && analysis.status === 'complete' && <Button variant="secondary" size="sm" onClick={() => void runAnalysis('current', true)} disabled={!currentUrl || !videoReady || analysisRun.running}>重新分析</Button>}</div>
              {analysisRun.running && <AnalysisProgress stage={`${analysisRole === 'reference' ? '参考' : '当前'} · ${analysisRun.stage}`} progress={analysisRun.progress} detail={analysisRun.detail} framesDone={analysisRun.done} framesTotal={analysisRun.total} model={`${tier} · ${samplingFps} Hz`} onCancel={cancelAnalysis} />}
              {analysisError && !analysisRun.running && <ErrorState title="姿态分析没有完成" message={analysisError.message} code={analysisError.code} onRetry={() => void runAnalysis(analysisError.role, false)} retryLabel="重试 / 继续" />}
              {analysis && <p className={s.panelNote}>已记录 {analysis.modelTier} · {analysis.backend} · {analysis.frameCount} 样本 · {analysis.samplingFps} Hz · {(analysis.elapsedMs / 1000).toFixed(1)} s。</p>}
            </section>
            <section className={s.sectionBlock}><div className={s.panelTitle}>参考视频 <span>{refMedia ? '可选' : '未添加'}</span></div>
              {!refMedia ? <FileDropzone compact accept="video/*,.mp4,.mov,.webm" label="添加参考视频（可选）" description="历史 / 训练前后 / 合法参考" onFiles={(files) => void handleAddReference(files[0])} disabled={relinkBusy || analysisRun.running} inputTestId="add-reference-mobile-input" /> : <div className={s.referenceCard}><div className={s.referenceName}>{refMedia.name}</div><dl className={s.metaList}><div className={s.metaRow}><dt>参考区间</dt><dd>{refMedia.start.toFixed(2)}–{refMedia.end.toFixed(2)} s</dd></div><div className={s.metaRow}><dt>分析</dt><dd>{refAnalysis ? `${refAnalysis.status === 'complete' ? '完成' : '部分完成'} · ${refAnalysis.backend}` : '尚未分析'}</dd></div></dl>
                <div className={s.referenceActions}><Button variant="secondary" size="sm" onClick={() => void runAnalysis('reference')} disabled={!referenceUrl || !refVideoReady || analysisRun.running} loading={isRunningRef}>{isRunningRef ? '正在分析参考…' : referenceAnalyzeLabel}</Button>{refAnalysis && referenceCacheMatches && refAnalysis.status === 'complete' && <Button variant="ghost" size="sm" onClick={() => void runAnalysis('reference', true)} disabled={!referenceUrl || !refVideoReady || analysisRun.running}>重新分析</Button>}</div>
                {showReferenceMissing && <FileDropzone compact label="重新关联参考视频" description="只在本地读取" onFiles={(files) => void handleRelink('reference', files[0])} disabled={relinkBusy} inputTestId="relink-reference-mobile-input" />}
                <details className={s.inlineDetails}><summary>参考裁剪</summary><div className={s.clipNumbers}><NumberInput label="参考入点" value={refMedia.start} min={0} max={Math.max(0, refMedia.end - 0.05)} step={0.01} suffix="s" onChange={(value) => { if (value !== null) changeReferenceRange(value, refMedia.end); }} /><NumberInput label="参考出点" value={refMedia.end} min={Math.min(refMedia.duration, refMedia.start + 0.05)} max={refMedia.duration} step={0.01} suffix="s" onChange={(value) => { if (value !== null) changeReferenceRange(refMedia.start, value); }} /></div></details>
                <div className={s.referenceActions}><Button variant="ghost" size="sm" onClick={() => { setMobileSheet(null); setRemoveRefOpen(true); }} disabled={analysisRun.running}>移除参考</Button></div>
              </div>}
            </section>
            {layerGrid}
          </> : mobileContent}</div>
        </BottomSheet>
      </>}

      <PaidAnalysisDialog open={aiOpen} project={project} currentTimeAbs={currentTime} onClose={() => { setAiOpen(false); setMobileSheet(null); }} onSeek={(absTime) => seekToCurrent(absTime)} onCompleted={(record) => {
        const next = commitProject((prev) => prev ? { ...prev, aiAnalyses: [...(prev.aiAnalyses ?? []).filter((item) => item.requestId !== record.requestId), record], updatedAt: nowIso() } : prev);
        if (next) void putProject(next).then(() => setSavedAt(nowIso())).catch((error) => setSaveError(errorMessage(error)));
        toast('AI 分析结果已保存到本机项目。可在“诊断”中再次查看。', 'success');
      }} />
      <Dialog open={quickMarkOpen} onClose={() => setQuickMarkOpen(false)} title={`在当前 ${formatClock(currentTime)} 标记事件`} description="选择事件类型；同一类型已有事件时会被当前位置替换。没有自动识别或事件猜测。" size="md" footer={<Button variant="secondary" onClick={() => setQuickMarkOpen(false)}>取消</Button>}>
        <div className={s.quickGrid}>{EVENT_ORDER.map((type) => { const existing = project.events.find((event) => event.type === type); return <Button key={type} variant="secondary" size="sm" onClick={() => { markEvent('current', type); setQuickMarkOpen(false); }} disabled={analysisRun.running}>{EVENT_LABELS[type]}{existing ? ` · ${formatClock(existing.time)}` : ''}</Button>; })}</div>
      </Dialog>
      <Dialog open={exportOpen} onClose={() => setExportOpen(false)} title="导出与备份" description="所有导出都在当前设备生成，不上传。JSON 包含测量与关键点，请妥善保管。" size="md" footer={<Button variant="secondary" onClick={() => setExportOpen(false)}>关闭</Button>}>
        <div className={s.exportOptions}>
          <div className={s.exportCard}><div><strong>项目 JSON 备份</strong><p>项目元数据、视频元数据、手动事件、阶段相关标注、姿态关键点、二维角度、备注与 AI 结果；不含原始视频 Blob。导入后若本机没有视频，需要重新关联原视频。</p></div><Button variant="secondary" size="sm" onClick={() => { exportProjectJson(project); setExportOpen(false); toast('项目 JSON 已生成。请另存原视频；备份不包含视频 Blob。', 'success'); }}>导出 JSON</Button></div>
          <div className={s.exportCard}><div><strong>所有已存二维指标 CSV</strong><p>包含当前与参考已保存的姿态分析，每行一个样本：角色、指标、时间、角度值、置信度、N/A 原因、数据类型。可在表格软件中打开；N/A 不填数。</p></div><Button variant="secondary" size="sm" onClick={() => { exportMetricsCsv(project); setExportOpen(false); toast(analysis ? '指标 CSV 已生成。' : '已导出 CSV 表头（尚无姿态测量）。', analysis ? 'success' : 'info'); }}>导出 CSV</Button></div>
          <div className={s.exportCard}><div><strong>当前帧 PNG（含叠加层）</strong><p>把当前解码帧与画面中显示的姿态叠加（骨骼、关节、角度等）合成为 PNG；不会导出整段视频，也不包含编辑器界面。当前时间 {formatClock(currentTime)}。</p></div><Button variant="secondary" size="sm" onClick={() => void exportPng()} disabled={!currentUrl || !videoReady}>导出当前帧 PNG</Button></div>
          <p className={s.panelNote}>没有“分享到云端”或“上传社区”按钮。自动保存只保存在这个浏览器；请自行保留原视频和项目备份。PNG 中可能含他人画面，公开分享前请确认你有相应权利。</p>
        </div>
      </Dialog>
      <Dialog open={Boolean(viewAiRecord && viewAiRecord.result)} onClose={() => setViewAiRecord(null)} title="已保存的 AI 分析" description="这是生成时的快照。付费 AI 辅助内容不是事实、医学诊断或训练效果保证。" size="xl" footer={<Button onClick={() => setViewAiRecord(null)}>关闭</Button>}>
        {viewAiRecord?.result && <>
          <div className={s.resultModalMeta}><Badge tone={viewAiRecord.simulated ? 'orange' : 'gold'}>{viewAiRecord.simulated ? '模拟计费测试 · 非模型输出' : '付费 AI / Paid AI'}</Badge><span className="fine">{new Date(viewAiRecord.createdAt).toLocaleString('zh-CN', { hour12: false })} · {viewAiRecord.provider} · {viewAiRecord.modelVersion}</span></div>
          <AiResultView result={viewAiRecord.result} simulated={viewAiRecord.simulated} onSeek={(relativeTime) => { seekToCurrent(project.current.start + relativeTime); setViewAiRecord(null); toast(`已定位到 ${formatClock(project.current.start + relativeTime)}，请查看原始帧核对证据。`, 'info'); }} />
          {viewAiRecord.quote && <details className={s.inlineDetails} style={{ marginTop: 14 }}><summary>查看本次实际账单</summary><div style={{ marginTop: 10 }}><PricingBreakdown quote={viewAiRecord.quote} actual={viewAiRecord.billing} /></div></details>}
        </>}
      </Dialog>
      <Dialog open={removeRefOpen} onClose={() => setRemoveRefOpen(false)} title="移除参考视频？" size="sm" footer={<><Button variant="secondary" onClick={() => setRemoveRefOpen(false)}>取消</Button><Button variant="danger" onClick={() => void confirmRemoveReference()}>确认移除</Button></>}>
        <p className={s.panelNote}>将从本项目删除参考视频 Blob（若未被其他项目引用）、参考分析、参考事件以及所有已保存的 AI 结果；当前视频、当前姿态分析与备注不受影响。此操作不可撤销。</p>
      </Dialog>
    </div>
  );
}
