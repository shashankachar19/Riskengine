import { useEffect, useMemo, useRef, useState } from 'react';
import { useSimulation } from '../store/SimContext';
import { getMarkerSvgHtml, type MarkerIconType } from './icons/SvgIcons';
import { closestPointIndexOnPolyline } from '../utils/geo';
import { resolveLiveResponderState } from '../utils/liveBannerCopy';
import {
  formatCleanRouteTitle,
  formatPublicAlertZoneLabel,
  sanitizePlainEnglishDisplayText,
} from '../utils/plainEnglish';
import {
  getArchetypeMeta,
  resolveUnitArchetype,
} from '../utils/unitArchetypes';
import MapHudOverlays, { type PlaybackSpeed } from './MapHudOverlays';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers } from 'lucide-react';

function escapeHtmlAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ── Arc-Length Geometry, Bearing, & Easing Helpers ──

const DEG_TO_RAD = Math.PI / 180;
const EARTH_RADIUS_M = 6371000;

interface ArcPath {
  points: [number, number][];
  cumDistM: number[];
  segBearings: number[];
  totalLengthM: number;
}

interface ArcSample {
  position: [number, number];
  bearingDeg: number;
  traversed: [number, number][];
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function distanceMeters(a: [number, number], b: [number, number]): number {
  const dLat = (b[0] - a[0]) * DEG_TO_RAD;
  const midLat = ((a[0] + b[0]) * 0.5) * DEG_TO_RAD;
  const dLng = (b[1] - a[1]) * DEG_TO_RAD * Math.cos(midLat);
  return EARTH_RADIUS_M * Math.hypot(dLat, dLng);
}

function computeBearingDeg(a: [number, number], b: [number, number]): number {
  const midLat = ((a[0] + b[0]) * 0.5) * DEG_TO_RAD;
  const dLat = b[0] - a[0];
  const dLng = (b[1] - a[1]) * Math.cos(midLat);
  if (Math.abs(dLat) < 1e-12 && Math.abs(dLng) < 1e-12) {
    return 0;
  }
  return ((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360;
}

function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

function lerpBearingDeg(a: number, b: number, t: number): number {
  return (a + shortestAngleDelta(a, b) * clamp(t, 0, 1) + 360) % 360;
}

function buildArcPath(rawPoints: ReadonlyArray<[number, number]>): ArcPath {
  if (rawPoints.length === 0) {
    return { points: [], cumDistM: [], segBearings: [], totalLengthM: 0 };
  }
  const points: [number, number][] = [rawPoints[0]];
  for (let i = 1; i < rawPoints.length; i += 1) {
    const prev = points[points.length - 1];
    const curr = rawPoints[i];
    if (distanceMeters(prev, curr) >= 0.4 || i === rawPoints.length - 1) {
      if (prev[0] !== curr[0] || prev[1] !== curr[1]) {
        points.push(curr);
      }
    }
  }
  const cumDistM: number[] = [0];
  const segBearings: number[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const d = distanceMeters(points[i], points[i + 1]);
    cumDistM.push(cumDistM[i] + d);
    segBearings.push(computeBearingDeg(points[i], points[i + 1]));
  }
  return {
    points,
    cumDistM,
    segBearings,
    totalLengthM: cumDistM[cumDistM.length - 1] ?? 0,
  };
}

function sampleArcPathAtDistance(arc: ArcPath, targetDistM: number): ArcSample {
  if (arc.points.length === 0) {
    return { position: [0, 0], bearingDeg: 0, traversed: [] };
  }
  if (arc.points.length === 1 || arc.totalLengthM <= 0) {
    return {
      position: arc.points[0],
      bearingDeg: arc.segBearings[0] ?? 0,
      traversed: [arc.points[0]],
    };
  }

  const dist = clamp(targetDistM, 0, arc.totalLengthM);
  let segIdx = arc.segBearings.length - 1;
  for (let i = 0; i < arc.segBearings.length; i += 1) {
    if (dist <= arc.cumDistM[i + 1]) {
      segIdx = i;
      break;
    }
  }

  const segStartDist = arc.cumDistM[segIdx];
  const segEndDist = arc.cumDistM[segIdx + 1];
  const segLen = segEndDist - segStartDist;
  const localT = segLen > 0 ? clamp((dist - segStartDist) / segLen, 0, 1) : 0;

  const pA = arc.points[segIdx];
  const pB = arc.points[segIdx + 1];
  const position: [number, number] = [
    pA[0] + (pB[0] - pA[0]) * localT,
    pA[1] + (pB[1] - pA[1]) * localT,
  ];

  // Blend bearing softly near segment junctions so turns look fluid
  let bearingDeg = arc.segBearings[segIdx];
  const cornerBlendM = Math.min(14, segLen * 0.35);
  const distFromStart = dist - segStartDist;
  const distToEnd = segEndDist - dist;

  if (segIdx > 0 && cornerBlendM > 0 && distFromStart < cornerBlendM) {
    const prevBearing = arc.segBearings[segIdx - 1];
    const midBearing = lerpBearingDeg(prevBearing, bearingDeg, 0.5);
    bearingDeg = lerpBearingDeg(midBearing, bearingDeg, distFromStart / cornerBlendM);
  } else if (
    segIdx < arc.segBearings.length - 1 &&
    cornerBlendM > 0 &&
    distToEnd < cornerBlendM
  ) {
    const nextBearing = arc.segBearings[segIdx + 1];
    const midBearing = lerpBearingDeg(bearingDeg, nextBearing, 0.5);
    bearingDeg = lerpBearingDeg(midBearing, bearingDeg, distToEnd / cornerBlendM);
  }

  const traversed: [number, number][] = arc.points.slice(0, segIdx + 1);
  const last = traversed[traversed.length - 1];
  if (!last || last[0] !== position[0] || last[1] !== position[1]) {
    traversed.push(position);
  }

  return { position, bearingDeg, traversed };
}

function sampleArcPathAtFraction(arc: ArcPath, fraction: number): ArcSample {
  return sampleArcPathAtDistance(arc, arc.totalLengthM * clamp(fraction, 0, 1));
}

function mapOriginalIndexToArcDistance(
  originalPath: ReadonlyArray<[number, number]>,
  targetIdx: number,
  arc: ArcPath
): number {
  if (arc.points.length === 0 || originalPath.length === 0) {
    return 0;
  }
  const safeIdx = clamp(targetIdx, 0, originalPath.length - 1);
  const targetPt = originalPath[safeIdx];
  let bestArcIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < arc.points.length; i += 1) {
    const d = distanceMeters(arc.points[i], targetPt);
    if (d < bestDist) {
      bestDist = d;
      bestArcIdx = i;
    }
  }
  return arc.cumDistM[bestArcIdx] ?? 0;
}

/** Smooth trapezoidal velocity profile: smooth accel, constant cruise speed, smooth decel. */
function easeTrapezoid(t: number, accelFrac = 0.14): number {
  const x = clamp(t, 0, 1);
  const a = clamp(accelFrac, 0.05, 0.45);
  const norm = 1 - a;
  if (x < a) {
    return (x * x) / (2 * a * norm);
  }
  if (x > 1 - a) {
    const r = 1 - x;
    return 1 - (r * r) / (2 * a * norm);
  }
  return (x - a * 0.5) / norm;
}

/** Cubic emergency deceleration curve: starts at active speed and smoothly brakes to zero. */
function easeOutCubic(t: number): number {
  const x = 1 - clamp(t, 0, 1);
  return 1 - x * x * x;
}

function hashRouteBounds(pts: ReadonlyArray<[number, number]>): string {
  if (pts.length === 0) return 'empty';
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const [lat, lng] of pts) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  const first = pts[0];
  const last = pts[pts.length - 1];
  return `${pts.length}:${minLat.toFixed(4)},${minLng.toFixed(4)}-${maxLat.toFixed(4)},${maxLng.toFixed(4)}@${first[0].toFixed(4)},${first[1].toFixed(4)}>${last[0].toFixed(4)},${last[1].toFixed(4)}`;
}

// ── Screen-Space Collision-Safe Route Label Placement ──

interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function boxesIntersect(a: ScreenBox, b: ScreenBox, pad = 0): boolean {
  return !(
    a.right + pad <= b.left ||
    a.left - pad >= b.right ||
    a.bottom + pad <= b.top ||
    a.top - pad >= b.bottom
  );
}

function estimatePillSize(text: string, isPrimary: boolean): [number, number] {
  const charW = isPrimary ? 7.4 : 6.9;
  const width = clamp(Math.round(text.length * charW + 34), 124, 360);
  const height = isPrimary ? 30 : 28;
  return [width, height];
}

function computeCollisionSafePillPosition(
  leafletMap: L.Map,
  arc: ArcPath,
  fallbackPos: [number, number],
  text: string,
  isPrimary: boolean,
  containerSize: L.Point,
  hudObstacles: ScreenBox[],
  markerObstacles: ScreenBox[],
  placedPills: ScreenBox[],
  preferPerpSign: 1 | -1
): { latLng: [number, number]; box: ScreenBox } {
  const [pillW, pillH] = estimatePillSize(text, isPrimary);
  const midSample = sampleArcPathAtFraction(arc, 0.5);
  const defaultLatLng = arc.points.length >= 2 ? midSample.position : fallbackPos;
  const defaultPt = leafletMap.latLngToContainerPoint(defaultLatLng);

  const W = containerSize.x;
  const H = containerSize.y;
  const makeBox = (cx: number, cy: number): ScreenBox => ({
    left: cx - pillW / 2,
    top: cy - pillH / 2,
    right: cx + pillW / 2,
    bottom: cy + pillH / 2,
  });

  if (W < 200 || H < 200 || arc.points.length < 2) {
    return { latLng: defaultLatLng, box: makeBox(defaultPt.x, defaultPt.y) };
  }

  // Only clamp/shift inside viewport if route midpoint is roughly within visible frame
  const isMidNearScreen =
    defaultPt.x >= -100 &&
    defaultPt.x <= W + 100 &&
    defaultPt.y >= -100 &&
    defaultPt.y <= H + 100;

  if (!isMidNearScreen) {
    return { latLng: defaultLatLng, box: makeBox(defaultPt.x, defaultPt.y) };
  }

  const fractions = [0.5, 0.42, 0.58, 0.34, 0.66];
  const perpOffsets = [
    0,
    preferPerpSign * 26,
    -preferPerpSign * 26,
    preferPerpSign * 44,
    -preferPerpSign * 44,
  ];

  const safeMinX = Math.min(W / 2, pillW / 2 + 12);
  const safeMaxX = Math.max(W / 2, W - pillW / 2 - 12);
  const safeMinY = Math.min(H / 2, 114 + pillH / 2);
  const safeMaxY = Math.max(H / 2, H - 84 - pillH / 2);

  let bestScore = Infinity;
  let bestCx = defaultPt.x;
  let bestCy = defaultPt.y;

  for (const frac of fractions) {
    const sample = sampleArcPathAtFraction(arc, frac);
    const pt = leafletMap.latLngToContainerPoint(sample.position);
    const ahead = sampleArcPathAtFraction(arc, Math.min(1, frac + 0.03));
    const behind = sampleArcPathAtFraction(arc, Math.max(0, frac - 0.03));
    const pAhead = leafletMap.latLngToContainerPoint(ahead.position);
    const pBehind = leafletMap.latLngToContainerPoint(behind.position);

    let tx = pAhead.x - pBehind.x;
    let ty = pAhead.y - pBehind.y;
    const tLen = Math.hypot(tx, ty);
    if (tLen > 1e-3) {
      tx /= tLen;
      ty /= tLen;
    } else {
      tx = 1;
      ty = 0;
    }
    const nx = -ty;
    const ny = tx;

    for (const perpPx of perpOffsets) {
      const cx = pt.x + nx * perpPx;
      const cy = pt.y + ny * perpPx;
      const box = makeBox(cx, cy);

      let score = Math.abs(frac - 0.5) * 140 + Math.abs(perpPx) * 1.1;

      if (box.left < 12) score += 10000 + (12 - box.left) * 80;
      if (box.right > W - 12) score += 10000 + (box.right - (W - 12)) * 80;
      if (box.top < 114) score += 10000 + (114 - box.top) * 80;
      if (box.bottom > H - 84) score += 10000 + (box.bottom - (H - 84)) * 80;

      for (const hud of hudObstacles) {
        if (boxesIntersect(box, hud, 6)) {
          score += 6500;
        }
      }
      for (const mk of markerObstacles) {
        if (boxesIntersect(box, mk, 4)) {
          score += 3600;
        }
      }
      for (const prevPill of placedPills) {
        if (boxesIntersect(box, prevPill, 12)) {
          score += 14000;
        }
      }

      if (score < bestScore) {
        bestScore = score;
        bestCx = cx;
        bestCy = cy;
      }
    }
  }

  // Soft-clamp final center inside HUD-safe screen bounds if route fits inside container
  const clampedCx = W > pillW + 28 ? clamp(bestCx, safeMinX, safeMaxX) : bestCx;
  const clampedCy = H > 230 ? clamp(bestCy, safeMinY, safeMaxY) : bestCy;
  const resolvedBox = makeBox(clampedCx, clampedCy);
  const resolvedLatLng = leafletMap.containerPointToLatLng(L.point(clampedCx, clampedCy));

  return {
    latLng: [resolvedLatLng.lat, resolvedLatLng.lng],
    box: resolvedBox,
  };
}

function createIcon(html: string, size: [number, number] = [46, 46]) {
  return L.divIcon({
    html,
    className: 'custom-marker',
    iconSize: size,
    iconAnchor: [size[0] / 2, size[1] / 2],
  });
}

function buildVehicleMarkerHtml({
  iconType,
  borderColor,
  shadowColor,
  chevronColor,
  initialHeadingDeg,
  isMoving,
  isHalted,
}: {
  iconType: MarkerIconType;
  borderColor: string;
  shadowColor: string;
  chevronColor: string;
  initialHeadingDeg: number;
  isMoving: boolean;
  isHalted: boolean;
}): string {
  return `
    <div style="position:relative;width:54px;height:54px;display:flex;align-items:center;justify-content:center;cursor:pointer">
      ${
        isHalted
          ? `
        <div data-stop-ring="outer" style="position:absolute;inset:-4px;border-radius:50%;border:2.5px solid #6B2717;animation:sonar-ring 1.6s cubic-bezier(0,0.2,0.8,1) infinite;pointer-events:none"></div>
        <div data-stop-ring="inner" style="position:absolute;inset:1px;border-radius:50%;border:2px solid #CC9E4C;animation:hazard-beacon-strobe 1.1s ease-in-out infinite;pointer-events:none"></div>
      `
          : ''
      }
      <div data-heading-el="vehicle" style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;transform:rotate(${initialHeadingDeg.toFixed(1)}deg);will-change:transform">
        <svg width="54" height="54" viewBox="0 0 54 54" fill="none" style="position:absolute;inset:-5px;pointer-events:none">
          <path d="M27 1 L32 8 H22 Z" fill="${chevronColor}" stroke="#442C1B" stroke-width="1" stroke-linejoin="round" />
        </svg>
        <div style="width:42px;height:42px;border-radius:50%;background:#F6EFE2;border:3px solid ${borderColor};display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px ${shadowColor};position:relative">
          ${getMarkerSvgHtml(iconType, borderColor, 24, { directional: true })}
        </div>
      </div>
      ${
        isMoving
          ? `<div style="position:absolute;top:2px;right:2px;width:10px;height:10px;border-radius:50%;background:${borderColor};animation:ping 1s infinite;pointer-events:none;z-index:20"></div>`
          : ''
      }
      ${
        isHalted
          ? `<div class="animate-hazard-strobe" style="position:absolute;top:2px;right:2px;width:11px;height:11px;border-radius:50%;background:#6B2717;border:1.5px solid #F6EFE2;box-shadow:0 0 10px #CC9E4C;pointer-events:none;z-index:20"></div>`
          : ''
      }
    </div>
  `;
}

const tooltipOpts: L.TooltipOptions = {
  direction: 'auto',
  sticky: true,
  offset: [12, 16],
  className: 'custom-tooltip',
  opacity: 0.96,
  permanent: false,
};

const routeTooltipOpts: L.TooltipOptions = {
  direction: 'auto',
  sticky: true,
  offset: [12, 16],
  className: 'custom-tooltip',
  opacity: 0.96,
  permanent: false,
};

type BasemapMode = 'satellite' | 'dark';

export default function GISMap() {
  const {
    state,
    activeScenario,
    openImpactReport,
    engineMode,
    liveSession,
    setPendingCitizenCoord,
    injectLiveBlockage,
  } = useSimulation();

  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<L.Map | null>(null);
  const basemapLayerRef = useRef<L.LayerGroup | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const activeRafIdsRef = useRef<number[]>([]);
  const activeTimeoutsRef = useRef<number[]>([]);
  const autoOpenedIncidentRef = useRef<string | null>(null);
  const lastFittedSignatureRef = useRef<string | null>(null);
  const repositionLabelsRef = useRef<(() => void) | null>(null);
  const openImpactReportRef = useRef(openImpactReport);
  openImpactReportRef.current = openImpactReport;

  const primaryStateRef = useRef<{
    scenarioKey: string;
    pathHash: string;
    distanceM: number;
    bearingDeg: number;
    haltedAtKey: string | null;
  } | null>(null);

  const backupCompletedKeyRef = useRef<string | null>(null);
  const lastRouteRevisionRef = useRef<number>(-1);

  const [mapReady, setMapReady] = useState(false);
  const [hasNonZeroSize, setHasNonZeroSize] = useState(false);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('satellite');
  const [isNarrowMap, setIsNarrowMap] = useState(false);
  const isNarrowMapRef = useRef(false);
  isNarrowMapRef.current = isNarrowMap;

  const [isPlaybackPaused, setIsPlaybackPaused] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const isPlaybackPausedRef = useRef(false);
  isPlaybackPausedRef.current = isPlaybackPaused;
  const playbackSpeedRef = useRef<PlaybackSpeed>(1);
  playbackSpeedRef.current = playbackSpeed;

  const [isCitizenPopoverOpen, setIsCitizenPopoverOpen] = useState(false);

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
      lastFittedSignatureRef.current = null;
      map.remove();
      mapInstance.current = null;
      basemapLayerRef.current = null;
      layerGroupRef.current = null;
      routeLayerRef.current = null;
    };
  }, []);

  // ResizeObserver: invalidates Leaflet tiles smoothly on AI Logs drawer collapse/expand
  // and keeps SlopeDisplacementPanel compact state + label placement synchronized.
  useEffect(() => {
    const container = mapRef.current;
    if (!container || typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    let rafId: number | null = null;
    const syncContainerLayout = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      setIsNarrowMap(w > 0 && w < 680);
      if (w > 0 && h > 0) {
        setHasNonZeroSize(true);
      }
      if (mapInstance.current) {
        mapInstance.current.invalidateSize({ animate: false });
      }
      repositionLabelsRef.current?.();
    };

    const handleResize = () => {
      syncContainerLayout();
      if (rafId === null) {
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          syncContainerLayout();
        });
      }
    };

    syncContainerLayout();
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      ro.disconnect();
    };
  }, [mapReady]);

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

  // Reset auto-open impact report on new scenario/incident
  useEffect(() => {
    autoOpenedIncidentRef.current = null;
    primaryStateRef.current = null;
    backupCompletedKeyRef.current = null;
  }, [activeScenario.id, liveSession.incidentId]);

  // Derive active routes & hazards once so both bounds framing and rendering stay consistent
  const isLive = engineMode === 'live';
  const primaryPath =
    isLive &&
    liveSession.livePrimaryRoute &&
    liveSession.livePrimaryRoute.length >= 2
      ? liveSession.livePrimaryRoute
      : activeScenario.map.primaryRoute.path;

  const alternatePath =
    isLive &&
    liveSession.liveAlternateRoute &&
    liveSession.liveAlternateRoute.length >= 2
      ? (liveSession.activeRouteCoordinates &&
        liveSession.activeRouteCoordinates.length >= 2
          ? liveSession.activeRouteCoordinates
          : liveSession.liveAlternateRoute)
      : activeScenario.map.alternateRoute.path;

  const hazardsToRender =
    isLive && liveSession.injectedHazards.length > 0
      ? liveSession.injectedHazards
      : null;

  const showAlternateRoute =
    state.step >= 4 || (isLive && state.step >= 3 && Boolean(liveSession.liveAlternateRoute));

  const { boundsPoints, boundsSignature } = useMemo(() => {
    const { map } = activeScenario;
    const pts: [number, number][] = [
      map.depot.position,
      ...map.sectors.map((s) => s.position),
      ...primaryPath,
    ];
    if (state.step < 3) {
      pts.push(map.blockingVehicle.position);
    } else if (hazardsToRender) {
      for (const h of hazardsToRender) {
        pts.push(h.position);
      }
    } else {
      pts.push(map.blockingVehicle.crashPosition);
    }
    if (showAlternateRoute && alternatePath.length >= 2) {
      pts.push(...alternatePath);
    }
    if (isLive) {
      for (const rep of liveSession.citizenReports) {
        pts.push([rep.coord[1], rep.coord[0]]);
      }
      if (liveSession.corridorClearance) {
        for (const sec of liveSession.corridorClearance.lac_sectors) {
          pts.push([sec.center_coord[1], sec.center_coord[0]]);
        }
      }
    }

    const hazardSig =
      state.step >= 3
        ? hazardsToRender
          ? hazardsToRender
              .map((h) => `${h.position[0].toFixed(4)},${h.position[1].toFixed(4)}`)
              .join('|')
          : `${map.blockingVehicle.crashPosition[0].toFixed(4)},${map.blockingVehicle.crashPosition[1].toFixed(4)}`
        : '';

    const sig = [
      activeScenario.id,
      state.step >= 3 ? 'blocked' : 'clear',
      showAlternateRoute ? 'alt-on' : 'alt-off',
      hashRouteBounds(primaryPath),
      showAlternateRoute ? hashRouteBounds(alternatePath) : '',
      hazardSig,
      `rev:${liveSession.routeRevision}`,
      `cit:${liveSession.citizenReports.length}`,
      liveSession.corridorClearance ? `clr:${liveSession.corridorClearance.clearance_id}` : '',
    ].join('::');

    return { boundsPoints: pts, boundsSignature: sig };
  }, [
    activeScenario,
    alternatePath,
    hazardsToRender,
    isLive,
    liveSession.citizenReports,
    liveSession.corridorClearance,
    liveSession.routeRevision,
    primaryPath,
    showAlternateRoute,
    state.step,
  ]);

  // Padded fitBounds framing when scenario initializes, blockage occurs, or bypass route arrives
  useEffect(() => {
    const leafletMap = mapInstance.current;
    const container = mapRef.current;
    if (!mapReady || !leafletMap || !container || !hasNonZeroSize) {
      return;
    }
    if (lastFittedSignatureRef.current === boundsSignature) {
      return;
    }

    const bounds = L.latLngBounds(boundsPoints);
    if (!bounds.isValid()) {
      return;
    }

    lastFittedSignatureRef.current = boundsSignature;
    leafletMap.invalidateSize({ animate: false });
    leafletMap.fitBounds(bounds, {
      paddingTopLeft: [84, 88],
      paddingBottomRight: [96, 132],
      maxZoom: activeScenario.id === 'dubai-metro-blue' ? 13 : 15,
      animate: false,
    });
  }, [activeScenario.id, boundsPoints, boundsSignature, hasNonZeroSize, mapReady]);

  // Register imperative Leaflet click listener while hazard inject or citizen pin pick mode is active
  useEffect(() => {
    const map = mapInstance.current;
    if (!mapReady || !map) {
      return undefined;
    }

    const container = map.getContainer();
    const isPickActive =
      engineMode === 'live' &&
      (liveSession.isHazardInjectMode || liveSession.isCitizenPickMode);
    if (!isPickActive) {
      container.style.cursor = '';
      return undefined;
    }

    container.style.cursor = 'crosshair';
    const markerPane = map.getPane('markerPane');
    const tooltipPane = map.getPane('tooltipPane');
    const prevMarkerPe = markerPane?.style.pointerEvents ?? '';
    const prevTooltipPe = tooltipPane?.style.pointerEvents ?? '';
    if (markerPane) markerPane.style.pointerEvents = 'none';
    if (tooltipPane) tooltipPane.style.pointerEvents = 'none';

    function handleMapClick(ev: L.LeafletMouseEvent) {
      if (liveSession.isCitizenPickMode) {
        setPendingCitizenCoord([ev.latlng.lat, ev.latlng.lng]);
        setIsCitizenPopoverOpen(true);
        return;
      }
      void injectLiveBlockage(ev.latlng.lat, ev.latlng.lng);
    }

    map.on('click', handleMapClick);
    return () => {
      container.style.cursor = '';
      if (markerPane) markerPane.style.pointerEvents = prevMarkerPe;
      if (tooltipPane) tooltipPane.style.pointerEvents = prevTooltipPe;
      map.off('click', handleMapClick);
    };
  }, [
    engineMode,
    injectLiveBlockage,
    liveSession.isCitizenPickMode,
    liveSession.isHazardInjectMode,
    mapReady,
    setPendingCitizenCoord,
  ]);

  // Render markers, sectors, live/offline polylines, collision-safe route labels, and RAF vehicle animations
  useEffect(() => {
    activeRafIdsRef.current.forEach(window.cancelAnimationFrame);
    activeRafIdsRef.current = [];
    activeTimeoutsRef.current.forEach(window.clearTimeout);
    activeTimeoutsRef.current = [];

    const leafletMap = mapInstance.current;
    const layers = layerGroupRef.current;
    const routeLayers = routeLayerRef.current;
    if (!mapReady || !leafletMap || !layers || !routeLayers) {
      return undefined;
    }

    let isCancelled = false;
    layers.clearLayers();
    routeLayers.clearLayers();

    if (lastRouteRevisionRef.current !== liveSession.routeRevision) {
      backupCompletedKeyRef.current = null;
      autoOpenedIncidentRef.current = null;
      lastRouteRevisionRef.current = liveSession.routeRevision;
    } else if (state.step < 4) {
      backupCompletedKeyRef.current = null;
    }

    const { map } = activeScenario;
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

    const primaryHazardPos = hazardsToRender
      ? hazardsToRender[hazardsToRender.length - 1].position
      : map.blockingVehicle.crashPosition;

    const computedCrashIdx =
      primaryPath.length >= 2
        ? closestPointIndexOnPolyline(primaryPath, primaryHazardPos)
        : 0;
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

    const primaryArc = buildArcPath(primaryPath);
    const alternateArc = buildArcPath(alternatePath);

    let primaryLabelMarker: L.Marker | null = null;
    let primaryLabelPillText = primaryLabelText;
    let alternateLabelMarker: L.Marker | null = null;
    let alternateLabelPillText = alternateLabelText;

    // ── Primary Route Rendering (Hover-first tooltip, zero permanent billboard) ──
    const cleanPrimaryTitle = formatCleanRouteTitle(primaryLabelText, false);
    const blockedTitle = formatCleanRouteTitle(map.primaryRoute.blockedLabel, false, {
      blocked: true,
    });
    const primaryDistTxt =
      isLive && liveSession.livePrimaryDistanceKm !== null
        ? `${liveSession.livePrimaryDistanceKm.toFixed(2)} km`
        : '';
    const primaryEtaTxt =
      isLive && liveSession.livePrimaryEtaSeconds !== null
        ? `${Math.max(1, Math.round(liveSession.livePrimaryEtaSeconds / 60))} min est.`
        : '';

    if (state.step < 3) {
      L.polyline(primaryPath, {
        color: '#442C1B',
        weight: 10,
        opacity: 0.85,
        lineCap: 'round',
        interactive: false,
      }).addTo(routeLayers);

      L.polyline(primaryPath, {
        className: state.step === 2 ? 'animated-route' : undefined,
        color: '#CC9E4C',
        weight: 4.5,
        opacity: 0.98,
        lineCap: 'round',
        interactive: true,
      })
        .addTo(routeLayers)
        .bindTooltip(
          `<div style="font-family:'Outfit',sans-serif;width:max-content;min-width:160px;max-width:256px;white-space:normal;word-break:normal;overflow-wrap:break-word">
            <div style="font-size:11px;font-weight:900;color:#CC9E4C;text-transform:uppercase;line-height:1.3">${escapeHtmlAttr(cleanPrimaryTitle.replace(/\s*\(Main Route\)$/i, '').trim() ? `Main Route · ${cleanPrimaryTitle.replace(/\s*\(Main Route\)$/i, '').trim()}` : 'Main Route')}</div>
            <div style="font-size:11px;color:#F6EFE2;margin-top:2px;line-height:1.35">${escapeHtmlAttr([primaryDistTxt, primaryEtaTxt].filter(Boolean).join(' · ') || 'Primary rescue road')}</div>
          </div>`,
          routeTooltipOpts
        );
    } else {
      const traversedPath = primaryPath.slice(0, haltIdx + 1);
      if (traversedPath.length >= 2) {
        L.polyline(traversedPath, {
          color: '#EFE4D0',
          weight: 12,
          opacity: 0.82,
          lineCap: 'round',
          interactive: false,
        }).addTo(routeLayers);

        L.polyline(traversedPath, {
          color: '#8B9EA5',
          weight: 5,
          opacity: 0.9,
          lineCap: 'round',
          interactive: false,
        }).addTo(routeLayers);
      }

      const bufferPath = primaryPath.slice(haltIdx, crashIdx + 1);
      if (bufferPath.length >= 2) {
        L.polyline(bufferPath, {
          color: '#CC9E4C',
          weight: 6,
          opacity: 0.95,
          dashArray: '6 6',
          lineCap: 'round',
          interactive: false,
        }).addTo(routeLayers);
      }

      if (hazardsToRender) {
        for (const haz of hazardsToRender) {
          L.circle(haz.position, {
            radius: Math.max(35, Math.min(haz.radiusM, 500)),
            color: '#6B2717',
            weight: 2,
            fillColor: '#6B2717',
            fillOpacity: 0.25,
            dashArray: '4 4',
            interactive: false,
          }).addTo(routeLayers);
        }
      } else {
        L.circle(map.blockingVehicle.crashPosition, {
          radius: 35,
          color: '#6B2717',
          weight: 2,
          fillColor: '#6B2717',
          fillOpacity: 0.25,
          dashArray: '4 4',
          interactive: false,
        }).addTo(routeLayers);
      }

      const severedPath = primaryPath.slice(crashIdx);
      if (severedPath.length >= 2) {
        L.polyline(severedPath, {
          color: '#EFE4D0',
          weight: 12,
          opacity: 0.72,
          lineCap: 'round',
          interactive: false,
        }).addTo(routeLayers);

        const avoidedDesc =
          isLive && liveSession.avoidedCorridors.length > 0
            ? ` · Avoided: ${liveSession.avoidedCorridors.join(', ')}`
            : '';
        L.polyline(severedPath, {
          color: '#6B2717',
          weight: 5,
          opacity: 0.9,
          dashArray: '8 8',
          lineCap: 'round',
          interactive: true,
        })
          .addTo(routeLayers)
          .bindTooltip(
            `<div style="font-family:'Outfit',sans-serif;width:max-content;min-width:160px;max-width:256px;white-space:normal;word-break:normal;overflow-wrap:break-word">
              <div style="font-size:11px;font-weight:900;color:#CC9E4C;text-transform:uppercase;line-height:1.3">${escapeHtmlAttr(blockedTitle)}</div>
              <div style="font-size:11px;color:#F6EFE2;margin-top:2px;line-height:1.35">Main road blocked${escapeHtmlAttr(avoidedDesc)}</div>
            </div>`,
            routeTooltipOpts
          );
      }
    }

    // ── Alternate Route (Live renders proposed bypass at Step >= 3 with hover tooltip only) ──
    if (showAlternateRoute && alternatePath.length >= 2) {
      const altStrokeColor = isAerialRoute
        ? '#8B9EA5'
        : isStagingExtraction
          ? '#B88A3B'
          : '#CC9E4C';
      const altUnderlayColor = '#442C1B';
      const altDash = isAerialRoute
        ? '8 10'
        : isStagingExtraction
          ? '10 8'
          : '12 12';
      const cleanAlt = formatCleanRouteTitle(
        sanitizePlainEnglishDisplayText(alternateLabelText),
        true,
        {
          aerial: isAerialRoute,
          staging: isStagingExtraction,
        }
      );
      const altLabelFull =
        state.step === 3 && !isAerialRoute && !isStagingExtraction
          ? `Proposed · ${cleanAlt}`
          : cleanAlt;
      const altMeta = [
        isLive && liveSession.liveAlternateDistanceKm !== null
          ? `${liveSession.liveAlternateDistanceKm.toFixed(2)} km`
          : '',
        isLive && liveSession.liveAlternateEtaSeconds !== null
          ? `${Math.max(1, Math.round(liveSession.liveAlternateEtaSeconds / 60))} min est.`
          : '',
        isLive && liveSession.blockedEdgesCount > 0
          ? `avoiding ${liveSession.blockedEdgesCount} blocked road ${liveSession.blockedEdgesCount === 1 ? 'segment' : 'segments'}`
          : '',
      ]
        .filter(Boolean)
        .join(' · ');

      L.polyline(alternatePath, {
        color: altUnderlayColor,
        weight: 11,
        opacity: state.step === 3 ? 0.72 : 0.9,
        lineCap: 'round',
        interactive: false,
      }).addTo(routeLayers);

      L.polyline(alternatePath, {
        className: 'animated-route',
        color: altStrokeColor,
        weight: 5,
        opacity: state.step === 3 ? 0.92 : 1,
        lineCap: 'round',
        dashArray: altDash,
        interactive: true,
      })
        .addTo(routeLayers)
        .bindTooltip(
          `<div style="font-family:'Outfit',sans-serif;width:max-content;min-width:160px;max-width:256px;white-space:normal;word-break:normal;overflow-wrap:break-word">
            <div style="font-size:11px;font-weight:900;color:#CC9E4C;text-transform:uppercase;line-height:1.3">${escapeHtmlAttr(altLabelFull)}</div>
            <div style="font-size:11px;color:#F6EFE2;margin-top:2px;line-height:1.35">${escapeHtmlAttr(altMeta || 'Active bypass route')}</div>
          </div>`,
          routeTooltipOpts
        );
    }

    repositionLabelsRef.current = null;
    void primaryLabelMarker;
    void alternateLabelMarker;
    void primaryLabelPillText;
    void alternateLabelPillText;

    // ── Sectors (SVG Markers & Sonar Ripple) ──
    map.sectors.forEach((sector) => {
      const isHazardActive = sector.isHazardZone && state.step >= 1;
      let sectorHtml = '';

      if (isHazardActive) {
        sectorHtml = `
          <div style="position:relative;display:flex;align-items:center;justify-content:center;width:60px;height:60px">
            <div style="position:absolute;width:60px;height:60px;border-radius:50%;border:2.5px solid #6B2717;animation:sonar-ring 2s cubic-bezier(0,0.2,0.8,1) infinite;opacity:0.85"></div>
            <div style="position:absolute;width:90px;height:90px;border-radius:50%;border:1.5px solid #CC9E4C;animation:sonar-ring 2s cubic-bezier(0,0.2,0.8,1) 0.6s infinite;opacity:0.45"></div>
            <div style="width:46px;height:46px;border-radius:50%;background:#F6EFE2;border:3px solid #6B2717;display:flex;align-items:center;justify-content:center;box-shadow:0 0 25px rgba(107,39,23,0.6);cursor:pointer;position:relative;z-index:10">
              ${getMarkerSvgHtml('hazard', '#6B2717', 24)}
            </div>
          </div>`;
      } else if (sector.isHazardZone) {
        const neutralBg = '#F6EFE2';
        const neutralBorder = '#8B9EA5';
        const neutralIcon = '#442C1B';
        sectorHtml = `
          <div style="width:42px;height:42px;border-radius:50%;background:${neutralBg};border:2.5px solid ${neutralBorder};display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(68,44,27,0.18);cursor:pointer">
            ${getMarkerSvgHtml(sector.iconType || 'shield', neutralIcon, 22)}
          </div>`;
      } else {
        const safeBg = '#F6EFE2';
        const safeBorder = '#CC9E4C';
        const safeShadow = 'rgba(204,158,76,0.32)';
        const safeIcon = '#7A5412';
        sectorHtml = `
          <div style="width:42px;height:42px;border-radius:50%;background:${safeBg};border:2.5px solid ${safeBorder};display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px ${safeShadow};cursor:pointer">
            ${getMarkerSvgHtml(sector.iconType || 'shield', safeIcon, 22)}
          </div>`;
      }

      const itemsToShow =
        isHazardActive && sector.hazardTooltipItems
          ? sector.hazardTooltipItems
          : sector.tooltipItems;
      const titleColor = isHazardActive ? '#CC9E4C' : '#E0D0B6';
      const borderTop = isHazardActive
        ? '1px solid rgba(204, 158, 76, 0.4)'
        : '1px solid rgba(139, 158, 165, 0.35)';

      const tooltipContent = `
        <div style="font-family:'Outfit',sans-serif;width:max-content;min-width:180px;max-width:248px;white-space:normal;word-break:normal;overflow-wrap:break-word">
          <div style="font-size:12px;font-weight:900;color:${titleColor};text-transform:uppercase;letter-spacing:1.2px;border-bottom:${borderTop};padding-bottom:6px;margin-bottom:8px">
            ${sector.label}
          </div>
          <div style="display:flex;flex-direction:column;gap:6px">
            ${itemsToShow
              .map(
                (item) => `
              <div style="display:flex;align-items:flex-start;gap:7px;font-size:12px;font-weight:600;color:#F6EFE2">
                <span style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:5px;background:${isHazardActive ? 'rgba(107,39,23,0.45)' : 'rgba(139,158,165,0.22)'};flex-shrink:0;margin-top:1px">
                  ${getMarkerSvgHtml(isHazardActive ? 'hazard' : 'shield', isHazardActive ? '#CC9E4C' : '#8B9EA5', 12)}
                </span>
                <span style="line-height:1.35">${item}</span>
              </div>
            `
              )
              .join('')}
            ${
              isHazardActive && sector.hazardFooter
                ? `<div style="font-size:11px;color:#CC9E4C;margin-top:3px;font-weight:700;display:flex;align-items:center;gap:6px"><span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#6B2717;border:1px solid #CC9E4C;flex-shrink:0"></span><span>${sector.hazardFooter}</span></div>`
                : ''
            }
          </div>
        </div>`;

      L.marker(sector.position, { icon: createIcon(sectorHtml, [60, 60]) })
        .addTo(layers)
        .bindTooltip(tooltipContent, { ...tooltipOpts });

      // Keep strictly 1 permanent incident landmark pill (Dubai Creek Tunnel / Teesta Dam / Sector 4)
      if (sector.isHazardZone) {
        const landmarkTitle =
          activeScenario.id === 'dubai-metro-blue'
            ? 'Dubai Creek Tunnel'
            : activeScenario.id === 'flood-response'
              ? 'Teesta Dam'
              : 'Sector 4';
        L.marker(sector.position, {
          interactive: false,
          icon: L.divIcon({
            html: `<div style="display:inline-flex;align-items:center;width:max-content;pointer-events:none;transform:translate(-50%, 26px);background:rgba(68,44,27,0.92);color:#F6EFE2;border:1px solid rgba(204,158,76,0.75);padding:3px 9px;border-radius:8px;font-size:10px;font-weight:800;font-family:sans-serif;white-space:nowrap;box-shadow:0 3px 10px rgba(44,26,14,0.42)">${escapeHtmlAttr(landmarkTitle)}</div>`,
            className: 'custom-marker',
            iconSize: [0, 0],
            iconAnchor: [0, 0],
          }),
        }).addTo(layers);
      }
    });

    // ── Depot HQ (2nd minimal permanent landmark label) ──
    const depotIconHtml = `
      <div style="width:44px;height:44px;border-radius:50%;background:#F6EFE2;border:2.5px solid #8B9EA5;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 20px rgba(68,44,27,0.28);cursor:pointer">
        ${getMarkerSvgHtml(map.depot.iconType, '#442C1B', 24)}
      </div>
    `;
    L.marker(map.depot.position, { icon: createIcon(depotIconHtml, [44, 44]) })
      .addTo(layers)
      .bindTooltip(
        `
        <div style="font-family:'Outfit',sans-serif;width:max-content;min-width:168px;max-width:240px;white-space:normal;word-break:normal;overflow-wrap:break-word">
          <div style="font-size:12px;font-weight:900;color:#CC9E4C;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${map.depot.tooltipTitle}</div>
          <div style="font-size:12px;font-weight:600;color:#F6EFE2;line-height:1.35">${map.depot.tooltipDescription}</div>
        </div>
      `,
        { ...tooltipOpts }
      );
    const depotPillLabel =
      activeScenario.id === 'dubai-metro-blue'
        ? 'DCD Creek Station'
        : map.depot.label;
    L.marker(map.depot.position, {
      interactive: false,
      icon: L.divIcon({
        html: `<div style="display:inline-flex;align-items:center;width:max-content;pointer-events:none;transform:translate(-50%, 24px);background:rgba(68,44,27,0.92);color:#F6EFE2;border:1px solid rgba(139,158,165,0.75);padding:3px 9px;border-radius:8px;font-size:10px;font-weight:800;font-family:sans-serif;white-space:nowrap;box-shadow:0 3px 10px rgba(44,26,14,0.42)">${escapeHtmlAttr(depotPillLabel)}</div>`,
        className: 'custom-marker',
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      }),
    }).addTo(layers);

    // ── Blocking Vehicle / Live Clicked Hazards (Pin only; details on hover) ──
    if (state.step >= 3 && hazardsToRender) {
      for (const haz of hazardsToRender) {
        const liveCrashHtml = `
          <div style="position:relative;width:54px;height:54px;display:flex;align-items:center;justify-content:center;cursor:pointer">
            <div class="animate-crash-shockwave" style="position:absolute;inset:0;border-radius:50%;background:#6B2717;opacity:0.58"></div>
            <div class="animate-truck-crash" style="width:44px;height:44px;border-radius:50%;background:#F6EFE2;border:3px solid #6B2717;display:flex;align-items:center;justify-content:center;box-shadow:0 0 24px rgba(107,39,23,0.72);position:relative;z-index:10">
              ${getMarkerSvgHtml(map.blockingVehicle.crashIconType, '#6B2717', 24)}
            </div>
          </div>
        `;
        L.marker(haz.position, { icon: createIcon(liveCrashHtml, [54, 54]) })
          .addTo(layers)
          .bindTooltip(
            `
            <div style="font-family:'Outfit',sans-serif;width:max-content;min-width:168px;max-width:248px;white-space:normal;word-break:normal;overflow-wrap:break-word">
              <div style="font-size:12px;font-weight:900;color:#CC9E4C;text-transform:uppercase;letter-spacing:0.8px;margin-bottom:4px">${escapeHtmlAttr(haz.label)}</div>
              <div style="font-size:11px;font-family:sans-serif;color:#F6EFE2;line-height:1.35">Blocked road zone · ${Math.round(haz.radiusM)}m exclusion radius</div>
            </div>
          `,
            { ...tooltipOpts }
          );
      }
    } else if (state.step >= 3) {
      const crashIconHtml = `
        <div style="position:relative;width:54px;height:54px;display:flex;align-items:center;justify-content:center;cursor:pointer">
          <div class="animate-crash-shockwave" style="position:absolute;inset:0;border-radius:50%;background:#6B2717;opacity:0.58"></div>
          <div class="animate-truck-crash" style="width:44px;height:44px;border-radius:50%;background:#F6EFE2;border:3px solid #6B2717;display:flex;align-items:center;justify-content:center;box-shadow:0 0 24px rgba(107,39,23,0.72);position:relative;z-index:10">
            ${getMarkerSvgHtml(map.blockingVehicle.crashIconType, '#6B2717', 24)}
          </div>
        </div>
      `;

      L.marker(map.blockingVehicle.crashPosition, {
        icon: createIcon(crashIconHtml, [62, 62]),
      })
        .addTo(layers)
        .bindTooltip(
          `
          <div style="font-family:'Outfit',sans-serif;width:max-content;min-width:168px;max-width:248px;white-space:normal;word-break:normal;overflow-wrap:break-word">
            <div style="font-size:12px;font-weight:900;color:#CC9E4C;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${map.blockingVehicle.crashTooltipTitle}</div>
            <div style="font-size:12px;font-weight:600;color:#F6EFE2;line-height:1.35">${map.blockingVehicle.crashTooltipDescription}</div>
          </div>
        `,
          { ...tooltipOpts }
        );
    } else {
      const vehicleIconHtml = `
        <div style="width:42px;height:42px;border-radius:50%;background:#F6EFE2;border:2px solid #8B9EA5;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(68,44,27,0.18);cursor:pointer">
          ${getMarkerSvgHtml(map.blockingVehicle.iconType, '#442C1B', 24)}
        </div>
      `;

      L.marker(map.blockingVehicle.position, {
        icon: createIcon(vehicleIconHtml, [42, 42]),
      })
        .addTo(layers)
        .bindTooltip(
          `
          <div style="font-family:'Outfit',sans-serif;width:max-content;min-width:168px;max-width:240px;white-space:normal;word-break:normal;overflow-wrap:break-word">
            <div style="font-size:12px;font-weight:900;color:#E0D0B6;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${map.blockingVehicle.tooltipTitle}</div>
            <div style="font-size:12px;font-weight:600;color:#F6EFE2;line-height:1.35">${map.blockingVehicle.tooltipDescription}</div>
          </div>
        `,
          { ...tooltipOpts }
        );
    }

    // ── Primary Responder (RAF Arc-Length Animator + Directional Heading + Stop-Ring) ──
    const scenarioKey = `${activeScenario.id}:${liveSession.incidentId || 'offline'}`;
    const primaryPathHash = hashRouteBounds(primaryPath);
    const driveToDistM = mapOriginalIndexToArcDistance(
      primaryPath,
      driveToIndex,
      primaryArc
    );
    const haltDistM = mapOriginalIndexToArcDistance(
      primaryPath,
      haltIdx,
      primaryArc
    );
    const haltSample = sampleArcPathAtDistance(primaryArc, haltDistM);
    const haltPosition =
      primaryArc.points.length >= 2 ? haltSample.position : primaryPath[haltIdx] ?? map.depot.position;

    let pBorder = '#8B9EA5';
    let pShadow = 'rgba(68,44,27,0.18)';
    let pChevron = '#442C1B';
    let pStatus = `Standby at ${map.depot.label}`;
    let pColor = '#E0D0B6';

    if (state.step === 2) {
      pBorder = '#8B9EA5';
      pShadow = 'rgba(139,158,165,0.45)';
      pChevron = '#442C1B';
      pStatus = `En route via ${primaryLabelText}`;
      pColor = '#E0D0B6';
    } else if (state.step >= 3) {
      pBorder = '#CC9E4C';
      pShadow = 'rgba(204,158,76,0.55)';
      pChevron = '#6B2717';
      pStatus = 'EMERGENCY BRAKE ENGAGED — Halted safely ahead of hazard';
      pColor = '#CC9E4C';
    }

    const initialPrimaryBearing =
      state.step >= 3
        ? haltSample.bearingDeg
        : primaryArc.segBearings[0] ?? 0;

    const primaryIconType = getArchetypeMeta(
      resolveUnitArchetype(map.primaryResponder.label, map.primaryResponder.iconType)
    ).markerIcon;
    const pIconHtml = buildVehicleMarkerHtml({
      iconType: primaryIconType,
      borderColor: pBorder,
      shadowColor: pShadow,
      chevronColor: pChevron,
      initialHeadingDeg: initialPrimaryBearing,
      isMoving: state.step === 2,
      isHalted: state.step >= 3,
    });

    if (state.step < 2) {
      primaryStateRef.current = null;
    }

    const startPrimaryPos =
      state.step >= 3 ? haltPosition : map.depot.position;
    const primaryMarker = L.marker(startPrimaryPos, {
      icon: createIcon(pIconHtml, [54, 54]),
    }).addTo(layers);

    let primaryHeadingEl: HTMLElement | null = null;
    const setPrimaryHeading = (deg: number) => {
      if (!primaryHeadingEl) {
        primaryHeadingEl =
          (primaryMarker
            .getElement()
            ?.querySelector('[data-heading-el="vehicle"]') as HTMLElement | null) ??
          null;
      }
      if (primaryHeadingEl) {
        primaryHeadingEl.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      }
    };

    if (state.step === 2 && primaryArc.totalLengthM > 0) {
      const primaryGlowTrail = L.polyline([], {
        color: '#8B9EA5',
        weight: 11,
        opacity: 0.34,
        lineCap: 'round',
        interactive: false,
      }).addTo(routeLayers);
      const primaryCoreTrail = L.polyline([], {
        color: '#EFE4D0',
        weight: 4.5,
        opacity: 0.95,
        lineCap: 'round',
        interactive: false,
      }).addTo(routeLayers);

      const durationMs = clamp((driveToDistM / 110) * 1000, 10000, 14000);
      let prevTime = performance.now();
      let virtualElapsedMs = 0;
      let unwrappedHeading = primaryArc.segBearings[0] ?? 0;

      const stepPrimaryDrive = (now: number) => {
        if (isCancelled) return;
        const rawDtMs = Math.min(100, Math.max(1, now - prevTime));
        prevTime = now;
        if (!isPlaybackPausedRef.current) {
          virtualElapsedMs += rawDtMs * playbackSpeedRef.current;
        }
        const dtSec = Math.max(0.001, rawDtMs / 1000);

        const t = clamp(virtualElapsedMs / durationMs, 0, 1);
        const eased = easeTrapezoid(t, 0.14);
        const currDist = driveToDistM * eased;
        const sample = sampleArcPathAtDistance(primaryArc, currDist);

        primaryMarker.setLatLng(sample.position);
        primaryGlowTrail.setLatLngs(sample.traversed);
        primaryCoreTrail.setLatLngs(sample.traversed);

        if (!isPlaybackPausedRef.current) {
          const alpha = 1 - Math.exp(-dtSec * 14);
          unwrappedHeading += shortestAngleDelta(unwrappedHeading, sample.bearingDeg) * alpha;
          setPrimaryHeading(unwrappedHeading);
        }

        primaryStateRef.current = {
          scenarioKey,
          pathHash: primaryPathHash,
          distanceM: currDist,
          bearingDeg: unwrappedHeading,
          haltedAtKey: null,
        };

        if (t < 1) {
          const id = window.requestAnimationFrame(stepPrimaryDrive);
          activeRafIdsRef.current.push(id);
        }
      };

      const id = window.requestAnimationFrame(stepPrimaryDrive);
      activeRafIdsRef.current.push(id);
    } else if (state.step >= 3 && primaryArc.totalLengthM > 0) {
      const haltKey = `${scenarioKey}:${primaryPathHash}:${haltIdx}`;
      const prevPrimary = primaryStateRef.current;
      const alreadyHaltedHere =
        state.step >= 4 &&
        prevPrimary?.haltedAtKey === haltKey;

      if (alreadyHaltedHere) {
        primaryMarker.setLatLng(haltPosition);
        setPrimaryHeading(prevPrimary.bearingDeg);
      } else {
        const defaultBrakeStartM = Math.max(
          0,
          Math.min(driveToDistM, haltDistM * 0.78)
        );
        const startDistM =
          prevPrimary &&
          prevPrimary.scenarioKey === scenarioKey &&
          prevPrimary.pathHash === primaryPathHash &&
          prevPrimary.distanceM <= haltDistM
            ? prevPrimary.distanceM
            : defaultBrakeStartM;

        const brakeGlowTrail = L.polyline([], {
          color: '#CC9E4C',
          weight: 10,
          opacity: 0.32,
          lineCap: 'round',
          interactive: false,
        }).addTo(routeLayers);
        const brakeCoreTrail = L.polyline([], {
          color: '#E5BC6E',
          weight: 4,
          opacity: 0.9,
          lineCap: 'round',
          interactive: false,
        }).addTo(routeLayers);

        const brakeSpanM = Math.max(0, haltDistM - startDistM);
        const brakeDurationMs = brakeSpanM < 5 ? 450 : clamp(850 + brakeSpanM * 0.8, 900, 1500);
        const startTime = performance.now();
        let prevTime = startTime;
        let unwrappedHeading =
          prevPrimary &&
          prevPrimary.scenarioKey === scenarioKey &&
          prevPrimary.pathHash === primaryPathHash
            ? prevPrimary.bearingDeg
            : sampleArcPathAtDistance(primaryArc, startDistM).bearingDeg;

        // Place at initial braking coordinate on frame 0
        const initBrakeSample = sampleArcPathAtDistance(primaryArc, startDistM);
        primaryMarker.setLatLng(initBrakeSample.position);
        setPrimaryHeading(unwrappedHeading);

        const stepPrimaryBrake = (now: number) => {
          if (isCancelled) return;
          const dtSec = Math.max(0.001, (now - prevTime) / 1000);
          prevTime = now;

          const t = clamp((now - startTime) / brakeDurationMs, 0, 1);
          const eased = easeOutCubic(t);
          const currDist = startDistM + (haltDistM - startDistM) * eased;
          const sample = sampleArcPathAtDistance(primaryArc, currDist);

          primaryMarker.setLatLng(sample.position);
          brakeGlowTrail.setLatLngs(sample.traversed);
          brakeCoreTrail.setLatLngs(sample.traversed);

          const alpha = 1 - Math.exp(-dtSec * 14);
          unwrappedHeading += shortestAngleDelta(unwrappedHeading, sample.bearingDeg) * alpha;
          setPrimaryHeading(unwrappedHeading);

          primaryStateRef.current = {
            scenarioKey,
            pathHash: primaryPathHash,
            distanceM: currDist,
            bearingDeg: unwrappedHeading,
            haltedAtKey: t >= 1 ? haltKey : null,
          };

          if (t < 1) {
            const id = window.requestAnimationFrame(stepPrimaryBrake);
            activeRafIdsRef.current.push(id);
          } else {
            primaryMarker.setLatLng(haltPosition);
          }
        };

        const id = window.requestAnimationFrame(stepPrimaryBrake);
        activeRafIdsRef.current.push(id);
      }
    }

    primaryMarker.bindTooltip(
      `
      <div style="font-family:'Outfit',sans-serif;width:max-content;min-width:168px;max-width:248px;white-space:normal;word-break:normal;overflow-wrap:break-word">
        <div style="font-size:12px;font-weight:900;color:${pColor};text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${map.primaryResponder.label}</div>
        <div style="font-size:12px;font-weight:600;color:#F6EFE2;line-height:1.35">${pStatus}</div>
      </div>
    `,
      { ...tooltipOpts }
    );

    // ── Backup Responder (Universal 8-Type Archetype Classifier + RAF Animator) ──
    const resolvedResponder = resolveLiveResponderState(activeScenario, liveSession);
    const activeUnitMetaObj = liveSession.fleetManifest.find(
      (u) =>
        (resolvedResponder.activeUnitId && u.unit_id === resolvedResponder.activeUnitId) ||
        u.name.toLowerCase() === resolvedResponder.activeResponderLabel.toLowerCase()
    );
    const backupArchetype = resolveUnitArchetype(
      isLive
        ? resolvedResponder.activeResponderLabel
        : map.backupResponder.label,
      activeUnitMetaObj?.category ?? map.backupResponder.iconType,
      activeUnitMetaObj?.unit_id
    );
    const backupIconType = isAerialRoute
      ? backupArchetype === 'drone'
        ? 'drone'
        : 'helicopter'
      : isStagingExtraction && backupArchetype === 'helicopter'
        ? activeScenario.id === 'flood-response'
          ? 'boat'
          : 'ambulance'
        : getArchetypeMeta(backupArchetype).markerIcon;

    const bBorder =
      state.step >= 4
        ? isAerialRoute
          ? '#8B9EA5'
          : isStagingExtraction
            ? '#B88A3B'
            : '#CC9E4C'
        : '#8B9EA5';
    const bShadow =
      state.step >= 4
        ? isAerialRoute
          ? 'rgba(139,158,165,0.5)'
          : 'rgba(204,158,76,0.48)'
        : 'rgba(68,44,27,0.14)';
    const bTrailGlow = isAerialRoute
      ? '#8B9EA5'
      : isStagingExtraction
        ? '#B88A3B'
        : '#CC9E4C';
    const bTrailCore = isAerialRoute
      ? '#E0D0B6'
      : '#E5BC6E';
    const isBackupActive = state.step >= 4;

    const initialBackupHeading = alternateArc.segBearings[0] ?? 0;
    const bIconHtml = buildVehicleMarkerHtml({
      iconType: backupIconType,
      borderColor: bBorder,
      shadowColor: bShadow,
      chevronColor: bBorder,
      initialHeadingDeg: initialBackupHeading,
      isMoving: isBackupActive,
      isHalted: false,
    });

    const backupMarker = L.marker(map.depot.position, {
      icon: createIcon(bIconHtml, [54, 54]),
    }).addTo(layers);

    let backupHeadingEl: HTMLElement | null = null;
    const setBackupHeading = (deg: number) => {
      if (!backupHeadingEl) {
        backupHeadingEl =
          (backupMarker
            .getElement()
            ?.querySelector('[data-heading-el="vehicle"]') as HTMLElement | null) ??
          null;
      }
      if (backupHeadingEl) {
        backupHeadingEl.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      }
    };

    if (state.step >= 4 && alternatePath.length >= 2 && alternateArc.totalLengthM > 0) {
      const altPathHash = hashRouteBounds(alternatePath);
      const backupRunKey = `${scenarioKey}:r${liveSession.routeRevision}:${altPathHash}`;

      const backupGlowTrail = L.polyline([], {
        color: bTrailGlow,
        weight: 12,
        opacity: 0.32,
        lineCap: 'round',
        interactive: false,
      }).addTo(routeLayers);
      const backupCoreTrail = L.polyline([], {
        color: bTrailCore,
        weight: 4.5,
        opacity: 0.96,
        lineCap: 'round',
        interactive: false,
      }).addTo(routeLayers);

      if (backupCompletedKeyRef.current === backupRunKey) {
        const finalPos = alternatePath[alternatePath.length - 1];
        const finalHeading =
          alternateArc.segBearings[alternateArc.segBearings.length - 1] ?? initialBackupHeading;
        backupMarker.setLatLng(finalPos);
        backupGlowTrail.setLatLngs(alternateArc.points);
        backupCoreTrail.setLatLngs(alternateArc.points);
        setBackupHeading(finalHeading);
        if (autoOpenedIncidentRef.current !== scenarioKey) {
          const to = window.setTimeout(() => {
            autoOpenedIncidentRef.current = scenarioKey;
            openImpactReportRef.current();
          }, 900);
          activeTimeoutsRef.current.push(to);
        }
      } else {
        const speedMps = isAerialRoute ? 120 : 220;
        const durationMs = clamp(
          (alternateArc.totalLengthM / speedMps) * 1000,
          isAerialRoute ? 12000 : 16000,
          isAerialRoute ? 16000 : 22000
        );
        let prevTime = performance.now();
        let virtualElapsedMs = 0;
        let unwrappedHeading = initialBackupHeading;

        const stepBackupDispatch = (now: number) => {
          if (isCancelled) return;
          const rawDtMs = Math.min(100, Math.max(1, now - prevTime));
          prevTime = now;
          if (!isPlaybackPausedRef.current) {
            virtualElapsedMs += rawDtMs * playbackSpeedRef.current;
          }
          const dtSec = Math.max(0.001, rawDtMs / 1000);

          const t = clamp(virtualElapsedMs / durationMs, 0, 1);
          const eased = easeTrapezoid(t, 0.12);
          const currDist = alternateArc.totalLengthM * eased;
          const sample = sampleArcPathAtDistance(alternateArc, currDist);

          backupMarker.setLatLng(sample.position);
          backupGlowTrail.setLatLngs(sample.traversed);
          backupCoreTrail.setLatLngs(sample.traversed);

          if (!isPlaybackPausedRef.current) {
            const alpha = 1 - Math.exp(-dtSec * 14);
            unwrappedHeading += shortestAngleDelta(unwrappedHeading, sample.bearingDeg) * alpha;
            setBackupHeading(unwrappedHeading);
          }

          if (t < 1) {
            const id = window.requestAnimationFrame(stepBackupDispatch);
            activeRafIdsRef.current.push(id);
          } else {
            backupMarker.setLatLng(alternatePath[alternatePath.length - 1]);
            backupGlowTrail.setLatLngs(alternateArc.points);
            backupCoreTrail.setLatLngs(alternateArc.points);
            backupCompletedKeyRef.current = backupRunKey;

            if (autoOpenedIncidentRef.current !== scenarioKey) {
              const to = window.setTimeout(() => {
                autoOpenedIncidentRef.current = scenarioKey;
                openImpactReportRef.current();
              }, 1400);
              activeTimeoutsRef.current.push(to);
            }
          }
        };

        const id = window.requestAnimationFrame(stepBackupDispatch);
        activeRafIdsRef.current.push(id);
      }
    }

    // ── Live Fleet Sync (Compact Icon Markers — full unit details on hover) ──
    if (isLive && liveSession.fleetManifest.length > 0) {
      const { stuckUnits: stuckFleet, newlyDeployedUnits: addedFleet } =
        resolveLiveResponderState(activeScenario, liveSession);
      stuckFleet.forEach((unit, idx) => {
        const frac = clamp(0.24 + idx * 0.14, 0.12, 0.78);
        const pos =
          primaryArc.points.length >= 2
            ? sampleArcPathAtFraction(primaryArc, frac).position
            : haltPosition;
        const stuckIcon = getArchetypeMeta(
          resolveUnitArchetype(unit.name, unit.category, unit.unit_id)
        ).markerIcon;
        const stuckHtml = `
          <div data-testid="map-stuck-marker" style="width:34px;height:34px;border-radius:50%;background:#F6EFE2;border:3px solid #6B2717;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(107,39,23,0.52);cursor:pointer">
            ${getMarkerSvgHtml(stuckIcon, '#6B2717', 18)}
          </div>
        `;
        L.marker(pos, { icon: createIcon(stuckHtml, [34, 34]) })
          .addTo(layers)
          .bindTooltip(
            `<div style="font-family:'Outfit',sans-serif;width:max-content;min-width:168px;max-width:240px;white-space:normal;word-break:normal;overflow-wrap:break-word">
              <div style="font-size:12px;font-weight:900;color:#CC9E4C;text-transform:uppercase">${escapeHtmlAttr(unit.name)} (${escapeHtmlAttr(unit.unit_id)})</div>
              <div style="font-size:11px;font-weight:700;color:#F6EFE2;margin-top:3px">Status: Unavailable / Stuck</div>
              <div style="font-size:11px;color:#E0D0B6;margin-top:2px">${escapeHtmlAttr(unit.reason || 'Excluded by commander directive')}</div>
            </div>`,
            { ...tooltipOpts }
          );
      });

      addedFleet.forEach((unit, idx) => {
        const targetArc = alternateArc.points.length >= 2 ? alternateArc : primaryArc;
        const frac = clamp(0.18 + idx * 0.14, 0.1, 0.72);
        const pos =
          targetArc.points.length >= 2
            ? sampleArcPathAtFraction(targetArc, frac).position
            : map.depot.position;
        const addedArchetype = resolveUnitArchetype(unit.name, unit.category, unit.unit_id);
        const addedIcon = getArchetypeMeta(addedArchetype).markerIcon;
        const addedHtml = `
          <div data-testid="map-newly-deployed-marker" style="width:38px;height:38px;border-radius:50%;background:#442C1B;border:3px solid #CC9E4C;display:flex;align-items:center;justify-content:center;box-shadow:0 0 18px rgba(204,158,76,0.65);cursor:pointer">
            ${getMarkerSvgHtml(addedIcon, '#CC9E4C', 20)}
          </div>
        `;
        L.marker(pos, { icon: createIcon(addedHtml, [38, 38]) })
          .addTo(layers)
          .bindTooltip(
            `<div style="font-family:'Outfit',sans-serif;width:max-content;min-width:168px;max-width:248px;white-space:normal;word-break:normal;overflow-wrap:break-word">
              <div style="font-size:12px;font-weight:900;color:#CC9E4C;text-transform:uppercase">${escapeHtmlAttr(unit.name)} (${escapeHtmlAttr(unit.unit_id)})</div>
              <div style="font-size:11px;font-weight:700;color:#F6EFE2;margin-top:3px">Newly Deployed · ${escapeHtmlAttr(getArchetypeMeta(addedArchetype).label)}</div>
              <div style="font-size:11px;color:#E0D0B6;margin-top:2px">${escapeHtmlAttr(unit.reason || 'Mobilized via commander instruction')}</div>
            </div>`,
            { ...tooltipOpts }
          );
      });
    }

    // ── Agent #6 CitizenIntel Pins (Pin only; full report on hover) ──
    if (isLive && liveSession.pendingCitizenCoord) {
      const pendingPos = liveSession.pendingCitizenCoord;
      const pendingHtml = `
        <div data-testid="map-citizen-pending-pin" style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center">
          <div style="width:32px;height:32px;border-radius:50%;background:#CC9E4C;border:2.5px solid #442C1B;display:flex;align-items:center;justify-content:center;box-shadow:0 0 14px rgba(204,158,76,0.65)">
            ${getMarkerSvgHtml('hazard', '#442C1B', 16)}
          </div>
        </div>
      `;
      L.marker(pendingPos, {
        interactive: false,
        icon: createIcon(pendingHtml, [44, 44]),
      }).addTo(layers);
    }

    if (isLive && liveSession.citizenReports.length > 0) {
      for (const rep of liveSession.citizenReports) {
        const repLatLng: [number, number] = [rep.coord[1], rep.coord[0]];
        const isHit = rep.corridor_impacted;
        const isVerified = rep.verified ?? rep.status_label !== 'UNVERIFIED_NOISE';
        const confPct = Math.round((rep.confidence_score ?? 0.85) * 100);
        const hazardLabel = (rep.hazard_type ?? 'vehicle_obstruction').replace(/_/g, ' ').toUpperCase();
        const pinBg = !isVerified ? '#442C1B' : isHit ? '#6B2717' : '#442C1B';
        const pinBorder = !isVerified ? '#8B9EA5' : '#CC9E4C';
        const verifyPill = isVerified
          ? `<span style="background:#CC9E4C;color:#442C1B;padding:1px 5px;border-radius:4px;font-weight:900">VERIFIED · ${confPct}%</span>`
          : `<span style="background:#8B9EA5;color:#442C1B;padding:1px 5px;border-radius:4px;font-weight:900">UNVERIFIED · ${confPct}%</span>`;
        const signalsLine =
          rep.corroborating_signals && rep.corroborating_signals.length > 0
            ? `<div style="font-size:9px;color:#E0D0B6;margin-top:4px">Signals: ${escapeHtmlAttr(rep.corroborating_signals.slice(0, 3).join(' · '))}</div>`
            : '';
        const citHtml = `
          <div data-testid="map-citizen-report-marker" style="width:34px;height:34px;border-radius:50%;background:${pinBg};border:2.5px solid ${pinBorder};display:flex;align-items:center;justify-content:center;box-shadow:0 4px 16px rgba(107,39,23,0.45);cursor:pointer">
            ${getMarkerSvgHtml('hazard', '#F6EFE2', 17)}
          </div>
        `;
        L.marker(repLatLng, { icon: createIcon(citHtml, [34, 34]) })
          .addTo(layers)
          .bindTooltip(
            `<div style="font-family:'Outfit',sans-serif;width:max-content;min-width:190px;max-width:254px;white-space:normal;word-break:normal;overflow-wrap:break-word">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;font-size:10px;font-weight:900;color:#CC9E4C;text-transform:uppercase;letter-spacing:0.6px">
                <span>${escapeHtmlAttr(rep.channel_source)}</span>
                ${verifyPill}
              </div>
              <div style="font-size:10px;font-weight:800;color:${isHit ? '#E5BC6E' : '#8B9EA5'};margin-top:3px">${escapeHtmlAttr(hazardLabel)} · ${escapeHtmlAttr(rep.status_label)} · ${rep.distance_to_route_m.toFixed(0)}m</div>
              <div style="font-size:11px;font-weight:600;color:#F6EFE2;line-height:1.35;margin-top:4px">${escapeHtmlAttr(rep.sanitized_report)}</div>
              ${signalsLine}
            </div>`,
            { ...tooltipOpts }
          );
      }
    }

    // ── Agent #7 CorridorClearance Overlays (Translucent Rings Only; Zone Details on Hover) ──
    if (
      isLive &&
      liveSession.corridorClearance &&
      (state.step >= 4 || liveSession.backendStatus === 'RESOLVED')
    ) {
      const clearance = liveSession.corridorClearance;
      clearance.lac_sectors.forEach((sec, idx) => {
        const centerLatLng: [number, number] = [sec.center_coord[1], sec.center_coord[0]];
        const zoneLabel = formatPublicAlertZoneLabel(idx);
        const channelListHtml = clearance.clearance_channels
          .slice(0, 3)
          .map((ch) => `<div style="font-size:10px;color:#E0D0B6">· ${escapeHtmlAttr(ch.agency)} (${escapeHtmlAttr(ch.status)})</div>`)
          .join('');
        const zoneTooltipHtml = `<div style="font-family:'Outfit',sans-serif;width:max-content;min-width:180px;max-width:248px;white-space:normal;word-break:normal;overflow-wrap:break-word">
          <div style="font-size:11px;font-weight:900;color:#CC9E4C;text-transform:uppercase">${escapeHtmlAttr(zoneLabel)} · ${escapeHtmlAttr(sec.sector_name)}</div>
          <div style="font-size:10px;font-weight:700;color:#F6EFE2;margin:3px 0">Corridor Traffic &amp; Public Alerts Active</div>
          ${channelListHtml}
        </div>`;

        L.circle(centerLatLng, {
          radius: Math.max(260, Math.min(sec.radius_m, 1100)),
          color: '#8B9EA5',
          weight: 2,
          opacity: 0.72,
          fillColor: '#8B9EA5',
          fillOpacity: 0.1,
          dashArray: '6 6',
          interactive: true,
        })
          .addTo(routeLayers)
          .bindTooltip(zoneTooltipHtml, routeTooltipOpts);

        const jLatLng: [number, number] = [sec.junction_coord[1], sec.junction_coord[0]];
        const pulseHtml = `
          <div data-testid="map-preemption-pulse" style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;cursor:pointer">
            <div class="animate-preemption-ring" style="position:absolute;inset:0;border-radius:50%;border:2px solid #CC9E4C;background:rgba(204,158,76,0.22)"></div>
            <div style="width:14px;height:14px;border-radius:50%;background:#442C1B;border:2.5px solid #CC9E4C;box-shadow:0 0 12px rgba(204,158,76,0.75);position:relative;z-index:2"></div>
          </div>
        `;
        L.marker(jLatLng, { icon: createIcon(pulseHtml, [28, 28]) })
          .addTo(layers)
          .bindTooltip(zoneTooltipHtml, { ...tooltipOpts });
      });
    }

    const backupTitle =
      isLive && liveSession.liveResponderUnitLabel
        ? liveSession.liveResponderUnitLabel
        : isAerialRoute
          ? 'Aerial Extraction Unit (180 km/h)'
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
          ? '#8B9EA5'
          : '#CC9E4C'
        : '#E0D0B6';

    backupMarker.bindTooltip(
      `
      <div style="font-family:'Outfit',sans-serif;width:max-content;min-width:168px;max-width:248px;white-space:normal;word-break:normal;overflow-wrap:break-word">
        <div style="font-size:12px;font-weight:900;color:${bColor};text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${backupTitle}</div>
        <div style="font-size:12px;font-weight:600;color:#F6EFE2;line-height:1.35">${bStatus}</div>
      </div>
    `,
      { ...tooltipOpts }
    );

    return () => {
      isCancelled = true;
      repositionLabelsRef.current = null;
      activeRafIdsRef.current.forEach(window.cancelAnimationFrame);
      activeRafIdsRef.current = [];
      activeTimeoutsRef.current.forEach(window.clearTimeout);
      activeTimeoutsRef.current = [];
    };
  }, [
    state.step,
    activeScenario,
    mapReady,
    engineMode,
    liveSession.incidentId,
    liveSession.routeRevision,
    liveSession.activeRouteCoordinates,
    liveSession.livePrimaryRoute,
    liveSession.livePrimaryRouteLabel,
    liveSession.livePrimaryDistanceKm,
    liveSession.livePrimaryEtaSeconds,
    liveSession.liveAlternateRoute,
    liveSession.liveAlternateRouteLabel,
    liveSession.liveAlternateDistanceKm,
    liveSession.liveAlternateEtaSeconds,
    liveSession.blockedEdgesCount,
    liveSession.liveRouteMode,
    liveSession.liveContingencyType,
    liveSession.liveResponderUnitLabel,
    liveSession.injectedHazards,
    liveSession.fleetManifest,
    liveSession.avoidedCorridors,
    liveSession.citizenReports,
    liveSession.corridorClearance,
    liveSession.pendingCitizenCoord,
    liveSession.backendStatus,
  ]);

  const activeRoutePath =
    isLive &&
    liveSession.liveAlternateRoute &&
    liveSession.liveAlternateRoute.length >= 2
      ? liveSession.liveAlternateRoute
      : primaryPath;

  const basemapToggleControls = (
    <div
      data-testid="map-layer-toggle"
      className="inline-flex items-center gap-0.5 pointer-events-auto select-none"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <Layers className="w-3 h-3 text-[var(--re-dark-accent)] ml-1.5 mr-0.5 shrink-0" />
      <button
        type="button"
        data-testid="basemap-satellite-btn"
        aria-pressed={basemapMode === 'satellite'}
        onClick={() => setBasemapMode('satellite')}
        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black tracking-wider uppercase transition-all cursor-pointer ${
          basemapMode === 'satellite'
            ? 're-btn-accent shadow-sm'
            : 'text-[var(--re-map-hud-fg)]/80 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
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
            ? 're-btn-accent shadow-sm'
            : 'text-[var(--re-map-hud-fg)]/80 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
        }`}
      >
        Dark Tactical
      </button>
    </div>
  );

  return (
    <div className="absolute inset-0 w-full h-full overflow-hidden font-mono text-[var(--re-ink)] bg-[var(--re-dark-bg)]">
      <div
        ref={mapRef}
        className="absolute inset-0 w-full h-full z-0 rounded-2xl"
      />

      <MapHudOverlays
        isNarrowMap={isNarrowMap}
        topLeftControls={basemapToggleControls}
        activeRoutePath={activeRoutePath}
        isCitizenPopoverOpen={isCitizenPopoverOpen}
        onSetCitizenPopoverOpen={setIsCitizenPopoverOpen}
        isPlaybackPaused={isPlaybackPaused}
        onTogglePlaybackPaused={() => setIsPlaybackPaused((prev) => !prev)}
        playbackSpeed={playbackSpeed}
        onSetPlaybackSpeed={setPlaybackSpeed}
      />
    </div>
  );
}
