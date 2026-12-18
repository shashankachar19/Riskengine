import { useEffect, useRef, useState } from 'react';
import { useSimulation } from '../store/SimContext';
import { formatOffsetClock } from '../utils/fleetSync';
import { formatDurationHuman, humanizeActivityLog } from '../utils/plainEnglish';
import {
  Clock,
  Cpu,
  Megaphone,
  PanelRightClose,
  PanelRightOpen,
  RadioTower,
  ShieldCheck,
  Terminal,
  Wrench,
} from 'lucide-react';

interface CommandLogProps {
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

function EqualizerVisualizer({ active }: { active: boolean }) {
  return (
    <div className="flex items-end gap-1 h-3.5 px-1 py-0.5">
      <span
        className={`w-1 rounded-full bg-[var(--re-accent)] ${active ? 'animate-[eq-bar-1_0.8s_ease-in-out_infinite]' : 'h-1.5'}`}
      />
      <span
        className={`w-1 rounded-full bg-[var(--re-accent-hover)] ${active ? 'animate-[eq-bar-2_0.6s_ease-in-out_infinite]' : 'h-2.5'}`}
      />
      <span
        className={`w-1 rounded-full bg-[var(--re-accent)] ${active ? 'animate-[eq-bar-3_0.9s_ease-in-out_infinite]' : 'h-2'}`}
      />
      <span
        className={`w-1 rounded-full bg-[var(--re-accent-hover)] ${active ? 'animate-[eq-bar-4_0.7s_ease-in-out_infinite]' : 'h-3'}`}
      />
    </div>
  );
}

const LOG_LEVEL_CLASS: Record<string, string> = {
  system: 're-log-system',
  perception: 're-log-perception',
  risk: 're-log-risk',
  routing: 're-log-routing',
  resource: 're-log-resource',
  command: 're-log-command',
};

export default function CommandLog({
  isCollapsed = false,
  onToggleCollapse,
}: CommandLogProps) {
  const { visibleLogs, state, engineMode, liveSession } = useSimulation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [seenLogCount, setSeenLogCount] = useState(visibleLogs.length);
  const [activeTab, setActiveTab] = useState<'logs' | 'timeline'>('logs');
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);

  const displayedLogs = showTechnicalDetails
    ? visibleLogs
    : visibleLogs.filter((l) => l.kind !== 'tool_call');

  useEffect(() => {
    if (!isCollapsed || visibleLogs.length < seenLogCount) {
      setSeenLogCount(visibleLogs.length);
    }
  }, [isCollapsed, visibleLogs.length, seenLogCount]);

