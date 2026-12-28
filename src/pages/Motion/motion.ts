import type { MotionAction, Project } from '@/types/domain';

export const ACTIONS: Record<MotionAction, string> = {
  spike: '扣球',
  receive: '接一传',
  block: '拦网',
  serve: '发球',
};
export const projectUrl = (p: Pick<Project, 'id' | 'motion'>) =>
  p.motion ? '/app/analysis/' + p.id : '/app/studio/' + p.id;
export function clock(time: number, tenths = true) {
  const ticks = Math.round(Math.max(0, time) * 10);
  return (
    [Math.floor(ticks / 600), Math.floor(ticks / 10) % 60].map((n) => String(n).padStart(2, '0')).join(':') +
    (tenths ? '.' + (ticks % 10) : '')
  );
}
export const recordedAt = (date: string) =>
  new Date(date).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
