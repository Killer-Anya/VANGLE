import type { AppSettings, Project, VideoBlobRecord } from '@/types/domain';
import { DEFAULT_SETTINGS } from '@/types/domain';

const DB_NAME = 'vangle-local';
const DB_VERSION = 1;
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('此浏览器不支持 IndexedDB，无法本地保存。')); return; }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('videos')) db.createObjectStore('videos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开本地数据库'));
    request.onblocked = () => reject(new Error('本地数据库被其他标签页占用，请关闭其他 VANGLE 标签页后重试。'));
  });
  return dbPromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error ?? new Error('本地数据库操作失败')); });
}

function normaliseProject(project: Project): Project {
  return { ...project, events: project.events ?? [], referenceEvents: project.referenceEvents ?? [], annotations: project.annotations ?? [], notes: project.notes ?? '', aiAnalyses: project.aiAnalyses ?? [] };
}

export async function listProjects(): Promise<Project[]> {
  const db = await openDb();
  const rows = await requestResult(db.transaction('projects', 'readonly').objectStore('projects').getAll() as IDBRequest<Project[]>);
  return rows.map(normaliseProject).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
export async function getProject(id: string): Promise<Project | null> {
  const db = await openDb();
  const row = await requestResult(db.transaction('projects', 'readonly').objectStore('projects').get(id) as IDBRequest<Project | undefined>);
  return row ? normaliseProject(row) : null;
}
export async function putProject(project: Project): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put(project);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('保存项目失败'));
    tx.onabort = () => reject(tx.error ?? new Error('保存项目被中止'));
  });
}
export async function deleteProjectAndOrphanVideo(projectId: string): Promise<void> {
  const db = await openDb();
  const project = await getProject(projectId);
  if (!project) return;
  const all = await listProjects();
  const stillUsed = new Set<string>();
  for (const other of all) {
    if (other.id === projectId) continue;
    if (other.current?.videoId) stillUsed.add(other.current.videoId);
    if (other.reference?.videoId) stillUsed.add(other.reference.videoId);
  }
  const toDelete = [project.current?.videoId, project.reference?.videoId].filter((id): id is string => Boolean(id) && !stillUsed.has(id as string));
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['projects', 'videos'], 'readwrite');
    tx.objectStore('projects').delete(projectId);
    for (const id of new Set(toDelete)) tx.objectStore('videos').delete(id);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error ?? new Error('删除失败')); tx.onabort = () => reject(tx.error ?? new Error('删除失败'));
  });
}
export async function putVideo(record: VideoBlobRecord): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('videos', 'readwrite'); tx.objectStore('videos').put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('保存视频到本机失败')); tx.onabort = () => reject(tx.error ?? new Error('保存视频到本机失败'));
  });
}
export async function getVideo(id: string): Promise<VideoBlobRecord | null> {
  const db = await openDb();
  const row = await requestResult(db.transaction('videos', 'readonly').objectStore('videos').get(id) as IDBRequest<VideoBlobRecord | undefined>);
  return row ?? null;
}
export async function deleteVideo(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('videos', 'readwrite'); tx.objectStore('videos').delete(id);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error ?? new Error('删除视频失败'));
  });
}
export async function getStoredSettings(): Promise<AppSettings> {
  const db = await openDb();
  const row = await requestResult(db.transaction('settings', 'readonly').objectStore('settings').get('app') as IDBRequest<{ key: string; value: AppSettings } | undefined>);
  return { ...DEFAULT_SETTINGS, ...(row?.value ?? {}) };
}
export async function putStoredSettings(settings: AppSettings): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('settings', 'readwrite'); tx.objectStore('settings').put({ key: 'app', value: settings });
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error ?? new Error('保存设置失败'));
  });
}
export async function clearAllLocalData(): Promise<void> {
  if (dbPromise) { const db = await dbPromise; db.close(); dbPromise = null; }
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve(); request.onerror = () => reject(request.error ?? new Error('清理本地数据失败')); request.onblocked = () => reject(new Error('数据库被其他标签页占用，请关闭其他 VANGLE 标签页后重试。'));
  });
}
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  const estimate = await navigator.storage.estimate();
  return { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 };
}
export function isQuotaError(error: unknown): boolean {
  return error instanceof DOMException && (error.name === 'QuotaExceededError' || error.code === 22);
}

// The first save must never leave a video without a corresponding training record.
export async function saveClip(project: Project, video: VideoBlobRecord) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['projects', 'videos'], 'readwrite');
    tx.objectStore('videos').add(video);
    tx.objectStore('projects').add(project);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('无法保存片段。'));
  });
}

// Only retain summaries while browsing long training histories.
export async function listSummaries<T>(describe: (project: Project) => T): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction('projects', 'readonly').objectStore('projects').openCursor();
    const rows: T[] = [];
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) { resolve(rows); return; }
      try { rows.push(describe(normaliseProject(cursor.value))); cursor.continue(); }
      catch (e) { reject(e); }
    };
  });
}