  useEffect(() => {
    if (!isCollapsed && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [isCollapsed, visibleLogs, liveSession.toolCallsCount]);

  const unreadCount = isCollapsed
    ? Math.max(0, visibleLogs.length - seenLogCount)
    : 0;

  if (isCollapsed) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-between py-2.5 px-1 font-mono bg-[var(--re-surface-alt)] text-[var(--re-ink)]">
        <div className="flex flex-col items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="toggle-logs-drawer-btn"
            onClick={onToggleCollapse}
            title="Expand AI Activity"
            aria-label="Expand AI Activity"
            aria-expanded={false}
            className="w-8 h-8 rounded-xl border border-[var(--re-border)] bg-[var(--re-surface-card)] hover:bg-[var(--re-surface-hover)] text-[var(--re-ink)] flex items-center justify-center shadow-xs transition-all active:scale-95 cursor-pointer shrink-0"
          >
            <PanelRightOpen className="w-4 h-4 text-[var(--re-accent-text)]" />
          </button>

          <div
            data-testid="logs-collapsed-count-pill"
            title={`${visibleLogs.length} events${liveSession.toolCallsCount > 0 ? ` · ${liveSession.toolCallsCount} tool calls` : ''}${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
            className={`w-8 py-1.5 px-0.5 rounded-xl border flex flex-col items-center justify-center gap-1 text-[9px] font-mono font-black leading-none shrink-0 transition-colors ${
              unreadCount > 0 || state.isProcessing
                ? 're-pill-accent'
                : 'bg-[var(--re-surface-card)] border-[var(--re-border)] text-[var(--re-ink-muted)]'
            }`}
          >
            {state.isProcessing && (
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--re-accent)] animate-ping" />
            )}
            {unreadCount > 0 ? (
              <>
                <span className="px-1 py-0.5 rounded re-btn-accent text-[8px] leading-none">
                  +{unreadCount}
                </span>
                <span className="text-[8px] opacity-80">
                  {visibleLogs.length}
                </span>
              </>
            ) : (
              <span>{visibleLogs.length}</span>
            )}
            {liveSession.toolCallsCount > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[8px] opacity-85">
                <Wrench className="w-2.5 h-2.5" />
                {liveSession.toolCallsCount}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label="Expand AI Activity drawer"
          className="flex-1 w-full flex flex-col items-center justify-center gap-2 py-2 cursor-pointer group"
        >
          <Terminal className="w-3.5 h-3.5 text-[var(--re-accent-text)] group-hover:scale-110 transition-transform shrink-0" />
          <span className="[writing-mode:vertical-rl] rotate-180 text-[10px] font-mono font-black tracking-[0.28em] uppercase text-[var(--re-ink-muted)] group-hover:text-[var(--re-ink)] transition-colors select-none">
            ACTIVITY
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col font-mono bg-transparent text-[var(--re-ink-muted)] min-h-0">
      <div className="flex-none px-3 py-2 border-b border-[var(--re-border)] flex flex-col gap-1.5 bg-[var(--re-surface-alt)] z-10">
        <div className="flex items-center justify-between gap-1.5">
          <h2 className="text-xs font-sans font-black tracking-wide text-[var(--re-ink)] flex items-center gap-1.5 uppercase min-w-0">
            <Terminal className="w-3.5 h-3.5 text-[var(--re-accent-text)] shrink-0" />
            <span className="truncate">Activity Log</span>
            <EqualizerVisualizer active={state.isProcessing} />
          </h2>

          <div className="flex items-center gap-1.5 shrink-0">
            {engineMode === 'live' && liveSession.piiRedactionsCount > 0 && (
              <span
                data-testid="pii-firewall-badge"
                title="Personal contact details automatically hidden"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded re-pill-accent border text-[9px] font-bold whitespace-nowrap"
              >
                <ShieldCheck className="w-2.5 h-2.5" />
                Privacy Safe ({liveSession.piiRedactionsCount})
              </span>
            )}
            <span className="text-[10px] font-sans text-[var(--re-ink-subtle)] font-bold whitespace-nowrap">
              {state.isProcessing
                ? 'Updating...'
                : `${displayedLogs.length} updates`}
            </span>
            {onToggleCollapse && (
              <button
                type="button"
                data-testid="toggle-logs-drawer-btn"
                onClick={onToggleCollapse}
                title="Collapse Activity Log"
                aria-label="Collapse Activity Log"
                aria-expanded={true}
                className="p-1 rounded-lg border border-[var(--re-border)] bg-[var(--re-surface-card)] hover:bg-[var(--re-surface-hover)] text-[var(--re-ink-muted)] hover:text-[var(--re-ink)] transition-colors cursor-pointer shrink-0"
              >
                <PanelRightClose className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Segmented Activity | Timeline Tab Bar + Subtle Technical Details Toggle */}
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[var(--re-surface-card)] border border-[var(--re-border)]">
          <button
            type="button"
            data-testid="tab-logs"
            onClick={() => setActiveTab('logs')}
            className={`px-2 py-1 rounded-md text-[10px] font-sans font-bold tracking-wide transition-all cursor-pointer flex items-center justify-center gap-1 ${
              activeTab === 'logs'
                ? 're-btn-accent shadow-xs'
                : 'text-[var(--re-ink-muted)] hover:text-[var(--re-ink)] hover:bg-[var(--re-surface-alt)]'
            }`}
          >
            <Terminal className="w-3 h-3" />
            <span>Activity ({displayedLogs.length})</span>
          </button>
          <button
            type="button"
            data-testid="tab-timeline"
            onClick={() => setActiveTab('timeline')}
            className={`px-2 py-1 rounded-md text-[10px] font-sans font-bold tracking-wide transition-all cursor-pointer flex items-center justify-center gap-1 ${
              activeTab === 'timeline'
                ? 're-btn-accent shadow-xs'
                : 'text-[var(--re-ink-muted)] hover:text-[var(--re-ink)] hover:bg-[var(--re-surface-alt)]'
            }`}
          >
            <Clock className="w-3 h-3" />
            <span>Timeline ({liveSession.operationalTimeline.length})</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[10px] font-sans text-[var(--re-ink-subtle)] truncate">
            {showTechnicalDetails
              ? 'Showing internal AI tools & telemetry'
              : 'Plain-English step timeline'}
          </span>
          <button
            type="button"
            data-testid="toggle-technical-details-btn"
            aria-pressed={showTechnicalDetails}
            onClick={() => setShowTechnicalDetails((prev) => !prev)}
            className={`px-2 py-0.5 rounded-md border text-[10px] font-sans font-bold transition-colors cursor-pointer shrink-0 ${
              showTechnicalDetails
                ? 'bg-[var(--re-dark-bg)] text-[var(--re-dark-accent)] border-[var(--re-dark-border)]'
                : 'bg-[var(--re-surface-card)] text-[var(--re-ink-muted)] hover:text-[var(--re-ink)] border-[var(--re-border)]'
            }`}
          >
            {showTechnicalDetails ? 'Hide technical details' : 'Show technical details'}
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto min-h-0 relative p-2.5 custom-scrollbar bg-[var(--re-surface-card)]"
      >
        {activeTab === 'timeline' ? (
          <div data-testid="dual-clock-timeline-pane" className="space-y-2">
            <div className="p-2 rounded-xl bg-[var(--re-surface-alt)] border border-[var(--re-border)] space-y-1 text-[10px] font-sans">
              <div className="font-bold text-[var(--re-ink)] uppercase tracking-wide">
                AI Speed vs. Rescue Time
              </div>
              <div className="text-[var(--re-ink-muted)] leading-snug">
                Compares measured AI response speed against real-world rescue travel estimates.
              </div>
            </div>

            {liveSession.operationalTimeline.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-[var(--re-border)] text-center text-[11px] font-sans text-[var(--re-ink-subtle)]">
                Trigger an alert to view AI timing and field rescue milestones.
              </div>
            ) : (
              liveSession.operationalTimeline.map((entry, idx) => {
                const isAiCompute = entry.source === 'AI_COMPUTE';
                return (
                  <div
                    key={`${entry.phase}-${idx}`}
                    data-testid={`timeline-row-${entry.phase}`}
                    className={`p-2.5 rounded-xl border space-y-1 ${
                      isAiCompute
                        ? 'bg-[var(--re-accent-soft)] border-[var(--re-accent-border)]'
                        : 'bg-[var(--re-surface-alt)] border-[var(--re-border)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-sans font-bold uppercase tracking-wide ${
                          isAiCompute
                            ? 'bg-[#CC9E4C] text-[#442C1B] border border-[#B88A3B]'
                            : 'bg-[#442C1B] text-[#CC9E4C] border border-[#2C1A0E]'
                        }`}
                      >
                        {isAiCompute ? (
                          <Cpu className="w-2.5 h-2.5" />
                        ) : (
                          <Clock className="w-2.5 h-2.5" />
                        )}
                        {showTechnicalDetails
                          ? isAiCompute
                            ? 'AI COMPUTE'
                            : 'FIELD OPS'
                          : isAiCompute
                            ? 'AI Speed'
                            : 'Rescue Time'}
                      </span>

                      <span
                        className={`text-[10px] font-mono font-black px-1.5 py-0.5 rounded border ${
                          isAiCompute
                            ? 're-pill-accent'
                            : 're-pill-info'
                        }`}
                      >
                        {isAiCompute
                          ? `${(entry.measured_ai_ms ?? 0).toFixed(1)} ms`
                          : formatOffsetClock(entry.offset_seconds)}
                      </span>
                    </div>

                    <div className="text-[11px] font-black text-[var(--re-ink)] font-sans leading-tight">
                      {entry.label}
                    </div>
                    <div className="text-[10.5px] text-[var(--re-ink-muted)] leading-snug font-sans">
                      {entry.detail}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
        <div className="space-y-2">
          {displayedLogs.map((log) => {
            if (log.kind === 'citizen_intel' && log.citizenReport) {
              const rep = log.citizenReport;
              const isVerified = rep.verified ?? rep.status_label !== 'UNVERIFIED_NOISE';
              const confPct = Math.round((rep.confidence_score ?? 0.85) * 100);
              const hazardLabel = (rep.hazard_type ?? 'vehicle_obstruction').replace(/_/g, ' ');
              return (
                <div
                  key={log.id}
                  data-testid="citizen-intel-log-card"
                  className={`px-2.5 py-2 rounded-xl shadow-[0_2px_6px_rgba(44,26,14,0.06)] border flex gap-2 animate-in slide-in-from-bottom-2 fade-in duration-200 ${
                    isVerified
                      ? 'bg-[var(--re-danger-soft)] border-[var(--re-danger-border)]'
                      : 'bg-[var(--re-surface-alt)] border-[#8B9EA5]/70'
                  }`}
                >
                  <span className="text-[var(--re-ink-subtle)] shrink-0 mt-0.5 text-[10px] font-mono font-bold">
                    {log.timestamp}
                  </span>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#6B2717] text-[#F6EFE2] text-[10px] font-sans font-bold">
                          <Megaphone className="w-2.5 h-2.5" />
                          Public Reports
                        </span>
                        <span
                          data-testid="citizen-confidence-pill"
                          className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-black uppercase ${
                            isVerified
                              ? 'bg-[#CC9E4C] text-[#442C1B] border-[#B88A3B]'
                              : 'bg-[#8B9EA5]/25 text-[#442C1B] border-[#8B9EA5]'
                          }`}
                        >
                          {isVerified
                            ? `Verified · ${confPct}%`
                            : `Unverified · ${confPct}%`}
                        </span>
                        {log.piiRedacted && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded re-pill-accent border text-[9px] font-bold">
                            <ShieldCheck className="w-2.5 h-2.5" />
                            Privacy Safe
                          </span>
                        )}
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                          rep.corridor_impacted ? 're-pill-danger' : 're-pill-info'
                        }`}
                      >
                        {rep.corridor_impacted ? 'Route Updated' : 'Monitoring'}
                      </span>
                    </div>
                    <div className="text-[11px] font-sans font-bold text-[var(--re-ink)] leading-snug">
                      {rep.channel_source}: {hazardLabel}
                    </div>
                    <div className="text-[11px] font-sans text-[var(--re-ink-strong)] break-words bg-[var(--re-surface-card)] px-2 py-1 rounded border border-[var(--re-border)] leading-snug">
                      {rep.sanitized_report}
                    </div>
                    {showTechnicalDetails && (
                      <>
                        <div className="text-[10px] font-mono text-[var(--re-ink-muted)] flex flex-wrap gap-2">
                          <span>Status: {rep.status_label}</span>
                          <span>Dist: {rep.distance_to_route_m.toFixed(0)}m</span>
                          <span>Edges Avoided: {rep.invalidated_edges_count}</span>
                          {rep.impacted_road_names.length > 0 && (
                            <span>Road: {rep.impacted_road_names.slice(0, 2).join(', ')}</span>
                          )}
                        </div>
                        {rep.corroborating_signals && rep.corroborating_signals.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {rep.corroborating_signals.slice(0, 3).map((sig) => (
                              <span
                                key={sig}
                                className="px-1.5 py-0.2 rounded bg-[#EFE4D0] border border-[#8B9EA5]/60 text-[9px] font-mono font-bold text-[#442C1B]"
                              >
                                {sig}
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            }

            if (log.kind === 'corridor_clearance' && log.corridorClearance) {
              const clr = log.corridorClearance;
              const sigCount = clr.signals_preempted ?? clr.signal_preemptions_count;
              const dmsCount = clr.dms_gantries_updated ?? 0;
              const timeSaved = clr.estimated_time_saved_s ?? 0;
              const escortRef = clr.escort_dispatch_ref;
              const agencies = clr.agencies_notified ?? [];
              const timeSavedStr = timeSaved > 0 ? formatDurationHuman(timeSaved) : '';
              return (
                <div
                  key={log.id}
                  data-testid="corridor-clearance-log-card"
                  className="px-2.5 py-2 rounded-xl bg-[var(--re-surface-alt)] shadow-[0_2px_6px_rgba(44,26,14,0.06)] border border-[var(--re-accent-border)] flex gap-2 animate-in slide-in-from-bottom-2 fade-in duration-200"
                >
                  <span className="text-[var(--re-ink-subtle)] shrink-0 mt-0.5 text-[10px] font-mono font-bold">
                    {log.timestamp}
                  </span>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#442C1B] text-[#CC9E4C] border border-[#CC9E4C]/50 text-[10px] font-sans font-bold">
                        <RadioTower className="w-2.5 h-2.5" />
                        Traffic &amp; Public Alerts
                      </span>
                      {timeSavedStr && (
                        <span className="px-1.5 py-0.5 rounded bg-[#CC9E4C]/25 border border-[#CC9E4C]/70 text-[#442C1B] text-[9px] font-bold">
                          ~{timeSavedStr} saved
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-sans font-bold text-[var(--re-ink)] leading-snug">
                      Rescue Corridor Cleared Ahead
                    </div>
                    <div className="text-[11px] font-sans text-[var(--re-ink-strong)] break-words bg-[var(--re-surface-card)] px-2 py-1 rounded border border-[var(--re-border)] leading-snug">
                      {clr.summary}
                    </div>
                    {showTechnicalDetails && (
                      <>
                        <div className="flex flex-wrap gap-1 text-[9px] font-mono font-bold text-[#442C1B]">
                          <span className="px-1.5 py-0.5 rounded bg-[#EFE4D0] border border-[#8B9EA5]/70">
                            Signals/Checkpoints: {sigCount}
                          </span>
                          {dmsCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-[#EFE4D0] border border-[#8B9EA5]/70">
                              Signs: {dmsCount}
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded bg-[#EFE4D0] border border-[#8B9EA5]/70">
                            {clr.lac_sectors.length} Alert Zones
                          </span>
                          {escortRef && (
                            <span className="px-1.5 py-0.5 rounded bg-[#442C1B] text-[#F6EFE2]">
                              Escort: {escortRef}
                            </span>
                          )}
                        </div>
                        {agencies.length > 0 && (
                          <div className="text-[9px] font-mono font-bold text-[var(--re-ink-muted)]">
                            Agencies Notified: {agencies.join(' · ')}
                          </div>
                        )}
                      </>
                    )}
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {clr.clearance_channels.map((ch) => (
                        <span
                          key={ch.channel_id}
                          className="px-1.5 py-0.5 rounded bg-[#CC9E4C]/25 border border-[#CC9E4C]/60 text-[#442C1B] text-[9px] font-sans font-bold"
                        >
                          {ch.agency}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );
            }

            if (log.kind === 'tool_call' && log.toolCall) {
              return (
                <div
                  key={log.id}
                  data-testid="tool-call-card"
                  className="px-2.5 py-2 rounded-xl bg-[var(--re-accent-soft)] shadow-[0_2px_6px_rgba(44,26,14,0.04)] border border-[var(--re-accent-border)] flex gap-2 animate-in slide-in-from-bottom-2 fade-in duration-200"
                >
                  <span className="text-[var(--re-ink-subtle)] shrink-0 mt-0.5 text-[10px] font-mono font-bold">
                    {log.timestamp}
                  </span>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--re-dark-bg)] text-[var(--re-dark-accent)] text-[10px] font-mono font-black tracking-wider uppercase">
                          <Wrench className="w-2.5 h-2.5" />
                          {log.toolCall.toolName}
                        </span>
                        {log.agentName && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--re-surface-card)] border border-[var(--re-border)] text-[var(--re-ink-strong)] text-[9px] font-black uppercase">
                            {log.agentName}
                          </span>
                        )}
                      </div>

                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded re-pill-info border text-[10px] font-black">
                        <Clock className="w-2.5 h-2.5" />
                        {log.toolCall.latencyMs.toFixed(1)} ms
                      </span>
                    </div>

                    <div className="text-[11px] font-mono text-[var(--re-ink-muted)] break-words bg-[var(--re-surface-card)] px-2 py-1 rounded border border-[var(--re-border)] leading-snug">
                      <span className="font-black text-[var(--re-ink-subtle)] mr-1">
                        ARGS:
                      </span>
                      <span>{log.toolCall.argsSummary}</span>
                    </div>
                    <div className="text-[11px] font-mono font-bold text-[var(--re-ink)] break-words bg-[var(--re-surface-alt)] px-2 py-1 rounded border border-[var(--re-accent-border)] leading-snug">
                      <span className="font-black text-[var(--re-accent-text)] mr-1">
                        RESULT:
                      </span>
                      <span>{log.toolCall.resultSummary}</span>
                    </div>
                  </div>
                </div>
              );
            }

            const levelClass = LOG_LEVEL_CLASS[log.level] ?? 're-log-system';
            const humanized = humanizeActivityLog(log);

            return (
              <div
                key={log.id}
                className={`px-2.5 py-2 rounded-xl shadow-[0_2px_6px_rgba(44,26,14,0.04)] transition-all duration-200 hover:shadow-[0_6px_14px_rgba(44,26,14,0.08)] flex gap-2 animate-in slide-in-from-bottom-2 fade-in duration-200 group cursor-default border ${levelClass}`}
              >
                <span className="text-[var(--re-ink-subtle)] shrink-0 mt-0.5 text-[10px] font-mono font-bold group-hover:text-[var(--re-ink)] transition-colors">
                  {log.timestamp}
                </span>
                <div className="flex-1 min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="re-log-tag inline-block px-2 py-0.5 rounded border text-[10px] font-sans font-bold tracking-wide">
                      {humanized.roleLabel}
                    </span>
                    <span className="text-[11px] font-sans font-black text-[var(--re-ink)]">
                      {humanized.headline}
                    </span>
                    {log.piiRedacted && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded re-pill-accent border text-[9px] font-bold">
                        <ShieldCheck className="w-2.5 h-2.5" />
                        Privacy Masked
                      </span>
                    )}
                  </div>
                  <div className="text-[11.5px] font-sans font-medium leading-snug break-words text-[var(--re-ink-strong)]">
                    {humanized.plainMessage}
                  </div>
                  {showTechnicalDetails && (
                    <div
                      data-testid="log-technical-meta"
                      className="text-[10px] font-mono text-[var(--re-ink-subtle)] pt-0.5 break-all"
                    >
                      {humanized.technicalDetail}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {state.isProcessing && (
            <div className="px-3 py-2 rounded-xl re-pill-accent border shadow-xs flex items-center gap-2.5 animate-in fade-in duration-200">
              <EqualizerVisualizer active={true} />
              <div className="flex-1 min-w-0">
                <div className="text-[var(--re-accent-text)] text-[11px] font-mono font-bold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--re-accent)] animate-ping shrink-0" />
                  <span className="truncate">
                    {state.processingMessage ||
                      'AI Swarm Coordinator evaluating options...'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
        )}
      </div>
    </div>
  );
}
