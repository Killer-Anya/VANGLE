import { useId, useRef, useState, type DragEvent } from 'react';
import styles from './FileDropzone.module.css';

export function FileDropzone({ onFiles, accept = 'video/*', label = '选择视频或拖到这里', description, disabled = false, multiple = false, compact = false, inputTestId }: {
  onFiles: (files: File[]) => void; accept?: string; label?: string; description?: string; disabled?: boolean; multiple?: boolean; compact?: boolean; inputTestId?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null); const [dragging, setDragging] = useState(false); const id = useId();
  const take = (list: FileList | null) => { if (!list) return; const files = Array.from(list); if (files.length) onFiles(multiple ? files : files.slice(0, 1)); };
  const onDrop = (event: DragEvent<HTMLDivElement>) => { event.preventDefault(); setDragging(false); if (!disabled) take(event.dataTransfer.files); };
  return (
    <div className={`${styles.zone} ${dragging ? styles.dragging : ''} ${compact ? styles.compact : ''} ${disabled ? styles.disabled : ''}`}
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setDragging(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }} onDrop={onDrop}>
      <input ref={inputRef} id={id} type="file" className="sr-only" accept={accept} multiple={multiple} disabled={disabled} data-testid={inputTestId}
        onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
      <label htmlFor={id} className={styles.label}>
        <span className={styles.icon} aria-hidden="true">⇩</span>
        <span className={styles.text}><strong>{label}</strong>{description && <span>{description}</span>}</span>
      </label>
      <button type="button" className={styles.browse} disabled={disabled} onClick={() => inputRef.current?.click()}>浏览文件</button>
    </div>
  );
}
