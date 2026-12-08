import { useEffect, useRef } from 'react';
import { useSimulation } from '../store/SimContext';
import { Clock, ShieldCheck, Terminal, Wrench } from 'lucide-react';

function EqualizerVisualizer({ active }: { active: boolean }) {
  return (
    <div className="flex items-end gap-1 h-3.5 px-1 py-0.5">
      <span
        className={`w-1 rounded-full bg-emerald-500 ${active ? 'animate-[eq-bar-1_0.8s_ease-in-out_infinite]' : 'h-1.5'}`}
      />
      <span
        className={`w-1 rounded-full bg-emerald-600 ${active ? 'animate-[eq-bar-2_0.6s_ease-in-out_infinite]' : 'h-2.5'}`}
      />
      <span
        className={`w-1 rounded-full bg-emerald-500 ${active ? 'animate-[eq-bar-3_0.9s_ease-in-out_infinite]' : 'h-2'}`}
      />
      <span
        className={`w-1 rounded-full bg-emerald-600 ${active ? 'animate-[eq-bar-4_0.7s_ease-in-out_infinite]' : 'h-3'}`}
      />
    </div>
  );
}

export default function CommandLog() {
  const { visibleLogs, state, engineMode, liveSession } = useSimulation();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [visibleLogs, liveSession.toolCallsCount]);

  return (
    <div className="h-full flex flex-col font-mono bg-transparent text-stone-600 min-h-0">
      <div className="flex-none px-4 py-2.5 border-b border-stone-200/80 flex items-center justify-between bg-stone-50/90 z-10 gap-2">
        <h2 className="text-xs font-black tracking-widest text-stone-900 flex items-center gap-2 uppercase min-w-0">
          <Terminal className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span className="truncate">AI Engine Logs</span>
          <EqualizerVisualizer active={state.isProcessing} />
        </h2>

        <div className="flex items-center gap-1.5 shrink-0">
          {engineMode === 'live' && liveSession.piiRedactionsCount > 0 && (
            <span
              data-testid="pii-firewall-badge"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[9px] font-black tracking-wider uppercase"
            >
              <ShieldCheck className="w-2.5 h-2.5" />
              PII ({liveSession.piiRedactionsCount})
            </span>
          )}
          <span className="text-[10px] text-stone-500 font-bold tracking-wider uppercase whitespace-nowrap">
            {state.isProcessing
              ? 'PROCESSING...'
              : engineMode === 'live' && liveSession.toolCallsCount > 0
                ? `${liveSession.toolCallsCount} TOOLS · ${visibleLogs.length} EVENTS`
                : `${visibleLogs.length} EVENTS`}
          </span>
        </div>
      </div>

      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto min-h-0 relative p-2.5 custom-scrollbar bg-white"
      >
        <div className="space-y-2">
          {visibleLogs.map((log) => {
            if (log.kind === 'tool_call' && log.toolCall) {
              return (
                <div
                  key={log.id}
                  data-testid="tool-call-card"
                  className="px-2.5 py-2 rounded-xl bg-emerald-50/35 shadow-[0_2px_6px_rgba(0,0,0,0.03)] border border-emerald-200/80 flex gap-2 animate-in slide-in-from-bottom-2 fade-in duration-200"
                >
                  <span className="text-stone-400 shrink-0 mt-0.5 text-[10px] font-mono font-bold">
                    {log.timestamp}
                  </span>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-stone-900 text-emerald-400 text-[10px] font-mono font-black tracking-wider uppercase">
                          <Wrench className="w-2.5 h-2.5" />
                          {log.toolCall.toolName}
                        </span>
                        {log.agentName && (
                          <span className="px-1.5 py-0.5 rounded bg-white border border-stone-200 text-stone-700 text-[9px] font-black uppercase">
                            {log.agentName}
                          </span>
                        )}
                        {log.piiRedacted && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 text-[9px] font-black uppercase">
                            <ShieldCheck className="w-2.5 h-2.5" />
                            PII SAFE
                          </span>
                        )}
                      </div>

                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-black">
                        <Clock className="w-2.5 h-2.5" />
                        {log.toolCall.latencyMs.toFixed(1)} ms
                      </span>
                    </div>

                    <div className="text-[11px] font-mono text-stone-600 break-words bg-white px-2 py-1 rounded border border-stone-200/80 leading-snug">
                      <span className="font-black text-stone-400 mr-1">ARGS:</span>
                      <span>{log.toolCall.argsSummary}</span>
                    </div>
                    <div className="text-[11px] font-mono font-bold text-emerald-950 break-words bg-emerald-50/70 px-2 py-1 rounded border border-emerald-200/70 leading-snug">
                      <span className="font-black text-emerald-700 mr-1">
                        RESULT:
                      </span>
                      <span>{log.toolCall.resultSummary}</span>
                    </div>
                  </div>
                </div>
              );
            }

            let textColor = 'text-stone-700';
            let tagColor = 'bg-stone-100 text-stone-700 border border-stone-200';
            let cardTint = 'bg-white border-stone-200/90';

            if (log.level === 'system') {
              textColor = 'text-stone-700';
              cardTint = 'bg-white border-stone-200/90';
            } else if (log.level === 'perception') {
              textColor = 'text-cyan-950';
              tagColor = 'bg-cyan-50 text-cyan-800 border border-cyan-200';
              cardTint = 'bg-cyan-50/20 border-cyan-200/80';
            } else if (log.level === 'risk') {
              textColor = 'text-red-950';
              tagColor = 'bg-red-50 text-red-800 border border-red-200';
              cardTint = 'bg-red-50/25 border-red-200/80';
            } else if (log.level === 'routing') {
              textColor = 'text-blue-950';
              tagColor = 'bg-blue-50 text-blue-800 border border-blue-200';
              cardTint = 'bg-blue-50/20 border-blue-200/80';
            } else if (log.level === 'resource') {
              textColor = 'text-emerald-950';
              tagColor = 'bg-emerald-50 text-emerald-800 border border-emerald-200';
              cardTint = 'bg-emerald-50/20 border-emerald-200/80';
            } else if (log.level === 'command') {
              textColor = 'text-purple-950';
              tagColor = 'bg-purple-50 text-purple-800 border border-purple-200';
              cardTint = 'bg-purple-50/20 border-purple-200/80';
            }

            return (
              <div
                key={log.id}
                className={`px-2.5 py-2 rounded-xl shadow-[0_2px_6px_rgba(0,0,0,0.03)] transition-all duration-200 hover:shadow-[0_6px_14px_rgba(0,0,0,0.06)] flex gap-2 animate-in slide-in-from-bottom-2 fade-in duration-200 group cursor-default border ${cardTint}`}
              >
                <span className="text-stone-400 shrink-0 mt-0.5 text-[10px] font-mono font-bold group-hover:text-stone-700 transition-colors">
                  {log.timestamp}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono font-black tracking-wider uppercase ${tagColor}`}
                    >
                      {log.source}
                    </span>
                    {log.piiRedacted && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-black uppercase">
                        <ShieldCheck className="w-2.5 h-2.5" />
                        PII MASKED
                      </span>
                    )}
                  </div>
                  <div
                    className={`${textColor} text-[11px] sm:text-xs font-semibold leading-snug font-mono break-words`}
                  >
                    {log.message}
                  </div>
                </div>
              </div>
            );
          })}

          {state.isProcessing && (
            <div className="px-3 py-2 rounded-xl bg-emerald-50/80 border border-emerald-200/80 shadow-xs flex items-center gap-2.5 animate-in fade-in duration-200">
              <EqualizerVisualizer active={true} />
              <div className="flex-1 min-w-0">
                <div className="text-emerald-800 text-[11px] font-mono font-bold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping shrink-0" />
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
