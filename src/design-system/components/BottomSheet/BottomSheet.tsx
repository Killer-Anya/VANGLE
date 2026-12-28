import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import styles from './BottomSheet.module.css';
import { IconButton } from '../IconButton';

export function BottomSheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const dragState = useRef<{ startY: number; delta: number; pointerId: number } | null>(null);
  useEffect(() => {
    const node = ref.current; if (!node) return;
    if (open && !node.open) { try { node.showModal(); } catch { node.setAttribute('open', ''); } }
    else if (!open && node.open) node.close();
    if (node) node.style.transform = '';
  }, [open]);
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragState.current = { startY: event.clientY, delta: 0, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragState.current; if (!state || state.pointerId !== event.pointerId || !ref.current) return;
    state.delta = Math.max(0, event.clientY - state.startY);
    ref.current.style.transform = `translateY(${state.delta}px)`;
    ref.current.classList.add(styles.dragging);
  };
  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragState.current; const node = ref.current;
    if (!state || state.pointerId !== event.pointerId) return;
    dragState.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    if (node) { node.classList.remove(styles.dragging); node.style.transform = ''; }
    if (state.delta > 110) onClose();
  };
  return (
    <dialog ref={ref} className={styles.sheet} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.panel}>
        <div className={styles.handleArea} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={finishDrag} onPointerCancel={finishDrag} role="presentation" aria-hidden="true"><span className={styles.handle} /></div>
        <header className={styles.header}><h2 className={styles.title}>{title}</h2><IconButton label="关闭面板" size="sm" onClick={onClose}><span aria-hidden="true">✕</span></IconButton></header>
        <div className={styles.body}>{children}</div>
      </div>
    </dialog>
  );
}
