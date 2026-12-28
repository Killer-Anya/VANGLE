import type { Athlete, Project, VideoBlobRecord, VideoMeta } from '@/types/domain';
import { DEFAULT_COMPARE, SCHEMA_VERSION } from '@/types/domain';
import { deleteProjectAndOrphanVideo, getProject, getVideo, listProjects, putProject, putVideo } from '@/storage/db';
import { nowIso, uid } from '@/utils/ids';
import { isLikelyVideoFile, readVideoMetadata, VideoDecodeError, videoFileNameWithoutExtension } from '@/features/video/videoUtils';

function assertVideo(file: File) {
  if (!isLikelyVideoFile(file)) throw new VideoDecodeError('这不是支持的主流视频格式。请选择 MP4/MOV/WebM 或浏览器可解码的视频。', 'UNSUPPORTED_FILE_TYPE');
  if (file.size === 0) throw new VideoDecodeError('文件为空，无法导入。', 'EMPTY_FILE');
}

async function storeVideoRecord(file: File): Promise<VideoBlobRecord> {
  const record: VideoBlobRecord = { id: uid('vid_'), blob: file, name: file.name, type: file.type || 'video/mp4', size: file.size, lastModified: file.lastModified, createdAt: nowIso() };
  await putVideo(record);
  return record;
}
export async function createProjectFromFile({ file, projectName, athlete }: { file: File; projectName?: string; athlete: Athlete }): Promise<Project> {
  assertVideo(file);
  const meta = await readVideoMetadata(file);
  const record = await storeVideoRecord(file);
  const at = nowIso();
  const videoMeta: VideoMeta = {
    videoId: record.id, name: file.name, mime: file.type || 'video/mp4', size: file.size, lastModified: file.lastModified,
    duration: meta.duration, width: meta.width, height: meta.height, nominalFps: 30, start: 0, end: meta.duration, createdAt: at,
  };
  const project: Project = {
    schemaVersion: SCHEMA_VERSION, id: uid('prj_'), name: projectName?.trim() || videoFileNameWithoutExtension(file.name) || '未命名动作',
    createdAt: at, updatedAt: at, athlete, current: videoMeta, events: [], referenceEvents: [], annotations: [],
    compare: { ...DEFAULT_COMPARE }, notes: '', aiAnalyses: [],
  };
  try { await putProject(project); } catch (error) { await removeVideoIfUnused(record.id).catch(() => undefined); throw error; }
  return project;
}

async function removeVideoIfUnused(videoId: string): Promise<void> {
  const all = await listProjects();
  if (!all.some((project) => project.current?.videoId === videoId || project.reference?.videoId === videoId)) {
    const { deleteVideo } = await import('@/storage/db'); await deleteVideo(videoId);
  }
}
export async function deleteVideoBlobIfUnused(videoId: string): Promise<void> { await removeVideoIfUnused(videoId); }

export async function addReferenceFromFile(project: Project, file: File, mode: 'add' | 'replace' = 'add'): Promise<Project> {
  assertVideo(file);
  const meta = await readVideoMetadata(file);
  const oldId = project.reference?.videoId;
  const record = await storeVideoRecord(file);
  const at = nowIso();
  const reference: VideoMeta = {
    videoId: record.id, name: file.name, mime: file.type || 'video/mp4', size: file.size, lastModified: file.lastModified,
    duration: meta.duration, width: meta.width, height: meta.height, nominalFps: 30, start: 0, end: meta.duration, createdAt: at,
  };
  const next: Project = { ...project, reference, referenceEvents: [], referenceAnalysis: undefined, updatedAt: at, compare: { ...project.compare, offsetSec: 0 } };
  try { await putProject(next); } catch (error) { await removeVideoIfUnused(record.id).catch(() => undefined); throw error; }
  if (oldId && oldId !== record.id) await removeVideoIfUnused(oldId).catch(() => undefined);
  return next;
}

