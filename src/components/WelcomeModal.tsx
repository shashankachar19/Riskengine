import { useState, useEffect } from 'react';
import { useSimulation } from '../store/SimContext';
import { ALL_SCENARIOS } from '../scenarios';
import { ScenarioConfig } from '../scenarios/types';
import { Play, MapPin, AlertTriangle, Users, ChevronRight, Check, Compass, Radio, Cpu, WifiOff, RefreshCw } from 'lucide-react';
import { RiskEngineLogo } from './icons/SvgIcons';
import { motion, AnimatePresence } from 'framer-motion';

// ── Animated Topographical Geological Background ──
function TopographicalBackground() {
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

        {/* Contour Height Markers */}
        <text x="180" y="270" fill="var(--re-ink-subtle)" fontSize="10" fontFamily="monospace" fontWeight="bold">ELEV +1,240M</text>
        <text x="880" y="230" fill="var(--re-ink-subtle)" fontSize="10" fontFamily="monospace" fontWeight="bold">ELEV +1,180M</text>
        <text x="620" y="480" fill="var(--re-ink-subtle)" fontSize="10" fontFamily="monospace" fontWeight="bold">CONTOUR 950M</text>
        <text x="1350" y="400" fill="var(--re-ink-subtle)" fontSize="10" fontFamily="monospace" fontWeight="bold">BENCH REF // 04</text>
      </svg>

      {/* Rotating High-Tech Geological Radar in Top-Right Corner */}
      <div className="absolute top-12 right-12 w-64 h-64 rounded-full border border-[var(--re-radar-ring)] pointer-events-none opacity-45">
        <div className="absolute inset-4 rounded-full border border-dashed border-[var(--re-radar-ring)]" />
        <div className="absolute inset-16 rounded-full border border-[var(--re-border-subtle)]" />
        <div className="absolute inset-0 w-full h-full animate-[radar-sweep_12s_linear_infinite] origin-center flex items-center justify-center">
          <div className="w-1/2 h-0.5 bg-gradient-to-r from-transparent to-[var(--re-accent)]/60 self-center origin-left translate-x-1/2" />
        </div>
      </div>

      {/* Technical Coordinate Stamps in Corners */}
      <div className="absolute top-6 left-8 font-mono text-[10px] text-[var(--re-ink-subtle)] font-bold tracking-widest uppercase flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-[var(--re-accent)] animate-pulse" />
        <span>SYSTEM // RISKENGINE CRISIS OS v2.4</span>
      </div>
      <div className="absolute bottom-6 right-8 font-mono text-[10px] text-[var(--re-ink-subtle)] font-bold tracking-widest uppercase">
        REAL-TIME TELEMETRY // SAFETY GATE HITL-409 READY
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
  const [selectedScenario, setSelectedScenario] = useState<ScenarioConfig>(activeScenario);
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

  const bootMessages = [
    'CALIBRATING GEOSPATIAL TELEMETRY...',
    'SYNCING AUTONOMOUS AGENT ORCHESTRATOR...',
    'LOADING HIGH-RESOLUTION CORRIDOR TILES...',
    'INITIALIZING DIGITAL TWIN OPERATIONS CONSOLE...',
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

  const getRiskBadgeColor = (level: string) => {
    switch (level) {
      case 'EXTREME':
        return 'bg-[var(--re-extreme-bg)] text-[var(--re-extreme-text)] border-[var(--re-extreme-border)]';
      case 'CRITICAL':
        return 're-pill-danger';
      case 'HIGH':
        return 're-pill-warn';
      default:
        return 're-pill-neutral';
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden font-sans bg-[var(--re-canvas)] text-[var(--re-ink)] select-none p-2 sm:p-4 transition-colors duration-200">
      {/* Dynamic Animated Geological Contour Background */}
      <TopographicalBackground />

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

            <h2 className="text-xl font-black tracking-widest text-[var(--re-ink)] uppercase mb-1.5">
              INITIALIZING COMMAND CENTER...
            </h2>
            <p className="text-xs font-mono font-bold text-[var(--re-accent-text)] uppercase tracking-widest mb-4 h-5">
              {bootMessages[bootStep]}
            </p>

            {/* Progress Bar */}
            <div className="w-64 h-2 bg-[var(--re-surface-alt)] rounded-full overflow-hidden border border-[var(--re-border)] shadow-inner relative">
              <div className="h-full bg-[var(--re-accent)] rounded-full animate-[progress_1.8s_ease-in-out_infinite] origin-left" />
            </div>

            <div className="mt-4 flex items-center gap-4 text-[11px] font-mono text-[var(--re-ink-subtle)] font-bold uppercase tracking-wider">
              <span className="flex items-center gap-1.5 text-[var(--re-ink-muted)]">
                <Radio className="w-3.5 h-3.5 text-[var(--re-accent-text)] animate-pulse" />
                SENSORS: ACTIVE
              </span>
              <span>•</span>
              <span className="flex items-center gap-1.5 text-[var(--re-ink-muted)]">
                <Cpu className="w-3.5 h-3.5 text-[var(--re-accent-text)] animate-pulse" />
                AGENTS: READY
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
                <span className="text-[10px] font-mono font-black tracking-widest uppercase re-pill-neutral px-2 py-0.5 rounded-lg border">
                  CRISIS COMMAND PLATFORM
                </span>
              </div>
              <p className="text-[11px] font-medium text-[var(--re-ink-muted)] max-w-2xl leading-tight">
                Autonomous 7-agent crisis orchestration. Select an operational theatre below.{' '}
                <span className="text-[var(--re-ink-subtle)] font-mono text-[10px]">
                  (Simulated Telemetry &amp; Agency Broadcasts)
                </span>
              </p>
              {!isCheckingBackend && engineMode === 'offline' && (
                <div
                  data-testid="welcome-backend-offline-banner"
                  className="mt-1.5 inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-[var(--re-dark-bg)] text-[#F6EFE2] border border-[#CC9E4C]/70 text-[10px] font-mono font-bold shadow-sm"
                >
                  <WifiOff className="w-3.5 h-3.5 text-[#CC9E4C] shrink-0" />
                  <span>Backend Offline — Start FastAPI on :8000</span>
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
              {ALL_SCENARIOS.map((scenario) => {
                const isSelected = selectedScenario.id === scenario.id;
                const isFlagship = scenario.id === 'dubai-metro-blue';

                return (
                  <motion.div
                    key={scenario.id}
                    data-testid={`scenario-card-${scenario.id}`}
                    onClick={() => setSelectedScenario(scenario)}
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
                      <div className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr] gap-2.5 items-center pr-6">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span className="text-[9px] font-mono font-black px-2 py-0.5 rounded-full uppercase bg-[var(--re-dark-bg)] text-[var(--re-dark-accent)] border border-[var(--re-dark-border)] tracking-wider">
                              UAE FLAGSHIP
                            </span>
                            <span className={`text-[9px] font-mono font-black px-2 py-0.5 rounded-full uppercase border flex items-center gap-1 ${getRiskBadgeColor(scenario.riskLevel)}`}>
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  scenario.riskLevel === 'CRITICAL'
                                    ? 'bg-[var(--re-danger)] animate-pulse'
                                    : scenario.riskLevel === 'EXTREME'
                                      ? 'bg-[var(--re-extreme-dot)] animate-pulse'
                                      : 'bg-[var(--re-warn)]'
                                }`}
                              />
                              {scenario.riskLevel} RISK
                            </span>
                            <span className="text-[9px] font-mono text-[var(--re-ink-subtle)] font-bold uppercase">
                              {scenario.location.type}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-baseline gap-2 mb-1">
                            <h3 className="text-base font-black text-[var(--re-ink)] tracking-tight leading-tight">
                              {scenario.name}
                            </h3>
                            <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--re-ink-muted)] font-medium">
                              <MapPin className="w-2.5 h-2.5 text-[var(--re-ink-subtle)]" />
                              {scenario.location.district}
                            </span>
                          </div>

                          <p className="text-[11px] text-[var(--re-ink-muted)] line-clamp-2 leading-snug font-sans">
                            {scenario.description}
                          </p>
                        </div>

                        <div className="bg-[var(--re-surface-alt)] rounded-lg border border-[var(--re-border)] p-2 space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-[var(--re-danger-text)] shrink-0" />
                            <span className="text-[11px] font-bold text-[var(--re-ink-strong)] truncate">
                              {scenario.hazardType}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-[var(--re-border-subtle)] text-[10px] font-mono font-bold text-[var(--re-ink-muted)]">
                            <div>
                              <div className="text-[8px] uppercase text-[var(--re-ink-subtle)]">Exposure</div>
                              <div className="text-[var(--re-ink)]">{scenario.impactReport.exposedWorkers}/{scenario.impactReport.totalWorkers} Crew</div>
                            </div>
                            <div>
                              <div className="text-[8px] uppercase text-[var(--re-ink-subtle)]">Depth</div>
                              <div className="text-[var(--re-ink)]">-32m Creek</div>
                            </div>
                            <div>
                              <div className="text-[8px] uppercase text-[var(--re-ink-subtle)]">Coords</div>
                              <div className="text-[var(--re-ink)]">{scenario.location.lat.toFixed(2)}°N</div>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          {/* Risk Level Badge */}
                          <div className="flex flex-wrap items-center gap-1.5 mb-1 pr-6">
                            <span className={`text-[9px] font-mono font-black px-2 py-0.5 rounded-full uppercase border flex items-center gap-1 ${getRiskBadgeColor(scenario.riskLevel)}`}>
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  scenario.riskLevel === 'CRITICAL'
                                    ? 'bg-[var(--re-danger)] animate-pulse'
                                    : scenario.riskLevel === 'EXTREME'
                                      ? 'bg-[var(--re-extreme-dot)] animate-pulse'
                                      : 'bg-[var(--re-warn)]'
                                }`}
                              />
                              {scenario.riskLevel} RISK
                            </span>
                            <span className="text-[9px] font-mono text-[var(--re-ink-subtle)] font-bold uppercase">
                              {scenario.location.type.split(' ')[0]}
                            </span>
                          </div>

                          {/* Title & Location */}
                          <div className="flex items-baseline justify-between gap-2 mb-1">
                            <h3 className="text-sm font-black text-[var(--re-ink)] tracking-tight leading-tight truncate">
                              {scenario.name}
                            </h3>
                            <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--re-ink-muted)] font-medium shrink-0">
                              <MapPin className="w-2.5 h-2.5 text-[var(--re-ink-subtle)]" />
                              {scenario.location.district.split(' ')[0]}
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
                        <div className="mt-1.5 pt-1 border-t border-[var(--re-border-subtle)] flex items-center justify-between text-[10px] font-mono font-bold text-[var(--re-ink-muted)]">
                          <span>{scenario.location.lat.toFixed(2)}°N {scenario.location.lng.toFixed(2)}°E</span>
                          <span className="flex items-center gap-1 text-[var(--re-ink-strong)]">
                            <Users className="w-3 h-3 text-[var(--re-ink-subtle)]" />
                            {scenario.impactReport.totalWorkers} Personnel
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
                Active Selection:{' '}
                <strong className="text-[var(--re-ink)] font-bold uppercase">{selectedScenario.name}</strong>{' '}
                <span className="text-[var(--re-ink-subtle)] hidden sm:inline">({selectedScenario.location.district})</span>
              </div>

              <button
                type="button"
                data-testid="launch-simulation-btn"
                onClick={handleLaunch}
                className="px-5 py-2 re-btn-accent font-mono text-xs tracking-wider font-black uppercase rounded-xl shadow-[0_8px_22px_var(--re-accent-glow)] transition-all duration-200 flex items-center justify-center gap-2 hover:-translate-y-0.5 active:translate-y-0 relative overflow-hidden group cursor-pointer shrink-0 whitespace-nowrap"
              >
                <div className="absolute inset-0 w-1/2 h-full bg-white/20 skew-x-12 -translate-x-full group-hover:animate-[shimmer-sweep_1.5s_infinite]" />

                <Play className="w-3.5 h-3.5 fill-currentColor" />
                <span>[ LAUNCH COMMAND CENTER ]</span>
                <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
              </button>
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
}
