import type { Athlete, HandPreference } from '@/types/domain';
import styles from './AthleteSelector.module.css';
import { Input } from '../Input';
import { Select } from '../Select';
import { SegmentedControl } from '../SegmentedControl';

function makeId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `athlete-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
export function AthleteSelector({ value, onChange, compact = false }: { value: Athlete; onChange: (athlete: Athlete) => void; compact?: boolean }) {
  const set = (patch: Partial<Athlete>) => onChange({ ...value, ...patch });
  return (
    <div className={styles.athlete}>
      <div className={styles.row}>
        <Input label="运动员称呼" placeholder="例如：小周 / 自己" value={value.name} onChange={(e) => set({ name: e.target.value })}
          hint={compact ? undefined : '只保存在本机；不需要真实姓名，也不会用于身份识别。'} maxLength={40} />
        <Select label="惯用手" value={value.hand} onChange={(hand) => set({ hand: hand as HandPreference })}
          options={[{ value: 'right', label: '右手' }, { value: 'left', label: '左手' }, { value: 'unknown', label: '不确定' }]} />
      </div>
      <div className={styles.row}>
        <Select label="训练水平" value={value.level} onChange={(level) => set({ level: level as Athlete['level'] })}
          options={[{ value: 'beginner', label: '初学' }, { value: 'intermediate', label: '进阶' }, { value: 'advanced', label: '高水平' }, { value: 'unknown', label: '暂不确定' }]} />
        <Input label="位置 / 角色（可选）" placeholder="如：主攻" value={value.position} maxLength={24} onChange={(e) => set({ position: e.target.value })} />
      </div>
      {compact && <div className={styles.note}>仅用于动作语境，不代表技术水平结论；信息保存在本机。</div>}
    </div>
  );
}
export function createAthlete(name = '', hand: HandPreference = 'right'): Athlete {
  return { id: makeId(), name, hand, level: 'unknown', position: '' };
}
