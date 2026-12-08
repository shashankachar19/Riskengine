import { useEffect, useState } from 'react';
import Header, { readStoredTheme, type ThemeMode } from './Header';
import GISMap from './GISMap';
import WelcomeModal from './WelcomeModal';
import HoverBottomNav from './HoverBottomNav';
import ResourcePanel from './ResourcePanel';
import RightSidebarResizable from './RightSidebarResizable';
import ImpactReportModal from './ImpactReportModal';
import ApprovalModal from './ApprovalModal';
import { useSimulation } from '../store/SimContext';
import { ShieldAlert, WifiOff, X } from 'lucide-react';

export default function CommandCenter() {
  const {
    state,
    missionStarted,
    rbacBanner,
    clearRbacBanner,
    connectionErrorBanner,
    clearConnectionErrorBanner,
  } = useSimulation();
  const [theme, setTheme] = useState<ThemeMode>(readStoredTheme);
  const [isLogsCollapsed, setIsLogsCollapsed] = useState(false);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme;
    }
  }, [theme]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [missionStarted]);

  return (
    <div className="h-screen w-screen max-h-screen bg-[var(--re-canvas)] overflow-hidden font-sans text-[var(--re-ink)] flex flex-col p-2.5 relative box-border transition-colors duration-200">
      {/* Warm Geological Ambient Accents */}
      <div
        className="absolute inset-0 pointer-events-none opacity-30"
        style={{
          backgroundImage:
            'radial-gradient(var(--re-grid-dot) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />
      <div
        className="absolute -top-24 right-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none"
        style={{ background: 'var(--re-glow-1)' }}
      />
      <div
        className="absolute -bottom-24 left-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none"
        style={{ background: 'var(--re-glow-2)' }}
      />

      {/* RBAC / Security Enforcement Toast (suppressed while ApprovalModal shows inline alert) */}
      {rbacBanner && !state.showApprovalModal && (
        <div
          role="alert"
          data-testid="rbac-error-banner"
          className="fixed top-[68px] left-1/2 -translate-x-1/2 z-[300] max-w-md w-[90vw] bg-[var(--re-danger-banner-bg)] text-[var(--re-danger-fg)] border border-[var(--re-danger-banner-border)] rounded-2xl px-4 py-2.5 shadow-[0_20px_50px_var(--re-danger-glow)] flex items-start gap-3 animate-in slide-in-from-top-2 fade-in duration-200 backdrop-blur-xl"
        >
          <ShieldAlert className="w-5 h-5 text-[var(--re-danger-banner-sub)] shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-mono font-black tracking-widest uppercase text-[var(--re-danger-banner-sub)] mb-0.5">
              RBAC / Backend Policy Guard
            </div>
            <div className="text-xs font-mono font-semibold text-white break-words">
              {rbacBanner}
            </div>
          </div>
          <button
            type="button"
            onClick={clearRbacBanner}
            className="text-[var(--re-danger-banner-sub)] hover:text-white p-1 rounded-lg transition-colors cursor-pointer shrink-0"
            title="Dismiss notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Backend / Network Connection Error Banner (Top-Center below Header, zero log header overlap) */}
      {connectionErrorBanner && !rbacBanner && (
        <div
          role="alert"
          data-testid="connection-error-banner"
          className="fixed top-[68px] left-1/2 -translate-x-1/2 z-[300] max-w-md w-[90vw] bg-[var(--re-conn-banner-bg)] text-white border border-[var(--re-conn-banner-border)] rounded-2xl px-4 py-2.5 shadow-[0_20px_50px_rgba(44,26,14,0.4)] flex items-start gap-3 animate-in slide-in-from-top-2 fade-in duration-200 backdrop-blur-xl"
        >
          <WifiOff className="w-5 h-5 text-[var(--re-conn-banner-sub)] shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-mono font-black tracking-widest uppercase text-[var(--re-conn-banner-sub)] mb-0.5">
              Backend Connection Error
            </div>
            <div className="text-xs font-mono font-semibold text-white break-words">
              {connectionErrorBanner}
            </div>
          </div>
          <button
            type="button"
            onClick={clearConnectionErrorBanner}
            className="text-[var(--re-conn-banner-sub)] hover:text-white p-1 rounded-lg transition-colors cursor-pointer shrink-0"
            title="Dismiss connection notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Cinematic Start Screen */}
      <WelcomeModal />

      {/* Main Dashboard - Compact Bento Layout Fitting Windowed 1280x580+ */}
      {missionStarted && (
        <div className="relative z-10 w-full h-full flex flex-col gap-2.5 min-h-0 flex-1">
          {/* Header (Top Banner - spans full width) */}
          <div className="h-14 flex-none re-panel transition-shadow duration-300 backdrop-blur-xl rounded-2xl overflow-visible border z-30">
            <Header theme={theme} onThemeChange={setTheme} />
          </div>

          {/* 3-Column Work Area - Maximizes Map Canvas on 1280x580+ */}
          <div
            className={`flex-1 min-h-0 h-[calc(100%-66px)] grid gap-2.5 transition-[grid-template-columns] duration-200 ease-out ${
              isLogsCollapsed
                ? 'grid-cols-[56px_minmax(0,1fr)_44px]'
                : 'grid-cols-[56px_minmax(0,1fr)_clamp(320px,29vw,400px)]'
            }`}
          >
            <div className="h-full re-panel transition-shadow duration-300 backdrop-blur-xl rounded-2xl border z-20 overflow-visible">
              <ResourcePanel />
            </div>

            <div className="h-full re-panel transition-shadow duration-300 backdrop-blur-xl rounded-2xl relative border">
              <GISMap />
              <HoverBottomNav />
            </div>

            <div className="h-full min-h-0 re-panel transition-shadow duration-300 backdrop-blur-xl rounded-2xl overflow-hidden border">
              <RightSidebarResizable
                isCollapsed={isLogsCollapsed}
                onToggleCollapse={() => setIsLogsCollapsed((prev) => !prev)}
              />
            </div>
          </div>
        </div>
      )}

      <ImpactReportModal />
      <ApprovalModal />
    </div>
  );
}
