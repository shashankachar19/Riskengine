import { useEffect, useState } from 'react';
import { useSimulation } from '../store/SimContext';
import { Terminal, AlertTriangle, ShieldAlert, Cpu, ShieldCheck, Loader, Info } from 'lucide-react';

export default function HoverBottomNav() {
  const {
    state,
    activeScenario,
    goToStep,
    missionStarted,
    openApprovalModal,
    openImpactReport,
    engineMode,
    liveSession,
  } = useSimulation();

  const [isExplainerOpen, setIsExplainerOpen] = useState(false);
  const [dismissedUntilLeave, setDismissedUntilLeave] = useState(false);

  useEffect(() => {
    setIsExplainerOpen(false);
  }, [state.step, activeScenario.id]);

  if (!missionStarted) return null;

  const currentStepConfig = activeScenario.steps[state.step] || activeScenario.steps[0];
  const liveStep3Text =
    engineMode === 'live' && state.step === 3 && liveSession.liveProposal
      ? liveSession.liveProposal.proposal_summary
      : currentStepConfig.navText;

  let icon = null;
  let action = () => {};
  let textClass = 'text-stone-900';
  let buttonClass = 'bg-stone-100 hover:bg-stone-200 text-stone-900';

  let badgeLabel = 'NOMINAL';
  let badgeClass = 'bg-emerald-50 text-emerald-800 border-emerald-200';

  switch (state.step) {
    case 0:
      icon = <Terminal className="w-4 h-4 text-emerald-700" />;
      badgeLabel = 'NOMINAL';
      badgeClass = 'bg-emerald-50 text-emerald-800 border-emerald-200';
      buttonClass = 'bg-emerald-600 hover:bg-emerald-700 text-white animate-[pulse_2s_ease-in-out_infinite] ring-4 ring-emerald-500/30 shadow-[0_0_25px_rgba(16,185,129,0.5)]';
      action = () => goToStep(1);
      break;
    case 1:
      icon = <AlertTriangle className="w-4 h-4 text-red-600" />;
      badgeLabel = 'CRITICAL';
      badgeClass = 'bg-red-50 text-red-700 border-red-200';
      textClass = 'text-red-700 font-bold';
      buttonClass = 'bg-red-600 hover:bg-red-700 text-white font-black animate-[pulse_2s_ease-in-out_infinite] ring-4 ring-red-500/30 shadow-[0_0_25px_rgba(220,38,38,0.5)]';
      action = () => goToStep(2);
      break;
    case 2:
      icon = <ShieldAlert className="w-4 h-4 text-orange-600" />;
      badgeLabel = 'EVACUATING';
      badgeClass = 'bg-orange-50 text-orange-700 border-orange-200';
      textClass = 'text-orange-700 font-bold';
      buttonClass = 'bg-orange-600 hover:bg-orange-700 text-white font-black animate-[pulse_2s_ease-in-out_infinite] ring-4 ring-orange-500/30 shadow-[0_0_25px_rgba(234,88,12,0.5)]';
      action = () => goToStep(3);
      break;
    case 3:
      icon = <Cpu className="w-4 h-4 text-red-600" />;
      badgeLabel = 'REPLAN';
      badgeClass = 'bg-red-50 text-red-700 border-red-200';
      textClass = 'text-red-700 font-bold';
      buttonClass = 'bg-red-600 hover:bg-red-700 text-white font-black animate-[pulse_2s_ease-in-out_infinite] ring-4 ring-red-500/30 shadow-[0_0_25px_rgba(220,38,38,0.5)]';
      action = () => openApprovalModal();
      break;
    case 4:
      icon = <ShieldCheck className="w-4 h-4 text-emerald-700" />;
      badgeLabel = 'RESOLVED';
      badgeClass = 'bg-emerald-50 text-emerald-800 border-emerald-200';
      textClass = 'text-emerald-800 font-bold';
      buttonClass = 'bg-emerald-600 hover:bg-emerald-700 text-white font-black shadow-[0_4px_15px_rgba(16,185,129,0.3)] hover:-translate-y-0.5 active:translate-y-0 transition-all cursor-pointer ring-4 ring-emerald-500/20';
      action = () => openImpactReport();
      break;
  }

  return (
    <div
      data-testid="hover-bottom-nav"
      className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-[1100] flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-xl border border-stone-200/90 backdrop-blur-xl bg-white/95 shadow-[0_12px_32px_rgba(0,0,0,0.16)] transition-all duration-200 w-[95%] max-w-3xl select-none"
    >
      {/* Explainer Hover Popup (left-aligned above status badge, away from right-side INJECT LIVE HAZARD) */}
      {currentStepConfig.explainerTitle && !state.isProcessing && isExplainerOpen && (
        <div
          data-testid="bottom-nav-explainer"
          className="absolute bottom-full left-0 mb-3 w-[340px] max-w-[calc(100vw-460px)] bg-white/95 backdrop-blur-2xl p-4 rounded-2xl shadow-[0_24px_54px_rgba(0,0,0,0.22)] border border-stone-200 transition-all duration-150 cursor-default pointer-events-none font-sans z-[1200]"
        >
          <div className="absolute -bottom-2 left-8 w-4 h-4 bg-white border-b border-r border-stone-200 rotate-45" />
          <div className="relative z-10 flex items-start gap-2.5">
            <div className="shrink-0 w-7 h-7 rounded-full bg-emerald-50 flex items-center justify-center">
              <Info className="w-3.5 h-3.5 text-emerald-600" />
            </div>
            <div className="min-w-0">
              <h4 className="text-[11px] font-black tracking-widest uppercase text-stone-900 mb-1">
                {currentStepConfig.explainerTitle}
              </h4>
              <p className="text-xs text-stone-700 font-medium leading-relaxed">
                {currentStepConfig.explainerText}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 flex-1 min-w-0">
        <div className="shrink-0 p-1.5 rounded-lg bg-stone-50 border border-stone-100 shadow-xs">
          {icon}
        </div>
        <span
          data-testid="bottom-nav-status-badge"
          className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border text-[10px] font-mono font-black tracking-wider uppercase ${badgeClass}`}
        >
          {badgeLabel}
        </span>
        <div className={`font-sans text-xs tracking-wide truncate ${textClass}`}>
          {state.isProcessing ? (state.processingMessage || 'AI Processing...') : liveStep3Text}
        </div>
      </div>

      {state.isProcessing ? (
        <div className="shrink-0 px-5 py-1.5 flex items-center justify-center">
          <Loader className="w-4 h-4 text-emerald-600 animate-spin" />
        </div>
      ) : (
        <div className="relative shrink-0">
          <button
            type="button"
            data-testid="bottom-nav-cta-btn"
            onMouseEnter={() => {
              if (!dismissedUntilLeave) {
                setIsExplainerOpen(true);
              }
            }}
            onMouseLeave={() => {
              setIsExplainerOpen(false);
              setDismissedUntilLeave(false);
            }}
            onClick={(e) => {
              e.stopPropagation();
              setIsExplainerOpen(false);
              setDismissedUntilLeave(true);
              action();
            }}
            className={`px-3.5 py-2 rounded-xl font-mono text-[11px] tracking-wider font-black uppercase whitespace-nowrap transition-all duration-200 hover:-translate-y-0.5 active:translate-y-[1px] cursor-pointer ${buttonClass}`}
          >
            {currentStepConfig.navButton}
          </button>
        </div>
      )}
    </div>
  );
}
