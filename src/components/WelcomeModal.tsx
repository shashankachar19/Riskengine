import { useState, useEffect } from 'react';
import { useSimulation } from '../store/SimContext';
import { ALL_SCENARIOS } from '../scenarios';
import { ScenarioConfig } from '../scenarios/types';
import { Warehouse, Play, MapPin, AlertTriangle, Users, ChevronRight, Check, Compass, Radio, Cpu, WifiOff, RefreshCw } from 'lucide-react';
import { RiskEngineLogo } from './icons/SvgIcons';
import { motion, AnimatePresence } from 'framer-motion';

// ── Animated Topographical Geological Background ──
function TopographicalBackground({ logistics }: { logistics: boolean }) {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none select-none">
      {/* Warm Geological Ambient Glows */}
      <div
        className="absolute -top-32 -left-32 w-[600px] h-[600px] rounded-full blur-[140px]"
        style={{ background: 'var(--re-glow-1)' }}
      />
      <div
        className="absolute -bottom-32 -right-32 w-[600px] h-[600px] rounded-full blur-[140px]"
        style={{ background: 'var(--re-glow-2)' }}
      />
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] rounded-full blur-[160px]"
        style={{ background: 'var(--re-info-soft)' }}
      />

      {/* Geological Coordinate Dot Grid */}
      <div
        className="absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            'radial-gradient(var(--re-grid-dot) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />

      {/* Animated Topographical Elevation Isolines (SVG) */}
      <svg
        className="absolute inset-0 w-full h-full opacity-35 animate-[topo-float_12s_ease-in-out_infinite]"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 1600 900"
        fill="none"
      >
        <path
          d="M-100,200 C300,100 600,350 900,180 C1200,50 1400,280 1800,220"
          stroke="var(--re-topo-stroke-1)"
          strokeWidth="1.2"
          strokeDasharray="4 4"
        />
        <path
          d="M-100,280 C320,160 580,420 920,240 C1220,110 1450,340 1800,300"
          stroke="var(--re-topo-stroke-2)"
          strokeWidth="1.5"
        />
        <path
          d="M-100,360 C350,240 620,490 950,320 C1250,180 1480,410 1800,370"
          stroke="var(--re-topo-stroke-1)"
          strokeWidth="1"
        />
        <path
          d="M-100,450 C380,330 650,560 980,400 C1280,260 1520,480 1800,440"
          stroke="var(--re-topo-stroke-2)"
          strokeWidth="1.5"
        />
        <path
          d="M-100,550 C400,420 700,640 1020,480 C1320,340 1560,560 1800,520"
          stroke="var(--re-topo-stroke-1)"
          strokeWidth="1"
          strokeDasharray="6 3"
        />
        <path
          d="M-100,650 C420,520 740,720 1060,570 C1360,420 1600,640 1800,600"
          stroke="var(--re-topo-stroke-2)"
          strokeWidth="1.4"
        />
        <path
          d="M-100,750 C450,620 780,800 1100,660 C1400,510 1640,730 1800,690"
          stroke="var(--re-topo-stroke-1)"
          strokeWidth="1.2"
        />

        {/* Subtle Zone Tags */}
        <text x="180" y="270" fill="var(--re-ink-subtle)" fontSize="10" fontFamily="monospace" fontWeight="bold">ZONE 1</text>
        <text x="880" y="230" fill="var(--re-ink-subtle)" fontSize="10" fontFamily="monospace" fontWeight="bold">{logistics ? 'BACKUP SITE' : 'SAFE CORRIDOR'}</text>
        <text x="620" y="480" fill="var(--re-ink-subtle)" fontSize="10" fontFamily="monospace" fontWeight="bold">{logistics ? 'SUPPLY ROUTE' : 'RESCUE ROUTE'}</text>
        <text x="1350" y="400" fill="var(--re-ink-subtle)" fontSize="10" fontFamily="monospace" fontWeight="bold">SECTOR 4</text>
      </svg>

      {/* Topographical Radar in Top-Right Corner */}
      <div className="absolute top-12 right-12 w-64 h-64 rounded-full border border-[var(--re-radar-ring)] pointer-events-none opacity-45">
        <div className="absolute inset-4 rounded-full border border-dashed border-[var(--re-radar-ring)]" />
        <div className="absolute inset-16 rounded-full border border-[var(--re-border-subtle)]" />
        <div className="absolute inset-0 w-full h-full animate-[radar-sweep_12s_linear_infinite] origin-center flex items-center justify-center">
          <div className="w-1/2 h-0.5 bg-gradient-to-r from-transparent to-[var(--re-accent)]/60 self-center origin-left translate-x-1/2" />
        </div>
      </div>
    </div>
  );
}

