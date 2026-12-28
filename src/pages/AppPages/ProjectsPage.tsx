import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { getProject } from '@/storage/db';
import { removeProject, importProject } from '@/features/projects/projectStore';
import { exportProjectJson } from '@/features/projects/exportUtils';
import { EVENT_LABELS } from '@/features/timeline/phases';
import { Button, Dialog, IconButton, Slider, useToast } from '@/design-system';
import { Icon } from '@/app/Icon';
import { METRIC_DEFS, metricDef, nearestSample, summarizeMetric } from '@/engine/biomechanics/metrics';
import type { MetricId, MotionAction, Project } from '@/types/domain';
import { ACTIONS, clock, projectUrl, recordedAt } from '../Motion/motion';
import {
  degrees,
  preferredMetric,
  samplesFor,
  trainingHistory,
  type TrainingRecord,
} from '../Motion/angles3d';
import { RigView } from '../Motion/RigView';
import s from './ProjectsPage.module.css';

const playerKey = (p: TrainingRecord) => JSON.stringify([p.motion?.number, p.athlete]);
const playerLabel = (p: TrainingRecord) => '#' + p.motion!.number + (p.athlete ? ' · ' + p.athlete : '');
const title = (p: TrainingRecord) =>
  p.motion
    ? '#' + p.motion.number + ' ' + ACTIONS[p.motion.action] + (p.athlete ? ' · ' + p.athlete : '')
    : p.name;
const status = (p: TrainingRecord) =>
  p.stopped
    ? '需核对'
    : p.status === 'complete'
      ? '已分析'
      : p.status === 'partial'
        ? '可继续'
        : p.status === 'error'
          ? '待重试'
          : '待分析';
const isComplete = (p: TrainingRecord) => p.status === 'complete' && !p.stopped;
const canReview = (p: TrainingRecord) => p.motion && p.status === 'complete';
const dateLabel = (iso: string) => {
  const d = new Date(iso);
  return (d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '年') + recordedAt(iso);
};

function Court() {
  return (
    <svg
      className={s.court}
      viewBox="0 0 288 160"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <g stroke="var(--border-strong)" strokeWidth="1.5">
        <path d="M47 66H228L275 135H14L47 66ZM107 66L101 135M168 66L188 135M137 66L145 135" />
        <path d="M126 33L153 101M126 38L153 106M130 39V48M135 51V60M140 64V73M145 77V86M150 89V98" />
        <path d="M72 94Q102 27 157 27M200 40Q227 60 245 109" strokeDasharray="3 5" strokeWidth="2" />
      </g>
      <path d="M126 24V60M153 92V145M126 28L153 96M126 42L153 110" strokeWidth="2.2" />
      <ellipse cx="245" cy="111" rx="8" ry="3" fill="var(--accent)" stroke="none" />
      <g transform="translate(158 10) rotate(-16 20 20)">
        <circle cx="20" cy="20" r="19" fill="var(--surface)" strokeWidth="2.5" />
        {[0, 120, 240].map((a) => (
          <g key={a} transform={'rotate(' + a + ' 20 20)'} strokeWidth="2">
            <path d="M20 20Q18 12 10 4M27 17Q25 7 19 1M34 17Q33 10 28 3" />
          </g>
        ))}
      </g>
    </svg>
  );
}

// Read just the active analysis. A JSON backup can be replayed without the original video.
type Cue = { peak: 'max' | 'min'; onPeak: (peak: 'max' | 'min') => void };

function Replay({ row, metric, ...cue }: { row: TrainingRecord; metric: MetricId } & Cue) {
  const [project, setProject] = useState<Project | null>();
  useEffect(() => {
    let current = true;
    getProject(row.id).then(
      (result) => {
        if (current) setProject(result);
      },
      () => {
        if (current) setProject(null);
      },
    );
    return () => {
      current = false;
    };
  }, [row.id]);
  if (!project?.analysis?.frames.some((f) => f.detected && f.worldLandmarks)) {
    return (
      <div className={s.unavailable} role="status">
        {project === undefined ? '正在载入动作…' : '暂无 3D 动作，请打开完整分析核对。'}
      </div>
    );
  }
  return <Player key={metric} {...cue} project={project} metric={metric} valid={row.peaks[metric] != null} />;
}

