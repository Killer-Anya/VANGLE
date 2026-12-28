import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import styles from './Toast.module.css';

type ToastTone = 'success' | 'info' | 'error';
type ToastItem = { id: number; message: string; tone: ToastTone; actionLabel?: string; onAction?: () => void };
type ToastContextValue = { toast: (message: string, tone?: ToastTone, options?: { actionLabel?: string; onAction?: () => void }) => void };
const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]); const sequence = useRef(0);
  const dismiss = useCallback((id: number) => setItems((list) => list.filter((item) => item.id !== id)), []);
  const toast = useCallback<ToastContextValue['toast']>((message, tone = 'success', options) => {
    const id = ++sequence.current;
    setItems((list) => [...list.slice(-3), { id, message, tone, ...options }]);
    window.setTimeout(() => dismiss(id), options?.actionLabel ? 8000 : 4200);
  }, [dismiss]);
  const value = useMemo(() => ({ toast }), [toast]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className={styles.stack} aria-live="polite" aria-atomic="false">
        {items.map((item) => (
          <div key={item.id} className={`${styles.toast} ${styles[item.tone]}`} role={item.tone === 'error' ? 'alert' : 'status'}>
            <span className={styles.dot} aria-hidden="true" /><span className={styles.message}>{item.message}</span>
            {item.actionLabel && item.onAction && <button type="button" className={styles.action} onClick={() => { item.onAction?.(); dismiss(item.id); }}>{item.actionLabel}</button>}
            <button type="button" className={styles.dismiss} aria-label="关闭通知" onClick={() => dismiss(item.id)}>✕</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used within ToastProvider');
  return value;
}

export function Toast({ message, tone = 'info', actionLabel, onAction, onDismiss }: { message: string; tone?: ToastTone; actionLabel?: string; onAction?: () => void; onDismiss?: () => void }) {
  return (
    <div className={`${styles.toast} ${styles[tone]}`} role="status" style={{ maxWidth: 520 }}>
      <span className={styles.dot} aria-hidden="true" /><span className={styles.message}>{message}</span>
      {actionLabel && onAction && <button type="button" className={styles.action} onClick={onAction}>{actionLabel}</button>}
      {onDismiss && <button type="button" className={styles.dismiss} aria-label="关闭通知" onClick={onDismiss}>✕</button>}
    </div>
  );
}
