import { useEffect, useId, useRef, type ReactNode } from 'react';
import styles from './Dialog.module.css';
import { IconButton } from '../IconButton';

export type DialogProps = {
  open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl'; dialogClassName?: string; hideClose?: boolean;
};
export function Dialog({ open, onClose, title, description, children, footer, size = 'md', dialogClassName = '', hideClose = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null); const titleId = useId(); const descId = useId();
  useEffect(() => {
    const node = ref.current; if (!node) return;
    if (open && !node.open) { try { node.showModal(); } catch { node.setAttribute('open', ''); } }
    else if (!open && node.open) node.close();
  }, [open]);
  useEffect(() => {
    if (!open) return; const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => { previous?.focus?.(); };
  }, [open]);
  return (
    <dialog ref={ref} className={`${styles.dialog} ${styles[size]} ${dialogClassName}`} aria-labelledby={titleId} aria-describedby={description ? descId : undefined}
      onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={styles.panel}>
        <header className={styles.header}>
          <div className={styles.headerText}><h2 id={titleId} className={styles.title}>{title}</h2>{description && <p id={descId} className={styles.description}>{description}</p>}</div>
          {!hideClose && <IconButton label="关闭对话框" className={styles.close} onClick={onClose}><span aria-hidden="true">✕</span></IconButton>}
        </header>
        <div className={styles.body}>{children}</div>
        {footer && <footer className={styles.footer}>{footer}</footer>}
      </div>
    </dialog>
  );
}
