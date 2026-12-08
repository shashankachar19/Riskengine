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
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-2 sm:p-3 font-sans select-none">
      <div
        className="absolute inset-0 bg-stone-900/45 backdrop-blur-sm transition-opacity duration-200"
        onClick={closeApprovalModal}
      />

      <div
        data-testid="approval-modal"
        className="relative z-10 w-full max-w-xl max-h-[90vh] bg-white rounded-2xl shadow-[0_24px_65px_rgba(0,0,0,0.28)] border border-stone-200 overflow-hidden flex flex-col animate-in zoom-in-95 fade-in duration-200"
      >
        {/* Sticky Compact Header */}
        <div className="shrink-0 bg-stone-50 px-4 py-2.5 border-b border-stone-200/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 bg-red-100 text-red-700 rounded-lg shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-black tracking-tight uppercase text-stone-900">
                  Human-in-the-Loop Override
                </h2>
                {isLive && (
                  <span
                    data-testid="hitl-replan-count"
                    className="px-2 py-0.5 rounded bg-stone-900 text-white text-[10px] font-mono font-black tracking-wider uppercase"
                  >
                    REPLAN CYCLE #{liveSession.replanCount}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-mono font-bold text-stone-500 uppercase tracking-wider block">
                AUTHORIZATION PROTOCOL // HITL-409
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={closeApprovalModal}
            className="text-stone-400 hover:text-stone-800 p-1 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 bg-white space-y-2.5 custom-scrollbar">
          {isObserver && (
            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-mono font-bold">
              <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
              <span>
                OBSERVER ROLE ACTIVE (READ-ONLY JWT): Authorization or
                Reject-and-Replan attempts will be denied by server RBAC (HTTP 403).
              </span>
            </div>
          )}

          {liveSession.isReplanning && (
            <div
              data-testid="hitl-replanning-spinner"
              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-[11px] font-mono font-bold"
            >
              <Loader className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
              <span>
                Re-evaluating road graph &amp; applying commander constraints...
              </span>
            </div>
          )}

          {rbacBanner && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-300 text-red-900 text-[11px] font-mono font-bold">
              {rbacBanner}
            </div>
          )}

          <div className="border border-red-200 bg-red-50/70 p-3 rounded-xl space-y-2">
            <h3 className="text-xs font-black text-red-700 uppercase tracking-wider flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 truncate">
                <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse shrink-0" />
                {isLive && liveSession.liveRouteMode === 'aerial'
                  ? 'AIR CORRIDOR FALLBACK PROPOSAL'
                  : isLive && contingencyType === 'staging_extraction'
                    ? 'NON-AERIAL STAGING EXTRACTION PLAN'
                    : activeScenario.planPanel.replanTitle}
              </span>
              {isLive && liveSession.liveRouteMode && (
                <span
                  data-testid="hitl-route-mode-badge"
                  className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border shrink-0 ${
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

            <p className="text-xs text-stone-800 font-sans font-semibold leading-snug">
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
                  className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-red-200/70"
                >
                  {responderUnitLabel && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-stone-900 text-white text-[10px] font-mono font-bold tracking-wider uppercase">
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      Responder: {responderUnitLabel}
                    </span>
                  )}
                  {appliedConstraints && !appliedConstraints.allow_aerial && (
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-950 border border-amber-300 text-[10px] font-mono font-black tracking-wider uppercase">
                      Constraint: Aerial Restricted
                    </span>
                  )}
                  {contingencyType === 'staging_extraction' && (
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-mono font-black tracking-wider uppercase">
                      Surface Staging Active
                    </span>
                  )}
                  {appliedConstraints?.avoid_keywords.map((kw) => (
                    <span
                      key={kw}
                      className="px-1.5 py-0.5 rounded bg-white text-stone-800 border border-stone-300 text-[10px] font-mono font-bold uppercase"
                    >
                      Avoid: {kw}
                    </span>
                  ))}
                  {liveSession.lastDecisionNote && liveSession.replanCount > 0 && (
                    <span className="text-[10px] font-mono text-stone-600 w-full truncate">
                      Applied Directive: &ldquo;{liveSession.lastDecisionNote}&rdquo;
                    </span>
                  )}
                </div>
              )}

            {delta && (
              <div className="grid grid-cols-4 gap-1.5 pt-1.5 border-t border-red-200/70 font-mono text-[11px]">
                <div className="bg-white/90 px-2 py-1.5 rounded-lg border border-stone-200">
                  <div className="text-[9px] text-stone-400 uppercase font-bold">
                    Primary
                  </div>
                  <div className="font-black text-red-700 truncate">
                    {delta.primary_status}
                  </div>
                </div>
                <div className="bg-white/90 px-2 py-1.5 rounded-lg border border-stone-200">
                  <div className="text-[9px] text-stone-400 uppercase font-bold">
                    Dist Delta
                  </div>
                  <div className="font-black text-stone-900">
                    {delta.distance_delta_km >= 0 ? '+' : ''}
                    {delta.distance_delta_km.toFixed(2)} km
                  </div>
                </div>
                <div className="bg-white/90 px-2 py-1.5 rounded-lg border border-stone-200">
                  <div className="text-[9px] text-stone-400 uppercase font-bold">
                    ETA Delta
                  </div>
                  <div className="font-black text-stone-900">
                    {delta.eta_delta_seconds >= 0 ? '+' : ''}
                    {delta.eta_delta_seconds.toFixed(1)}s
                  </div>
                </div>
                <div className="bg-white/90 px-2 py-1.5 rounded-lg border border-stone-200">
                  <div className="text-[9px] text-stone-400 uppercase font-bold">
                    Edges Blocked
                  </div>
                  <div className="font-black text-amber-700">
                    {liveSession.blockedEdgesCount}
                  </div>
                </div>
              </div>
            )}

            {delta?.safety_notes && (
              <p className="text-[11px] font-mono text-stone-600 leading-snug">
                Safety Note: {delta.safety_notes}
              </p>
            )}
          </div>

          {isLive && (
            <div className="space-y-1">
              <label
                htmlFor="commander-directive-note"
                className="block text-[10px] font-mono font-black uppercase tracking-wider text-stone-600"
              >
                Commander Tactical Directive (PII-Sanitized)
              </label>
              <textarea
                id="commander-directive-note"
                rows={2}
                value={commanderNote}
                disabled={isBusy}
                onChange={(e) => setCommanderNote(e.target.value)}
                placeholder="Optional constraint (e.g. 'helicopter air-1 unavailable, use surface workaround')"
                className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-mono text-stone-800 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 disabled:opacity-60 resize-none"
              />
            </div>
          )}

          {!isLive && (
            <div className="text-xs text-stone-600 font-sans leading-relaxed">
              By authorizing, you approve the AI coordinator to override the
              initial route, seize dispatch telemetry, and deploy backup
              responders via the alternate vector.
            </div>
          )}
        </div>

        {/* Pinned Single-Row Horizontal Footer */}
        <div
          data-testid="approval-modal-footer"
          className="shrink-0 bg-stone-50 px-4 py-2.5 border-t border-stone-200/80 flex items-center justify-between gap-2"
        >
          <button
            type="button"
            data-testid="inspect-map-btn"
            onClick={closeApprovalModal}
            className="px-3 py-2 rounded-xl text-stone-600 hover:text-stone-900 hover:bg-stone-200/60 text-[11px] font-mono font-bold tracking-wider uppercase whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {isLive ? 'INSPECT MAP' : 'CANCEL'}
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {isLive && (
              <button
                type="button"
                data-testid="reject-replan-btn"
                disabled={isBusy}
                onClick={handleRejectReplan}
                className="px-3 py-2 bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 font-mono font-black text-[11px] tracking-wider uppercase whitespace-nowrap shrink-0 flex items-center gap-1.5 rounded-xl transition-all cursor-pointer disabled:opacity-60"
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
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-mono font-black text-[11px] tracking-wider uppercase whitespace-nowrap shrink-0 flex items-center gap-1.5 rounded-xl shadow-[0_4px_12px_rgba(16,185,129,0.3)] transition-all cursor-pointer disabled:opacity-60"
            >
              <span>[ AUTHORIZE DYNAMIC REPLAN ]</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
