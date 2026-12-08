import { useEffect, useRef, useState } from 'react';
import { useSimulation } from '../store/SimContext';
import {
  Clock,
  PanelRightClose,
  PanelRightOpen,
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
            title="Expand AI Engine Logs"
            aria-label="Expand AI Engine Logs"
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
          aria-label="Expand AI Engine Logs drawer"
          className="flex-1 w-full flex flex-col items-center justify-center gap-2 py-2 cursor-pointer group"
        >
          <Terminal className="w-3.5 h-3.5 text-[var(--re-accent-text)] group-hover:scale-110 transition-transform shrink-0" />
          <span className="[writing-mode:vertical-rl] rotate-180 text-[10px] font-mono font-black tracking-[0.28em] uppercase text-[var(--re-ink-muted)] group-hover:text-[var(--re-ink)] transition-colors select-none">
            LOGS
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col font-mono bg-transparent text-[var(--re-ink-muted)] min-h-0">
      <div className="flex-none px-3 py-2.5 border-b border-[var(--re-border)] flex items-center justify-between bg-[var(--re-surface-alt)] z-10 gap-1.5">
        <h2 className="text-xs font-black tracking-widest text-[var(--re-ink)] flex items-center gap-1.5 uppercase min-w-0">
          <Terminal className="w-3.5 h-3.5 text-[var(--re-accent-text)] shrink-0" />
          <span className="truncate">AI Engine Logs</span>
          <EqualizerVisualizer active={state.isProcessing} />
        </h2>

        <div className="flex items-center gap-1.5 shrink-0">
          {engineMode === 'live' && liveSession.piiRedactionsCount > 0 && (
            <span
              data-testid="pii-firewall-badge"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded re-pill-accent border text-[9px] font-black tracking-wider uppercase"
            >
              <ShieldCheck className="w-2.5 h-2.5" />
              PII ({liveSession.piiRedactionsCount})
            </span>
          )}
          <span className="text-[10px] text-[var(--re-ink-subtle)] font-bold tracking-wider uppercase whitespace-nowrap">
            {state.isProcessing
              ? 'PROCESSING...'
              : engineMode === 'live' && liveSession.toolCallsCount > 0
                ? `${liveSession.toolCallsCount} TOOLS · ${visibleLogs.length} EVENTS`
                : `${visibleLogs.length} EVENTS`}
          </span>
          {onToggleCollapse && (
            <button
              type="button"
              data-testid="toggle-logs-drawer-btn"
              onClick={onToggleCollapse}
              title="Collapse AI Engine Logs"
              aria-label="Collapse AI Engine Logs"
              aria-expanded={true}
              className="p-1 rounded-lg border border-[var(--re-border)] bg-[var(--re-surface-card)] hover:bg-[var(--re-surface-hover)] text-[var(--re-ink-muted)] hover:text-[var(--re-ink)] transition-colors cursor-pointer shrink-0"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto min-h-0 relative p-2.5 custom-scrollbar bg-[var(--re-surface-card)]"
      >
        <div className="space-y-2">
          {visibleLogs.map((log) => {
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
                        {log.piiRedacted && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded re-pill-accent border text-[9px] font-black uppercase">
                            <ShieldCheck className="w-2.5 h-2.5" />
                            PII SAFE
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

            return (
              <div
                key={log.id}
                className={`px-2.5 py-2 rounded-xl shadow-[0_2px_6px_rgba(44,26,14,0.04)] transition-all duration-200 hover:shadow-[0_6px_14px_rgba(44,26,14,0.08)] flex gap-2 animate-in slide-in-from-bottom-2 fade-in duration-200 group cursor-default border ${levelClass}`}
              >
                <span className="text-[var(--re-ink-subtle)] shrink-0 mt-0.5 text-[10px] font-mono font-bold group-hover:text-[var(--re-ink)] transition-colors">
                  {log.timestamp}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span className="re-log-tag inline-block px-2 py-0.5 rounded border text-[10px] font-mono font-black tracking-wider uppercase">
                      {log.source}
                    </span>
                    {log.piiRedacted && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded re-pill-accent border text-[9px] font-black uppercase">
                        <ShieldCheck className="w-2.5 h-2.5" />
                        PII MASKED
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] sm:text-xs font-semibold leading-snug font-mono break-words">
                    {log.message}
                  </div>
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
      </div>
    </div>
  );
}
