import { Button } from '../Button';
import styles from './ErrorState.module.css';

export function ErrorState({ title = '这一步没有完成', message, onRetry, code, retryLabel = '重试' }: { title?: string; message: string; onRetry?: () => void; code?: string; retryLabel?: string }) {
  return (
    <div className={styles.error} role="alert">
      <span className={styles.mark} aria-hidden="true">!</span>
      <div><h3>{title}</h3><p>{message}</p>{code && <p className={styles.code}>错误代码：<span className="mono">{code}</span></p>}</div>
      {onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>{retryLabel}</Button>}
    </div>
  );
}
