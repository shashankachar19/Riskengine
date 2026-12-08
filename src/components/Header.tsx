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

export type ThemeMode = 'dune' | 'stone';
export const THEME_STORAGE_KEY = 'riskengine_theme';

export function readStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'dune';
  }
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return stored === 'stone' ? 'stone' : 'dune';
  } catch {
    return 'dune';
  }
}

export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }
}

interface HeaderProps {
  theme?: ThemeMode;
  onThemeChange?: (theme: ThemeMode) => void;
}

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

export default function Header({ theme: controlledTheme, onThemeChange }: HeaderProps = {}) {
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
  const [internalTheme, setInternalTheme] = useState<ThemeMode>(readStoredTheme);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const activeTheme = controlledTheme ?? internalTheme;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = activeTheme;
    }
  }, [activeTheme]);

  const handleSelectTheme = (nextTheme: ThemeMode) => {
    if (onThemeChange) {
      onThemeChange(nextTheme);
    } else {
      setInternalTheme(nextTheme);
    }
    applyThemeToDocument(nextTheme);
  };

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
            <span
              data-testid="engine-mode-pill"
              className={`text-[10px] font-mono font-black tracking-wider uppercase px-2 py-0.5 rounded-md border flex items-center gap-1 whitespace-nowrap shrink-0 ${
                engineMode === 'live' ? 're-pill-accent' : 're-pill-neutral'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  engineMode === 'live'
                    ? 'bg-[var(--re-accent)] animate-pulse'
                    : 'bg-[var(--re-cadet)]'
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
                {ALL_SCENARIOS.map((s) => (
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

      {/* Center: Agent Execution Status / System Status */}
      <div
        className={`flex items-center gap-2 px-2.5 py-1 rounded-xl font-mono tracking-wider transition-all duration-300 max-w-[200px] lg:max-w-[280px] xl:max-w-md min-w-0 shrink ${statusClass}`}
      >
        {state.isProcessing ? (
          <>
            <svg
              className="animate-spin shrink-0 h-4 w-4 text-[var(--re-accent-text)]"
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
            <span className="text-xs font-black uppercase text-[var(--re-ink)] tracking-wider truncate">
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

      {/* Right: RBAC Role Switcher + Theme Toggle + Coords + Clock + Actions */}
      <div className="flex items-center gap-1.5 xl:gap-2 text-[var(--re-ink-muted)] shrink-0">
        {engineMode === 'live' && (
          <div
            className="flex items-center bg-[var(--re-canvas)] p-0.5 rounded-xl border border-[var(--re-border)] shadow-inner"
            title="Switch active JWT authorization role"
          >
            <Shield className="w-3.5 h-3.5 text-[var(--re-ink-subtle)] ml-1.5 mr-1 shrink-0 hidden 2xl:block" />
            <button
              type="button"
              data-testid="role-toggle-commander"
              onClick={() => void switchRole('COMMANDER')}
              className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                authRole === 'COMMANDER'
                  ? 'bg-[var(--re-dark-bg)] text-[var(--re-dark-accent)] shadow-xs'
                  : 'text-[var(--re-ink-muted)] hover:text-[var(--re-ink)]'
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
                  ? 'bg-[var(--re-observer-bg)] text-[var(--re-observer-fg)] shadow-xs'
                  : 'text-[var(--re-ink-muted)] hover:text-[var(--re-ink)]'
              }`}
            >
              OBSERVER
            </button>
          </div>
        )}

        {/* Dual Theme Switcher (DUNE / STONE) */}
        <div
          role="group"
          aria-label="Theme palette"
          data-testid="theme-toggle-pill"
          className="flex items-center bg-[var(--re-canvas)] p-0.5 rounded-xl border border-[var(--re-border)] shadow-inner shrink-0"
          title="Switch UI palette between Dune and Stone"
        >
          <button
            type="button"
            data-testid="theme-toggle-dune"
            aria-pressed={activeTheme === 'dune'}
            onClick={() => handleSelectTheme('dune')}
            className={`px-1.5 xl:px-2 py-1 rounded-lg text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
              activeTheme === 'dune'
                ? 'bg-[var(--re-dark-bg)] text-[var(--re-dark-accent)] shadow-xs'
                : 'text-[var(--re-ink-muted)] hover:text-[var(--re-ink)]'
            }`}
          >
            DUNE
          </button>
          <button
            type="button"
            data-testid="theme-toggle-stone"
            aria-pressed={activeTheme === 'stone'}
            onClick={() => handleSelectTheme('stone')}
            className={`px-1.5 xl:px-2 py-1 rounded-lg text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
              activeTheme === 'stone'
                ? 'bg-[var(--re-dark-bg)] text-[var(--re-dark-accent)] shadow-xs'
                : 'text-[var(--re-ink-muted)] hover:text-[var(--re-ink)]'
            }`}
          >
            STONE
          </button>
        </div>

        <div className="hidden 2xl:flex items-center gap-1.5">
          <MapPin className="w-4 h-4 text-[var(--re-ink-subtle)]" />
          <span className="text-xs font-mono font-bold tracking-wider whitespace-nowrap">
            {activeScenario.location.lat.toFixed(2)}°N{' '}
            {activeScenario.location.lng.toFixed(2)}°E
          </span>
        </div>

        <div className="hidden lg:flex items-center gap-1.5 border-l border-[var(--re-border)] pl-2">
          <Clock className="w-3.5 h-3.5 text-[var(--re-ink-subtle)]" />
          <LiveClock />
        </div>

        <button
          type="button"
          onClick={resetSimulation}
          title="Restart Current Scenario"
          className="flex items-center gap-1 px-2 xl:px-2.5 py-1.5 rounded-xl bg-[var(--re-surface-alt)] hover:bg-[var(--re-surface-hover)] text-[var(--re-ink-strong)] text-[11px] font-mono font-black tracking-wider transition-all border border-[var(--re-border)] active:scale-95 cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[var(--re-ink-subtle)]" />
          <span>RESET</span>
        </button>

        <button
          type="button"
          onClick={returnToHome}
          title="Return to Scenario Picker"
          className="flex items-center gap-1 px-2 xl:px-2.5 py-1.5 rounded-xl re-pill-accent hover:bg-[var(--re-accent-soft-strong)] text-[11px] font-mono font-black tracking-wider transition-all border active:scale-95 cursor-pointer whitespace-nowrap"
        >
          <Home className="w-3.5 h-3.5 text-[var(--re-accent-text)]" />
          <span>HOME</span>
        </button>
      </div>
    </header>
  );
}
