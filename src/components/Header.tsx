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
    <span className="font-mono text-sm tracking-widest text-stone-700 font-bold">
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
    llmProvider,
    authRole,
    switchRole,
  } = useSimulation();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  let statusClass =
    'text-emerald-800 bg-emerald-50 border border-emerald-200/60';
  let dotColor = 'bg-emerald-600';

  if (
    state.siteStatus === 'INCIDENT' ||
    state.siteStatus === 'SECONDARY_INCIDENT'
  ) {
    statusClass = 'text-red-800 bg-red-50 border border-red-200/60';
    dotColor = 'bg-red-600 animate-pulse';
  } else if (state.siteStatus === 'AWAITING_APPROVAL') {
    statusClass = 'text-orange-800 bg-orange-50 border border-orange-200/60';
    dotColor = 'bg-orange-600 animate-pulse';
  }

  return (
    <header className="h-16 flex items-center justify-between px-3 lg:px-5 z-40 relative bg-transparent font-sans border-none select-none gap-2 min-w-0">
      {/* Left: Logo & Scenario Switcher */}
      <div className="flex items-center gap-2.5 shrink-0 min-w-0">
        <div className="p-1.5 bg-stone-900 rounded-xl shadow-[0_4px_16px_rgba(0,0,0,0.18)] border border-stone-800 flex items-center justify-center shrink-0">
          <RiskEngineLogo size={26} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="text-base lg:text-lg font-black tracking-tight leading-none uppercase text-stone-900">
              RISK<span className="text-emerald-700">ENGINE.</span>
            </h1>
            <span
              data-testid="engine-mode-pill"
              className={`text-[10px] font-mono font-black tracking-wider uppercase px-2 py-0.5 rounded-md border flex items-center gap-1 whitespace-nowrap shrink-0 ${
                engineMode === 'live'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-stone-100 text-stone-600 border-stone-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  engineMode === 'live'
                    ? 'bg-emerald-600 animate-pulse'
                    : 'bg-stone-400'
                }`}
              />
              {engineMode === 'live'
                ? `LIVE AGENT${llmProvider ? ` // ${llmProvider.toUpperCase()}` : ''}`
                : 'OFFLINE SIM'}
            </span>
          </div>

          <div className="relative mt-0.5" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="flex items-center gap-1 text-[11px] font-mono font-bold text-stone-600 hover:text-stone-900 tracking-wider uppercase transition-colors cursor-pointer max-w-[210px] xl:max-w-[260px]"
            >
              <span className="truncate">{activeScenario.name}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-stone-400 transition-transform shrink-0 ${isDropdownOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {isDropdownOpen && (
              <div className="absolute top-full left-0 mt-2 w-80 bg-white/95 backdrop-blur-xl border border-stone-200 rounded-2xl shadow-[0_20px_40px_rgba(0,0,0,0.12)] py-2 z-50 animate-in fade-in zoom-in-95 duration-200">
                <div className="px-3.5 py-1.5 text-xs font-mono font-bold text-stone-400 tracking-wider uppercase border-b border-stone-100">
                  Switch Scenario
                </div>
                {ALL_SCENARIOS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      selectScenario(s);
                      setIsDropdownOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 flex flex-col gap-0.5 hover:bg-stone-50 transition-colors cursor-pointer ${
                      activeScenario.id === s.id
                        ? 'bg-emerald-50/60 text-emerald-950 font-bold'
                        : 'text-stone-700'
                    }`}
                  >
                    <div className="flex items-center justify-between text-sm font-bold">
                      <span>{s.name}</span>
                      {activeScenario.id === s.id && (
                        <span className="w-2 h-2 rounded-full bg-emerald-600" />
                      )}
                    </div>
                    <span className="text-xs text-stone-400 font-mono tracking-tight">
                      {s.location.district}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Center: Agent Execution Status / System Status */}
      <div
        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl font-mono tracking-wider transition-all duration-500 max-w-[240px] lg:max-w-[320px] xl:max-w-md min-w-0 shrink ${statusClass}`}
      >
        {state.isProcessing ? (
          <>
            <svg
              className="animate-spin shrink-0 h-4 w-4 text-emerald-600"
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
            <span className="text-xs font-black uppercase text-emerald-950 tracking-wider truncate">
              {state.processingMessage}
            </span>
          </>
        ) : (
          <>
            <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotColor}`} />
            <span className="text-xs sm:text-sm font-black uppercase truncate">
              {state.statusLabel}
            </span>
          </>
        )}
      </div>

      {/* Right: RBAC Role Switcher + Coords + Clock + Actions */}
      <div className="flex items-center gap-2 text-stone-600 shrink-0">
        {engineMode === 'live' && (
          <div
            className="flex items-center bg-[#F4F1EA] p-0.5 rounded-xl border border-stone-200/90 shadow-inner"
            title="Switch active JWT authorization role"
          >
            <Shield className="w-3.5 h-3.5 text-stone-500 ml-1.5 mr-1 shrink-0 hidden xl:block" />
            <button
              type="button"
              data-testid="role-toggle-commander"
              onClick={() => void switchRole('COMMANDER')}
              className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                authRole === 'COMMANDER'
                  ? 'bg-stone-900 text-emerald-400 shadow-xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              COMMANDER
            </button>
            <button
              type="button"
              data-testid="role-toggle-observer"
              onClick={() => void switchRole('OBSERVER')}
              className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                authRole === 'OBSERVER'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              OBSERVER
            </button>
          </div>
        )}

        <div className="hidden 2xl:flex items-center gap-1.5">
          <MapPin className="w-4 h-4 text-stone-400" />
          <span className="text-xs font-mono font-bold tracking-wider whitespace-nowrap">
            {activeScenario.location.lat.toFixed(2)}°N{' '}
            {activeScenario.location.lng.toFixed(2)}°E
          </span>
        </div>

        <div className="hidden lg:flex items-center gap-1.5 border-l border-stone-200 pl-2.5">
          <Clock className="w-3.5 h-3.5 text-stone-400" />
          <LiveClock />
        </div>

        <button
          type="button"
          onClick={resetSimulation}
          title="Restart Current Scenario"
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-[11px] font-mono font-black tracking-wider transition-all border border-stone-200/80 active:scale-95 cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 text-stone-500" />
          <span>RESET</span>
        </button>

        <button
          type="button"
          onClick={returnToHome}
          title="Return to Scenario Picker"
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-mono font-black tracking-wider transition-all border border-emerald-200 active:scale-95 cursor-pointer whitespace-nowrap"
        >
          <Home className="w-3.5 h-3.5 text-emerald-600" />
          <span>HOME</span>
        </button>
      </div>
    </header>
  );
}
