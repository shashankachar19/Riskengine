import { Suspense, lazy, useEffect, useState } from 'react';
import Header from './Header';
import GISMap from './GISMap';
import WelcomeModal from './WelcomeModal';
import HoverBottomNav from './HoverBottomNav';
import { MapAlertStrip } from './MapHudOverlays';
import ResourcePanel from './ResourcePanel';
import RightSidebarResizable from './RightSidebarResizable';
import ImpactReportModal from './ImpactReportModal';
import ApprovalModal from './ApprovalModal';
import { useSimulation } from '../store/SimContext';
import { RefreshCw, ShieldAlert, WifiOff, X } from 'lucide-react';

const Mine3DTwin = lazy(() => import('./Mine3DTwin'));

function Mine3DLoadingFallback() {
  return (
    <div
      data-testid="mine-3d-loading"
      className="absolute inset-0 flex items-center justify-center bg-[#2A190E] text-[#E0D0B6] rounded-2xl"
    >
      <div className="px-4 py-2.5 rounded-xl bg-[#442C1B] border border-[#CC9E4C]/60 text-xs font-mono font-bold tracking-wider uppercase flex items-center gap-2.5 shadow-lg">
        <span className="w-2.5 h-2.5 rounded-full bg-[#CC9E4C] animate-pulse" />
        <span>Loading 3D Mine View...</span>
      </div>
    </div>
  );
}

