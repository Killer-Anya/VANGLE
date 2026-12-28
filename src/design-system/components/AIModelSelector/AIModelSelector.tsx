import type { ModelTier } from '@/types/domain';
import styles from './AIModelSelector.module.css';
import { Switch } from '../Switch';
import { Badge } from '../Badge';

const MODEL_META: Record<ModelTier, { label: string; detail: string; size: string }> = {
  lite: { label: 'Lite 快速', detail: '16 点 · 双腕精定位', size: '5.5 MB' },
  standard: { label: 'Standard 平衡', detail: '16 点 · 全身精定位', size: '9.0 MB' },
  precision: { label: 'Precision 精细', detail: '16 点 · 大模型', size: '30.2 MB' },
};

export function recommendModelTier(): ModelTier {
  if (typeof navigator === 'undefined') return 'lite';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  if (mobile) return 'lite';
  if ((nav.deviceMemory ?? 8) >= 8 && (navigator.hardwareConcurrency ?? 4) >= 8) return 'standard';
  return 'lite';
}
export function AIModelSelector({ auto, onAutoChange, tier, onTierChange, recommended, disabled = false }: {
  auto: boolean; onAutoChange: (auto: boolean) => void; tier: ModelTier; onTierChange: (tier: ModelTier) => void; recommended: ModelTier; disabled?: boolean;
}) {
  return (
    <div className={styles.selector}>
      <Switch checked={auto} onChange={onAutoChange} disabled={disabled} label="自动推荐模型" description={auto ? `当前自动选择：${MODEL_META[recommended].label}（按设备能力建议，不保证最快）` : '手动选择档位；更高精度通常更慢，不保证测量更准。'} />
      <div className={`${styles.tiers} ${auto ? styles.auto : ''}`} role="radiogroup" aria-label="姿态模型档位">
        {(Object.keys(MODEL_META) as ModelTier[]).map((key) => {
          const selected = auto ? recommended === key : tier === key;
          return (
            <button key={key} type="button" role="radio" aria-checked={selected} className={`${styles.tier} ${selected ? styles.selected : ''}`}
              disabled={disabled} onClick={() => { if (auto) return; onTierChange(key); }}>
              <span><strong>{MODEL_META[key].label}</strong><small>{MODEL_META[key].detail}</small></span>
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}><Badge tone={selected ? 'gold' : 'neutral'}>{selected ? (auto ? '自动选中' : '已选') : MODEL_META[key].size}</Badge></span>
            </button>
          );
        })}
      </div>
      <div className={styles.hint}>大小含共用定位器。三档模型均在本机运行，首次使用某档需要加载对应文件。模型/分辨率/采样率/后端/耗时和版本会随结果记录。也可以手动选择档位，不会上传视频。</div>
    </div>
  );
}
