import { useEffect } from 'react';
import Header from './Header';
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
    missionStarted,
    rbacBanner,
    clearRbacBanner,
    connectionErrorBanner,
    clearConnectionErrorBanner,
  } = useSimulation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [missionStarted]);

  return (
    <div className="h-screen w-screen max-h-screen bg-[#F4F1EA] overflow-hidden font-sans text-stone-900 flex flex-col p-3 relative box-border">
      {/* Warm Geological Ambient Accents */}
      <div className="absolute inset-0 pointer-events-none opacity-30 bg-[radial-gradient(#a8a29e_1px,transparent_1px)] [background-size:24px_24px]" />
      <div className="absolute -top-24 right-1/4 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 left-1/4 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

      {/* RBAC / Security Enforcement Toast (Strictly HTTP 401/403 & FORBIDDEN_ROLE) */}
      {rbacBanner && (
        <div
          role="alert"
          data-testid="rbac-error-banner"
          className="fixed top-[82px] left-1/2 -translate-x-1/2 z-[300] max-w-md w-[90vw] bg-red-950/95 text-white border border-red-500/70 rounded-2xl px-4 py-3 shadow-[0_20px_50px_rgba(127,29,29,0.4)] flex items-start gap-3 animate-in slide-in-from-top-2 fade-in duration-200 backdrop-blur-xl"
        >
          <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-mono font-black tracking-widest uppercase text-red-300 mb-0.5">
              RBAC / Backend Policy Guard
            </div>
            <div className="text-xs font-mono font-semibold text-white break-words">
              {rbacBanner}
            </div>
          </div>
          <button
            type="button"
            onClick={clearRbacBanner}
            className="text-red-300 hover:text-white p-1 rounded-lg transition-colors cursor-pointer shrink-0"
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
          className="fixed top-[82px] left-1/2 -translate-x-1/2 z-[300] max-w-md w-[90vw] bg-amber-950/95 text-white border border-amber-500/70 rounded-2xl px-4 py-3 shadow-[0_20px_50px_rgba(120,53,15,0.4)] flex items-start gap-3 animate-in slide-in-from-top-2 fade-in duration-200 backdrop-blur-xl"
        >
          <WifiOff className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-mono font-black tracking-widest uppercase text-amber-300 mb-0.5">
              Backend Connection Error
            </div>
            <div className="text-xs font-mono font-semibold text-white break-words">
              {connectionErrorBanner}
            </div>
          </div>
          <button
            type="button"
            onClick={clearConnectionErrorBanner}
            className="text-amber-300 hover:text-white p-1 rounded-lg transition-colors cursor-pointer shrink-0"
            title="Dismiss connection notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Cinematic Start Screen */}
      <WelcomeModal />

      {/* Main Dashboard - Robust Bento Layout Filling 100% Height */}
      {missionStarted && (
        <div className="relative z-10 w-full h-full flex flex-col gap-3 min-h-0 flex-1">
          {/* Header (Top Banner - spans full width) */}
          <div className="h-16 flex-none bg-white/95 shadow-[0_8px_30px_rgb(0,0,0,0.04)] hover:shadow-[0_8px_30px_rgb(0,0,0,0.08)] transition-shadow duration-300 backdrop-blur-xl rounded-2xl overflow-visible border border-white/60 z-30">
            <Header />
          </div>

          {/* 3-Column Work Area - Responsive widths preserving generous map canvas on 1280x640+ */}
          <div className="flex-1 min-h-0 h-[calc(100%-76px)] grid grid-cols-[64px_minmax(0,1fr)_clamp(330px,30vw,430px)] gap-3">
            <div className="h-full bg-white/95 shadow-[0_8px_30px_rgb(0,0,0,0.04)] hover:shadow-[0_8px_30px_rgb(0,0,0,0.08)] transition-shadow duration-300 backdrop-blur-xl rounded-2xl border border-white/60 z-20 overflow-visible">
              <ResourcePanel />
            </div>

            <div className="h-full bg-white/95 shadow-[0_8px_30px_rgb(0,0,0,0.04)] hover:shadow-[0_8px_30px_rgb(0,0,0,0.08)] transition-shadow duration-300 backdrop-blur-xl rounded-2xl relative border border-white/60">
              <GISMap />
              <HoverBottomNav />
            </div>

            <div className="h-full min-h-0 bg-white/95 shadow-[0_8px_30px_rgb(0,0,0,0.04)] hover:shadow-[0_8px_30px_rgb(0,0,0,0.08)] transition-shadow duration-300 backdrop-blur-xl rounded-2xl overflow-hidden border border-white/60">
              <RightSidebarResizable />
            </div>
          </div>
        </div>
      )}

      <ImpactReportModal />
      <ApprovalModal />
    </div>
  );
}
