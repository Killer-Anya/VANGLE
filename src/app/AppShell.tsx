import { useLocation, Outlet, Link } from 'react-router-dom';
import { Brand } from './Brand';
import { Icon } from './Icon';
import { useSettings } from '@/state/SettingsContext';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useScrollToTop } from '@/hooks/useScrollToTop';
import s from './AppShell.module.css';

export function AppShell() {
  useScrollToTop();
  const {pathname} = useLocation();
  const {loadedError} = useSettings();
  const online = useOnlineStatus();
  const review = ['/app/projects','/app/training'].includes(pathname);
  const home = ['/', '/app', '/app/studio', '/app/demo'].includes(pathname);
  const editor = pathname.startsWith('/app/studio/');
  return <div className={s.shell}>
    <a className="skip-link" href="#main-content">跳到主要内容</a>
    <header className={s.header}>
      <Brand />
      <nav className={s.nav} aria-label="主导航">
        <Link to="/" aria-current={home || editor || pathname.startsWith('/app/analysis/') ? 'page' : undefined}><Icon name="focus" size={18}/>动作分析</Link>
        <Link to="/app/projects" aria-current={review ? 'page' : undefined}><Icon name="review" size={18}/>训练回顾</Link>
      </nav>
      <div className={s.tools}>
        <Link to="/app/library" aria-label="知识库" title="知识库"><Icon name="book"/><span>知识库</span></Link>
        <Link to="/app/settings" aria-label="设置" title="设置"><Icon name="settings" size={22}/></Link>
      </div>
    </header>
    {!online && <div className={s.notice} role="status">已离线，可使用缓存的模型和本机记录。</div>}
    {loadedError && <div className={s.notice} role="alert">无法读取本机数据。{loadedError}</div>}
    <main id="main-content" className={s.main}><Outlet /></main>
    {!editor && <footer className={s.footer}>
      <span>© 2026 VANGLE 球解</span>
      <nav aria-label="其他链接"><Link to="/docs">使用指南</Link><Link to="/download">安装</Link><Link to="/legal/privacy">隐私</Link><Link to="/legal/terms">条款</Link><Link to="/legal/licenses">许可</Link></nav>
    </footer>}
  </div>;
}
