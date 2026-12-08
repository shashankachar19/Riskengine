import { useEffect, useMemo, useRef, useState } from 'react';
import { useSimulation } from '../store/SimContext';
import { getMarkerSvgHtml } from './icons/SvgIcons';
import { closestPointIndexOnPolyline, polylineMidpoint } from '../utils/geo';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Crosshair,
  Layers,
  Minimize2,
  Maximize2,
  Radio,
  XCircle,
} from 'lucide-react';

function SlopeDisplacementPanel({ defaultCompact = false }: { defaultCompact?: boolean }) {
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
  const sensorId = liveTelemetry
    ? `${liveTelemetry.sensorId} — LIVE FEED`
    : panel?.sensorId || 'GEO-SENSOR 402 — LIVE FEED';
  const readings = panel?.readings || [
    {
      offsetMin: 6,
      value: '2 mm',
      pct: '15%',
      color: 'bg-emerald-500',
      textColor: 'text-emerald-600',
    },
    {
      offsetMin: 4,
      value: '4 mm',
      pct: '30%',
      color: 'bg-amber-500',
      textColor: 'text-amber-600',
    },
    {
      offsetMin: 2,
      value: '7 mm',
      pct: '55%',
      color: 'bg-orange-500',
      textColor: 'text-orange-600',
    },
    {
      offsetMin: 0,
      value: '12 mm',
      pct: '85%',
      color: 'bg-red-500 animate-pulse',
      textColor: 'text-red-600',
    },
  ];
  const footer = liveTelemetry
    ? `${liveTelemetry.severity.toUpperCase()} THRESHOLD BREACH — SECTOR ${liveTelemetry.sectorId} (${liveTelemetry.exposedWorkersCount} CREW)`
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
          className="flex items-center gap-2 px-2.5 py-1.5 bg-white/95 backdrop-blur-xl rounded-xl shadow-[0_10px_24px_rgba(0,0,0,0.22)] border border-stone-200/90 hover:border-red-300 transition-all cursor-pointer group"
          title="Click to expand telemetry panel"
        >
          <div className="flex items-center gap-1.5">
            <Radio className="w-3 h-3 text-red-600 shrink-0" />
            <span className="text-[10px] font-black tracking-wider text-red-700 uppercase truncate max-w-[100px]">
              {title}
            </span>
            <span className="w-1.5 h-1.5 bg-red-500 rounded-full animate-pulse" />
          </div>

          <div className="flex items-center bg-red-50 px-1.5 py-0.5 rounded border border-red-200 text-[10px] font-mono font-black text-red-700">
            <span>{latestReading}</span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsCollapsed(false);
            }}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white text-[9px] font-mono font-black tracking-wider uppercase transition-all cursor-pointer"
            title="Expand full telemetry panel"
          >
            <Maximize2 className="w-2.5 h-2.5 text-white" />
            <span>OPEN</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="slope-displacement-panel"
      className="absolute bottom-[64px] left-2.5 w-[220px] bg-white/95 backdrop-blur-xl rounded-xl shadow-[0_14px_32px_rgba(0,0,0,0.24)] border border-stone-200/90 z-[1000] pointer-events-auto animate-in slide-in-from-left-4 fade-in duration-200 overflow-hidden font-mono select-none"
    >
      <div
        onClick={() => setIsCollapsed(true)}
        className="px-2.5 py-1.5 bg-red-50/90 border-b border-red-100 flex items-center justify-between gap-1.5 cursor-pointer hover:bg-red-100/60 transition-colors"
        title="Click to shrink panel"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Radio className="w-3 h-3 text-red-600 shrink-0" />
          <span className="text-[10px] font-black tracking-wider text-red-700 uppercase truncate">
            {title}
          </span>
          <span className="w-1.5 h-1.5 bg-red-500 rounded-full animate-pulse shrink-0" />
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIsCollapsed(true);
          }}
          className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/90 hover:bg-white text-red-700 border border-red-200 text-[9px] font-mono font-black tracking-wider uppercase transition-all shrink-0 cursor-pointer"
          title="Shrink panel to view map and rerouting"
        >
          <Minimize2 className="w-2.5 h-2.5 text-red-600" />
          <span>HIDE</span>
        </button>
      </div>

      <div className="px-2.5 py-1.5 font-sans">
        <div className="text-[9px] font-bold text-stone-500 uppercase tracking-wider mb-1 flex items-center justify-between gap-1">
          <span className="truncate">{sensorId.toUpperCase()}</span>
          <span className="text-[9px] font-mono text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200 font-black shrink-0">
            SYNCED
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
                <span className="font-mono font-bold text-stone-600 tracking-tight text-[9px] shrink-0">
                  {getRealisticTime(r.offsetMin ?? 0, i)}
                </span>

                <div className="flex items-center gap-1 min-w-0">
                  <div className="w-11 bg-stone-100 rounded-full h-1.5 overflow-hidden border border-stone-200/60 shrink-0">
                    <div
                      className={`${r.color} h-full rounded-full transition-all duration-500`}
                      style={{ width: r.pct }}
                    />
                  </div>

                  <span
                    className={`font-mono font-black ${r.textColor} w-14 text-right text-[10px] truncate`}
                  >
                    {displayVal}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-1.5 pt-1 border-t border-stone-100 text-[9px] font-black text-red-600 uppercase tracking-wider flex items-start gap-1 leading-tight">
          <span className="w-1.5 h-1.5 bg-red-500 rounded-full animate-pulse shrink-0 mt-0.5" />
          <span className="line-clamp-2">{footer.toUpperCase()}</span>
        </div>
      </div>
    </div>
  );
}

