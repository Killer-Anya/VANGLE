import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styles from './IconButton.module.css';

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  label: string; variant?: 'ghost' | 'outline' | 'solid' | 'danger'; size?: 'sm' | 'md' | 'lg';
  active?: boolean; children: ReactNode;
};
export function IconButton({ label, variant = 'ghost', size = 'md', active = false, children, className = '', type = 'button', ...rest }: IconButtonProps) {
  return (
    <button type={type} aria-label={label} title={label} className={`${styles.icon} ${styles[variant]} ${styles[size]} ${active ? styles.active : ''} ${className}`} {...rest}>
      {children}
    </button>
  );
}
