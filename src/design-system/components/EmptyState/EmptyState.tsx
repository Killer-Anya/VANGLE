import type { ReactNode } from 'react';
import styles from './EmptyState.module.css';

export function EmptyState({ title, description, action, icon = '◇' }: { title: string; description?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className={styles.empty}>
      <div className={styles.icon} aria-hidden="true">{icon}</div>
      <h3>{title}</h3>{description && <p>{description}</p>}{action && <div className={styles.action}>{action}</div>}
    </div>
  );
}
