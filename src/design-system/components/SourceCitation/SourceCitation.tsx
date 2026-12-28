import type { AISource } from '@/types/ai';
import styles from './SourceCitation.module.css';
import { Badge } from '../Badge';

function safeHref(locator: string): string | null {
  try { const url = new URL(locator); return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null; } catch { return null; }
}
export function SourceCitation({ source }: { source: AISource }) {
  const href = source.sourceType === 'knowledge' ? safeHref(source.locator) : null;
  const kind = source.sourceType === 'knowledge' ? '知识库' : source.sourceType === 'user' ? '用户提供' : '限制说明';
  return (
    <div className={styles.source}>
      <div className={styles.head}><span className={styles.title}>{source.title}</span><Badge tone={source.sourceType === 'knowledge' ? 'blue' : 'neutral'}>{kind}</Badge></div>
      <span className={styles.locator}>{href ? <a className={styles.link} href={href} target="_blank" rel="noopener noreferrer">{source.locator}</a> : source.locator}</span>
      <div className={styles.meta}><span className="mono">{source.id}</span><span>审核状态：{source.reviewStatus || '未提供'}</span></div>
    </div>
  );
}
