import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styles from './ToggleButton.module.css';

export type ToggleButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> & {
  pressed: boolean; onPressedChange: (pressed: boolean) => void; children: ReactNode;
};
export function ToggleButton({ pressed, onPressedChange, children, className = '', type = 'button', ...rest }: ToggleButtonProps) {
  return (
    <button type={type} aria-pressed={pressed} className={`${styles.toggle} ${pressed ? styles.on : ''} ${className}`} onClick={() => onPressedChange(!pressed)} {...rest}>
      <span className={styles.dot} aria-hidden="true" />{children}
    </button>
  );
}