function interpolateRoute(
  route: [number, number][],
  stepsPerSegment = 25
): [number, number][] {
  if (route.length === 0) {
    return [];
  }
  if (route.length === 1) {
    return [route[0]];
  }
  const points: [number, number][] = [];
  for (let i = 0; i < route.length - 1; i += 1) {
    const start = route[i];
    const end = route[i + 1];
    for (let j = 0; j <= stepsPerSegment; j += 1) {
      const t = j / stepsPerSegment;
      points.push([
        start[0] + (end[0] - start[0]) * t,
        start[1] + (end[1] - start[1]) * t,
      ]);
    }
  }
  return points;
}

function createIcon(html: string, size: [number, number] = [46, 46]) {
  return L.divIcon({
    html,
    className: 'custom-marker',
    iconSize: size,
    iconAnchor: [size[0] / 2, size[1] / 2],
  });
}

const tooltipOpts: L.TooltipOptions = {
  direction: 'top',
  offset: [0, -24],
  className: 'custom-tooltip',
  permanent: false,
};

type BasemapMode = 'satellite' | 'dark';

export default function GISMap() {
  const {
    state,
    activeScenario,
    openImpactReport,
    engineMode,
    missionStarted,
    liveSession,
    toggleHazardInjectMode,
    injectLiveBlockage,
  } = useSimulation();

  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<L.Map | null>(null);
  const basemapLayerRef = useRef<L.LayerGroup | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const activeIntervalsRef = useRef<number[]>([]);
  const activeTimeoutsRef = useRef<number[]>([]);
  const autoOpenedIncidentRef = useRef<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('satellite');
  const [isNarrowMap, setIsNarrowMap] = useState(false);

  // Monitor map canvas width so SlopeDisplacementPanel defaults compact on narrow viewports
  useEffect(() => {
    const container = mapRef.current;
    if (!container || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const checkWidth = () => {
      setIsNarrowMap(container.clientWidth > 0 && container.clientWidth < 680);
    };
    checkWidth();
    const ro = new ResizeObserver(checkWidth);
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  // Initialize Leaflet Map cleanly (StrictMode-safe cleanup)
  useEffect(() => {
    const container = mapRef.current;
    if (!container || mapInstance.current) {
      return undefined;
    }

    const map = L.map(container, {
      center: activeScenario.map.center,
      zoom: activeScenario.map.zoom,
      zoomControl: false,
      attributionControl: false,
      scrollWheelZoom: true,
      dragging: true,
    });

    basemapLayerRef.current = L.layerGroup().addTo(map);
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    mapInstance.current = map;
    setMapReady(true);

    return () => {
      setMapReady(false);
      map.remove();
      mapInstance.current = null;
      basemapLayerRef.current = null;
      layerGroupRef.current = null;
      routeLayerRef.current = null;
    };
  }, []);

  // Sync Satellite (Esri World Imagery + Labels) vs Dark Tactical (Esri World Dark Gray Canvas + Reference)
  useEffect(() => {
    const basemapGroup = basemapLayerRef.current;
    if (!mapReady || !basemapGroup) {
      return;
    }
    basemapGroup.clearLayers();

    if (basemapMode === 'satellite') {
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 19 }
      ).addTo(basemapGroup);
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 19 }
      ).addTo(basemapGroup);
    } else {
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        { maxNativeZoom: 16, maxZoom: 19 }
      ).addTo(basemapGroup);
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        { maxNativeZoom: 16, maxZoom: 19 }
      ).addTo(basemapGroup);
    }
  }, [basemapMode, mapReady]);

  // Reset auto-open impact report tracker on new scenario/incident
  useEffect(() => {
    autoOpenedIncidentRef.current = null;
  }, [activeScenario.id, liveSession.incidentId]);

  // Smooth camera pan on scenario change
  useEffect(() => {
    if (mapReady && mapInstance.current) {
      mapInstance.current.flyTo(
        activeScenario.map.center,
        activeScenario.map.zoom,
        {
          duration: 1.5,
          easeLinearity: 0.25,
        }
      );
    }
  }, [activeScenario.id, mapReady]);

  // Register imperative Leaflet click listener only while hazard inject mode is active
  useEffect(() => {
    const map = mapInstance.current;
    if (!mapReady || !map) {
      return undefined;
    }

    const container = map.getContainer();
    if (!liveSession.isHazardInjectMode || engineMode !== 'live') {
      container.style.cursor = '';
      return undefined;
    }

    container.style.cursor = 'crosshair';

    function handleMapClick(ev: L.LeafletMouseEvent) {
      void injectLiveBlockage(ev.latlng.lat, ev.latlng.lng);
    }

    map.on('click', handleMapClick);
    return () => {
      container.style.cursor = '';
      map.off('click', handleMapClick);
    };
  }, [
    engineMode,
    injectLiveBlockage,
    liveSession.isHazardInjectMode,
    mapReady,
  ]);

  // Render markers, sectors, live/offline polylines, and vehicle animations
  useEffect(() => {
    activeIntervalsRef.current.forEach(window.clearInterval);
    activeIntervalsRef.current = [];
    activeTimeoutsRef.current.forEach(window.clearTimeout);
    activeTimeoutsRef.current = [];

    const layers = layerGroupRef.current;
    const routeLayers = routeLayerRef.current;
    if (!mapReady || !layers || !routeLayers) {
      return undefined;
    }

    layers.clearLayers();
    routeLayers.clearLayers();

    const { map } = activeScenario;
    const isLive = engineMode === 'live';

    const primaryPath =
      isLive &&
      liveSession.livePrimaryRoute &&
      liveSession.livePrimaryRoute.length >= 2
        ? liveSession.livePrimaryRoute
        : map.primaryRoute.path;

    const alternatePath =
      isLive &&
      liveSession.liveAlternateRoute &&
      liveSession.liveAlternateRoute.length >= 2
        ? liveSession.liveAlternateRoute
        : map.alternateRoute.path;

    const primaryLabelText =
      isLive && liveSession.livePrimaryRouteLabel
        ? liveSession.livePrimaryRouteLabel
        : map.primaryRoute.label;

    const alternateLabelText =
      isLive && liveSession.liveAlternateRouteLabel
        ? liveSession.liveAlternateRouteLabel
        : map.alternateRoute.label;

    const isAerialRoute = isLive
      ? liveSession.liveRouteMode === 'aerial'
      : map.backupResponder.iconType === 'helicopter';
    const isStagingExtraction =
      isLive && liveSession.liveContingencyType === 'staging_extraction';

    const hazardsToRender =
      isLive && liveSession.injectedHazards.length > 0
        ? liveSession.injectedHazards
        : null;
    const primaryHazardPos = hazardsToRender
      ? hazardsToRender[hazardsToRender.length - 1].position
      : map.blockingVehicle.crashPosition;

    const computedCrashIdx = hazardsToRender
      ? closestPointIndexOnPolyline(primaryPath, primaryHazardPos)
      : Math.min(13, Math.max(1, primaryPath.length - 1));
    const crashIdx = Math.max(
      1,
      Math.min(primaryPath.length - 1, computedCrashIdx)
    );
    const haltIdx = Math.max(
      0,
      Math.min(
        crashIdx - 1,
        hazardsToRender
          ? Math.max(0, crashIdx - 2)
          : map.primaryResponderHaltIndex ?? Math.max(0, crashIdx - 2)
      )
    );
    const driveToIndex = Math.min(
      haltIdx,
      Math.max(1, map.primaryResponderDriveToIndex)
    );

    const primaryMidLabelPos =
      isLive && liveSession.livePrimaryRoute
        ? polylineMidpoint(primaryPath) ?? map.primaryRoute.labelPosition
        : map.primaryRoute.labelPosition;

    const alternateMidLabelPos =
      isLive && liveSession.liveAlternateRoute
        ? polylineMidpoint(alternatePath) ?? map.alternateRoute.labelPosition
        : map.alternateRoute.labelPosition;

    // ── Primary Route Rendering ──
    if (state.step < 3) {
      L.polyline(primaryPath, {
        color: '#e5e7eb',
        weight: 12,
        opacity: 0.8,
        lineCap: 'round',
      }).addTo(routeLayers);

      L.polyline(primaryPath, {
        className: state.step === 2 ? 'animated-route' : undefined,
        color: '#3b82f6',
        weight: 5,
        opacity: 0.9,
        lineCap: 'round',
      }).addTo(routeLayers);

      L.marker(primaryMidLabelPos, {
        icon: L.divIcon({
          html: `<div class="route-vector-pill" style="background:#eff6ff;color:#1d4ed8;border:2px solid #3b82f6;padding:5px 14px;border-radius:20px;font-size:12px;font-weight:900;letter-spacing:0.8px;font-family:monospace;box-shadow:0 4px 15px rgba(0,0,0,0.12)">${primaryLabelText}</div>`,
          className: 'custom-marker route-vector-marker',
        }),
      }).addTo(routeLayers);
    } else {
      const traversedPath = primaryPath.slice(0, haltIdx + 1);
      if (traversedPath.length >= 2) {
        L.polyline(traversedPath, {
          color: '#e2e8f0',
          weight: 12,
          opacity: 0.8,
          lineCap: 'round',
        }).addTo(routeLayers);

        L.polyline(traversedPath, {
          color: '#64748b',
          weight: 5,
          opacity: 0.85,
          lineCap: 'round',
        }).addTo(routeLayers);
      }

      const bufferPath = primaryPath.slice(haltIdx, crashIdx + 1);
      if (bufferPath.length >= 2) {
        L.polyline(bufferPath, {
          color: '#f59e0b',
          weight: 6,
          opacity: 0.95,
          dashArray: '6 6',
          lineCap: 'round',
        }).addTo(routeLayers);
      }

      if (hazardsToRender) {
        for (const haz of hazardsToRender) {
          L.circle(haz.position, {
            radius: Math.max(35, Math.min(haz.radiusM, 500)),
            color: '#dc2626',
            weight: 2,
            fillColor: '#ef4444',
            fillOpacity: 0.25,
            dashArray: '4 4',
          }).addTo(routeLayers);
        }
      } else {
        L.circle(map.blockingVehicle.crashPosition, {
          radius: 35,
          color: '#dc2626',
          weight: 2,
          fillColor: '#ef4444',
          fillOpacity: 0.25,
          dashArray: '4 4',
        }).addTo(routeLayers);
      }

      const severedPath = primaryPath.slice(crashIdx);
      if (severedPath.length >= 2) {
        L.polyline(severedPath, {
          color: '#fee2e2',
          weight: 12,
          opacity: 0.7,
          lineCap: 'round',
        }).addTo(routeLayers);

        L.polyline(severedPath, {
          color: '#ef4444',
          weight: 5,
          opacity: 0.85,
          dashArray: '8 8',
          lineCap: 'round',
        }).addTo(routeLayers);
      }

      L.marker(primaryMidLabelPos, {
        icon: L.divIcon({
          html: `<div class="route-vector-pill" style="background:#fee2e2;color:#dc2626;border:2px solid #ef4444;padding:5px 14px;border-radius:20px;font-size:11px;font-weight:900;letter-spacing:0.8px;font-family:monospace;box-shadow:0 4px 15px rgba(220,38,38,0.25)">${map.primaryRoute.blockedLabel}</div>`,
          className: 'custom-marker route-vector-marker',
        }),
      }).addTo(routeLayers);
    }

    // ── Alternate Route (Live renders proposed bypass at Step >= 3 so reject_replan updates visibly) ──
    const showAlternateRoute =
      state.step >= 4 || (isLive && state.step >= 3 && Boolean(liveSession.liveAlternateRoute));
    if (showAlternateRoute && alternatePath.length >= 2) {
      const altStrokeColor = isAerialRoute
        ? '#06b6d4'
        : isStagingExtraction
          ? '#f59e0b'
          : '#10b981';
      const altUnderlayColor = isAerialRoute
        ? '#164e63'
        : isStagingExtraction
          ? '#451a03'
          : '#064e3b';
      const altDash = isAerialRoute
        ? '8 10'
        : isStagingExtraction
          ? '10 8'
          : '12 12';
      const altPillBg = isAerialRoute
        ? '#ecfeff'
        : isStagingExtraction
          ? '#fffbeb'
          : '#ecfdf5';
      const altPillFg = isAerialRoute
        ? '#0e7490'
        : isStagingExtraction
          ? '#b45309'
          : '#047857';
      const altLabelFull = isAerialRoute
        ? `AIR CORRIDOR // 180 KM/H · ${alternateLabelText}`
        : isStagingExtraction
          ? `STAGING CORRIDOR // NON-AERIAL · ${alternateLabelText}`
          : state.step === 3
            ? `PROPOSED BYPASS · ${alternateLabelText}`
            : alternateLabelText;

      L.polyline(alternatePath, {
        color: altUnderlayColor,
        weight: 11,
        opacity: state.step === 3 ? 0.72 : 0.9,
        lineCap: 'round',
      }).addTo(routeLayers);

      L.polyline(alternatePath, {
        className: 'animated-route',
        color: altStrokeColor,
        weight: 5,
        opacity: state.step === 3 ? 0.92 : 1,
        lineCap: 'round',
        dashArray: altDash,
      }).addTo(routeLayers);

      L.marker(alternateMidLabelPos, {
        icon: L.divIcon({
          html: `<div class="route-vector-pill" style="background:${altPillBg};color:${altPillFg};border:2px solid ${altStrokeColor};padding:4px 12px;border-radius:16px;font-size:11px;font-weight:900;letter-spacing:0.6px;font-family:monospace;box-shadow:0 4px 15px rgba(0,0,0,0.28)">${altLabelFull}</div>`,
          className: 'custom-marker route-vector-marker',
        }),
      }).addTo(routeLayers);
    }

    // ── Sectors (SVG Markers & Sonar Ripple) ──
    map.sectors.forEach((sector) => {
      const isHazardActive = sector.isHazardZone && state.step >= 1;
      let sectorHtml = '';

      if (isHazardActive) {
        sectorHtml = `
          <div style="position:relative;display:flex;align-items:center;justify-content:center;width:60px;height:60px">
            <div style="position:absolute;width:60px;height:60px;border-radius:50%;border:2.5px solid #ef4444;animation:sonar-ring 2s cubic-bezier(0,0.2,0.8,1) infinite;opacity:0.8"></div>
            <div style="position:absolute;width:90px;height:90px;border-radius:50%;border:1.5px solid #ef4444;animation:sonar-ring 2s cubic-bezier(0,0.2,0.8,1) 0.6s infinite;opacity:0.4"></div>
            <div style="width:46px;height:46px;border-radius:50%;background:#fef2f2;border:3px solid #ef4444;display:flex;align-items:center;justify-content:center;box-shadow:0 0 25px rgba(239,68,68,0.6);cursor:pointer;position:relative;z-index:10">
              ${getMarkerSvgHtml('hazard', '#dc2626', 22)}
            </div>
          </div>`;
      } else if (sector.isHazardZone) {
        sectorHtml = `
          <div style="width:42px;height:42px;border-radius:50%;background:white;border:2.5px solid #a8a29e;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(0,0,0,0.12);cursor:pointer">
            ${getMarkerSvgHtml(sector.iconType || 'shield', '#78716c', 20)}
          </div>`;
      } else {
        sectorHtml = `
          <div style="width:42px;height:42px;border-radius:50%;background:white;border:2.5px solid #10b981;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(16,185,129,0.25);cursor:pointer">
            ${getMarkerSvgHtml(sector.iconType || 'shield', '#059669', 20)}
          </div>`;
      }

      const itemsToShow =
        isHazardActive && sector.hazardTooltipItems
          ? sector.hazardTooltipItems
          : sector.tooltipItems;
      const titleColor = isHazardActive ? '#fca5a5' : '#cbd5e1';
      const borderTop = isHazardActive
        ? '1px solid rgba(248, 113, 113, 0.35)'
        : '1px solid rgba(148, 163, 184, 0.25)';

      const tooltipContent = `
        <div style="font-family:'Outfit',sans-serif;width:228px;max-width:228px;white-space:normal;word-break:break-word">
          <div style="font-size:12px;font-weight:900;color:${titleColor};text-transform:uppercase;letter-spacing:1.2px;border-bottom:${borderTop};padding-bottom:6px;margin-bottom:8px">
            ${sector.label}
          </div>
          <div style="display:flex;flex-direction:column;gap:6px">
            ${itemsToShow
              .map(
                (item) => `
              <div style="display:flex;align-items:flex-start;gap:7px;font-size:12px;font-weight:600;color:${isHazardActive ? '#fecaca' : '#e2e8f0'}">
                <span style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:5px;background:${isHazardActive ? 'rgba(220,38,38,0.22)' : 'rgba(148,163,184,0.18)'};flex-shrink:0;margin-top:1px">
                  ${getMarkerSvgHtml(isHazardActive ? 'hazard' : 'shield', isHazardActive ? '#f87171' : '#94a3b8', 11)}
                </span>
                <span style="line-height:1.35">${item}</span>
              </div>
            `
              )
              .join('')}
            ${
              isHazardActive && sector.hazardFooter
                ? `<div style="font-size:11px;color:#fca5a5;margin-top:3px;font-weight:700;display:flex;align-items:center;gap:6px"><span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#ef4444;flex-shrink:0"></span><span>${sector.hazardFooter}</span></div>`
                : ''
            }
          </div>
        </div>`;

      L.marker(sector.position, { icon: createIcon(sectorHtml, [60, 60]) })
        .addTo(layers)
        .bindTooltip(tooltipContent, { ...tooltipOpts });
    });

    // ── Depot HQ ──
    const depotIconHtml = `
      <div style="width:44px;height:44px;border-radius:50%;background:white;border:2.5px solid #6366f1;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 20px rgba(99,102,241,0.3);cursor:pointer">
        ${getMarkerSvgHtml(map.depot.iconType, '#4f46e5', 22)}
      </div>
    `;
    L.marker(map.depot.position, { icon: createIcon(depotIconHtml, [44, 44]) })
      .addTo(layers)
      .bindTooltip(
        `
        <div style="font-family:'Outfit',sans-serif;width:220px;max-width:220px;white-space:normal;word-break:break-word">
          <div style="font-size:12px;font-weight:900;color:#a5b4fc;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${map.depot.tooltipTitle}</div>
          <div style="font-size:12px;font-weight:600;color:#e2e8f0;line-height:1.35">${map.depot.tooltipDescription}</div>
        </div>
      `,
        { ...tooltipOpts }
      );

    // ── Blocking Vehicle / Live Clicked Hazards ──
    if (state.step >= 3 && hazardsToRender) {
      for (const haz of hazardsToRender) {
        const liveCrashHtml = `
          <div style="position:relative;width:62px;height:62px;display:flex;align-items:center;justify-content:center;cursor:pointer">
            <div class="animate-crash-shockwave" style="position:absolute;inset:0;border-radius:50%;background:#ef4444;opacity:0.6"></div>
            <div class="animate-truck-crash" style="width:52px;height:52px;border-radius:50%;background:white;border:3px solid #dc2626;display:flex;align-items:center;justify-content:center;box-shadow:0 0 28px rgba(220,38,38,0.75);position:relative;z-index:10">
              ${getMarkerSvgHtml(map.blockingVehicle.crashIconType, '#dc2626', 26)}
            </div>
            <div style="position:absolute;bottom:-18px;left:50%;transform:translateX(-50%);background:#991b1b;color:white;font-size:9px;font-weight:900;padding:2px 7px;border-radius:4px;white-space:nowrap;letter-spacing:0.8px;font-family:monospace;box-shadow:0 2px 8px rgba(0,0,0,0.3)">
              LIVE BLOCK // ${haz.radiusM}M
            </div>
          </div>
        `;
        L.marker(haz.position, { icon: createIcon(liveCrashHtml, [62, 62]) })
          .addTo(layers)
          .bindTooltip(
            `
            <div style="font-family:'Outfit',sans-serif;width:228px;max-width:228px;white-space:normal;word-break:break-word">
              <div style="font-size:12px;font-weight:900;color:#fca5a5;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${haz.label}</div>
              <div style="font-size:11px;font-family:monospace;color:#cbd5e1;line-height:1.35">${haz.position[0].toFixed(5)}°N, ${haz.position[1].toFixed(5)}°E · ${haz.radiusM}m exclusion</div>
            </div>
          `,
            { ...tooltipOpts }
          );
      }
    } else if (state.step >= 3) {
      const crashIconHtml = `
        <div style="position:relative;width:62px;height:62px;display:flex;align-items:center;justify-content:center;cursor:pointer">
          <div class="animate-crash-shockwave" style="position:absolute;inset:0;border-radius:50%;background:#ef4444;opacity:0.6"></div>
          <div class="animate-truck-crash" style="width:52px;height:52px;border-radius:50%;background:white;border:3px solid #dc2626;display:flex;align-items:center;justify-content:center;box-shadow:0 0 28px rgba(220,38,38,0.75);position:relative;z-index:10">
            ${getMarkerSvgHtml(map.blockingVehicle.crashIconType, '#dc2626', 26)}
          </div>
          <div style="position:absolute;bottom:-18px;left:50%;transform:translateX(-50%);background:#991b1b;color:white;font-size:9px;font-weight:900;padding:2px 7px;border-radius:4px;white-space:nowrap;letter-spacing:0.8px;font-family:monospace;box-shadow:0 2px 8px rgba(0,0,0,0.3)">
            ${map.blockingVehicle.crashTag || 'INCIDENT // SEVERED'}
          </div>
        </div>
      `;

      L.marker(map.blockingVehicle.crashPosition, {
        icon: createIcon(crashIconHtml, [62, 62]),
      })
        .addTo(layers)
        .bindTooltip(
          `
          <div style="font-family:'Outfit',sans-serif;width:228px;max-width:228px;white-space:normal;word-break:break-word">
            <div style="font-size:12px;font-weight:900;color:#fca5a5;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${map.blockingVehicle.crashTooltipTitle}</div>
            <div style="font-size:12px;font-weight:600;color:#fecaca;line-height:1.35">${map.blockingVehicle.crashTooltipDescription}</div>
          </div>
        `,
          { ...tooltipOpts }
        );
    } else {
      const vehicleIconHtml = `
        <div style="width:42px;height:42px;border-radius:50%;background:white;border:2px solid #a8a29e;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(0,0,0,0.18);cursor:pointer">
          ${getMarkerSvgHtml(map.blockingVehicle.iconType, '#57534e', 22)}
        </div>
      `;

      L.marker(map.blockingVehicle.position, {
        icon: createIcon(vehicleIconHtml, [42, 42]),
      })
        .addTo(layers)
        .bindTooltip(
          `
          <div style="font-family:'Outfit',sans-serif;width:220px;max-width:220px;white-space:normal;word-break:break-word">
            <div style="font-size:12px;font-weight:900;color:#e2e8f0;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${map.blockingVehicle.tooltipTitle}</div>
            <div style="font-size:12px;font-weight:600;color:#cbd5e1;line-height:1.35">${map.blockingVehicle.tooltipDescription}</div>
          </div>
        `,
          { ...tooltipOpts }
        );
    }

    // ── Primary Responder ──
    const haltPosition = primaryPath[haltIdx] ?? map.depot.position;
    let pBorder = '#a8a29e';
    let pShadow = 'rgba(0,0,0,0.1)';
    let pStatus = `Standby at ${map.depot.label}`;
    let pColor = '#e2e8f0';
    let pTag = '';

    if (state.step === 2) {
      pBorder = '#3b82f6';
      pShadow = 'rgba(59,130,246,0.4)';
      pStatus = `En route via ${primaryLabelText}`;
      pColor = '#93c5fd';
    } else if (state.step >= 3) {
      pBorder = '#f59e0b';
      pShadow = 'rgba(245,158,11,0.5)';
      pStatus = 'EMERGENCY BRAKE ENGAGED — Halted safely ahead of hazard';
      pColor = '#fde68a';
      pTag = `
        <div style="position:absolute;top:-26px;left:50%;transform:translateX(-50%);background:#92400e;color:white;font-size:9px;font-weight:900;padding:2px 8px;border-radius:5px;white-space:nowrap;letter-spacing:0.8px;font-family:monospace;box-shadow:0 3px 10px rgba(0,0,0,0.25);border:1px solid #fde68a">
          STOPPED (BUFFER)
        </div>
      `;
    }

    const pIconHtml = `
      <div style="position:relative;width:46px;height:46px;display:flex;align-items:center;justify-content:center;cursor:pointer">
        ${pTag}
        <div style="width:44px;height:44px;border-radius:50%;background:white;border:3px solid ${pBorder};display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px ${pShadow};position:relative">
          ${state.step === 2 ? `<div style="position:absolute;top:-3px;right:-3px;width:10px;height:10px;border-radius:50%;background:#3b82f6;animation:ping 1s infinite"></div>` : ''}
          ${state.step >= 3 ? `<div class="animate-hazard-strobe" style="position:absolute;top:-4px;right:-4px;width:12px;height:12px;border-radius:50%;background:#f59e0b;box-shadow:0 0 10px #f59e0b"></div>` : ''}
          ${getMarkerSvgHtml(map.primaryResponder.iconType, pBorder, 22)}
        </div>
      </div>
    `;

    const initialPos = state.step >= 3 ? haltPosition : map.depot.position;
    const primaryMarker = L.marker(initialPos, {
      icon: createIcon(pIconHtml, [46, 46]),
    }).addTo(layers);

    if (state.step === 2) {
      const routeSlice = primaryPath.slice(0, driveToIndex + 1);
      const interpolated = interpolateRoute(routeSlice, 20);
      let idx = 0;
      const iv = window.setInterval(() => {
        if (idx < interpolated.length) {
          primaryMarker.setLatLng(interpolated[idx]);
          idx += 1;
        } else {
          window.clearInterval(iv);
        }
      }, 25);
      activeIntervalsRef.current.push(iv);
    } else if (state.step >= 3) {
      const brakeSlice = primaryPath.slice(
        Math.min(driveToIndex, haltIdx),
        haltIdx + 1
      );
      const interpolatedBrake = interpolateRoute(brakeSlice, 15);
      let idxB = 0;
      const ivB = window.setInterval(() => {
        if (idxB < interpolatedBrake.length) {
          primaryMarker.setLatLng(interpolatedBrake[idxB]);
          idxB += 1;
        } else {
          primaryMarker.setLatLng(haltPosition);
          window.clearInterval(ivB);
        }
      }, 30);
      activeIntervalsRef.current.push(ivB);
    }

    primaryMarker.bindTooltip(
      `
      <div style="font-family:'Outfit',sans-serif;width:228px;max-width:228px;white-space:normal;word-break:break-word">
        <div style="font-size:12px;font-weight:900;color:${pColor};text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${map.primaryResponder.label}</div>
        <div style="font-size:12px;font-weight:600;color:#e2e8f0;line-height:1.35">${pStatus}</div>
      </div>
    `,
      { ...tooltipOpts }
    );

    // ── Backup Responder (Ground Unit, Staging Extraction Squad, or Aerial Helicopter) ──
    const backupIconType = isAerialRoute
      ? 'helicopter'
      : map.backupResponder.iconType === 'helicopter' && isStagingExtraction
        ? activeScenario.id === 'flood-response'
          ? 'boat'
          : 'ambulance'
        : map.backupResponder.iconType;
    const bBorder =
      state.step >= 4
        ? isAerialRoute
          ? '#06b6d4'
          : isStagingExtraction
            ? '#f59e0b'
            : '#10b981'
        : '#a8a29e';
    const bShadow =
      state.step >= 4
        ? isAerialRoute
          ? 'rgba(6,182,212,0.45)'
          : isStagingExtraction
            ? 'rgba(245,158,11,0.45)'
            : 'rgba(16,185,129,0.4)'
        : 'rgba(0,0,0,0.1)';
    const isBackupActive = state.step >= 4;

    const bIconHtml = `
      <div style="width:44px;height:44px;border-radius:50%;background:white;border:3px solid ${bBorder};display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px ${bShadow};cursor:pointer;position:relative">
        ${isBackupActive ? `<div style="position:absolute;top:-3px;right:-3px;width:10px;height:10px;border-radius:50%;background:${bBorder};animation:ping 1s infinite"></div>` : ''}
        ${getMarkerSvgHtml(backupIconType, bBorder, 22)}
      </div>
    `;

    const backupMarker = L.marker(map.depot.position, {
      icon: createIcon(bIconHtml, [44, 44]),
    }).addTo(layers);

    if (state.step >= 4 && alternatePath.length >= 2) {
      const stepResolutionKey = `${activeScenario.id}:${liveSession.incidentId || 'offline'}`;
      const interpolatedAlt = interpolateRoute(alternatePath, 8);
      let idx2 = 0;
      const iv2 = window.setInterval(() => {
        if (idx2 < interpolatedAlt.length) {
          backupMarker.setLatLng(interpolatedAlt[idx2]);
          idx2 += 1;
        } else {
          window.clearInterval(iv2);
          backupMarker.setLatLng(interpolatedAlt[interpolatedAlt.length - 1]);
          if (autoOpenedIncidentRef.current !== stepResolutionKey) {
            autoOpenedIncidentRef.current = stepResolutionKey;
            const to = window.setTimeout(() => {
              openImpactReport();
            }, 1400);
            activeTimeoutsRef.current.push(to);
          }
        }
      }, 18);
      activeIntervalsRef.current.push(iv2);
    }

    const backupTitle = isAerialRoute
      ? 'Aerial Extraction Unit (180 km/h)'
      : isLive && liveSession.liveResponderUnitLabel
        ? liveSession.liveResponderUnitLabel
        : map.backupResponder.label;
    const bStatus =
      state.step >= 4
        ? isAerialRoute
          ? 'Aerial hoist dispatched — Extracting personnel along air corridor'
          : isStagingExtraction
            ? 'Forward staging corridor deployed — Surface extraction active'
            : 'Arrived via alternate route — Rescuing personnel'
        : `Standby at ${map.depot.label}`;
    const bColor =
      state.step >= 4
        ? isAerialRoute
          ? '#67e8f9'
          : isStagingExtraction
            ? '#fde68a'
            : '#6ee7b7'
        : '#cbd5e1';

    backupMarker.bindTooltip(
      `
      <div style="font-family:'Outfit',sans-serif;width:228px;max-width:228px;white-space:normal;word-break:break-word">
        <div style="font-size:12px;font-weight:900;color:${bColor};text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${backupTitle}</div>
        <div style="font-size:12px;font-weight:600;color:#e2e8f0;line-height:1.35">${bStatus}</div>
      </div>
    `,
      { ...tooltipOpts }
    );

    return () => {
      activeIntervalsRef.current.forEach(window.clearInterval);
      activeIntervalsRef.current = [];
      activeTimeoutsRef.current.forEach(window.clearTimeout);
      activeTimeoutsRef.current = [];
    };
  }, [
    state.step,
    activeScenario.id,
    activeScenario.map,
    mapReady,
    engineMode,
    liveSession.incidentId,
    liveSession.livePrimaryRoute,
    liveSession.livePrimaryRouteLabel,
    liveSession.liveAlternateRoute,
    liveSession.liveAlternateRouteLabel,
    liveSession.liveRouteMode,
    liveSession.liveContingencyType,
    liveSession.liveResponderUnitLabel,
    liveSession.injectedHazards,
    openImpactReport,
  ]);

  const activeGuidedTooltip = activeScenario.map.guidedTooltips[state.step];
  const showInjectButton =
    engineMode === 'live' && missionStarted && state.step < 4;

  return (
    <div className="absolute inset-0 w-full h-full overflow-hidden font-mono text-stone-900 bg-slate-900">
      <div
        ref={mapRef}
        className="absolute inset-0 w-full h-full z-0 rounded-2xl"
      />

      {/* Top Left Telemetry Pill */}
      <div className="absolute top-2.5 left-2.5 text-[11px] font-mono font-bold tracking-wider text-slate-100 bg-slate-900/90 px-3 py-1.5 rounded-xl shadow-lg z-[1000] backdrop-blur-md border border-slate-700/80 pointer-events-none select-none">
        SYS.COORD // {activeScenario.location.lat.toFixed(4)}°N{' '}
        {activeScenario.location.lng.toFixed(4)}°E
      </div>

      {/* Basemap Layer Toggle (Esri World Imagery vs Esri World Dark Gray Canvas) */}
      <div
        data-testid="map-layer-toggle"
        className="absolute top-[42px] left-2.5 z-[1000] inline-flex items-center gap-1 p-0.5 rounded-xl bg-slate-900/90 backdrop-blur-md border border-slate-700/80 shadow-lg pointer-events-auto select-none"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <Layers className="w-3 h-3 text-emerald-400 ml-1.5 mr-0.5 shrink-0" />
        <button
          type="button"
          data-testid="basemap-satellite-btn"
          aria-pressed={basemapMode === 'satellite'}
          onClick={() => setBasemapMode('satellite')}
          className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black tracking-wider uppercase transition-all cursor-pointer ${
            basemapMode === 'satellite'
              ? 'bg-emerald-500 text-slate-950 shadow-sm'
              : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
          }`}
        >
          Satellite
        </button>
        <button
          type="button"
          data-testid="basemap-dark-btn"
          aria-pressed={basemapMode === 'dark'}
          onClick={() => setBasemapMode('dark')}
          className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black tracking-wider uppercase transition-all cursor-pointer ${
            basemapMode === 'dark'
              ? 'bg-emerald-500 text-slate-950 shadow-sm'
              : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
          }`}
        >
          Dark Tactical
        </button>
      </div>

      {/* Live Map Click-to-Block Hazard Injector Control (right stack above zoom control) */}
      {showInjectButton && (
        <div
          className="absolute bottom-[144px] right-2.5 z-[1000] flex items-center gap-2 pointer-events-auto"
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
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-mono font-black tracking-wider uppercase transition-all shadow-lg border cursor-pointer disabled:opacity-60 ${
              liveSession.isHazardInjectMode
                ? 'bg-red-600 text-white border-red-400 ring-4 ring-red-500/30 animate-pulse'
                : 'bg-slate-900/90 hover:bg-red-950/90 text-red-300 border-red-500/50 backdrop-blur-md'
            }`}
            title="Click button, then click any road coordinate on the map to inject a live blockage"
          >
            {liveSession.isHazardInjectMode ? (
              <>
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                <span>CLICK MAP TO BLOCK</span>
              </>
            ) : (
              <>
                <Crosshair className="w-3.5 h-3.5 shrink-0" />
                <span>INJECT LIVE HAZARD</span>
              </>
            )}
          </button>
        </div>
      )}

      {state.step >= 1 && <SlopeDisplacementPanel defaultCompact={isNarrowMap} />}

      <div
        data-testid="map-district-badge"
        className="absolute top-2.5 right-2.5 text-[11px] font-mono font-bold tracking-wider text-slate-100 bg-slate-900/90 px-3 py-1.5 rounded-xl shadow-lg z-[1000] backdrop-blur-md border border-slate-700/80 pointer-events-none select-none max-w-[62%] whitespace-nowrap truncate"
      >
        {activeScenario.badge} // {activeScenario.location.district.toUpperCase()}
      </div>

      {activeGuidedTooltip && !state.isProcessing && (
        <div
          data-testid="guided-status-banner"
          className="absolute top-[74px] left-1/2 -translate-x-1/2 w-max max-w-[min(540px,calc(100%-20px))] bg-slate-900/92 text-slate-100 backdrop-blur-md px-3 py-1.5 rounded-xl shadow-[0_10px_28px_rgba(0,0,0,0.35)] border border-slate-700/80 animate-in slide-in-from-top-3 fade-in duration-200 z-[990] select-none pointer-events-none flex items-center gap-2"
        >
          <div
            className={`flex items-center gap-2 uppercase tracking-wider text-xs font-black shrink-0 ${
              activeGuidedTooltip.type === 'success'
                ? 'text-emerald-400'
                : 'text-red-400'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                activeGuidedTooltip.type === 'success'
                  ? 'bg-emerald-400'
                  : 'bg-red-500 animate-ping'
              }`}
            />
            <div
              dangerouslySetInnerHTML={{
                __html: getMarkerSvgHtml(
                  activeGuidedTooltip.iconType,
                  activeGuidedTooltip.type === 'success' ? '#34d399' : '#f87171',
                  16
                ),
              }}
            />
            <span>{activeGuidedTooltip.title}</span>
          </div>
          <div className="h-4 w-px bg-slate-700 shrink-0" />
          <div className="text-xs text-slate-200 font-sans font-semibold leading-snug">
            {activeGuidedTooltip.text}
          </div>
        </div>
      )}
    </div>
  );
}
