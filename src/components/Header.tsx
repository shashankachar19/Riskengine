import {
  ChevronDown,
  Clock,
  Home,
  MapPin,
  RotateCcw,
  Shield,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ALL_SCENARIOS } from '../scenarios';
import { useSimulation } from '../store/SimContext';
import { formatClearStatusPill } from '../utils/plainEnglish';
import { RiskEngineLogo } from './icons/SvgIcons';

function LiveClock() {
  const [time, setTime] = useState(() =>
    new Date().toLocaleTimeString('en-GB', { hour12: false })
  );
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    intervalRef.current = setInterval(() => {
      setTime(new Date().toLocaleTimeString('en-GB', { hour12: false }));
    }, 1000);
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  return (
    <span className="font-mono text-xs xl:text-sm tracking-widest text-[var(--re-ink-strong)] font-bold whitespace-nowrap">
      {time}
    </span>
  );
}

export default function Header() {
  const {
    state,
    activeScenario,
    selectScenario,
    resetSimulation,
    returnToHome,
    engineMode,
    authRole,
    liveSession,
    switchRole,
  } = useSimulation();
  return <CommandHeader {...{
    state, activeScenario, selectScenario, resetSimulation, returnToHome,
    engineMode, authRole, liveSession, switchRole,
  }} scenarios={ALL_SCENARIOS} />;
}

type MenuOption = { id: string; name: string; location: { district: string } };
type Role = 'COMMANDER' | 'OBSERVER';

