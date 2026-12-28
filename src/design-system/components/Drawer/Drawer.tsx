import type { ReactNode } from 'react';
import styles from './Drawer.module.css';
import { Dialog } from '../Dialog';

export function Drawer({ open, onClose, title, description, children, footer }: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; footer?: ReactNode }) {
  return <Dialog open={open} onClose={onClose} title={title} description={description} footer={footer} dialogClassName={styles.drawer}>{children}</Dialog>;
}