export async function relinkVideo(project: Project, role: 'current' | 'reference', file: File): Promise<Project> {
  assertVideo(file);
  const meta = await readVideoMetadata(file);
  const previous = role === 'current' ? project.current : project.reference;
  if (!previous) throw new VideoDecodeError('项目还没有参考素材。', 'NO_REFERENCE');
  const sameDimensions = meta.width === previous.width && meta.height === previous.height;
  const sameDuration = Math.abs(meta.duration - previous.duration) <= Math.max(0.2, previous.duration * 0.005);
  const identicalEnough = sameDimensions && sameDuration;
  if (role === 'current' && project.motion && !identicalEnough) {
    throw new VideoDecodeError('视频尺寸或时长与备份不匹配。请关联导出时保存的片段，或从首页重新分析。', 'CLIP_MISMATCH');
  }
  const at = nowIso();
  const nextMeta: VideoMeta = { ...previous, name: file.name, mime: file.type || 'video/mp4', size: file.size, lastModified: file.lastModified };
  if (!identicalEnough) { nextMeta.duration = meta.duration; nextMeta.width = meta.width; nextMeta.height = meta.height; nextMeta.start = 0; nextMeta.end = meta.duration; }
  const record: VideoBlobRecord = { id: previous.videoId, blob: file, name: file.name, type: file.type || 'video/mp4', size: file.size, lastModified: file.lastModified, createdAt: at };
  await putVideo(record);
  const next: Project = role === 'current'
    ? { ...project, current: nextMeta, ...(identicalEnough ? {} : { analysis: undefined, events: [], annotations: [], reference: undefined, referenceAnalysis: undefined, referenceEvents: [], compare: { ...DEFAULT_COMPARE } }), updatedAt: at }
    : { ...project, reference: nextMeta, ...(identicalEnough ? {} : { referenceAnalysis: undefined, referenceEvents: [] }), updatedAt: at };
  await putProject(next);
  return next;
}

export async function loadProjectVideoBlob(project: Project, role: 'current' | 'reference'): Promise<VideoBlobRecord | null> {
  const id = role === 'current' ? project.current?.videoId : project.reference?.videoId;
  if (!id) return null;
  return getVideo(id);
}

export async function duplicateProject(project: Project): Promise<Project> {
  const at = nowIso();
  const copy: Project = { ...project, id: uid('prj_'), name: `${project.name}（副本）`, createdAt: at, updatedAt: at };
  // Videos are shared by reference; deletion checks other project references.
  await putProject(copy); return copy;
}

function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }
export function parseImportedProject(raw: unknown): Project {
  if (!isRecord(raw)) throw new Error('备份不是 JSON 对象。');
  const candidate = isRecord(raw.project) ? raw.project : raw;
  if (candidate.schemaVersion !== SCHEMA_VERSION) throw new Error(`不支持的备份版本（需要 schemaVersion ${SCHEMA_VERSION}）。`);
  if (typeof candidate.id !== 'string' || typeof candidate.name !== 'string' || typeof candidate.updatedAt !== 'string') throw new Error('备份缺少项目标识、名称或更新时间。');
  if (!isRecord(candidate.current) || typeof candidate.current.videoId !== 'string' || !Number.isFinite(candidate.current.duration)) throw new Error('备份缺少有效的当前视频元数据。');
  if (!isRecord(candidate.athlete) || typeof candidate.athlete.name !== 'string') throw new Error('备份缺少运动员字段。');
  const at = nowIso();
  const project = candidate as unknown as Project;
  return {
    ...project, id: uid('prj_'), name: `${project.name}（导入）`, createdAt: at, updatedAt: at,
    events: Array.isArray(project.events) ? project.events : [], referenceEvents: Array.isArray(project.referenceEvents) ? project.referenceEvents : [],
    annotations: Array.isArray(project.annotations) ? project.annotations : [], notes: typeof project.notes === 'string' ? project.notes : '',
    compare: { ...DEFAULT_COMPARE, ...(project.compare ?? {}) }, aiAnalyses: Array.isArray(project.aiAnalyses) ? project.aiAnalyses : [],
  };
}
export async function importProject(raw: unknown): Promise<Project> {
  const project = parseImportedProject(raw);
  await putProject(project); return project;
}
export async function removeProject(projectId: string) { await deleteProjectAndOrphanVideo(projectId); }

export function exportProjectEnvelope(project: Project) {
  return {
    format: 'vangle-project', schemaVersion: SCHEMA_VERSION, exportedAt: nowIso(),
    note: '此备份包含项目元数据、事件、姿态关键点、测量和可选 AI 结果，不包含视频 Blob。导入后如本机没有该视频，请重新关联原视频。不要公开含个人备注或关键点的备份。',
    project,
  };
}
