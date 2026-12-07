import { useEffect, useRef, useState } from 'react';
import { useSimulation } from '../store/SimContext';
import {
  ArrowRight,
  CheckCircle2,
  Loader,
  Lock,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';

export default function ApprovalModal() {
  const {
    state,
    activeScenario,
    approveAndResolve,
    closeApprovalModal,
    engineMode,
    authRole,
    liveSession,
    submitLiveHitlDecision,
    rbacBanner,
  } = useSimulation();

  const [commanderNote, setCommanderNote] = useState('');
  const submittingRef = useRef(false);
  const lastReplanCountRef = useRef<number>(liveSession.replanCount);

  useEffect(() => {
    if (!state.showApprovalModal) {
      submittingRef.current = false;
      return;
    }
    if (
      !liveSession.isReplanning &&
      (liveSession.replanCount === 0 ||
        liveSession.replanCount !== lastReplanCountRef.current)
    ) {
      setCommanderNote('');
    }
    lastReplanCountRef.current = liveSession.replanCount;
  }, [
    state.showApprovalModal,
    liveSession.incidentId,
    liveSession.isReplanning,
    liveSession.replanCount,
  ]);

  if (!state.showApprovalModal) return null;

  const isLive = engineMode === 'live';
  const liveProposal = isLive ? liveSession.liveProposal : null;
  const delta = liveProposal?.primary_vs_alternate_delta;
  const appliedConstraints = liveProposal?.applied_constraints;
  const contingencyType =
    liveProposal?.contingency_type ??
    delta?.contingency_type ??
    liveSession.liveContingencyType ??
    'none';
  const responderUnitLabel =
    liveProposal?.responder_unit_label ??
    delta?.responder_unit_label ??
    liveSession.liveResponderUnitLabel ??
    null;
  const isBusy = liveSession.isReplanning || state.isProcessing;
  const isObserver = isLive && authRole === 'OBSERVER';

  const handleRejectReplan = async () => {
    if (!isLive || isBusy || submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    const noteToSend =
      commanderNote.trim() ||
      'Commander rejected route — compute an alternate safe bypass corridor.';
    try {
      await submitLiveHitlDecision('reject_replan', noteToSend);
    } finally {
      submittingRef.current = false;
    }
  };

  const handleAuthorize = async () => {
    if (isBusy || submittingRef.current) {
      return;
    }
    if (isLive) {
      submittingRef.current = true;
      const noteToSend =
        commanderNote.trim() || 'Commander authorized HITL-409 override.';
      try {
        await submitLiveHitlDecision('approve', noteToSend);
      } finally {
        submittingRef.current = false;
      }
      return;
    }
    closeApprovalModal();
    approveAndResolve();
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center font-sans select-none">
      <div
        className="absolute inset-0 bg-stone-900/40 backdrop-blur-sm transition-opacity duration-300"
        onClick={closeApprovalModal}
      />

      <div
        data-testid="approval-modal"
        className="relative z-10 w-full max-w-xl mx-4 bg-white rounded-3xl shadow-[0_30px_70px_rgba(0,0,0,0.25)] border border-stone-200 overflow-hidden animate-in zoom-in-95 fade-in duration-300"
      >
        {/* Header */}
        <div className="bg-stone-50 px-6 py-4.5 border-b border-stone-200/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-red-100 text-red-700 rounded-xl shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-black tracking-tight uppercase text-stone-900">
                  Human-in-the-Loop Override
                </h2>
                {isLive && (
                  <span
                    data-testid="hitl-replan-count"
                    className="px-2 py-0.5 rounded-md bg-stone-900 text-white text-[10px] font-mono font-black tracking-wider uppercase"
                  >
                    REPLAN CYCLE #{liveSession.replanCount}
                  </span>
                )}
              </div>
              <span className="text-xs font-mono font-bold text-stone-500 uppercase tracking-wider">
                AUTHORIZATION PROTOCOL // HITL-409
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={closeApprovalModal}
            className="text-stone-400 hover:text-stone-800 p-1.5 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 bg-white space-y-4">
          {isObserver && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-mono font-bold">
              <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                OBSERVER ROLE ACTIVE (READ-ONLY JWT): Authorization or
                Reject-and-Replan attempts will be denied by server RBAC (HTTP
                403).
              </span>
            </div>
          )}

          {liveSession.isReplanning && (
            <div
              data-testid="hitl-replanning-spinner"
              className="flex items-center gap-3 p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-mono font-bold"
            >
              <Loader className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
              <span>
                Re-evaluating road graph & excluding flagged segment — awaiting
                updated HITL-409 proposal...
              </span>
            </div>
          )}

          {rbacBanner && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-300 text-red-900 text-xs font-mono font-bold">
              {rbacBanner}
            </div>
          )}

          <div className="border border-red-200 bg-red-50/70 p-4.5 rounded-2xl space-y-3">
            <h3 className="text-sm font-black text-red-700 uppercase tracking-widest flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" />
                {isLive && liveSession.liveRouteMode === 'aerial'
                  ? 'AIR CORRIDOR FALLBACK PROPOSAL'
                  : isLive && contingencyType === 'staging_extraction'
                    ? 'NON-AERIAL STAGING EXTRACTION PLAN'
                    : activeScenario.planPanel.replanTitle}
              </span>
              {isLive && liveSession.liveRouteMode && (
                <span
                  data-testid="hitl-route-mode-badge"
                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono uppercase border shrink-0 ${
                    liveSession.liveRouteMode === 'aerial'
                      ? 'bg-cyan-50 text-cyan-800 border-cyan-300'
                      : contingencyType === 'staging_extraction'
                        ? 'bg-amber-50 text-amber-900 border-amber-300'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  }`}
                >
                  {contingencyType === 'staging_extraction'
                    ? 'STAGING MODE'
                    : `${liveSession.liveRouteMode} MODE`}
                </span>
              )}
            </h3>

            <p className="text-sm text-stone-800 font-sans font-semibold leading-relaxed">
              {liveProposal
                ? liveProposal.proposal_summary
                : activeScenario.planPanel.replanDescription}
            </p>

            {isLive &&
              (responderUnitLabel ||
                appliedConstraints ||
                liveSession.replanCount > 0) && (
                <div
                  data-testid="applied-constraints-badges"
                  className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-red-200/70"
                >
                  {responderUnitLabel && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-900 text-white text-[10px] font-mono font-bold tracking-wider uppercase">
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      Responder: {responderUnitLabel}
                    </span>
                  )}
                  {appliedConstraints && !appliedConstraints.allow_aerial && (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-950 border border-amber-300 text-[10px] font-mono font-black tracking-wider uppercase">
                      Constraint: Aerial Restricted
                    </span>
                  )}
                  {contingencyType === 'staging_extraction' && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-mono font-black tracking-wider uppercase">
                      Surface Staging Active
                    </span>
                  )}
                  {appliedConstraints?.avoid_keywords.map((kw) => (
                    <span
                      key={kw}
                      className="px-2 py-1 rounded-lg bg-white text-stone-800 border border-stone-300 text-[10px] font-mono font-bold uppercase"
                    >
                      Avoid: {kw}
                    </span>
                  ))}
                  {liveSession.lastDecisionNote && liveSession.replanCount > 0 && (
                    <span className="text-[11px] font-mono text-stone-600 w-full mt-0.5 truncate">
                      Applied Directive: &ldquo;{liveSession.lastDecisionNote}&rdquo;
                    </span>
                  )}
                </div>
              )}

            {delta && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-red-200/70 font-mono text-xs">
                <div className="bg-white/90 px-2.5 py-2 rounded-xl border border-stone-200">
                  <div className="text-[10px] text-stone-400 uppercase font-bold">
                    Primary
                  </div>
                  <div className="font-black text-red-700">
                    {delta.primary_status}
                  </div>
                </div>
                <div className="bg-white/90 px-2.5 py-2 rounded-xl border border-stone-200">
                  <div className="text-[10px] text-stone-400 uppercase font-bold">
                    Dist Delta
                  </div>
                  <div className="font-black text-stone-900">
                    {delta.distance_delta_km >= 0 ? '+' : ''}
                    {delta.distance_delta_km.toFixed(2)} km
                  </div>
                </div>
                <div className="bg-white/90 px-2.5 py-2 rounded-xl border border-stone-200">
                  <div className="text-[10px] text-stone-400 uppercase font-bold">
                    ETA Delta
                  </div>
                  <div className="font-black text-stone-900">
                    {delta.eta_delta_seconds >= 0 ? '+' : ''}
                    {delta.eta_delta_seconds.toFixed(1)}s
                  </div>
                </div>
                <div className="bg-white/90 px-2.5 py-2 rounded-xl border border-stone-200">
                  <div className="text-[10px] text-stone-400 uppercase font-bold">
                    Edges Blocked
                  </div>
                  <div className="font-black text-amber-700">
                    {liveSession.blockedEdgesCount}
                  </div>
                </div>
              </div>
            )}

            {delta?.safety_notes && (
              <p className="text-xs font-mono text-stone-600 pt-1">
                Safety Note: {delta.safety_notes}
              </p>
            )}
          </div>

          {isLive && (
            <div className="space-y-1.5">
              <label
                htmlFor="commander-directive-note"
                className="block text-[11px] font-mono font-black uppercase tracking-wider text-stone-600"
              >
                Commander Tactical Directive (PII-Sanitized)
              </label>
              <textarea
                id="commander-directive-note"
                rows={2}
                value={commanderNote}
                disabled={isBusy}
                onChange={(e) => setCommanderNote(e.target.value)}
                placeholder="Optional note (e.g. 'Avoid tunnel segment; use aerial extraction' — forwarded to RouteNavigator)"
                className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-xs font-mono text-stone-800 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 disabled:opacity-60"
              />
            </div>
          )}

          {!isLive && (
            <div className="text-sm text-stone-600 font-sans leading-relaxed">
              By authorizing, you approve the AI coordinator to override the
              initial route, seize dispatch telemetry, and deploy backup
              responders via the alternate vector.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-stone-50 px-6 py-4.5 border-t border-stone-200/80 flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={closeApprovalModal}
            className="px-4 py-2.5 rounded-xl text-stone-600 hover:text-stone-900 text-xs font-mono font-bold tracking-wider uppercase transition-colors cursor-pointer"
          >
            {isLive ? 'Inspect Map' : 'Cancel'}
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            {isLive && (
              <button
                type="button"
                data-testid="reject-replan-btn"
                disabled={isBusy}
                onClick={handleRejectReplan}
                className="px-4 py-3 bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 font-mono font-black text-xs tracking-wider uppercase flex items-center gap-2 rounded-xl transition-all cursor-pointer disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${liveSession.isReplanning ? 'animate-spin' : ''}`}
                />
                <span>[ REJECT & REPLAN ]</span>
              </button>
            )}

            <button
              type="button"
              data-testid="authorize-replan-btn"
              disabled={isBusy}
              onClick={handleAuthorize}
              className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-mono font-black text-xs sm:text-sm tracking-widest uppercase flex items-center gap-2 rounded-xl shadow-[0_4px_15px_rgba(16,185,129,0.3)] hover:-translate-y-0.5 active:translate-y-0 transition-all cursor-pointer disabled:opacity-60"
            >
              <span>[ AUTHORIZE DYNAMIC REPLAN ]</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
