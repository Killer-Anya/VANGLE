import type { Project } from '@/types/domain';
import { METRIC_DEFS } from '@/engine/biomechanics/metrics';
import { nowIso } from '@/utils/ids';

export function safeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 60) || 'vangle-project';
}
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob); const link = document.createElement('a');
  link.href = url; link.download = filename; link.rel = 'noopener'; document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export function exportProjectJson(project: Project): void {
  const envelope = { format: 'vangle-project', schemaVersion: project.schemaVersion, exportedAt: nowIso(), note: '备份包含项目元数据、事件、姿态关键点、测量和可选 AI 结果，不包含视频 Blob。导入后若本机没有对应视频，请重新关联原视频。不要公开含备注或姿态数据的备份。', project };
  downloadBlob(new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' }), `${safeFilename(project.name)}.vangle.json`);
}
function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
export function buildMetricsCsv(project: Project): string {
  const lines: string[] = ['project_id,project_name,clip_role,metric_id,metric_label,time_sec,value_deg,confidence,reason,data_type'];
  const clips: Array<['current' | 'reference', Project['current'], Project['analysis'] | undefined]> = [
    ['current', project.current, project.analysis], ['reference', project.reference!, project.referenceAnalysis],
  ];
  for (const [role, media, analysis] of clips) {
    if (!media || !analysis) continue;
    for (const def of METRIC_DEFS) {
      for (const sample of analysis.metrics[def.id] ?? []) {
        lines.push([project.id, project.name, role, def.id, def.label, sample.time.toFixed(4), sample.value === null ? '' : sample.value.toFixed(3), sample.confidence === null ? '' : sample.confidence.toFixed(3), sample.reason ?? '', 'Calculated / 2D projection'].map(csvCell).join(','));
      }
    }
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
export function exportMetricsCsv(project: Project): void {
  downloadBlob(new Blob([buildMetricsCsv(project)], { type: 'text/csv;charset=utf-8' }), `${safeFilename(project.name)}.metrics.csv`);
}
export function defaultExportName(project: Project, suffix: string): string {
  return `${safeFilename(project.name)}-${new Date().toISOString().slice(0, 10)}-${suffix}`;
}

/** Compose the current decoded video frame with the existing transparent overlay canvas. */
export async function composeCurrentFramePng(video: HTMLVideoElement, overlayCanvas: HTMLCanvasElement | null, projectName: string): Promise<void> {
  if (video.readyState < 2 || video.videoWidth <= 0) throw new Error('当前视频帧尚未解码完成，请稍候再试。');
  const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('当前浏览器无法创建 PNG 导出画布。');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  if (overlayCanvas && overlayCanvas.width > 0 && overlayCanvas.height > 0) ctx.drawImage(overlayCanvas, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('浏览器未能生成 PNG，可能受存储或画布限制。');
  downloadBlob(blob, defaultExportName({ name: projectName } as Project, 'frame.png'));
}