export default function CommandCenter() {
  const {
    state,
    activeScenario,
    missionStarted,
    engineMode,
    isCheckingBackend,
    retryBackendConnection,
    rbacBanner,
    clearRbacBanner,
    connectionErrorBanner,
    clearConnectionErrorBanner,
  } = useSimulation();
  const [isLogsCollapsed, setIsLogsCollapsed] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    const rootShell = document.querySelector<HTMLElement>('#root > div');
    if (rootShell) {
      rootShell.scrollTop = 0;
    }
  }, [missionStarted, state.step, state.showApprovalModal, state.showImpactReport]);

  return (
    <div className="h-screen w-screen max-h-screen bg-[var(--re-canvas)] overflow-clip font-sans text-[var(--re-ink)] flex flex-col p-2.5 relative box-border transition-colors duration-200">
      {/* Topographic Ambient Accents */}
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

      {/* Pre-launch floating alerts (only before Command Center grid is mounted) */}
      {!missionStarted && rbacBanner && !state.showApprovalModal && (
        <div
          role="alert"
          data-testid="rbac-error-banner"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[300] max-w-md w-[90vw] bg-[var(--re-danger-banner-bg)] text-[var(--re-danger-fg)] border border-[var(--re-danger-banner-border)] rounded-2xl px-4 py-2.5 shadow-[0_20px_50px_var(--re-danger-glow)] flex items-start gap-3 animate-in slide-in-from-top-2 fade-in duration-200 backdrop-blur-xl"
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

      {!missionStarted && !isCheckingBackend && engineMode === 'offline' && !rbacBanner && (
        <div
          role="alert"
          data-testid="backend-offline-banner"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[300] max-w-lg w-[92vw] bg-[var(--re-dark-bg)] text-[#F6EFE2] border border-[#CC9E4C]/75 rounded-2xl px-4 py-2.5 shadow-[0_20px_50px_rgba(44,26,14,0.45)] flex items-center gap-3 animate-in slide-in-from-top-2 fade-in duration-200 backdrop-blur-xl"
        >
          <WifiOff className="w-5 h-5 text-[#CC9E4C] shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-mono font-black tracking-widest uppercase text-[#CC9E4C]">
              FastAPI Engine Unreachable
            </div>
            <div className="text-xs font-mono font-bold text-[#F6EFE2] break-words">
              Backend Offline — Start FastAPI on :8000
            </div>
          </div>
          <button
            type="button"
            data-testid="retry-backend-btn"
            onClick={() => void retryBackendConnection()}
            className="px-2.5 py-1.5 rounded-xl bg-[#CC9E4C] hover:bg-[#b88b3d] text-[#442C1B] font-mono font-black text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {!missionStarted && engineMode === 'live' && connectionErrorBanner && !rbacBanner && (
        <div
          role="alert"
          data-testid="connection-error-banner"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[300] max-w-md w-[90vw] bg-[var(--re-conn-banner-bg)] text-white border border-[var(--re-conn-banner-border)] rounded-2xl px-4 py-2.5 shadow-[0_20px_50px_rgba(44,26,14,0.4)] flex items-start gap-3 animate-in slide-in-from-top-2 fade-in duration-200 backdrop-blur-xl"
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
            <Header />
          </div>

          {/* Docked Status Banners (zero overlap with map controls or Legend) */}
          {rbacBanner && !state.showApprovalModal && (
            <div
              role="alert"
              data-testid="rbac-error-banner"
              className="flex-none w-full bg-[var(--re-danger-banner-bg)] text-[var(--re-danger-fg)] border border-[var(--re-danger-banner-border)] rounded-xl px-4 py-2 shadow-md flex items-center gap-3"
            >
              <ShieldAlert className="w-4 h-4 text-[var(--re-danger-banner-sub)] shrink-0" />
              <div className="flex-1 min-w-0 text-xs font-mono font-semibold text-white truncate">
                <span className="font-black uppercase tracking-wider text-[var(--re-danger-banner-sub)] mr-2">
                  RBAC / Backend Policy Guard
                </span>
                {rbacBanner}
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

          {!isCheckingBackend && engineMode === 'offline' && !rbacBanner && (
            <div
              role="alert"
              data-testid="backend-offline-banner"
              className="flex-none w-full bg-[var(--re-dark-bg)] text-[#F6EFE2] border border-[#CC9E4C]/75 rounded-xl px-4 py-2 shadow-md flex items-center gap-3"
            >
              <WifiOff className="w-4 h-4 text-[#CC9E4C] shrink-0" />
              <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs font-mono">
                <span className="text-[10px] font-black tracking-widest uppercase text-[#CC9E4C]">
                  FastAPI Engine Unreachable
                </span>
                <span className="font-bold text-[#F6EFE2]">
                  Backend Offline — Start FastAPI on :8000
                </span>
              </div>
              <button
                type="button"
                data-testid="retry-backend-btn"
                onClick={() => void retryBackendConnection()}
                className="px-2.5 py-1 rounded-lg bg-[#CC9E4C] hover:bg-[#b88b3d] text-[#442C1B] font-mono font-black text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {engineMode === 'live' && connectionErrorBanner && !rbacBanner && (
            <div
              role="alert"
              data-testid="connection-error-banner"
              className="flex-none w-full bg-[var(--re-conn-banner-bg)] text-white border border-[var(--re-conn-banner-border)] rounded-xl px-4 py-2 shadow-md flex items-center gap-3"
            >
              <WifiOff className="w-4 h-4 text-[var(--re-conn-banner-sub)] shrink-0" />
              <div className="flex-1 min-w-0 text-xs font-mono font-semibold text-white truncate">
                <span className="font-black uppercase tracking-wider text-[var(--re-conn-banner-sub)] mr-2">
                  Backend Connection Error
                </span>
                {connectionErrorBanner}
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

          {/* 3-Column Work Area - Maximizes Map Canvas on 1280x580+ */}
          <div
            className={`flex-1 min-h-0 grid gap-2.5 transition-[grid-template-columns] duration-200 ease-out ${
              isLogsCollapsed
                ? 'grid-cols-[56px_minmax(0,1fr)_44px]'
                : 'grid-cols-[56px_minmax(0,1fr)_clamp(320px,29vw,400px)]'
            }`}
          >
            <div className="h-full re-panel transition-shadow duration-300 backdrop-blur-xl rounded-2xl border z-20 overflow-visible">
              <ResourcePanel />
            </div>

            <div className="h-full re-panel transition-shadow duration-300 backdrop-blur-xl rounded-2xl relative border overflow-hidden flex flex-col">
              <MapAlertStrip />
              <div className="relative flex-1 min-h-0 overflow-hidden">
                {activeScenario.id === 'mine-crisis' ? (
                  <Suspense fallback={<Mine3DLoadingFallback />}>
                    <Mine3DTwin />
                  </Suspense>
                ) : (
                  <GISMap />
                )}
                <HoverBottomNav />
              </div>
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
