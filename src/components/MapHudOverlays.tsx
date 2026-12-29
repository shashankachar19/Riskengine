import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Megaphone,
  Minimize2,
  Pause,
  Play,
  Radio,
  RadioTower,
  Send,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useSimulation } from '../store/SimContext';
import type { CitizenHazardType } from '../types/protocol';
import { getDefaultChannelForSite } from '../utils/citizenFeedAdapter';
import { getLiveHudCopy } from '../utils/liveBannerCopy';
import { sanitizePlainEnglishDisplayText } from '../utils/plainEnglish';
import { getMarkerSvgHtml } from './icons/SvgIcons';

export type PlaybackSpeed = 0.5 | 1 | 2 | 4;

const PLAYBACK_SPEEDS: readonly PlaybackSpeed[] = [1, 2, 4];

/** Collapsible bottom-left telemetry sensor monitor panel synced with scenario / live telemetry. */
export function SlopeDisplacementPanel({
  defaultCompact = false,
}: {
  defaultCompact?: boolean;
}) {
  const { activeScenario, state, engineMode, liveSession } = useSimulation();
  const [isCollapsed, setIsCollapsed] = useState(defaultCompact);

  useEffect(() => {
    if (defaultCompact) {
      setIsCollapsed(true);
    }
  }, [defaultCompact]);

  const panel = activeScenario.map.sensorPanel;
  const liveTelemetry =
    engineMode === 'live' ? liveSession.liveTelemetryReading : null;

  const title = panel?.title || 'Slope Displacement';
  const compactChipTitle =
    title === 'Slope Displacement' ? 'Slope Shift' : title;
  const sensorId = sanitizePlainEnglishDisplayText(
    liveTelemetry
      ? `${liveTelemetry.sensorId} — Live`
      : panel?.sensorId || 'Pit Sensor'
  );
  const readings = panel?.readings || [
    {
      offsetMin: 6,
      value: '2 mm',
      pct: '15%',
      color: 're-gauge-nominal',
      textColor: 're-gauge-nominal-text',
    },
    {
      offsetMin: 4,
      value: '4 mm',
      pct: '30%',
      color: 're-gauge-caution',
      textColor: 're-gauge-caution-text',
    },
    {
      offsetMin: 2,
      value: '7 mm',
      pct: '55%',
      color: 're-gauge-elevated',
      textColor: 're-gauge-elevated-text',
    },
    {
      offsetMin: 0,
      value: '12 mm',
      pct: '85%',
      color: 're-gauge-critical animate-pulse',
      textColor: 're-gauge-critical-text',
    },
  ];
  const footer = liveTelemetry
    ? `${liveTelemetry.severity === 'critical' || liveTelemetry.severity === 'extreme' ? 'Critical alert' : 'Warning alert'} in ${liveTelemetry.sectorId} (${liveTelemetry.exposedWorkersCount} crew exposed)`
    : panel?.footer || 'Threshold exceeded — Evacuation triggered';
  const latestReading = liveTelemetry
    ? `${liveTelemetry.readingValue} ${liveTelemetry.unit}`
    : readings[readings.length - 1]?.value || '';

  const incidentDate = useMemo(() => {
    const perceptionLog = state.visibleLogs.find(
      (l) =>
        l.step === 1 &&
        (l.level === 'perception' ||
          l.source?.includes('SENSOR') ||
          l.source?.includes('GAUGE'))
    );
    if (perceptionLog?.timestamp) {
      const parts = perceptionLog.timestamp.split(':').map(Number);
      if (parts.length === 3 && !parts.some(Number.isNaN)) {
        const d = new Date();
        d.setHours(parts[0], parts[1], parts[2], 0);
        return d;
      }
    }
    return new Date();
  }, [state.step, state.visibleLogs]);

  const getRealisticTime = (offsetMin: number, idx: number) => {
    const staggers = [-25, -12, 4, 0];
    const jitter = staggers[idx] ?? 0;
    const d = new Date(incidentDate.getTime() - (offsetMin * 60 - jitter) * 1000);
    return d.toLocaleTimeString('en-GB', { hour12: false });
  };

  if (isCollapsed) {
    return (
      <div className="absolute bottom-[64px] left-2.5 z-[1000] pointer-events-auto select-none animate-in fade-in zoom-in-95 duration-200">
        <div
          data-testid="slope-displacement-collapsed"
          onClick={() => setIsCollapsed(false)}
          className="flex items-center gap-2 px-2.5 py-1.5 bg-[var(--re-surface)] backdrop-blur-xl rounded-xl shadow-[0_10px_24px_rgba(44,26,14,0.22)] border border-[var(--re-border)] hover:border-[var(--re-danger-border)] transition-all cursor-pointer group"
          title="Click to expand telemetry panel"
        >
          <div className="flex items-center gap-1.5">
            <Radio className="w-3 h-3 text-[var(--re-danger-text)] shrink-0" />
            <span className="text-[10px] font-sans font-bold text-[var(--re-danger-text)] whitespace-nowrap">
              {compactChipTitle} • {latestReading}
            </span>
            <span className="w-1.5 h-1.5 bg-[var(--re-danger)] rounded-full animate-pulse shrink-0" />
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsCollapsed(false);
            }}
            className="flex items-center gap-1 px-2 py-0.5 rounded re-btn-danger text-[9px] font-mono font-black tracking-wider uppercase transition-all cursor-pointer"
            title="Expand full telemetry panel"
          >
            <Maximize2 className="w-2.5 h-2.5 text-current" />
            <span>OPEN</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="slope-displacement-panel"
      className="absolute bottom-[64px] left-2.5 w-[220px] bg-[var(--re-surface)] backdrop-blur-xl rounded-xl shadow-[0_14px_32px_rgba(44,26,14,0.24)] border border-[var(--re-border)] z-[1000] pointer-events-auto animate-in slide-in-from-left-4 fade-in duration-200 overflow-hidden font-mono select-none"
    >
      <div
        onClick={() => setIsCollapsed(true)}
        className="px-2.5 py-1.5 bg-[var(--re-danger-soft)] border-b border-[var(--re-danger-border)] flex items-center justify-between gap-1.5 cursor-pointer hover:bg-[var(--re-surface-hover)] transition-colors"
        title="Click to shrink panel"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Radio className="w-3 h-3 text-[var(--re-danger-text)] shrink-0" />
          <span className="text-[9.5px] font-black tracking-tight text-[var(--re-danger-text)] uppercase truncate">
            {title}
          </span>
          <span className="w-1.5 h-1.5 bg-[var(--re-danger)] rounded-full animate-pulse shrink-0" />
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIsCollapsed(true);
          }}
          className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--re-surface-card)] hover:bg-[var(--re-surface-hover)] text-[var(--re-danger-text)] border border-[var(--re-danger-border)] text-[9px] font-mono font-black tracking-wider uppercase transition-all shrink-0 cursor-pointer"
          title="Shrink panel to view map and rerouting"
        >
          <Minimize2 className="w-2.5 h-2.5 text-current" />
          <span>HIDE</span>
        </button>
      </div>

      <div className="px-2.5 py-1.5 font-sans">
        <div className="text-[9px] font-bold text-[var(--re-ink-muted)] tracking-wide mb-1 flex items-center justify-between gap-1">
          <span className="truncate">{sensorId}</span>
          <span className="text-[9px] font-mono re-pill-accent px-1.5 py-0.2 rounded border font-bold shrink-0">
            Live
          </span>
        </div>

        <div className="space-y-1">
          {readings.map((r, i) => {
            const isFinal = i === readings.length - 1;
            const displayVal =
              isFinal && liveTelemetry
                ? `${liveTelemetry.readingValue} ${liveTelemetry.unit}`
                : r.value;
            return (
              <div key={i} className="flex items-center justify-between text-[10px] gap-1">
                <span className="font-mono font-bold text-[var(--re-ink-muted)] tracking-tight text-[9px] shrink-0">
                  {getRealisticTime(r.offsetMin ?? 0, i)}
                </span>

                <div className="flex items-center gap-1 min-w-0">
                  <div className="w-10 bg-[var(--re-surface-alt)] rounded-full h-1.5 overflow-hidden border border-[var(--re-border-subtle)] shrink-0">
                    <div
                      className={`${r.color} h-full rounded-full transition-all duration-500`}
                      style={{ width: r.pct }}
                    />
                  </div>

                  <span
                    className={`font-mono font-black ${r.textColor} w-[68px] text-right text-[10px] whitespace-nowrap shrink-0`}
                  >
                    {displayVal}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-1.5 pt-1 border-t border-[var(--re-border-subtle)] text-[9px] font-black text-[var(--re-danger-text)] uppercase tracking-wider flex items-start gap-1 leading-tight">
          <span className="w-1.5 h-1.5 bg-[var(--re-danger)] rounded-full animate-pulse shrink-0 mt-0.5" />
          <span className="line-clamp-2">{footer.toUpperCase()}</span>
        </div>
      </div>
    </div>
  );
}

export interface MapHudOverlaysProps {
  isNarrowMap: boolean;
  topLeftControls?: React.ReactNode;
  activeRoutePath: ReadonlyArray<[number, number]>;
  isCitizenPopoverOpen: boolean;
  onSetCitizenPopoverOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isPlaybackPaused: boolean;
  onTogglePlaybackPaused: () => void;
  playbackSpeed: PlaybackSpeed;
  onSetPlaybackSpeed: (speed: PlaybackSpeed) => void;
  pickPinLabel?: string;
  viewMode?: '2d' | '3d';
}

/**
 * Slim docked alert bar rendered above the map canvas inside CommandCenter so crisis
 * notifications never float over corridors, vehicles, or floating map controls.
 */
export function MapAlertStrip() {
  const { state, activeScenario, engineMode, liveSession } = useSimulation();
  const { guidedTooltip: activeGuidedTooltip } = getLiveHudCopy({
    scenario: activeScenario,
    step: state.step,
    isLive: engineMode === 'live',
    liveSession,
  });

  if (!activeGuidedTooltip || state.isProcessing) {
    return null;
  }

  return <GuidedStrip info={activeGuidedTooltip} />;
}

export function GuidedStrip({ info: activeGuidedTooltip }: {
  info: NonNullable<ReturnType<typeof getLiveHudCopy>['guidedTooltip']>;
}) {

  return (
    <div
      data-testid="guided-status-banner"
      className="flex-none w-full px-3.5 py-1.5 bg-[var(--re-map-hud-bg)] text-[var(--re-map-hud-fg)] border-b border-[var(--re-map-hud-border)] flex items-center gap-2.5 select-none z-20"
    >
      <div
        className={`flex items-center gap-1.5 text-xs font-sans font-bold shrink-0 whitespace-nowrap ${
          activeGuidedTooltip.type === 'success'
            ? 'text-[var(--re-dark-accent)]'
            : 'text-[#CC9E4C]'
        }`}
      >
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            activeGuidedTooltip.type === 'success'
              ? 'bg-[var(--re-dark-accent)]'
              : 'bg-[var(--re-danger)] animate-pulse'
          }`}
        />
        <div
          dangerouslySetInnerHTML={{
            __html: getMarkerSvgHtml(activeGuidedTooltip.iconType, '#CC9E4C', 15),
          }}
        />
        <span>{activeGuidedTooltip.title}</span>
      </div>
      <div className="h-3.5 w-px bg-[var(--re-map-hud-border)] shrink-0" />
      <div className="text-xs text-[var(--re-map-hud-fg)]/95 font-sans font-medium truncate">
        {activeGuidedTooltip.text}
      </div>
    </div>
  );
}

/** Compact collapsible Dune Map Legend card showing 4 clear visual route/hazard keys. */
export function MapLegendCard({
  isOpen,
  onToggle,
  showTrigger = true,
  logistics = false,
}: {
  isOpen: boolean;
  onToggle: () => void;
  showTrigger?: boolean;
  logistics?: boolean;
}) {
  if (!showTrigger && !isOpen) {
    return null;
  }

  return (
    <div
      data-testid="map-legend-card"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={`${
        showTrigger ? 'relative inline-block' : 'absolute top-[48px] right-2.5 z-[1000]'
      } pointer-events-auto select-none bg-[var(--re-map-hud-bg)] text-[var(--re-map-hud-fg)] backdrop-blur-md border border-[var(--re-map-hud-border)] rounded-xl shadow-lg overflow-hidden`}
    >
      {showTrigger && (
        <button
          type="button"
          data-testid="map-legend-toggle-btn"
          aria-expanded={isOpen}
          onClick={onToggle}
          className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] font-sans font-bold tracking-wide hover:bg-white/5 transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <MapIcon className="w-3 h-3 text-[#CC9E4C] shrink-0" />
            <span>Legend</span>
          </span>
          {isOpen ? (
            <ChevronUp className="w-3 h-3 text-[#E0D0B6] shrink-0" />
          ) : (
            <ChevronDown className="w-3 h-3 text-[#E0D0B6] shrink-0" />
          )}
        </button>
      )}

      {isOpen && (
        <div
          className={`px-2.5 py-2 space-y-1.5 text-[10px] font-sans font-semibold text-[#F6EFE2] w-[196px] ${
            showTrigger ? 'border-t border-[var(--re-map-hud-border)]/70' : ''
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="w-5 h-1 rounded-full bg-[#CC9E4C] shrink-0" />
            <span>{logistics ? 'Backup order allocation' : 'Active Rescue Route'}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className={logistics ? "w-5 border-t-2 border-dashed border-[#F6EFE2] shrink-0" : "w-5 border-t-2 border-dashed border-[#6B2717] shrink-0"} />
            <span>{logistics ? 'Pending plan' : 'Blocked Road or Hazard'}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-3.5 rounded-full border-2 border-[#6B2717] bg-[#6B2717]/35 shrink-0 mx-0.5" />
            <span>{logistics ? 'Restricted facility' : 'Alert / Danger Zone'}</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="w-5 flex items-center justify-center shrink-0"
              dangerouslySetInnerHTML={{
                __html: getMarkerSvgHtml(logistics ? 'truck' : 'ambulance', '#CC9E4C', 14),
              }}
            />
            <span>{logistics ? 'Backup warehouse' : 'Assigned Rescue Unit'}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Shared corner-safe HUD overlays positioned cleanly across both 2D GISMap and 3D Mine3DTwin.
 */
export default function MapHudOverlays({
  isNarrowMap,
  topLeftControls,
  activeRoutePath,
  isCitizenPopoverOpen,
  onSetCitizenPopoverOpen,
  isPlaybackPaused,
  onTogglePlaybackPaused,
  playbackSpeed,
  onSetPlaybackSpeed,
  pickPinLabel = 'Pick Pin on Map',
  viewMode = '2d',
}: MapHudOverlaysProps) {
  const {
    state,
    activeScenario,
    engineMode,
    authRole,
    missionStarted,
    liveSession,
    toggleHazardInjectMode,
    toggleCitizenPickMode,
    setPendingCitizenCoord,
    toggleAutoFeed,
    submitLiveCitizenReport,
  } = useSimulation();

  const [citizenReportText, setCitizenReportText] = useState('');
  const [citizenContactInput, setCitizenContactInput] = useState('');
  const [citizenRadiusM, setCitizenRadiusM] = useState(120);
  const [selectedChannel, setSelectedChannel] = useState<string>(() =>
    getDefaultChannelForSite(activeScenario.id)
  );
  const [hazardType, setHazardType] = useState<CitizenHazardType>('vehicle_obstruction');


  useEffect(() => {
    onSetCitizenPopoverOpen(false);
    setCitizenReportText('');
    setCitizenContactInput('');
    setSelectedChannel(getDefaultChannelForSite(activeScenario.id));
    setHazardType('vehicle_obstruction');
  }, [activeScenario.id, liveSession.incidentId, onSetCitizenPopoverOpen]);

  useEffect(() => {
    if (state.showApprovalModal || state.showImpactReport || state.step >= 4) {
      onSetCitizenPopoverOpen(false);
    }
  }, [
    state.showApprovalModal,
    state.showImpactReport,
    state.step,
    onSetCitizenPopoverOpen,
  ]);

  const isLive = engineMode === 'live';
  const defaultCitizenChannel = getDefaultChannelForSite(activeScenario.id);
  const effectiveChannel =
    activeScenario.id === 'dubai-metro-blue'
      ? selectedChannel
      : defaultCitizenChannel;
  const autoFeedAllowed =
    isLive && authRole === 'COMMANDER' && missionStarted && state.step < 4;

  const snapCitizenCoordToActiveRoute = () => {
    if (activeRoutePath.length >= 2) {
      const mid = activeRoutePath[Math.floor(activeRoutePath.length / 2)];
      setPendingCitizenCoord([mid[0], mid[1]]);
    } else {
      setPendingCitizenCoord([
        activeScenario.location.lat,
        activeScenario.location.lng,
      ]);
    }
  };

  const handleCitizenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const coord =
      liveSession.pendingCitizenCoord ??
      (activeRoutePath.length >= 2
        ? activeRoutePath[Math.floor(activeRoutePath.length / 2)]
        : ([activeScenario.location.lat, activeScenario.location.lng] as [
            number,
            number,
          ]));
    const text =
      citizenReportText.trim() ||
      `${effectiveChannel}: Heavy obstruction blocking active rescue lane.`;
    onSetCitizenPopoverOpen(false);
    await submitLiveCitizenReport({
      lat: coord[0],
      lng: coord[1],
      reportText: text,
      channelSource: effectiveChannel,
      reporterContact: citizenContactInput.trim() || undefined,
      radiusM: citizenRadiusM,
      sourceMode: 'manual',
      hazardType,
    });
    setCitizenReportText('');
    setCitizenContactInput('');
  };

  const showInjectButton = isLive && missionStarted;

  return (
    <>
      {/* Consolidated Top-Left Controls Strip: View Switcher + Compact Reports Button */}
      <div
        data-testid="map-top-left-strip"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute top-2.5 left-2.5 z-[1000] inline-flex items-center gap-1 p-0.5 rounded-xl bg-[var(--re-map-hud-bg)] backdrop-blur-md border border-[var(--re-map-hud-border)] shadow-lg pointer-events-auto select-none max-w-[calc(100%-20px)]"
      >
        {topLeftControls}

        {isLive && missionStarted && state.step < 4 && (
          <>
            {topLeftControls && (
              <div className="h-3.5 w-px bg-[var(--re-map-hud-border)] mx-0.5 shrink-0" />
            )}
            <div data-testid="citizen-intel-controls" className="inline-flex items-center">
              <button
                type="button"
                data-testid="citizen-intel-toggle-btn"
                disabled={state.isProcessing}
                onClick={() => {
                  if (liveSession.isCitizenPickMode) {
                    toggleCitizenPickMode(false);
                  }
                  onSetCitizenPopoverOpen((prev) => !prev);
                }}
                className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[10px] font-sans font-bold tracking-wide transition-all cursor-pointer disabled:opacity-60 ${
                  isCitizenPopoverOpen || liveSession.isCitizenPickMode
                    ? 're-btn-accent shadow-sm'
                    : 'text-[var(--re-map-hud-fg)]/85 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
                }`}
                title={`Submit road obstruction report via ${defaultCitizenChannel}`}
              >
                <Megaphone className="w-3 h-3 shrink-0 text-[#CC9E4C]" />
                <span>
                  {liveSession.isCitizenPickMode ? 'Pick Pin' : 'Reports'}
                </span>
                {liveSession.citizenReports.length > 0 && (
                  <span className="px-1 rounded bg-[#6B2717] text-[#F6EFE2] text-[9px] font-black shrink-0">
                    {liveSession.citizenReports.length}
                  </span>
                )}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Citizen Intel Field Report Popover (opens cleanly below top-left strip) */}
      {isLive && missionStarted && state.step < 4 && isCitizenPopoverOpen && (
        <form
          data-testid="citizen-intel-popover"
          onSubmit={handleCitizenSubmit}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute top-[50px] left-2.5 w-[336px] max-w-[calc(100%-24px)] max-h-[calc(100%-132px)] overflow-y-auto custom-scrollbar z-[1050] bg-[#F6EFE2] text-[#442C1B] border-2 border-[#6B2717] rounded-2xl shadow-[0_22px_54px_rgba(68,44,27,0.42)] p-3 font-sans space-y-2 pointer-events-auto animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#8B9EA5]/40">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="px-1.5 py-0.5 rounded bg-[#6B2717] text-[#F6EFE2] text-[9px] font-mono font-black uppercase tracking-wider shrink-0">
                {effectiveChannel}
              </span>
              <span className="text-[11px] font-black tracking-wide truncate">
                Report Road Hazard
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="auto-feed-toggle-btn"
                aria-pressed={liveSession.autoFeedEnabled && autoFeedAllowed}
                disabled={!autoFeedAllowed}
                onClick={() => toggleAutoFeed()}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-sans font-bold border transition-colors ${
                  !autoFeedAllowed
                    ? 'bg-[#EFE4D0] text-[#5C422E]/50 border-[#8B9EA5]/40 cursor-not-allowed'
                    : liveSession.autoFeedEnabled
                      ? 'bg-[#6B2717] text-[#F6EFE2] border-[#CC9E4C] cursor-pointer'
                      : 'bg-[#EFE4D0] hover:bg-[#E8D8BC] text-[#442C1B] border-[#8B9EA5]/60 cursor-pointer'
                }`}
                title={
                  autoFeedAllowed
                    ? `Toggle live ${defaultCitizenChannel} reports feed`
                    : 'Live reports feed is locked OFF under OBSERVER role or resolved sessions'
                }
              >
                <RadioTower className="w-2.5 h-2.5 shrink-0" />
                <span>
                  Live Feed {liveSession.autoFeedEnabled && autoFeedAllowed ? 'On' : 'Off'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onSetCitizenPopoverOpen(false)}
                aria-label="Close Citizen Reports popover"
                className="p-0.5 rounded-lg text-[#5C422E] hover:text-[#442C1B] hover:bg-[#EFE4D0] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <p className="text-[10.5px] font-sans text-[#5C422E] leading-snug">
            Submit a field or public report — AI verifies credibility before rerouting.
          </p>

          <div className="flex items-center gap-1.5 text-[10px] font-mono">
            <button
              type="button"
              data-testid="citizen-snap-route-btn"
              onClick={snapCitizenCoordToActiveRoute}
              className="flex-1 px-2 py-1 rounded-lg bg-[#EFE4D0] hover:bg-[#E8D8BC] border border-[#8B9EA5]/60 font-bold text-[#442C1B] flex items-center justify-center gap-1 cursor-pointer"
            >
              <Crosshair className="w-3 h-3 text-[#7A5412]" />
              <span>Pin Active Route</span>
            </button>
            <button
              type="button"
              data-testid="citizen-pick-map-btn"
              onClick={() => {
                onSetCitizenPopoverOpen(false);
                toggleCitizenPickMode(true);
              }}
              className="flex-1 px-2 py-1 rounded-lg bg-[#442C1B] hover:bg-[#2C1A0E] text-[#F6EFE2] border border-[#CC9E4C]/50 font-bold flex items-center justify-center gap-1 cursor-pointer"
            >
              <MapPin className="w-3 h-3 text-[#CC9E4C]" />
              <span>{pickPinLabel}</span>
            </button>
          </div>

          {liveSession.pendingCitizenCoord && (
            <div className="px-2 py-1 rounded-lg bg-[#EFE4D0] border border-[#CC9E4C]/70 text-[10px] font-sans font-bold text-[#442C1B] flex items-center justify-between">
              <span>Selected Road Pin</span>
              <span>Impact Radius: {citizenRadiusM}m</span>
            </div>
          )}

          <div
            className={
              activeScenario.id === 'dubai-metro-blue'
                ? 'grid grid-cols-2 gap-1.5'
                : 'flex items-center gap-1.5'
            }
          >
            {activeScenario.id === 'dubai-metro-blue' && (
              <select
                aria-label="Dubai Citizen Intake Channel"
                data-testid="citizen-channel-select"
                value={selectedChannel}
                onChange={(e) => setSelectedChannel(e.target.value)}
                className="w-full px-1.5 py-1 rounded-lg bg-[#EFE4D0] border border-[#8B9EA5]/70 text-[10px] font-mono font-bold text-[#442C1B]"
              >
                <option value="RTA MADINATI">RTA Madinati</option>
                <option value="DUBAI POLICE EYE">Dubai Police Eye</option>
              </select>
            )}
            <select
              aria-label="Reported Hazard Type"
              data-testid="citizen-hazard-type-select"
              value={hazardType}
              onChange={(e) => setHazardType(e.target.value as CitizenHazardType)}
              className="w-full px-1.5 py-1 rounded-lg bg-[#EFE4D0] border border-[#8B9EA5]/70 text-[10px] font-mono font-bold text-[#442C1B]"
            >
              <option value="vehicle_obstruction">Vehicle Obstruction</option>
              <option value="debris">Debris</option>
              <option value="flooding">Flooding</option>
              <option value="structural_crack">Structural Crack</option>
            </select>
          </div>

          <textarea
            data-testid="citizen-report-text-input"
            rows={2}
            value={citizenReportText}
            onChange={(e) => setCitizenReportText(e.target.value)}
            placeholder={`Describe road obstruction (${effectiveChannel})...`}
            className="w-full px-2.5 py-1.5 rounded-xl bg-[#EFE4D0]/65 border border-[#8B9EA5]/70 text-xs font-mono text-[#442C1B] placeholder:text-[#5C422E]/65 focus:outline-none focus:border-[#CC9E4C]"
          />

          <div className="flex items-center gap-2">
            <input
              type="text"
              data-testid="citizen-report-contact-input"
              value={citizenContactInput}
              onChange={(e) => setCitizenContactInput(e.target.value)}
              placeholder="Optional contact / EID / phone (PII scrubbed)"
              className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[#EFE4D0]/65 border border-[#8B9EA5]/70 text-[11px] font-mono text-[#442C1B] placeholder:text-[#5C422E]/65 focus:outline-none focus:border-[#CC9E4C]"
            />
            <select
              aria-label="Exclusion radius meters"
              value={citizenRadiusM}
              onChange={(e) => setCitizenRadiusM(Number(e.target.value))}
              className="px-1.5 py-1 rounded-lg bg-[#EFE4D0] border border-[#8B9EA5]/70 text-[10px] font-mono font-bold text-[#442C1B]"
            >
              <option value={80}>80m</option>
              <option value={120}>120m</option>
              <option value={250}>250m</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="inline-flex items-center gap-1 text-[9.5px] font-sans font-bold text-[#465B63]">
              <ShieldCheck className="w-3 h-3 text-[#7A5412]" />
              Personal Info Auto-Hidden
            </span>
            <button
              type="submit"
              data-testid="citizen-report-submit-btn"
              disabled={state.isProcessing}
              className="px-3 py-1.5 rounded-xl re-btn-accent text-[10px] font-mono font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
            >
              <Send className="w-3 h-3" />
              <span>Submit Report</span>
            </button>
          </div>
        </form>
      )}

      {/* Live Map Click-to-Block Hazard Injector Control (clean bottom-right corner above HoverBottomNav) */}
      {showInjectButton && (
        <div
          className="absolute bottom-[68px] right-2.5 z-[1000] flex items-center gap-2 pointer-events-auto"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            data-testid="inject-hazard-btn"
            disabled={state.isProcessing}
            onClick={(e) => {
              e.stopPropagation();
              toggleHazardInjectMode();
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-sans font-bold tracking-wide transition-all shadow-lg border cursor-pointer disabled:opacity-60 ${
              liveSession.isHazardInjectMode
                ? 're-btn-danger border-[var(--re-danger-banner-border)] ring-4 ring-[var(--re-danger-glow)] animate-pulse'
                : 'bg-[var(--re-map-hud-bg)] hover:bg-[var(--re-danger)] text-[var(--re-danger-banner-sub)] border-[var(--re-danger-border)] backdrop-blur-md'
            }`}
            title="Click button, then click any road coordinate on the map to add a blockage"
          >
            {liveSession.isHazardInjectMode ? (
              <>
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Click Map to Block</span>
              </>
            ) : (
              <>
                <Crosshair className="w-3.5 h-3.5 shrink-0" />
                <span>Block Road / Add Hazard</span>
              </>
            )}
          </button>
        </div>
      )}

      {state.step >= 1 && <SlopeDisplacementPanel defaultCompact={isNarrowMap} />}

      <MapPlayback {...{ isPlaybackPaused, onTogglePlaybackPaused, playbackSpeed, onSetPlaybackSpeed }}
        district={activeScenario.location.district} />
    </>
  );
}

export function MapPlayback({
  district, logistics = false, isPlaybackPaused, onTogglePlaybackPaused, playbackSpeed, onSetPlaybackSpeed,
}: Pick<MapHudOverlaysProps, 'isPlaybackPaused' | 'onTogglePlaybackPaused' | 'playbackSpeed' | 'onSetPlaybackSpeed'> & {
  district: string;
  logistics?: boolean;
}) {
  const [isLegendOpen, setIsLegendOpen] = useState(false);
  return (
    <>
      {/* Consolidated Top-Right Strip: Plain Location + Playback Speed + Collapsed Legend Toggle */}
      <div
        data-testid="map-top-right-strip"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute top-2.5 right-2.5 z-[1000] inline-flex items-center gap-1 p-0.5 rounded-xl bg-[var(--re-map-hud-bg)] backdrop-blur-md border border-[var(--re-map-hud-border)] shadow-lg pointer-events-auto select-none max-w-[calc(100%-20px)]"
      >
        <span
          data-testid="map-district-badge"
          className="px-2 py-1 text-[11px] font-sans font-bold tracking-wide text-[var(--re-map-hud-fg)] whitespace-nowrap truncate max-w-[140px]"
        >
          {district}
        </span>

        <div className="h-3.5 w-px bg-[var(--re-map-hud-border)] shrink-0" />

        <div
          data-testid="map-playback-controls"
          className="inline-flex items-center gap-0.5"
        >
          <button
            type="button"
            data-testid="playback-toggle-btn"
            aria-pressed={isPlaybackPaused}
            onClick={onTogglePlaybackPaused}
            title={
              isPlaybackPaused
                ? 'Resume animation playback'
                : 'Pause animation playback'
            }
            className={`px-2 py-1 rounded-lg text-[10px] font-sans font-bold transition-all cursor-pointer flex items-center gap-1 ${
              isPlaybackPaused
                ? 're-btn-danger shadow-sm'
                : 'text-[var(--re-dark-accent)] hover:bg-white/10'
            }`}
          >
            {isPlaybackPaused ? (
              <>
                <Play className="w-3 h-3 fill-current" />
                <span>Play</span>
              </>
            ) : (
              <>
                <Pause className="w-3 h-3" />
                <span>Pause</span>
              </>
            )}
          </button>

          {PLAYBACK_SPEEDS.map((speed) => (
            <button
              key={speed}
              type="button"
              data-testid={`playback-speed-${speed}x`}
              aria-pressed={playbackSpeed === speed}
              onClick={() => onSetPlaybackSpeed(speed)}
              className={`px-1.5 py-1 rounded-lg text-[10px] font-mono font-bold transition-all cursor-pointer ${
                playbackSpeed === speed
                  ? 're-btn-accent shadow-sm'
                  : 'text-[var(--re-map-hud-fg)]/80 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
              }`}
            >
              {speed}x
            </button>
          ))}
        </div>

        <div className="h-3.5 w-px bg-[var(--re-map-hud-border)] shrink-0" />

        <button
          type="button"
          data-testid="map-legend-toggle-btn"
          aria-expanded={isLegendOpen}
          onClick={() => setIsLegendOpen((prev) => !prev)}
          className={`px-2 py-1 rounded-lg text-[10px] font-sans font-bold transition-all cursor-pointer flex items-center gap-1 ${
            isLegendOpen
              ? 're-btn-accent shadow-sm'
              : 'text-[var(--re-map-hud-fg)]/85 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
          }`}
        >
          <MapIcon className="w-3 h-3 shrink-0" />
          <span>Legend</span>
        </button>
      </div>

      {/* Expandable Legend Dropdown (collapsed by default) */}
      <MapLegendCard
        isOpen={isLegendOpen}
        onToggle={() => setIsLegendOpen((prev) => !prev)}
        showTrigger={false}
        logistics={logistics}
      />
    </>
  );
}
