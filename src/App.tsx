import { lazy, Suspense, Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { SettingsProvider } from '@/state/SettingsContext';
import { ToastProvider, useToast } from '@/design-system';
import { SiteShell } from '@/app/SiteShell';
import { AppShell } from '@/app/AppShell';
import { HomePage } from '@/pages/Home/HomePage';
const FeaturesPage = lazy(() => import('@/pages/Info/FeaturesPage').then((m) => ({ default: m.FeaturesPage })));
const MethodologyPage = lazy(() =>
  import('@/pages/Info/MethodologyPage').then((m) => ({ default: m.MethodologyPage })),
);
const PricingPage = lazy(() => import('@/pages/Info/PricingPage').then((m) => ({ default: m.PricingPage })));
const TransparencyPage = lazy(() =>
  import('@/pages/Info/TransparencyPage').then((m) => ({ default: m.TransparencyPage })),
);
const DownloadPage = lazy(() => import('@/pages/Info/DownloadPage').then((m) => ({ default: m.DownloadPage })));
const DocsPage = lazy(() => import('@/pages/Info/DocsPage').then((m) => ({ default: m.DocsPage })));
const LegalPage = lazy(() => import('@/pages/Info/LegalPage').then((m) => ({ default: m.LegalPage })));
const DesignSystemPage = lazy(() =>
  import('@/pages/DesignSystem/DesignSystemPage').then((m) => ({ default: m.DesignSystemPage })),
);

const ProjectsPage = lazy(() =>
  import('@/pages/AppPages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })),
);
const LibraryPage = lazy(() =>
  import('@/pages/AppPages/LibraryPage').then((m) => ({ default: m.LibraryPage })),
);

const ProfilePage = lazy(() =>
  import('@/pages/AppPages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/AppPages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const IntelligencePage = lazy(() =>
  import('@/pages/AppPages/IntelligencePage').then((m) => ({ default: m.IntelligencePage })),
);
const DemoPage = lazy(() => import('@/pages/Motion/DemoPage').then((m) => ({ default: m.DemoPage })));
const AnalysisPage = lazy(() =>
  import('@/pages/Motion/AnalysisPage').then((m) => ({ default: m.AnalysisPage })),
);
const StudioPage = lazy(() => import('@/pages/Studio/StudioPage').then((m) => ({ default: m.StudioPage })));
import { applyServiceWorkerUpdate } from '@/pwa/register';

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('VANGLE UI error:', error.name, info.componentStack?.split('\n')[1]?.trim());
  }
  render() {
    if (this.state.error)
      return (
        <div className="container-narrow section">
          <span className="eyebrow">Recoverable error</span>
          <h1 style={{ fontSize: 38, marginTop: 12 }}>界面遇到了没有预料到的问题。</h1>
          <p className="muted" style={{ marginTop: 14, lineHeight: 1.8 }}>
            你的本机项目与视频仍然保存在这个浏览器里。可以先刷新或返回项目库；若问题持续，请导出项目备份并查看文档中的错误排查。没有数据被自动上传。
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 20 }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                minHeight: 44,
                padding: '0 18px',
                border: 0,
                borderRadius: 999,
                background: 'var(--primary)',
                color: 'var(--on-primary)',
                fontWeight: 650,
              }}
            >
              刷新页面
            </button>
            <Link to="/app/projects">返回项目库</Link>
            <Link to="/">回到首页</Link>
          </div>
          <p className="fine" style={{ marginTop: 20 }}>
            错误类型：{this.state.error.name}（详细堆栈不在此显示）。
          </p>
        </div>
      );
    return this.props.children;
  }
}
function NotFoundPage() {
  return (
    <div className="site-page">
      <main className="site-main container-narrow section" style={{ textAlign: 'left' }}>
        <span className="eyebrow">404 / Not found</span>
        <h1 style={{ fontSize: 'clamp(40px,7vw,78px)', marginTop: 14 }}>
          这一段画面，
          <br />
          不在这里。
        </h1>
        <p className="muted" style={{ marginTop: 16, lineHeight: 1.8 }}>
          链接可能已失效，或这是一条尚未实现的路线。没有关系：回到首页，或直接打开本机工作台。
        </p>
        <div style={{ display: 'flex', gap: 14, marginTop: 22, flexWrap: 'wrap' }}>
          <Link to="/">回到首页</Link>
          <Link to="/app/studio">去工作台</Link>
          <Link to="/docs">看文档</Link>
        </div>
      </main>
    </div>
  );
}
function AppRuntime() {
  const { toast } = useToast();
  useEffect(() => {
    const onUpdate = () =>
      toast('发现 VANGLE 新版本。刷新后会使用更新后的应用外壳；你的本机项目仍在 IndexedDB 中。', 'info', {
        actionLabel: '刷新加载新版本',
        onAction: () => applyServiceWorkerUpdate(),
      });
    window.addEventListener('vangle:sw-update', onUpdate);
    return () => window.removeEventListener('vangle:sw-update', onUpdate);
  }, [toast]);
  return (
    <Suspense
      fallback={
        <div role="status" style={{ textAlign: 'center', padding: 48 }}>
          正在加载…
        </div>
      }
    >
      <Routes>
        <Route element={<SiteShell />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/features" element={<FeaturesPage />} />
          <Route path="/methodology" element={<MethodologyPage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/transparency" element={<TransparencyPage />} />
          <Route path="/download" element={<DownloadPage />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="/legal/:doc" element={<LegalPage />} />
          <Route path="/design-system" element={<DesignSystemPage />} />
        </Route>
        <Route path="/app" element={<AppShell />}>
          <Route index element={<HomePage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="studio" element={<HomePage />} />
          <Route path="demo" element={<DemoPage />} />
          <Route path="analysis/:projectId" element={<AnalysisPage />} />
          <Route path="studio/:projectId" element={<StudioPage />} />
          <Route path="library" element={<LibraryPage />} />
          <Route path="training" element={<ProjectsPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="intelligence" element={<IntelligencePage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
export function App() {
  return (
    <BrowserRouter>
      <SettingsProvider>
        <ToastProvider>
          <AppErrorBoundary>
            <AppRuntime />
          </AppErrorBoundary>
        </ToastProvider>
      </SettingsProvider>
    </BrowserRouter>
  );
}