export function CommandHeader<T extends MenuOption>({
  state, activeScenario, selectScenario, resetSimulation, returnToHome, scenarios,
  engineMode, authRole, liveSession, switchRole, statusLabel, accessLabel,
}: {
  state: { siteStatus: string; isProcessing: boolean; processingMessage?: string | null; step: number };
  activeScenario: T;
  scenarios: readonly T[];
  selectScenario: (scenario: T) => void;
  resetSimulation: () => void;
  returnToHome: () => void;
  engineMode: 'live' | 'offline';
  authRole: Role;
  switchRole: (role: Role) => void;
  liveSession: { tenantId: string | null };
  statusLabel?: string;
  accessLabel?: string;
}) {
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isRbacOpen, setIsRbacOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const rbacMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setIsDropdownOpen(false);
      }
      if (
        rbacMenuRef.current &&
        !rbacMenuRef.current.contains(e.target as Node)
      ) {
        setIsRbacOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  let statusClass = 're-pill-accent border';
  let dotColor = 'bg-[var(--re-accent)]';

  if (
    state.siteStatus === 'INCIDENT' ||
    state.siteStatus === 'SECONDARY_INCIDENT'
  ) {
    statusClass = 're-pill-danger border';
    dotColor = 'bg-[var(--re-danger)] animate-pulse';
  } else if (state.siteStatus === 'AWAITING_APPROVAL') {
    statusClass = 're-pill-warn border';
    dotColor = 'bg-[var(--re-warn)] animate-pulse';
  }

  return (
    <header className="h-14 flex items-center justify-between px-2.5 lg:px-3.5 z-40 relative bg-transparent font-sans border-none select-none gap-2 min-w-0">
      {/* Left: Logo & Scenario Switcher */}
      <div className="flex items-center gap-2 shrink-0 min-w-0">
        <div className="p-1.5 bg-[var(--re-dark-bg)] rounded-xl shadow-[0_3px_12px_rgba(44,26,14,0.18)] border border-[var(--re-dark-border)] flex items-center justify-center shrink-0">
          <RiskEngineLogo size={22} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="text-base font-black tracking-tight leading-none uppercase text-[var(--re-ink)]">
              RISK<span className="text-[var(--re-accent-text)]">ENGINE.</span>
            </h1>
            {engineMode === 'offline' && (
              <span
                data-testid="engine-mode-pill"
                className="text-[10px] font-mono font-black tracking-wider uppercase px-2 py-0.5 rounded-md border flex items-center gap-1 whitespace-nowrap shrink-0 re-pill-neutral"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-muted)]" />
                Backend Offline
              </span>
            )}
          </div>

          <div className="relative mt-0.5" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="flex items-center gap-1 text-[11px] font-mono font-bold text-[var(--re-ink-muted)] hover:text-[var(--re-ink)] tracking-wider uppercase transition-colors cursor-pointer max-w-[200px] xl:max-w-[250px]"
            >
              <span className="truncate">{activeScenario.name}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--re-ink-subtle)] transition-transform shrink-0 ${isDropdownOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {isDropdownOpen && (
              <div className="absolute top-full left-0 mt-2 w-80 bg-[var(--re-surface-card)]/95 backdrop-blur-xl border border-[var(--re-border)] rounded-2xl shadow-[0_20px_40px_rgba(44,26,14,0.16)] py-2 z-50 animate-in fade-in zoom-in-95 duration-200">
                <div className="px-3.5 py-1.5 text-xs font-mono font-bold text-[var(--re-ink-subtle)] tracking-wider uppercase border-b border-[var(--re-border-subtle)]">
                  Switch Scenario
                </div>
                {scenarios.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      selectScenario(s);
                      setIsDropdownOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 flex flex-col gap-0.5 hover:bg-[var(--re-surface-hover)] transition-colors cursor-pointer ${
                      activeScenario.id === s.id
                        ? 'bg-[var(--re-accent-soft)] text-[var(--re-ink)] font-bold'
                        : 'text-[var(--re-ink-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-sm font-bold">
                      <span>{s.name}</span>
                      {activeScenario.id === s.id && (
                        <span className="w-2 h-2 rounded-full bg-[var(--re-accent)]" />
                      )}
                    </div>
                    <span className="text-xs text-[var(--re-ink-subtle)] font-mono tracking-tight">
                      {s.location.district}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Center: Lightweight Scenario Status */}
      <div
        className={`flex items-center gap-2 px-3 py-1 rounded-full font-sans transition-all duration-300 max-w-[240px] lg:max-w-[320px] xl:max-w-md min-w-0 shrink ${statusClass}`}
      >
        {state.isProcessing ? (
          <>
            <svg
              className="animate-spin shrink-0 h-3.5 w-3.5 text-[var(--re-accent-text)]"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
            <span className="text-xs font-bold text-[var(--re-ink)] truncate">
              {state.processingMessage}
            </span>
          </>
        ) : (
          <>
            <div className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
            <span className="text-xs font-bold truncate">
              {statusLabel ?? formatClearStatusPill(state.step, state.siteStatus)}
            </span>
          </>
        )}
      </div>

      {/* Right: RBAC Session Menu + Coords + Clock + Actions */}
      <div className="flex items-center gap-1.5 xl:gap-2 text-[var(--re-ink-muted)] shrink-0">
        {engineMode === 'live' && (
          <div className="relative shrink-0" ref={rbacMenuRef}>
            <button
              type="button"
              data-testid="rbac-session-btn"
              aria-expanded={isRbacOpen}
              onClick={() => setIsRbacOpen((prev) => !prev)}
              title="Inspect JWT RBAC session and authorization scope"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-mono font-black uppercase tracking-wider border transition-all cursor-pointer whitespace-nowrap shadow-xs ${
                authRole === 'COMMANDER'
                  ? 'bg-[var(--re-dark-bg)] text-[var(--re-dark-accent)] border-[var(--re-dark-border)] hover:opacity-95'
                  : 'bg-[var(--re-observer-bg)] text-[var(--re-observer-fg)] border-[var(--re-warn-border)] hover:opacity-95'
              }`}
            >
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span>{authRole}</span>
              <ChevronDown
                className={`w-3 h-3 shrink-0 transition-transform ${isRbacOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {isRbacOpen && (
              <div
                data-testid="rbac-session-popover"
                className="absolute right-0 top-full mt-2 w-72 bg-[var(--re-surface-card)]/95 backdrop-blur-xl border border-[var(--re-border)] rounded-2xl shadow-[0_20px_40px_rgba(15,23,42,0.16)] p-3 z-50 animate-in fade-in zoom-in-95 duration-150 text-left"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--re-border-subtle)]">
                  <div className="flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-[var(--re-accent-text)] shrink-0" />
                    <span className="text-[10px] font-mono font-black tracking-widest uppercase text-[var(--re-ink-subtle)]">
                      JWT Session Scope
                    </span>
                  </div>
                  <span
                    className={`text-[9px] font-mono font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                      authRole === 'COMMANDER' ? 're-pill-accent' : 're-pill-warn'
                    }`}
                  >
                    {authRole}
                  </span>
                </div>

                <div className="mt-2.5 rounded-xl bg-[var(--re-surface-alt)] border border-[var(--re-border)] p-2.5 space-y-1.5 text-[11px] font-mono">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--re-ink-subtle)] uppercase">Tenant</span>
                    <span className="font-bold text-[var(--re-ink)] truncate">
                      {liveSession.tenantId}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--re-ink-subtle)] uppercase">Access</span>
                    <span className="font-bold text-[var(--re-ink-strong)] text-right">
                      {authRole === 'COMMANDER'
                        ? (accessLabel ?? 'Dispatch & HITL Override')
                        : 'Read-Only Audit'}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 pt-2 border-t border-[var(--re-border-subtle)]">
                  {authRole === 'COMMANDER' ? (
                    <button
                      type="button"
                      data-testid="role-toggle-observer"
                      onClick={() => {
                        setIsRbacOpen(false);
                        void switchRole('OBSERVER');
                      }}
                      className="w-full px-3 py-1.5 rounded-xl bg-[var(--re-warn-soft)] hover:bg-[var(--re-warn)] hover:text-[var(--re-warn-fg)] text-[var(--re-warn-text)] border border-[var(--re-warn-border)] text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer text-center"
                    >
                      Switch to Observer (Read-Only)
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="role-toggle-commander"
                      onClick={() => {
                        setIsRbacOpen(false);
                        void switchRole('COMMANDER');
                      }}
                      className="w-full px-3 py-1.5 rounded-xl re-btn-accent text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer text-center"
                    >
                      Switch to Commander
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="hidden 2xl:flex items-center gap-1.5">
          <MapPin className="w-4 h-4 text-[var(--re-ink-subtle)]" />
          <span className="text-xs font-sans font-bold tracking-tight whitespace-nowrap">
            {activeScenario.location.district}
          </span>
        </div>

        <div className="hidden lg:flex items-center gap-1.5 border-l border-[var(--re-border)] pl-2">
          <Clock className="w-3.5 h-3.5 text-[var(--re-ink-subtle)]" />
          <LiveClock />
        </div>

        <button
          type="button"
          onClick={resetSimulation}
          title="Restart this scenario from the beginning"
          className="flex items-center gap-1 px-2 xl:px-2.5 py-1.5 rounded-xl bg-[var(--re-surface-alt)] hover:bg-[var(--re-surface-hover)] text-[var(--re-ink-strong)] text-[11px] font-sans font-bold tracking-wide transition-all border border-[var(--re-border)] active:scale-95 cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[var(--re-ink-subtle)]" />
          <span>Restart</span>
        </button>

        <button
          type="button"
          onClick={returnToHome}
          title="Choose a different scenario"
          className="flex items-center gap-1 px-2 xl:px-2.5 py-1.5 rounded-xl re-pill-accent hover:bg-[var(--re-accent-soft-strong)] text-[11px] font-sans font-bold tracking-wide transition-all border active:scale-95 cursor-pointer whitespace-nowrap"
        >
          <Home className="w-3.5 h-3.5 text-[var(--re-accent-text)]" />
          <span>Scenarios</span>
        </button>
      </div>
    </header>
  );
}

/** Human-supervised V2 header. Keep V1's controls separate from the warehouse workflow. */
export function WarehouseHeader<T extends MenuOption>({scenarios,scenario,choose,status,restricted,role,switchRole,reset,busy}:{
  scenarios:readonly T[]; scenario:T; choose:(scenario:T)=>void; status:string; restricted:boolean
  role:Role|'OWNER'; switchRole:(r:Role|'OWNER')=>void; reset:()=>void; busy:boolean
}) {
  return <header className="ex-header">
    <div className="ex-brand"><span><RiskEngineLogo size={26}/></span>
      <div><b>RISK<span>ENGINE.</span></b><small>Human-supervised</small></div>
    </div>
    <label className="ex-scenario">
      <small>View</small>
      <select aria-label="View" value={scenario.id} disabled={busy}
        onChange={event=>choose(scenarios.find(s=>s.id===event.target.value)!)}>
        {scenarios.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>
    <div className={'ex-status'+(restricted?' is-locked':'')} role="status"><i/>{status}</div>
    <div className="ex-role" role="group" aria-label="Workspace role">
      {(['OWNER','COMMANDER','OBSERVER'] as const).map(r=><button key={r} disabled={busy} aria-pressed={role===r}
        data-testid={'role-toggle-'+r.toLowerCase()} onClick={()=>{if(role!==r)switchRole(r)}}>{r==='OWNER'?'Business Owner':r === 'COMMANDER' ? 'Operations Manager' : 'Viewer'}</button>)}
    </div>
    <button className="ex-reset" onClick={reset} disabled={busy||role==='OBSERVER'}><RotateCcw size={15}/> Reset</button>
  </header>
}