function Player({
  project,
  metric,
  valid,
  peak,
  onPeak,
}: { project: Project; metric: MetricId; valid: boolean } & Cue) {
  const { start, end, width, height } = project.current;
  const { key: locationKey } = useLocation();
  const analysis = project.analysis!;
  const samples = useMemo(() => samplesFor(analysis, metric), [analysis, metric]);
  const extent = useMemo(() => (valid ? summarizeMetric(samples) : null), [samples, valid]);
  const markers = useMemo(
    () =>
      project.events
        .filter((event) => event.time >= start && event.time <= end)
        .sort((a, b) => a.time - b.time),
    [project, start, end],
  );
  const [time, setTime] = useState(() =>
    Math.max(
      start,
      Math.min(
        end,
        (peak === 'min' ? extent?.minTime : extent?.maxTime) ??
          markers.find((m) => m.type === 'contact')?.time ??
          markers[0]?.time ??
          analysis.frames.find((f) => f.detected && f.worldLandmarks)?.time ??
          start,
      ),
    ),
  );
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(0.5);
  const seek = (at: number) => {
    setPlaying(false);
    setTime(Math.min(end, Math.max(start, at)));
  };
  // Selecting the current chart point again returns to its peak, preserving the camera.
  useEffect(() => {
    const at = peak === 'min' ? extent?.minTime : extent?.maxTime;
    if (at != null) seek(at);
  }, [locationKey, peak, extent]);
  useEffect(() => {
    if (!playing) return;
    const began = performance.now(),
      from = time;
    let id: number;
    const tick = (now: number) => {
      const next = from + (Math.max(0, now - began) * speed) / 1000;
      setTime(Math.min(next, end));
      if (next < end) id = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, speed, end]);

  return (
    <div className={s.player}>
      <div className={s.stage}>
        <RigView
          analysis={analysis}
          time={time}
          mode="3d"
          width={width}
          height={height}
          selected={valid ? metric : undefined}
          value={valid ? nearestSample(samples, time, 0.68 / analysis.samplingFps)?.value : null}
        />
      </div>
      <div className={s.controls}>
        <IconButton
          label={playing ? '暂停' : '播放'}
          variant="solid"
          size="sm"
          onClick={() => {
            if (time >= end - 0.001) setTime(start);
            setPlaying(!playing);
          }}
        >
          <Icon name={playing ? 'pause' : 'play'} size={16} />
        </IconButton>
        <Slider
          label="回放进度"
          min={start}
          max={end}
          step={0.001}
          value={time}
          format={(t) => clock(t - start)}
          onChange={seek}
        />
        <span>{clock(time - start)}</span>
        <button
          aria-label={'当前 ' + speed + ' 倍速，点击切换'}
          onClick={() => setSpeed(speed === 1 ? 0.5 : 1)}
        >
          {speed}×
        </button>
      </div>
      {(extent || markers.length > 0) && (
        <div className={s.markers} aria-label="定位关键时刻">
          {extent &&
            (['min', 'max'] as const).map((key) => {
              const at = key === 'max' ? extent.maxTime : extent.minTime;
              return (
                at != null && (
                  <button
                    key={key}
                    aria-pressed={Math.abs(time - at) < 0.001}
                    onClick={() => {
                      seek(at);
                      onPeak(key);
                    }}
                  >
                    {key === 'max' ? '最大' : '最小'} <b>{degrees(extent[key])}</b>
                  </button>
                )
              );
            })}
          {markers.map((m) => (
            <button
              key={m.id}
              aria-pressed={Math.abs(time - m.time) < 0.001}
              title={'手动标记 · ' + clock(m.time - start)}
              onClick={() => seek(m.time)}
            >
              {EVENT_LABELS[m.type]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type ReviewProps = {
  row: TrainingRecord;
  rows: TrainingRecord[];
  onPick: (p: TrainingRecord) => void;
};

function Trend({ row, rows, onPick, metric }: ReviewProps & { metric: MetricId }) {
  const valid = rows.filter((r) => r.peaks[metric] != null);
  const index = valid.indexOf(row);
  if (index === -1) {
    return (
      <p className={s.notice}>
        {row.stopped
          ? '跟踪中断，这次记录未计入角度变化。请打开分析核对球员。'
          : '这个关节的有效测量不足，请换一个关节查看。'}
      </p>
    );
  }
  const previous = valid[index + 1]?.peaks[metric];
  const peak = row.peaks[metric]!;
  const delta = previous == null ? null : Number((peak - previous).toFixed(1));
  const offset = Math.max(0, Math.min(index - 3, valid.length - 7));
  const shown = valid.slice(offset, offset + 7).reverse();
  const sameDay =
    new Date(shown[0].createdAt).toDateString() === new Date(shown.at(-1)!.createdAt).toDateString();
  const values = shown.map((p) => p.peaks[metric]!);
  const min = Math.max(0, Math.floor((Math.min(...values) - 5) / 10) * 10);
  const max = Math.min(180, Math.ceil((Math.max(...values) + 5) / 10) * 10);
  const points = shown.map((p, i) => ({
    p,
    x: ((i + 0.5) / shown.length) * 100,
    y: ((max - values[i]) / (max - min)) * 100,
  }));
  return (
    <>
      <div className={s.reading}>
        <strong>{degrees(peak)}</strong>
        {delta != null && (
          <span>
            {delta === 0 ? '与上次持平' : '较上次 ' + (delta > 0 ? '+' : '−') + degrees(Math.abs(delta))}
          </span>
        )}
      </div>
      {shown.length === 1 ? (
        <p className={s.notice}>
          {playerLabel(row)} 已有一次{ACTIONS[row.motion!.action]}记录可供对照。再记录一次，就能查看
          {metricDef(metric).label}的变化。
        </p>
      ) : (
        <>
          <div className={s.chart}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path
                d="M0 0H100M0 50H100M0 100H100"
                fill="none"
                stroke="var(--border)"
                strokeDasharray="4 4"
                vectorEffect="non-scaling-stroke"
              />
              <polyline
                points={points.map(({ x, y }) => x + ',' + y).join(' ')}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {[max, (min + max) / 2, min].map((v, i) => (
              <span key={v} style={{ top: i * 50 + '%' }}>
                {v}°
              </span>
            ))}
            {points.map(({ p, x, y }, i) => {
              const d = new Date(p.createdAt);
              const label = dateLabel(p.createdAt) + ' · ' + degrees(values[i]);
              return (
                <button
                  key={p.id}
                  aria-label={'回看 ' + label}
                  title={label}
                  aria-pressed={p === row}
                  style={{ left: x + '%', width: 100 / points.length + '%' }}
                  onClick={() => onPick(p)}
                >
                  <i style={{ top: y + '%' }} />
                  <small>
                    {sameDay
                      ? d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
                      : d.getMonth() + 1 + '/' + d.getDate()}
                  </small>
                </button>
              );
            })}
          </div>
          <p>点选曲线回看同一球员的{ACTIONS[row.motion!.action]}。角度变化仅供对照。</p>
        </>
      )}
    </>
  );
}

function Review({ row, rows, onPick }: ReviewProps) {
  const [params, setParams] = useSearchParams();
  const viewer = useRef<HTMLDivElement>(null);
  const linked = row.id === params.get('project');
  const joint = linked ? METRIC_DEFS.find((m) => m.id === params.get('metric'))?.id : null;
  const peak = linked && params.get('peak') === 'min' ? 'min' : 'max';
  const group = rows.filter(
    (r) => r.motion!.action === row.motion!.action && playerKey(r) === playerKey(row),
  );
  const preferred = preferredMetric(row.motion!.action, row.hand);
  const metric =
    joint ??
    (row.peaks[preferred] != null
      ? preferred
      : (METRIC_DEFS.find((m) => row.peaks[m.id] != null)?.id ?? preferred));
  const cue = (id: string, metric: MetricId, peak: 'min' | 'max') =>
    setParams({ project: id, metric, peak }, { replace: true });
  const destination =
    row.peaks[metric] == null ? projectUrl(row) : projectUrl(row) + '?metric=' + metric + '&peak=' + peak;
  const index = rows.indexOf(row);
  const switchRow = (p: TrainingRecord) => {
    if (group.includes(p) && joint) cue(p.id, metric, peak);
    else onPick(p);
  };
  return (
    <section className={s.review} aria-label="动作回看">
      <div className={s.viewer} ref={viewer}>
        <div className={s.toolbar}>
          <div className={s.subject} aria-live="polite">
            <h2>{title(row)}</h2>
            <span>
              {dateLabel(row.createdAt)} · {clock(row.current.end - row.current.start)}
            </span>
          </div>
          {rows.length > 1 && (
            <div className={s.stepper} role="group" aria-label="切换已完成绑骨的记录">
              <IconButton
                label="上一条记录"
                disabled={index === 0}
                onClick={() => switchRow(rows[index - 1])}
              >
                <Icon name="left" size={18} />
              </IconButton>
              <span>
                {index + 1} / {rows.length}
              </span>
              <IconButton
                label="下一条记录"
                disabled={index === rows.length - 1}
                onClick={() => switchRow(rows[index + 1])}
              >
                <Icon name="right" size={18} />
              </IconButton>
            </div>
          )}
        </div>
        <Replay
          key={row.id}
          row={row}
          metric={metric}
          peak={peak}
          onPeak={(key) => cue(row.id, metric, key)}
        />
      </div>
      <div className={s.trend}>
        <div className={s.toolbar}>
          <div>
            <h2>训练变化</h2>
            <span>3D 估算 · 片段最大角度</span>
          </div>
          <select
            aria-label="对照关节"
            value={metric}
            onChange={(e) => cue(row.id, e.target.value as MetricId, 'max')}
          >
            {METRIC_DEFS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <Trend
          row={row}
          rows={group}
          metric={metric}
          onPick={(p) => {
            cue(p.id, metric, 'max');
            if (viewer.current && viewer.current.getBoundingClientRect().top < 0)
              viewer.current.scrollIntoView({ block: 'start' });
          }}
        />
        <Link className={s.full} to={destination}>
          查看完整分析 <Icon name="arrow" size={17} />
        </Link>
      </div>
    </section>
  );
}

export function ProjectsPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<TrainingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [target, setTarget] = useState<TrainingRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<MotionAction | 'all'>('all');
  const [player, setPlayer] = useState('');
  const [state, setState] = useState('all');
  const [params, setParams] = useSearchParams();
  const picked = params.get('project');
  const setPicked = (id: string) => setParams({ project: id }, { replace: true });
  const [manage, setManage] = useState<TrainingRecord | null>(null);
  const review = useRef<HTMLDivElement>(null);
  async function load() {
    setError('');
    setLoading(true);
    try {
      setRows(await trainingHistory());
    } catch {
      setError('无法读取本机记录，请重试。');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function restore(file?: File) {
    if (!file || busy) return;
    if (file.size > 30 * 1024 * 1024) {
      toast('请选择 30 MB 以内的 JSON 备份。', 'error');
      return;
    }
    setBusy(true);
    try {
      const project = await importProject(JSON.parse(await file.text()));
      toast('已恢复训练记录。备份不含视频，如有需要请重新关联。');
      navigate(projectUrl(project));
    } catch (e) {
      toast(e instanceof Error ? e.message : '请检查备份文件。', 'error');
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!target || busy) return;
    setBusy(true);
    try {
      await removeProject(target.id);
      setRows((old) => old.filter((row) => row.id !== target.id));
      if (picked === target.id) setParams({}, { replace: true });
      setTarget(null);
      toast('已删除这条训练记录。');
    } catch {
      toast('删除失败，请重试。', 'error');
    } finally {
      setBusy(false);
    }
  }
  async function backup(id: string) {
    try {
      const project = await getProject(id);
      if (!project) throw new Error();
      exportProjectJson(project);
      toast('已导出 JSON，请单独保留视频。');
    } catch {
      toast('导出失败，请重试。', 'error');
    }
  }
  const players = useMemo(
    () => new Map(rows.filter((r) => r.motion).map((r) => [playerKey(r), playerLabel(r)])),
    [rows],
  );
  const selected = players.has(player) ? player : '';
  const filtered = rows.filter(
    (r) =>
      (!selected || selected === playerKey(r)) &&
      (action === 'all' || r.motion?.action === action) &&
      (state === 'all' || (state === 'done') === isComplete(r)),
  );
  const tracked = filtered.filter(canReview);
  const active = tracked.find((r) => r.id === picked) ?? tracked[0];
  const focus = (p: TrainingRecord) => {
    setPicked(p.id);
    review.current?.focus({ preventScroll: true });
    review.current?.scrollIntoView({ block: 'start' });
  };
  return (
    <article className={s.page}>
      <header className={s.head}>
        <div>
          <h1>训练回顾</h1>
          <span>{rows.length > 0 ? rows.length + ' 条记录 · ' : ''}仅保存在当前浏览器</span>
        </div>
        <input
          type="file"
          accept="application/json,.json"
          ref={input}
          hidden
          onChange={(e) => {
            void restore(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <Button
          size="sm"
          variant="secondary"
          icon={<Icon name="upload" size={16} />}
          loading={busy && !target}
          onClick={() => input.current?.click()}
        >
          导入备份
        </Button>
      </header>
      {error ? (
        <div role="alert">
          {error} <Button onClick={() => void load()}>重试</Button>
        </div>
      ) : loading ? (
        <p role="status">正在读取记录…</p>
      ) : rows.length === 0 ? (
        <section className={s.empty}>
          <Court />
          <h2>还没有训练记录</h2>
          <p>
            剪下一次扣球，完成绑骨后就能回看 3D 动作，
            <br />
            按球衣号码对比每次训练。
          </p>
          <Button onClick={() => navigate('/')}>
            开始第一次分析 <Icon name="arrow" size={16} />
          </Button>
          <Link to="/app/demo">查看实战示例</Link>
        </section>
      ) : (
        <>
          {picked && !rows.some((p) => p.id === picked) && (
            <p role="status">本机找不到指定的训练。下方显示当前浏览器中的记录。</p>
          )}
          <div className={s.filters}>
            <nav aria-label="按动作筛选">
              {(['all', ...Object.keys(ACTIONS)] as Array<MotionAction | 'all'>).map((a) => (
                <button key={a} aria-pressed={a === action} onClick={() => setAction(a)}>
                  {a === 'all' ? '全部' : ACTIONS[a]}
                </button>
              ))}
            </nav>
            <div className={s.choices}>
              <select aria-label="球员号码" value={selected} onChange={(e) => setPlayer(e.target.value)}>
                <option value="">全部球员</option>
                {Array.from(players, ([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
              <select aria-label="分析状态" value={state} onChange={(e) => setState(e.target.value)}>
                <option value="all">全部状态</option>
                <option value="done">已分析</option>
                <option value="todo">待处理</option>
              </select>
            </div>
          </div>
          {active && (
            <div ref={review} tabIndex={-1} className={s.anchor}>
              <Review
                key={playerKey(active) + active.motion!.action}
                row={active}
                rows={tracked}
                onPick={(p) => setPicked(p.id)}
              />
            </div>
          )}
          <section className={s.records}>
            <div className={s.listHead}>
              <h2>
                训练记录 <span>{filtered.length}</span>
              </h2>
              {(selected || state !== 'all' || action !== 'all') && (
                <button
                  onClick={() => {
                    setAction('all');
                    setPlayer('');
                    setState('all');
                  }}
                >
                  <Icon name="close" size={15} /> 清除筛选
                </button>
              )}
            </div>
            {filtered.length === 0 && (
              <p className={s.noMatch} role="status">
                找不到匹配的记录，请换个筛选条件。
              </p>
            )}
            {filtered.map((p) => (
              <div className={s.row} key={p.id} data-testid="project-card" data-active={p === active}>
                {canReview(p) && (
                  <IconButton
                    label={'回看 ' + title(p) + ' · ' + dateLabel(p.createdAt)}
                    onClick={() => focus(p)}
                    aria-pressed={p === active}
                  >
                    <Icon name={p === active ? 'cube' : 'play'} size={17} />
                  </IconButton>
                )}
                <Link to={projectUrl(p)}>
                  <div className={s.rowName}>
                    <strong>{title(p)}</strong>
                    <small>
                      {dateLabel(p.createdAt)} · {clock(p.current.end - p.current.start)}
                    </small>
                  </div>
                  {p.motion && (
                    <span className={s.source}>
                      原片 {clock(p.motion.sourceStart)} – {clock(p.motion.sourceEnd)}
                    </span>
                  )}
                  <span className={s.status} data-done={isComplete(p)}>
                    {status(p)}
                  </span>
                  <Icon name="right" size={16} />
                </Link>
                <IconButton
                  label={'管理记录 · ' + title(p) + ' · ' + dateLabel(p.createdAt)}
                  onClick={() => setManage(p)}
                >
                  <Icon name="more" size={20} />
                </IconButton>
              </div>
            ))}
          </section>
        </>
      )}
      <Dialog open={!!manage} title="管理记录" size="sm" onClose={() => setManage(null)}>
        {manage && (
          <div className={s.manage}>
            <h3>{title(manage)}</h3>
            <p>
              {dateLabel(manage.createdAt)} · {clock(manage.current.end - manage.current.start)}
            </p>
            {manage.motion && (
              <p>
                原片 {clock(manage.motion.sourceStart)} – {clock(manage.motion.sourceEnd)}
              </p>
            )}
            <Button
              variant="secondary"
              icon={<Icon name="download" size={17} />}
              onClick={() => {
                void backup(manage.id);
                setManage(null);
              }}
            >
              导出 JSON 备份
            </Button>
            <p>备份仅含训练数据。更换设备前，请在回放页另存视频。</p>
            <Button
              variant="danger"
              icon={<Icon name="trash" size={17} />}
              onClick={() => {
                setTarget(manage);
                setManage(null);
              }}
            >
              删除这次训练
            </Button>
          </div>
        )}
      </Dialog>
      <Dialog
        open={!!target}
        onClose={() => {
          if (!busy) setTarget(null);
        }}
        title="删除这次训练？"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setTarget(null)}>
              取消
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void remove()}>
              确认删除
            </Button>
          </>
        }
      >
        <p className={s.confirm}>
          将永久删除「{target?.name}」的测量、标注、备注和未被其他记录使用的视频。此操作无法撤销。
        </p>
      </Dialog>
    </article>
  );
}
