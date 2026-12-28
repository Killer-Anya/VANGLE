import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Project } from '@/types/domain';
import { listProjects, storageEstimate } from '@/storage/db';
import { useSettings } from '@/state/SettingsContext';
import { formatBytes, formatDuration } from '@/features/video/videoUtils';
import { Badge, Button, EmptyState, ErrorState } from '@/design-system';
import c from '../appCommon.module.css';

export function OverviewPage() {
  const navigate = useNavigate(); const { settings } = useSettings();
  const [projects, setProjects] = useState<Project[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const load = () => {
    setLoading(true); setError(null);
    Promise.all([listProjects(), storageEstimate()]).then(([items, estimate]) => { setProjects(items); setStorage(estimate); }).catch((e) => setError(e instanceof Error ? e.message : '无法读取本机项目')).finally(() => setLoading(false));
  };
  useEffect(load, []);
  const analyzed = projects.filter((p) => p.analysis?.status === 'complete').length;
  const withReference = projects.filter((p) => Boolean(p.reference)).length;
  const hour = new Date().getHours();
  const greeting = hour < 6 ? '夜深了' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
  const name = settings.defaultAthleteName.trim();
  return (
    <div className={c.page}>
      <div className={c.head}>
        <div><span className={`eyebrow ${c.kicker}`}>Local workspace / 本机工作区</span><h1 className={c.title}>{greeting}{name ? `，${name}` : '，欢迎回来'}。</h1><p className={c.lead}>视频和分析默认留在这台设备。选一段动作，逐帧解码、诚实测量，再决定是否需要 AI 辅助。</p></div>
        <div className={c.actions}><Button onClick={() => navigate('/app/studio')}>＋ 新建一次分析</Button><Button variant="secondary" onClick={() => navigate('/app/projects')}>全部项目</Button></div>
      </div>
      {error && <ErrorState title="项目读取失败" message={error} onRetry={load} />}
      <div className={c.statGrid}>
        <div className={c.stat}><small>Projects / 本机项目</small><strong>{loading ? '—' : projects.length}</strong><span>只保存在这个浏览器</span></div>
        <div className={c.stat}><small>Analyzed / 完整姿态分析</small><strong>{loading ? '—' : analyzed}</strong><span>二维角度样本可复核</span></div>
        <div className={c.stat}><small>Compared / 含参考素材</small><strong>{loading ? '—' : withReference}</strong><span>并排或骨骼叠加</span></div>
        <div className={c.stat}><small>Local storage / 本机占用</small><strong style={{ fontSize: storage ? 24 : 30 }}>{storage ? formatBytes(storage.usage) : '—'}</strong><span>{storage ? `浏览器配额约 ${formatBytes(storage.quota)}` : '浏览器未提供存储估算'}</span></div>
      </div>
      <section className={c.section}>
        <div className={c.sectionHead}><h2 className={c.sectionTitle}>从这里开始</h2><span className="fine">所有本机功能免费，不需要登录</span></div>
        <div className={c.quickGrid}>
          <Link to="/app/studio" className={c.quick}><span className="eyebrow">01 / Capture</span><strong>导入并分析一段动作</strong><p>裁剪、选运动员、本机姿态分析、标记事件与导出。</p><span className={c.arrow}>↗</span></Link>
          <Link to="/app/projects" className={c.quick}><span className="eyebrow">02 / Projects</span><strong>回到已有项目</strong><p>自动保存的项目、导出 JSON 备份与恢复。</p><span className={c.arrow}>↗</span></Link>
          <Link to="/app/library" className={c.quick}><span className="eyebrow">03 / Library</span><strong>查看知识库种子</strong><p>23 条元数据，明确标记待人工审核 / 仅链接。</p><span className={c.arrow}>↗</span></Link>
          <Link to="/app/intelligence" className={c.quick}><span className="eyebrow">04 / Optional AI</span><strong>付费 AI 与账单</strong><p>默认关闭；只发结构化摘要。本地功能不依赖它。</p><span className={c.arrow}>↗</span></Link>
        </div>
      </section>
      <section className={c.section}>
        <div className={c.sectionHead}><h2 className={c.sectionTitle}>最近的项目 <span className="fine">{projects.length ? `共 ${projects.length} 个` : ''}</span></h2>{projects.length > 0 && <Link to="/app/projects" className={c.inlineLink}>查看全部 →</Link>}</div>
        {loading ? <div className={c.loadingLine}>正在读取本机项目…</div>
          : projects.length === 0 ? <div className={c.empty}><EmptyState title="还没有动作项目" description="导入一段你有权处理的本地视频，就可以开始第一次本机姿态分析。没有示例视频被偷偷塞进你的项目。" action={<Button onClick={() => navigate('/app/studio')}>导入第一段视频</Button>} /></div>
            : <div className={c.list}>{projects.slice(0, 3).map((project) => (
              <div className={c.row} key={project.id}>
                <div className={c.rowMain}><strong>{project.name}</strong><span>{project.athlete.name || '未命名运动员'} · {formatDuration(project.current.end - project.current.start)} 动作片段 · 更新于 {new Date(project.updatedAt).toLocaleString('zh-CN', { hour12: false })}</span><div className={c.actions} style={{ marginTop: 4 }}><Badge tone={project.analysis?.status === 'complete' ? 'green' : project.analysis?.status === 'partial' ? 'orange' : 'neutral'}>{project.analysis?.status === 'complete' ? '姿态分析完成' : project.analysis?.status === 'partial' ? '分析部分完成' : '尚未分析'}</Badge>{project.reference && <Badge tone="blue">含参考</Badge>}{(project.aiAnalyses?.length ?? 0) > 0 && <Badge tone="gold">含 AI 结果</Badge>}</div></div>
                <div className={c.rowActions}><Link to={`/app/studio/${project.id}`} className={c.inlineLink}>打开工作台 →</Link></div>
              </div>
            ))}</div>}
      </section>
      <div className={`${c.banner} ${c.bannerAccent}`}><span aria-hidden="true">◇</span><div><strong>本机优先，也请自己保留副本。</strong> 浏览器清理站点数据会删除这里的项目、视频与设置。完成一次分析后，请在项目页导出 JSON 与指标 CSV，并保留原始视频。当前没有账号或云同步。</div></div>
    </div>
  );
}
