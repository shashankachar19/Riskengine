import { useEffect, useRef, useState } from 'react';
import { useSimulation } from '../store/SimContext';
import { formatDurationHuman, sanitizePlainEnglishDisplayText } from '../utils/plainEnglish';
import {
  ArrowRight,
  CheckCircle2,
  Loader,
  Lock,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';

const BOILERPLATE_BADGE_KEYS = new Set([
  'hitl-409 compliant',
  'hitl 409 compliant',
  'hitl-409 approved',
  'hitl 409 approved',
  'ground unit reassigned',
  'unit reassigned',
  'resource reassigned',
  'fleet roster active',
  'fleet active',
  'active fleet roster',
  'roster active',
  'live fleet roster',
]);

const GENERIC_AVOID_TOKENS = new Set([
  'hazard',
  'blocked',
  'block',
  'danger',
  'obstruction',
  'obstacle',
  'roadblock',
]);

const ROAD_ABBREV_MAP: Record<string, string> = {
  rd: 'road',
  st: 'street',
  ave: 'avenue',
  hwy: 'highway',
  blvd: 'boulevard',
  dr: 'drive',
  ln: 'lane',
};

const NON_ROAD_AVOID_NOUNS = new Set([
  'storm',
  'storms',
  'flood',
  'floods',
  'flooding',
  'flooded',
  'rain',
  'rainfall',
  'weather',
  'wind',
  'winds',
  'fog',
  'tanker',
  'tankers',
  'debris',
  'rubble',
  'mud',
  'landslide',
  'rockslide',
  'rockfall',
  'subsidence',
  'collapse',
  'collapsed',
  'lane',
  'lanes',
  'hazard',
  'hazards',
  'obstruction',
  'obstacle',
  'accident',
  'crash',
  'collision',
  'incident',
  'spill',
  'leak',
  'surge',
  'washout',
  'roadblock',
  'traffic',
]);

const ROAD_NOUNS = new Set([
  'road',
  'rd',
  'highway',
  'hwy',
  'street',
  'st',
  'bridge',
  'ramp',
  'spiral',
  'flyover',
  'corridor',
  'exit',
  'avenue',
  'ave',
  'boulevard',
  'blvd',
  'switchback',
]);

function isNonRoadAvoidPhrase(text: string): boolean {
  const raw = text.trim();
  if (/blocked_point_[0-9._-]+/i.test(raw) || /-?\d+\.\d{3,}\s*,\s*-?\d+\.\d{3,}/.test(raw)) {
    return true;
  }
  const tokens = raw.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  if (tokens.length === 0) return true;
  const hasRoadNoun = tokens.some((t) => ROAD_NOUNS.has(t));
  if (hasRoadNoun) return false;
  return tokens.every(
    (t) =>
      NON_ROAD_AVOID_NOUNS.has(t) ||
      t === 'blocked' ||
      t === 'active' ||
      t === 'heavy' ||
      t === 'severe' ||
      t === 'the' ||
      t === 'a' ||
      t === 'an' ||
      t === 'fire'
  );
}

function isSystemGeneratedInstruction(note: string | null | undefined): boolean {
  const clean = (note ?? '').trim();
  if (!clean) return true;
  return (
    /^live hazard injected at \[/i.test(clean) ||
    /field report/i.test(clean) ||
    /^commander rejected route/i.test(clean) ||
    /^commander authorized/i.test(clean) ||
    /^commander directive logged/i.test(clean) ||
    /^commander requested alternate corridor/i.test(clean)
  );
}

const BADGE_STOP_WORDS = new Set([
  'avoid',
  'avoided',
  'avoiding',
  'blocked',
  'block',
  'corridor',
  'roadblock',
  'route',
  'sector',
]);

function normalizeRoadSignature(text: string): string[] {
  const raw = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const mapped = raw.map((t) => ROAD_ABBREV_MAP[t] ?? t);
  const filtered = mapped.filter((t) => !BADGE_STOP_WORDS.has(t));
  return Array.from(new Set(filtered)).sort();
}

function isTokenSignatureMatch(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const setB = new Set(b);
  const aInB = a.every((t) => setB.has(t));
  const setA = new Set(a);
  const bInA = b.every((t) => setA.has(t));
  return aInB || bInA;
}

function isGenericAvoidText(text: string): boolean {
  const low = text.toLowerCase().trim();
  const sig = normalizeRoadSignature(low);
  const nonGeneric = sig.filter((t) => !GENERIC_AVOID_TOKENS.has(t));
  if (nonGeneric.length > 0) return false;
  return (
    low.includes('avoid') ||
    low.includes('blocked') ||
    low.includes('hazard') ||
    (sig.length > 0 && sig.every((t) => GENERIC_AVOID_TOKENS.has(t)))
  );
}

/**
 * Filter generic boilerplate badges and deduplicate semantic corridor-avoidance pills
 * so LLM badges never repeat structured `Avoid: ...` chips or road abbreviations (`Rd` vs `Road`).
 */
export function filterAndDedupeConstraintBadges(
  llmBadges: readonly string[],
  avoidKeywords: readonly string[],
  hasExtraSpecificConstraints = false
): string[] {
  const kwSigs = avoidKeywords
    .map((kw) => normalizeRoadSignature(kw))
    .filter((sig) => sig.length > 0);
  const hasSpecificConstraint =
    hasExtraSpecificConstraints ||
    kwSigs.some((sig) => sig.some((t) => !GENERIC_AVOID_TOKENS.has(t))) ||
    llmBadges.some((raw) => {
      const b = raw.replace(/\s+/g, ' ').trim();
      const low = b.toLowerCase();
      return (
        Boolean(b) &&
        !BOILERPLATE_BADGE_KEYS.has(low) &&
        !low.startsWith('avoid:') &&
        !low.includes('aerial restricted') &&
        !low.includes('surface staging') &&
        !isGenericAvoidText(b)
      );
    });
  const seenExact = new Set<string>();
  const seenAvoidSigs: string[][] = [];
  const result: string[] = [];

  for (const raw of llmBadges) {
    const badge = raw.replace(/\s+/g, ' ').trim();
    if (!badge) continue;
    const low = badge.toLowerCase();
    if (
      BOILERPLATE_BADGE_KEYS.has(low) ||
      low.startsWith('avoid:') ||
      low.includes('aerial restricted') ||
      low.includes('surface staging')
    ) {
      continue;
    }
    if (hasSpecificConstraint && isGenericAvoidText(badge)) {
      continue;
    }

    const isAvoidPhrase = low.includes('avoid') || low.startsWith('blocked ');
    if (isAvoidPhrase) {
      const target = badge.replace(/^(?:avoid(?:ed|ing)?|blocked)\s*[:\-]?\s*/i, '').trim();
      if (isNonRoadAvoidPhrase(target)) {
        continue;
      }
      const sig = normalizeRoadSignature(badge);
      if (sig.length > 0) {
        if (kwSigs.some((kwSig) => isTokenSignatureMatch(sig, kwSig))) {
          continue;
        }
        if (seenAvoidSigs.some((prev) => isTokenSignatureMatch(sig, prev))) {
          continue;
        }
        seenAvoidSigs.push(sig);
      }
    }

    const normKey = (low.match(/[a-z0-9]+/g) ?? [])
      .map((t) => ROAD_ABBREV_MAP[t] ?? t)
      .join(' ');
    if (seenExact.has(normKey)) continue;
    seenExact.add(normKey);
    result.push(badge);
  }

  return result;
}

export function dedupeAvoidKeywords(
  avoidKeywords: readonly string[],
  hasExtraSpecificConstraints = false
): string[] {
  const hasSpecificKw =
    hasExtraSpecificConstraints ||
    avoidKeywords.some((kw) =>
      normalizeRoadSignature(kw).some((t) => !GENERIC_AVOID_TOKENS.has(t))
    );
  const seen: string[][] = [];
  const out: string[] = [];
  for (const raw of avoidKeywords) {
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (!cleaned || isNonRoadAvoidPhrase(cleaned)) continue;
    const sig = normalizeRoadSignature(cleaned);
    if (
      hasSpecificKw &&
      (sig.length === 0 || sig.every((t) => GENERIC_AVOID_TOKENS.has(t)))
    ) {
      continue;
    }
    if (sig.length > 0 && seen.some((prev) => prev.join('|') === sig.join('|'))) {
      continue;
    }
    if (sig.length > 0) seen.push(sig);
    out.push(cleaned);
  }
  return out;
}

/** Convert premature active/past dispatch phrasing into pending/proposed copy while awaiting approval. */
export function formatPreApprovalSummary(raw: string): string {
  const cleaned = raw.trim();
  return cleaned
    .replace(/^(?:Dispatched|Deployed|Scrambled|Mobilized)\s+/i, 'Proposed dispatch: ')
    .replace(/^(?:Dispatching|Deploying|Scrambling|Mobilizing)\s+/i, 'Ready to dispatch ');
}

export default function ApprovalModal() {
  const {
    state,
    activeScenario,
    closeApprovalModal,
    engineMode,
    authRole,
    liveSession,
    submitLiveHitlDecision,
    retryBackendConnection,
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
    liveProposal?.selected_unit_name ??
    liveProposal?.responder_unit_label ??
    delta?.responder_unit_label ??
    liveSession.liveResponderUnitLabel ??
    null;
  const tacticalSummary =
    liveProposal?.tactical_summary ?? liveProposal?.proposal_summary ?? null;
  const safetyRationale =
    liveProposal?.safety_rationale ?? delta?.safety_notes ?? null;
  const llmConstraintBadges =
    liveProposal?.applied_constraint_badges ??
    appliedConstraints?.applied_constraint_badges ??
    [];
  const isGuardrailRefusal =
    Boolean(
      liveProposal?.guardrail_status &&
        liveProposal.guardrail_status.toUpperCase().startsWith('GUARDRAIL_BLOCKED')
    ) ||
    llmConstraintBadges.some((b) => b.trim().toLowerCase().startsWith('guardrail:'));
  const displayedInstruction = isGuardrailRefusal
    ? liveProposal?.raw_directive_redacted || liveSession.lastDecisionNote || ''
    : liveSession.lastDecisionNote || '';
  const showInstructionLine =
    Boolean(displayedInstruction.trim()) &&
    (isGuardrailRefusal ||
      (liveSession.replanCount > 0 && !isSystemGeneratedInstruction(displayedInstruction)));
  const isBusy = liveSession.isReplanning || state.isProcessing;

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
    if (!isLive || isBusy || submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    const noteToSend =
      commanderNote.trim() || 'Commander approved the alternate rescue route.';
    try {
      await submitLiveHitlDecision('approve', noteToSend);
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-2 sm:p-3 font-sans select-none">
      <div
        className="absolute inset-0 bg-[var(--re-backdrop)] backdrop-blur-sm transition-opacity duration-200"
        onClick={closeApprovalModal}
      />

      <div
        role="dialog"
        aria-modal="true"
        data-testid="approval-modal"
        className="relative z-10 w-full max-w-xl max-h-[90vh] bg-[var(--re-surface-card)] rounded-2xl shadow-[0_24px_65px_rgba(44,26,14,0.32)] border border-[var(--re-border)] overflow-hidden flex flex-col animate-in zoom-in-95 fade-in duration-200"
      >
        {/* Sticky Compact Header */}
        <div className="shrink-0 bg-[var(--re-surface-alt)] px-4 py-2.5 border-b border-[var(--re-border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 re-pill-danger border rounded-lg shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-black tracking-tight text-[var(--re-ink)]">
                  Commander Approval Required
                </h2>
                {isLive && (
                  <span
                    data-testid="hitl-replan-count"
                    className="px-2 py-0.5 rounded bg-[var(--re-dark-bg)] text-[var(--re-dark-fg)] text-[10px] font-sans font-bold"
                  >
                    {liveSession.replanCount > 0
                      ? `Updated Plan #${liveSession.replanCount}`
                      : 'Initial Plan'}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-sans font-medium text-[var(--re-ink-muted)] block">
                Review the AI rescue plan before dispatching units
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={closeApprovalModal}
            className="text-[var(--re-ink-subtle)] hover:text-[var(--re-ink)] p-1 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 bg-[var(--re-surface-card)] space-y-2.5 custom-scrollbar">
          {!isLive && (
            <div
              data-testid="modal-backend-offline-alert"
              className="flex items-center justify-between gap-2 p-2.5 rounded-xl re-pill-danger border text-[11px] font-mono font-bold"
            >
              <span>Backend Offline — Start FastAPI on :8000</span>
              <button
                type="button"
                onClick={() => void retryBackendConnection()}
                className="px-2 py-1 rounded-lg bg-[var(--re-dark-bg)] text-[var(--re-dark-accent)] border border-[var(--re-dark-border)] text-[10px] font-black uppercase cursor-pointer shrink-0"
              >
                Retry :8000
              </button>
            </div>
          )}

          {authRole === 'OBSERVER' && (
            <div className="flex items-start gap-2 p-2.5 rounded-xl re-pill-warn border text-[11px] font-sans font-semibold">
              <Lock className="w-3.5 h-3.5 text-[var(--re-warn-text)] shrink-0 mt-0.5" />
              <span>
                Read-only Observer role active: switch to Commander in the top bar to approve or change dispatch plans.
              </span>
            </div>
          )}

          {liveSession.isReplanning && (
            <div
              data-testid="hitl-replanning-spinner"
              className="flex items-center gap-2.5 p-2.5 rounded-xl re-pill-info border text-[11px] font-sans font-bold"
            >
              <Loader className="w-3.5 h-3.5 text-[var(--re-info-text)] animate-spin shrink-0" />
              <span>
                AI Route Planner is checking available units and calculating a safe bypass...
              </span>
            </div>
          )}

          {rbacBanner && (
            <div className="p-2.5 rounded-xl re-pill-danger border text-[11px] font-mono font-bold">
              {rbacBanner}
            </div>
          )}

          <div className="border border-[var(--re-danger-border)] bg-[var(--re-danger-soft)] p-3 rounded-xl space-y-2">
            <h3
              className={`text-xs font-black uppercase tracking-wider flex items-center justify-between gap-2 ${
                isGuardrailRefusal ? 'text-[#6B2717]' : 'text-[var(--re-danger-text)]'
              }`}
            >
              <span className="flex items-center gap-1.5 truncate">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isGuardrailRefusal ? 'bg-[#6B2717]' : 'bg-[var(--re-danger)] animate-pulse'
                  }`}
                />
                {isGuardrailRefusal
                  ? 'DIRECTIVE REFUSED — ACTIVE PLAN UNCHANGED'
                  : isLive && liveSession.liveRouteMode === 'aerial'
                    ? 'Air Rescue Plan Ready'
                    : isLive && contingencyType === 'staging_extraction'
                      ? 'Ground Staging Plan Ready'
                      : activeScenario.planPanel.replanTitle}
              </span>
              {isLive && liveSession.liveRouteMode && (
                <span
                  data-testid="hitl-route-mode-badge"
                  className={`px-2 py-0.5 rounded text-[10px] font-sans font-bold border shrink-0 ${
                    liveSession.liveRouteMode === 'aerial'
                      ? 're-pill-info'
                      : contingencyType === 'staging_extraction'
                        ? 're-pill-warn'
                        : 're-pill-accent'
                  }`}
                >
                  {contingencyType === 'staging_extraction'
                    ? 'Ground Staging'
                    : liveSession.liveRouteMode === 'aerial'
                      ? 'Air Rescue'
                      : 'Ground Route'}
                </span>
              )}
            </h3>

            <p className="text-xs text-[var(--re-ink-strong)] font-sans font-semibold leading-snug">
              {liveProposal
                ? formatPreApprovalSummary(
                    sanitizePlainEnglishDisplayText(tacticalSummary || liveProposal.proposal_summary)
                  )
                : activeScenario.planPanel.replanDescription}
            </p>

            {isLive &&
              (responderUnitLabel ||
                appliedConstraints ||
                llmConstraintBadges.length > 0 ||
                liveSession.replanCount > 0) && (
                <div
                  data-testid="applied-constraints-badges"
                  className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[var(--re-danger-border)]"
                >
                  {responderUnitLabel && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--re-dark-bg)] text-[var(--re-dark-fg)] text-[10px] font-sans font-bold">
                      <CheckCircle2 className="w-3 h-3 text-[var(--re-dark-accent)]" />
                      Assigned Unit: {responderUnitLabel}
                    </span>
                  )}
                  {appliedConstraints && !appliedConstraints.allow_aerial && (
                    <span className="px-2 py-0.5 rounded re-pill-warn border text-[10px] font-sans font-bold">
                      No Helicopters
                    </span>
                  )}
                  {contingencyType === 'staging_extraction' && (
                    <span className="px-2 py-0.5 rounded re-pill-accent border text-[10px] font-sans font-bold">
                      Backup Ground Staging
                    </span>
                  )}
                  {appliedConstraints?.excluded_units?.map((unit) => (
                    <span
                      key={unit}
                      className="px-2 py-0.5 rounded bg-[var(--re-danger-soft)] text-[var(--re-danger-text)] border border-[var(--re-danger-border)] text-[10px] font-sans font-bold"
                    >
                      Unavailable: {unit}
                    </span>
                  ))}
                  {filterAndDedupeConstraintBadges(
                    llmConstraintBadges,
                    appliedConstraints?.avoid_keywords ?? [],
                    Boolean(appliedConstraints?.excluded_units?.length)
                  ).map((badge) => (
                    <span
                      key={badge}
                      className="px-2 py-0.5 rounded re-pill-accent border text-[10px] font-sans font-bold"
                    >
                      {badge}
                    </span>
                  ))}
                  {appliedConstraints?.switch_resource &&
                    (!appliedConstraints.excluded_units ||
                      appliedConstraints.excluded_units.length === 0) && (
                      <span className="px-2 py-0.5 rounded re-pill-warn border text-[10px] font-sans font-bold">
                        Unit Changed
                      </span>
                    )}
                  {dedupeAvoidKeywords(
                    appliedConstraints?.avoid_keywords ?? [],
                    Boolean(appliedConstraints?.excluded_units?.length)
                  ).map((kw) => (
                    <span
                      key={kw}
                      className="px-1.5 py-0.5 rounded bg-[var(--re-surface-card)] text-[var(--re-ink-strong)] border border-[var(--re-border-strong)] text-[10px] font-sans font-bold"
                    >
                      Avoid: {kw}
                    </span>
                  ))}
                  {showInstructionLine && (
                    <span
                      title={displayedInstruction}
                      className="text-[10.5px] font-sans text-[var(--re-ink-muted)] w-full whitespace-normal break-words line-clamp-3 leading-snug"
                    >
                      Your Instruction: &ldquo;{sanitizePlainEnglishDisplayText(displayedInstruction)}&rdquo;
                    </span>
                  )}
                </div>
              )}

            {delta && (
              <div className="grid grid-cols-4 gap-1.5 pt-1.5 border-t border-[var(--re-danger-border)] font-sans text-[11px]">
                <div className="bg-[var(--re-surface-card)] px-2 py-1.5 rounded-lg border border-[var(--re-border)]">
                  <div className="text-[9.5px] text-[var(--re-ink-subtle)] font-bold">
                    Main Road
                  </div>
                  <div className="font-black text-[var(--re-danger-text)] truncate">
                    {delta.primary_status.toUpperCase() === 'SEVERED' ||
                    delta.primary_status.toUpperCase() === 'BLOCKED'
                      ? 'Blocked'
                      : delta.primary_status}
                  </div>
                </div>
                <div className="bg-[var(--re-surface-card)] px-2 py-1.5 rounded-lg border border-[var(--re-border)]">
                  <div className="text-[9.5px] text-[var(--re-ink-subtle)] font-bold">
                    Extra Distance
                  </div>
                  <div className="font-black text-[var(--re-ink)]">
                    {delta.distance_delta_km >= 0 ? '+' : ''}
                    {delta.distance_delta_km.toFixed(2)} km
                  </div>
                </div>
                <div className="bg-[var(--re-surface-card)] px-2 py-1.5 rounded-lg border border-[var(--re-border)]">
                  <div className="text-[9.5px] text-[var(--re-ink-subtle)] font-bold">
                    Extra Time
                  </div>
                  <div className="font-black text-[var(--re-ink)]">
                    {formatDurationHuman(delta.eta_delta_seconds, { signed: true })}
                  </div>
                </div>
                <div className="bg-[var(--re-surface-card)] px-2 py-1.5 rounded-lg border border-[var(--re-border)]">
                  <div className="text-[9.5px] text-[var(--re-ink-subtle)] font-bold">
                    Road Segments Closed
                  </div>
                  <div className="font-black text-[var(--re-warn-text)]">
                    {liveSession.blockedEdgesCount}
                  </div>
                </div>
              </div>
            )}

            {safetyRationale && (
              <p className="text-[11px] font-sans text-[var(--re-ink-muted)] leading-snug">
                <strong className="text-[var(--re-ink-strong)]">Safety Check:</strong>{' '}
                {sanitizePlainEnglishDisplayText(safetyRationale)}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="commander-directive-note"
              className="block text-[11px] font-sans font-bold text-[var(--re-ink)]"
            >
              Give the AI an Instruction (Optional)
            </label>
            <textarea
              id="commander-directive-note"
              rows={2}
              value={commanderNote}
              disabled={!isLive || isBusy}
              onChange={(e) => setCommanderNote(e.target.value)}
              placeholder="e.g., 'Ambulance 1 is busy, send another unit' or 'Avoid Sheikh Zayed Road'"
              className="w-full rounded-xl border border-[var(--re-border-strong)] bg-[var(--re-surface-alt)] px-3 py-1.5 text-xs font-sans text-[var(--re-ink)] placeholder:text-[var(--re-ink-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--re-accent)]/40 focus:border-[var(--re-accent)] disabled:opacity-60 resize-none"
            />
          </div>
        </div>

        {/* Pinned Single-Row Horizontal Footer */}
        <div
          data-testid="approval-modal-footer"
          className="shrink-0 bg-[var(--re-surface-alt)] px-4 py-2.5 border-t border-[var(--re-border)] flex items-center justify-between gap-2"
        >
          <button
            type="button"
            data-testid="inspect-map-btn"
            onClick={closeApprovalModal}
            className="px-3 py-2 rounded-xl text-[var(--re-ink-muted)] hover:text-[var(--re-ink)] hover:bg-[var(--re-surface-hover)] text-xs font-sans font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            Inspect Map
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="reject-replan-btn"
              disabled={!isLive || isBusy}
              onClick={handleRejectReplan}
              className="px-3.5 py-2 re-pill-warn hover:bg-[var(--re-accent-soft-strong)] border font-sans font-bold text-xs whitespace-nowrap shrink-0 flex items-center gap-1.5 rounded-xl transition-all cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${liveSession.isReplanning ? 'animate-spin' : ''}`}
              />
              <span>Reject &amp; Replan</span>
            </button>

            <button
              type="button"
              data-testid="authorize-replan-btn"
              disabled={!isLive || isBusy}
              onClick={handleAuthorize}
              className="px-4 py-2 re-btn-accent font-sans font-black text-xs whitespace-nowrap shrink-0 flex items-center gap-1.5 rounded-xl shadow-[0_4px_12px_var(--re-accent-glow)] transition-all cursor-pointer disabled:opacity-60"
            >
              <span>Approve &amp; Dispatch</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
