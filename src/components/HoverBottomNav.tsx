import { useEffect, useState } from 'react';
import { useSimulation } from '../store/SimContext';
import { Terminal, AlertTriangle, ShieldAlert, Cpu, ShieldCheck, Loader, Info } from 'lucide-react';
import { getLiveHudCopy } from '../utils/liveBannerCopy';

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
  const { bottomNavText } = getLiveHudCopy({
    scenario: activeScenario,
    step: state.step,
    isLive: engineMode === 'live',
    liveSession,
  });

  let icon = null;
  let action = () => {};
  let textClass = 'text-[var(--re-ink)]';
  let buttonClass =
    'bg-[var(--re-surface-alt)] hover:bg-[var(--re-surface-hover)] text-[var(--re-ink)]';

  let badgeLabel = 'ALL CLEAR';
  let badgeClass = 're-pill-accent';

  switch (state.step) {
    case 0:
      icon = <Terminal className="w-4 h-4 text-[var(--re-accent-text)]" />;
      badgeLabel = 'ALL CLEAR';
      badgeClass = 're-pill-accent';
      buttonClass =
        're-btn-accent animate-[pulse_2s_ease-in-out_infinite] ring-4 ring-[var(--re-accent)]/30 shadow-[0_0_25px_var(--re-accent-glow)]';
      action = () => goToStep(1);
      break;
    case 1:
      icon = <AlertTriangle className="w-4 h-4 text-[var(--re-danger-text)]" />;
      badgeLabel = 'CRITICAL';
      badgeClass = 're-pill-danger';
      textClass = 'text-[var(--re-danger-text)] font-bold';
      buttonClass =
        're-btn-danger font-black animate-[pulse_2s_ease-in-out_infinite] ring-4 ring-[var(--re-danger)]/30 shadow-[0_0_25px_var(--re-danger-glow)]';
      action = () => goToStep(2);
      break;
    case 2:
      icon = <ShieldAlert className="w-4 h-4 text-[var(--re-warn-text)]" />;
      badgeLabel = 'EVACUATING';
      badgeClass = 're-pill-warn';
      textClass = 'text-[var(--re-warn-text)] font-bold';
      buttonClass =
        're-btn-warn font-black animate-[pulse_2s_ease-in-out_infinite] ring-4 ring-[var(--re-warn)]/30 shadow-[0_0_25px_var(--re-warn-glow)]';
      action = () => goToStep(3);
      break;
    case 3:
      icon = <Cpu className="w-4 h-4 text-[var(--re-danger-text)]" />;
      badgeLabel = 'REPLAN';
      badgeClass = 're-pill-danger';
      textClass = 'text-[var(--re-danger-text)] font-bold';
      buttonClass =
        're-btn-danger font-black animate-[pulse_2s_ease-in-out_infinite] ring-4 ring-[var(--re-danger)]/30 shadow-[0_0_25px_var(--re-danger-glow)]';
      action = () => openApprovalModal();
      break;
    case 4:
      icon = <ShieldCheck className="w-4 h-4 text-[var(--re-accent-text)]" />;
      badgeLabel = 'RESOLVED';
      badgeClass = 're-pill-accent';
      textClass = 'text-[var(--re-accent-text)] font-bold';
      buttonClass =
        're-btn-accent font-black shadow-[0_4px_15px_var(--re-accent-glow)] hover:-translate-y-0.5 active:translate-y-0 transition-all cursor-pointer ring-4 ring-[var(--re-accent)]/25';
      action = () => openImpactReport();
      break;
  }

  return (
    <div
      data-testid="hover-bottom-nav"
      className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-[1100] flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-xl border border-[var(--re-border)] backdrop-blur-xl bg-[var(--re-surface)] shadow-[0_12px_32px_rgba(44,26,14,0.18)] transition-all duration-200 w-[95%] max-w-3xl select-none"
    >
      {/* Explainer Hover Popup (left-aligned above status badge, away from right-side hazard button) */}
      {currentStepConfig.explainerTitle && !state.isProcessing && isExplainerOpen && (
        <div
          data-testid="bottom-nav-explainer"
          className="absolute bottom-full left-0 mb-3 w-[340px] max-w-[calc(100vw-460px)] bg-[var(--re-surface-card)]/95 backdrop-blur-2xl p-4 rounded-2xl shadow-[0_24px_54px_rgba(44,26,14,0.24)] border border-[var(--re-border)] transition-all duration-150 cursor-default pointer-events-none font-sans z-[1200]"
        >
          <div className="absolute -bottom-2 left-8 w-4 h-4 bg-[var(--re-surface-card)] border-b border-r border-[var(--re-border)] rotate-45" />
          <div className="relative z-10 flex items-start gap-2.5">
            <div className="shrink-0 w-7 h-7 rounded-full re-pill-accent border flex items-center justify-center">
              <Info className="w-3.5 h-3.5 text-[var(--re-accent-text)]" />
            </div>
            <div className="min-w-0">
              <h4 className="text-[11px] font-black tracking-widest uppercase text-[var(--re-ink)] mb-1">
                {currentStepConfig.explainerTitle}
              </h4>
              <p className="text-xs text-[var(--re-ink-muted)] font-medium leading-relaxed">
                {currentStepConfig.explainerText}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 flex-1 min-w-0">
        <div className="shrink-0 p-1.5 rounded-lg bg-[var(--re-surface-alt)] border border-[var(--re-border)] shadow-xs">
          {icon}
        </div>
        <span
          data-testid="bottom-nav-status-badge"
          className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border text-[10px] font-mono font-black tracking-wider uppercase ${badgeClass}`}
        >
          {badgeLabel}
        </span>
        <div className={`font-sans text-xs tracking-wide truncate ${textClass}`}>
          {state.isProcessing ? (state.processingMessage || 'Evaluating Telemetry...') : bottomNavText}
        </div>
      </div>

      {state.isProcessing ? (
        <div className="shrink-0 px-5 py-1.5 flex items-center justify-center">
          <Loader className="w-4 h-4 text-[var(--re-accent-text)] animate-spin" />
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