export default function WelcomeModal() {
  const {
    startMission,
    missionStarted,
    selectScenario,
    activeScenario,
    engineMode,
    isCheckingBackend,
    retryBackendConnection,
  } = useSimulation();
  return <ScenarioLauncher scenarios={ALL_SCENARIOS} {...{
    startMission, missionStarted, selectScenario, activeScenario,
    engineMode, isCheckingBackend, retryBackendConnection,
  }} />;
}

export type ScenarioCard = Pick<ScenarioConfig, 'id' | 'name' | 'riskLevel' | 'description' | 'hazardType'> & {
  location: { district: string };
  impactReport?: { totalWorkers: number };
  summary?: string;
};

export function ScenarioLauncher<T extends ScenarioCard>({
  scenarios, activeScenario, startMission, selectScenario, missionStarted,
  engineMode, isCheckingBackend, retryBackendConnection, logistics = false,
}: {
  scenarios: readonly T[];
  activeScenario: T;
  startMission: () => void;
  selectScenario: (scenario: T) => void;
  missionStarted: boolean;
  engineMode: 'live' | 'offline';
  isCheckingBackend: boolean;
  retryBackendConnection: () => void;
  logistics?: boolean;
}) {
  const [selectedScenario, setSelectedScenario] = useState<T>(activeScenario);
  const [isBooting, setIsBooting] = useState(false);
  const [bootStep, setBootStep] = useState(0);

  useEffect(() => {
    if (!missionStarted) {
      setIsBooting(false);
      setBootStep(0);
    }
  }, [missionStarted]);

  useEffect(() => {
    setSelectedScenario(activeScenario);
  }, [activeScenario]);

  if (missionStarted) return null;

  const bootMessages = logistics ? [
    'Loading the Dubai warehouse network...',
    'Reading stock and transfer records...',
    'Checking backup capacity and permissions...',
    'Opening Command Center...',
  ] : [
    'Loading crisis map and road network...',
    'Connecting AI planning assistants...',
    'Checking safety rules and emergency vehicles...',
    'Opening Command Center...',
  ];

  const handleLaunch = () => {
    selectScenario(selectedScenario);
    setIsBooting(true);

    const stepInterval = setInterval(() => {
      setBootStep((prev) => (prev < bootMessages.length - 1 ? prev + 1 : prev));
    }, 450);

    setTimeout(() => {
      clearInterval(stepInterval);
      setIsBooting(false);
      startMission();
    }, 1900);
  };

  const getRiskLabel = (level: string) => {
    switch (level) {
      case 'EXTREME':
        return 'Extreme Risk';
      case 'CRITICAL':
        return 'Critical Risk';
      case 'HIGH':
        return 'High Risk';
      default:
        return 'Moderate Risk';
    }
  };

  const getRiskTextClass = (level: string) => {
    switch (level) {
      case 'EXTREME':
        return 'text-[#6B2717]';
      case 'CRITICAL':
        return 'text-[var(--re-danger-text)]';
      case 'HIGH':
        return 'text-[var(--re-warn-text)]';
      default:
        return 'text-[var(--re-ink-muted)]';
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden font-sans bg-[var(--re-canvas)] text-[var(--re-ink)] select-none p-2 sm:p-4 transition-colors duration-200">
      {/* Dynamic Animated Geological Contour Background */}
      <TopographicalBackground logistics={logistics} />

      {/* Main Glass Modal sized cleanly for 1280x640+ laptop viewports */}
      <motion.div
        data-testid="welcome-modal-card"
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-5xl max-h-[90vh] bg-[var(--re-surface)] backdrop-blur-2xl rounded-2xl shadow-[0_24px_75px_rgba(44,26,14,0.18)] border border-[var(--re-border)] p-3.5 sm:p-4 overflow-hidden flex flex-col"
      >
        {isBooting ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex flex-col items-center justify-center py-12 w-full text-center"
          >
            {/* Radar Spinner */}
            <div className="relative mb-6">
              <div className="w-16 h-16 rounded-full border-2 border-[var(--re-accent)]/35 flex items-center justify-center animate-[spin_4s_linear_infinite]">
                <Compass className="w-8 h-8 text-[var(--re-accent-text)]" />
              </div>
              <div className="absolute inset-0 bg-[var(--re-accent)]/20 blur-2xl rounded-full animate-ping" />
              <div className="absolute -inset-2.5 rounded-full border border-dashed border-[var(--re-accent)]/45 animate-[spin_8s_linear_infinite_reverse]" />
            </div>

            <h2 className="text-xl font-black tracking-wide text-[var(--re-ink)] uppercase mb-1.5">
              Opening Command Center...
            </h2>
            <p className="text-xs font-mono font-bold text-[var(--re-accent-text)] tracking-wide mb-4 h-5">
              {bootMessages[bootStep]}
            </p>

            {/* Progress Bar */}
            <div className="w-64 h-2 bg-[var(--re-surface-alt)] rounded-full overflow-hidden border border-[var(--re-border)] shadow-inner relative">
              <div className="h-full bg-[var(--re-accent)] rounded-full animate-[progress_1.8s_ease-in-out_infinite] origin-left" />
            </div>

            <div className="mt-4 flex items-center gap-4 text-[11px] font-mono text-[var(--re-ink-subtle)] font-bold uppercase tracking-wider">
              <span className="flex items-center gap-1.5 text-[var(--re-ink-muted)]">
                <Radio className="w-3.5 h-3.5 text-[var(--re-accent-text)] animate-pulse" />
                {logistics ? 'Ledger Ready' : 'Sensors Ready'}
              </span>
              <span>•</span>
              <span className="flex items-center gap-1.5 text-[var(--re-ink-muted)]">
                <Cpu className="w-3.5 h-3.5 text-[var(--re-accent-text)] animate-pulse" />
                {logistics ? 'Planner Ready' : 'AI Planner Ready'}
              </span>
            </div>

            <style>{`
              @keyframes progress {
                0% { transform: scaleX(0); }
                50% { transform: scaleX(0.75); }
                100% { transform: scaleX(1); }
              }
            `}</style>
          </motion.div>
        ) : (
          <>
            {/* Compact Sticky Header */}
            <div className="flex flex-col items-center text-center mb-2 shrink-0">
              <div className="flex flex-wrap items-center justify-center gap-2 mb-0.5">
                <div className="p-1.5 bg-[var(--re-dark-bg)] rounded-xl border border-[var(--re-dark-border)] shadow-sm flex items-center justify-center">
                  <RiskEngineLogo size={18} />
                </div>
                <h1 className="text-lg sm:text-xl font-black tracking-tight text-[var(--re-ink)] uppercase">
                  RISK<span className="text-[var(--re-accent-text)]">ENGINE.</span>
                </h1>
              </div>
              <p className="text-[12px] font-medium text-[var(--re-ink-muted)] max-w-4xl leading-snug">
                {logistics ? 'Warehouse continuity and recovery with human approval. Choose a scenario to test.' : 'AI emergency dispatch and live rerouting with human approval. Choose a crisis scenario to test.'}{' '}
                <span className="text-[var(--re-ink-subtle)] text-[11px] font-normal whitespace-nowrap">
                  {logistics ? '(Simulated logistics data)' : '(Simulated demo data & agency alerts)'}
                </span>
              </p>
              {!isCheckingBackend && engineMode === 'offline' && (
                <div
                  data-testid="welcome-backend-offline-banner"
                  className="mt-1.5 inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-[var(--re-dark-bg)] text-[#F6EFE2] border border-[#CC9E4C]/70 text-[10px] font-mono font-bold shadow-sm"
                >
                  <WifiOff className="w-3.5 h-3.5 text-[#CC9E4C] shrink-0" />
                  <span>{logistics ? 'Warehouse service unavailable' : 'Backend Offline — Start FastAPI on :8000'}</span>
                  <button
                    type="button"
                    onClick={() => void retryBackendConnection()}
                    className="px-2 py-0.5 rounded-lg bg-[#CC9E4C] text-[#442C1B] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                    <span>Retry</span>
                  </button>
                </div>
              )}
            </div>

            {/* Balanced 3-Scenario Layout: Flagship Top Hero + 2 Side-by-Side Theatres */}
            <div
              data-testid="welcome-scenario-grid"
              className="flex-1 min-h-0 overflow-y-auto pr-0.5 grid grid-cols-1 md:grid-cols-2 gap-2.5 mb-2.5 custom-scrollbar"
            >
              {scenarios.map((scenario, index) => {
                const isSelected = selectedScenario.id === scenario.id;
                const isFlagship = logistics ? index === 0 : scenario.id === 'dubai-metro-blue';

                return (
                  <motion.div
                    key={scenario.id}
                    data-testid={`scenario-card-${scenario.id}`}
                    onClick={() => setSelectedScenario(scenario)}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedScenario(scenario);
                      }
                    }}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.99 }}
                    transition={{ type: 'spring', stiffness: 350, damping: 24 }}
                    className={`relative rounded-xl p-2.5 cursor-pointer transition-all duration-200 border flex flex-col justify-between select-none ${
                      isFlagship ? 'md:col-span-2 bg-[var(--re-surface-card)]' : 'bg-[var(--re-surface-card)]'
                    } ${
                      isSelected
                        ? 'border-[var(--re-accent)] shadow-[0_8px_20px_var(--re-accent-glow)] ring-2 ring-[var(--re-accent)]/40'
                        : 'border-[var(--re-border)] hover:border-[var(--re-border-strong)] hover:shadow-[0_6px_16px_rgba(44,26,14,0.08)]'
                    }`}
                  >
                    <AnimatePresence>
                      {isSelected && (
                        <motion.div
                          initial={{ scale: 0, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0, opacity: 0 }}
                          transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                          className="absolute top-2.5 right-2.5 w-5 h-5 bg-[var(--re-accent)] rounded-full flex items-center justify-center text-[var(--re-accent-fg)] shadow-sm"
                        >
                          <Check className="w-3 h-3 stroke-[3]" />
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {isFlagship ? (
                      <div className="pr-6 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[10px] font-sans font-bold uppercase tracking-wider ${getRiskTextClass(scenario.riskLevel)}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                scenario.riskLevel === 'CRITICAL'
                                  ? 'bg-[var(--re-danger)] animate-pulse'
                                  : scenario.riskLevel === 'EXTREME'
                                    ? 'bg-[#6B2717] animate-pulse'
                                    : 'bg-[var(--re-warn)]'
                              }`}
                            />
                            {getRiskLabel(scenario.riskLevel)}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-[var(--re-ink-strong)]">
                            {logistics ? <Warehouse className="w-3 h-3 text-[var(--re-ink-subtle)]" /> : <Users className="w-3 h-3 text-[var(--re-ink-subtle)]" />}
                            {scenario.summary ?? `${scenario.impactReport?.totalWorkers} Crew on Site · Tunnel Depth: 32m`}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-baseline gap-2">
                          <h3 className="text-base font-black text-[var(--re-ink)] tracking-tight leading-tight">
                            {scenario.name}
                          </h3>
                          <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--re-ink-muted)] font-medium">
                            <MapPin className="w-2.5 h-2.5 text-[var(--re-ink-subtle)]" />
                            {scenario.location.district}
                          </span>
                        </div>

                        <div className="bg-[var(--re-surface-alt)] px-2.5 py-1 rounded-lg border border-[var(--re-border)] flex items-center gap-1.5">
                          <AlertTriangle className="w-3 h-3 text-[var(--re-danger-text)] shrink-0" />
                          <span className="text-[11px] font-bold text-[var(--re-ink-strong)] truncate">
                            {scenario.hazardType}
                          </span>
                        </div>

                        <p className="text-[11px] text-[var(--re-ink-muted)] line-clamp-2 leading-snug font-sans">
                          {scenario.description}
                        </p>
                      </div>
                    ) : (
                      <>
                        <div>
                          {/* Single Risk Indicator */}
                          <div className="mb-1 pr-6">
                            <span
                              className={`inline-flex items-center gap-1.5 text-[10px] font-sans font-bold uppercase tracking-wider ${getRiskTextClass(scenario.riskLevel)}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  scenario.riskLevel === 'CRITICAL'
                                    ? 'bg-[var(--re-danger)] animate-pulse'
                                    : scenario.riskLevel === 'EXTREME'
                                      ? 'bg-[#6B2717] animate-pulse'
                                      : 'bg-[var(--re-warn)]'
                                }`}
                              />
                              {getRiskLabel(scenario.riskLevel)}
                            </span>
                          </div>

                          {/* Title & Location */}
                          <div className="flex items-baseline justify-between gap-2 mb-1">
                            <h3 className="text-sm font-black text-[var(--re-ink)] tracking-tight leading-tight truncate">
                              {scenario.name}
                            </h3>
                            <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--re-ink-muted)] font-medium shrink-0">
                              <MapPin className="w-2.5 h-2.5 text-[var(--re-ink-subtle)]" />
                              {scenario.location.district}
                            </span>
                          </div>

                          {/* Hazard Box */}
                          <div className="bg-[var(--re-surface-alt)] px-2 py-1 rounded-lg border border-[var(--re-border)] mb-1 flex items-center gap-1.5">
                            <AlertTriangle className="w-3 h-3 text-[var(--re-danger-text)] shrink-0" />
                            <span className="text-[11px] font-bold text-[var(--re-ink-strong)] truncate">
                              {scenario.hazardType}
                            </span>
                          </div>

                          {/* Short Description */}
                          <p className="text-[11px] text-[var(--re-ink-muted)] line-clamp-2 leading-tight font-sans">
                            {scenario.description}
                          </p>
                        </div>

                        {/* Card Footer */}
                        <div className="mt-1.5 pt-1 border-t border-[var(--re-border-subtle)] flex items-center justify-end text-[10px] font-mono font-bold text-[var(--re-ink-muted)]">
                          <span className="flex items-center gap-1 text-[var(--re-ink-strong)]">
                            {logistics ? <Warehouse className="w-3 h-3 text-[var(--re-ink-subtle)]" /> : <Users className="w-3 h-3 text-[var(--re-ink-subtle)]" />}
                            {scenario.summary ?? (scenario.id === 'mine-crisis'
                              ? `${scenario.impactReport?.totalWorkers} Workers on Site`
                              : `${scenario.impactReport?.totalWorkers} Staff on Site`)}
                          </span>
                        </div>
                      </>
                    )}
                  </motion.div>
                );
              })}
            </div>

            {/* Pinned Single-Row Footer */}
            <div className="shrink-0 flex items-center justify-between gap-3 pt-2.5 border-t border-[var(--re-border)] bg-transparent">
              <div className="text-xs text-[var(--re-ink-muted)] font-medium truncate">
                <strong className="text-[var(--re-ink)] font-bold">
                  {logistics ? 'Human Approval Required Before Recovery' : 'Human Approval Required Before Every Dispatch'}
                </strong>
                <span className="text-[var(--re-ink-subtle)] hidden sm:inline">
                  {' '}· Selected: {selectedScenario.name}
                </span>
              </div>

              <button
                type="button"
                data-testid="launch-simulation-btn"
                onClick={handleLaunch}
                disabled={logistics && (isCheckingBackend || engineMode === 'offline')}
                className="px-5 py-2 re-btn-accent font-sans text-xs tracking-wide font-black rounded-xl shadow-[0_8px_22px_var(--re-accent-glow)] transition-all duration-200 flex items-center justify-center gap-2 hover:-translate-y-0.5 active:translate-y-0 relative overflow-hidden group cursor-pointer shrink-0 whitespace-nowrap"
              >
                <div className="absolute inset-0 w-1/2 h-full bg-white/20 skew-x-12 -translate-x-full group-hover:animate-[shimmer-sweep_1.5s_infinite]" />

                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Launch Command Center</span>
                <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
              </button>
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
}
