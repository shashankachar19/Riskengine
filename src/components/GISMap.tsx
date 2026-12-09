import { useEffect, useMemo, useRef, useState } from 'react';
import { useSimulation } from '../store/SimContext';
import { getDefaultChannelForSite } from '../utils/citizenFeedAdapter';
import { getMarkerSvgHtml, type MarkerIconType } from './icons/SvgIcons';
import { closestPointIndexOnPolyline } from '../utils/geo';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Crosshair,
  Gauge,
  Layers,
  MapPin,
  Megaphone,
  Minimize2,
  Maximize2,
  Pause,
  Play,
  Radio,
  RadioTower,
  Send,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';

function escapeHtmlAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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
          className="flex items-center gap-2 px-2.5 py-1.5 bg-[var(--re-surface)] backdrop-blur-xl rounded-xl shadow-[0_10px_24px_rgba(44,26,14,0.22)] border border-[var(--re-border)] hover:border-[var(--re-danger-border)] transition-all cursor-pointer group"
          title="Click to expand telemetry panel"
        >
          <div className="flex items-center gap-1.5">
            <Radio className="w-3 h-3 text-[var(--re-danger-text)] shrink-0" />
            <span className="text-[10px] font-black tracking-wider text-[var(--re-danger-text)] uppercase truncate max-w-[100px]">
              {title}
            </span>
            <span className="w-1.5 h-1.5 bg-[var(--re-danger)] rounded-full animate-pulse" />
          </div>

          <div className="flex items-center bg-[var(--re-danger-soft)] px-1.5 py-0.5 rounded border border-[var(--re-danger-border)] text-[10px] font-mono font-black text-[var(--re-danger-text)]">
            <span>{latestReading}</span>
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
          <span className="text-[10px] font-black tracking-wider text-[var(--re-danger-text)] uppercase truncate">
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
        <div className="text-[9px] font-bold text-[var(--re-ink-muted)] uppercase tracking-wider mb-1 flex items-center justify-between gap-1">
          <span className="truncate">{sensorId.toUpperCase()}</span>
          <span className="text-[9px] font-mono re-pill-accent px-1 py-0.2 rounded border font-black shrink-0">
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
                <span className="font-mono font-bold text-[var(--re-ink-muted)] tracking-tight text-[9px] shrink-0">
                  {getRealisticTime(r.offsetMin ?? 0, i)}
                </span>

                <div className="flex items-center gap-1 min-w-0">
                  <div className="w-11 bg-[var(--re-surface-alt)] rounded-full h-1.5 overflow-hidden border border-[var(--re-border-subtle)] shrink-0">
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

        <div className="mt-1.5 pt-1 border-t border-[var(--re-border-subtle)] text-[9px] font-black text-[var(--re-danger-text)] uppercase tracking-wider flex items-start gap-1 leading-tight">
          <span className="w-1.5 h-1.5 bg-[var(--re-danger)] rounded-full animate-pulse shrink-0 mt-0.5" />
          <span className="line-clamp-2">{footer.toUpperCase()}</span>
        </div>
      </div>
    </div>
  );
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
        <div style="position:absolute;top:-28px;left:50%;transform:translateX(-50%);background:linear-gradient(135deg,#6B2717,#442C1B);color:#F6EFE2;font-size:9px;font-weight:900;padding:2px 8px;border-radius:6px;white-space:nowrap;letter-spacing:0.8px;font-family:monospace;box-shadow:0 3px 12px rgba(68,44,27,0.55);border:1px solid #CC9E4C;z-index:30;pointer-events:none">
          STOPPED (BUFFER)
        </div>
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
    authRole,
    missionStarted,
    liveSession,
    toggleHazardInjectMode,
    toggleCitizenPickMode,
    setPendingCitizenCoord,
    toggleAutoFeed,
    submitLiveCitizenReport,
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

  const [mapReady, setMapReady] = useState(false);
  const [hasNonZeroSize, setHasNonZeroSize] = useState(false);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('satellite');
  const [isNarrowMap, setIsNarrowMap] = useState(false);
  const isNarrowMapRef = useRef(false);
  isNarrowMapRef.current = isNarrowMap;

  const [isPlaybackPaused, setIsPlaybackPaused] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.5 | 1 | 2 | 4>(1);
  const isPlaybackPausedRef = useRef(false);
  isPlaybackPausedRef.current = isPlaybackPaused;
  const playbackSpeedRef = useRef<0.5 | 1 | 2 | 4>(1);
  playbackSpeedRef.current = playbackSpeed;

  const [isCitizenPopoverOpen, setIsCitizenPopoverOpen] = useState(false);
  const [citizenReportText, setCitizenReportText] = useState('');
  const [citizenContactInput, setCitizenContactInput] = useState('');
  const [citizenRadiusM, setCitizenRadiusM] = useState(120);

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

  // Reset auto-open impact report & Citizen Intel UI state on new scenario/incident
  useEffect(() => {
    autoOpenedIncidentRef.current = null;
    primaryStateRef.current = null;
    backupCompletedKeyRef.current = null;
    setIsCitizenPopoverOpen(false);
    setCitizenReportText('');
    setCitizenContactInput('');
  }, [activeScenario.id, liveSession.incidentId]);

  useEffect(() => {
    if (state.showApprovalModal || state.showImpactReport || state.step >= 4) {
      setIsCitizenPopoverOpen(false);
    }
  }, [state.showApprovalModal, state.showImpactReport, state.step]);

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
      ? liveSession.liveAlternateRoute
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
      paddingTopLeft: [48, 108],
      paddingBottomRight: [48, 96],
      maxZoom: 15,
      animate: true,
    });
  }, [boundsPoints, boundsSignature, hasNonZeroSize, mapReady]);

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

    if (state.step < 4) {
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

    // ── Primary Route Rendering ──
    if (state.step < 3) {
      L.polyline(primaryPath, {
        color: '#F6EFE2',
        weight: 12,
        opacity: 0.85,
        lineCap: 'round',
      }).addTo(routeLayers);

      L.polyline(primaryPath, {
        className: state.step === 2 ? 'animated-route' : undefined,
        color: '#8B9EA5',
        weight: 5,
        opacity: 0.95,
        lineCap: 'round',
      }).addTo(routeLayers);

      const initialMid =
        primaryArc.points.length >= 2
          ? sampleArcPathAtFraction(primaryArc, 0.5).position
          : map.primaryRoute.labelPosition;

      primaryLabelPillText = primaryLabelText;
      primaryLabelMarker = L.marker(initialMid, {
        interactive: false,
        icon: L.divIcon({
          html: `<div class="route-vector-pill" style="pointer-events:none;background:#F6EFE2;color:#442C1B;border:2px solid #8B9EA5;padding:5px 14px;border-radius:20px;font-size:12px;font-weight:900;letter-spacing:0.8px;font-family:monospace;box-shadow:0 4px 15px rgba(68,44,27,0.2)">${primaryLabelText}</div>`,
          className: 'custom-marker route-vector-marker',
        }),
      }).addTo(routeLayers);
    } else {
      const traversedPath = primaryPath.slice(0, haltIdx + 1);
      if (traversedPath.length >= 2) {
        L.polyline(traversedPath, {
          color: '#EFE4D0',
          weight: 12,
          opacity: 0.82,
          lineCap: 'round',
        }).addTo(routeLayers);

        L.polyline(traversedPath, {
          color: '#8B9EA5',
          weight: 5,
          opacity: 0.9,
          lineCap: 'round',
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
        }).addTo(routeLayers);
      }

      const severedPath = primaryPath.slice(crashIdx);
      if (severedPath.length >= 2) {
        L.polyline(severedPath, {
          color: '#EFE4D0',
          weight: 12,
          opacity: 0.72,
          lineCap: 'round',
        }).addTo(routeLayers);

        L.polyline(severedPath, {
          color: '#6B2717',
          weight: 5,
          opacity: 0.9,
          dashArray: '8 8',
          lineCap: 'round',
        }).addTo(routeLayers);
      }

      const blockedMid =
        primaryArc.points.length >= 2
          ? sampleArcPathAtFraction(primaryArc, 0.5).position
          : map.primaryRoute.labelPosition;

      primaryLabelPillText = map.primaryRoute.blockedLabel;
      primaryLabelMarker = L.marker(blockedMid, {
        interactive: false,
        icon: L.divIcon({
          html: `<div class="route-vector-pill" style="pointer-events:none;background:#6B2717;color:#F6EFE2;border:2px solid #CC9E4C;padding:5px 14px;border-radius:20px;font-size:11px;font-weight:900;letter-spacing:0.8px;font-family:monospace;box-shadow:0 4px 15px rgba(68,44,27,0.35)">${map.primaryRoute.blockedLabel}</div>`,
          className: 'custom-marker route-vector-marker',
        }),
      }).addTo(routeLayers);
    }

    // ── Alternate Route (Live renders proposed bypass at Step >= 3 so reject_replan updates visibly) ──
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
      const altPillBg = '#F6EFE2';
      const altPillFg = '#442C1B';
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

      const altMid =
        alternateArc.points.length >= 2
          ? sampleArcPathAtFraction(alternateArc, 0.5).position
          : map.alternateRoute.labelPosition;

      alternateLabelPillText = altLabelFull;
      alternateLabelMarker = L.marker(altMid, {
        interactive: false,
        icon: L.divIcon({
          html: `<div class="route-vector-pill" style="pointer-events:none;background:${altPillBg};color:${altPillFg};border:2px solid ${altStrokeColor};padding:4px 12px;border-radius:16px;font-size:11px;font-weight:900;letter-spacing:0.6px;font-family:monospace;box-shadow:0 4px 15px rgba(0,0,0,0.28)">${altLabelFull}</div>`,
          className: 'custom-marker route-vector-marker',
        }),
      }).addTo(routeLayers);
    }

    // ── Collision-Safe Route Capsule Placement & Viewport Sync ──
    const repositionLabels = () => {
      if (isCancelled) return;
      const containerSize = leafletMap.getSize();
      const W = containerSize.x;
      const H = containerSize.y;

      const markerObstacles: ScreenBox[] = [];
      const addMarkerObstacle = (pos: [number, number], rx = 28, ry = 26) => {
        const pt = leafletMap.latLngToContainerPoint(pos);
        markerObstacles.push({
          left: pt.x - rx,
          top: pt.y - ry,
          right: pt.x + rx,
          bottom: pt.y + ry,
        });
      };

      for (const s of map.sectors) {
        addMarkerObstacle(s.position, 32, 32);
      }
      addMarkerObstacle(map.depot.position, 28, 28);
      if (state.step >= 3) {
        if (hazardsToRender) {
          for (const haz of hazardsToRender) {
            addMarkerObstacle(haz.position, 36, 36);
          }
        } else {
          addMarkerObstacle(map.blockingVehicle.crashPosition, 36, 36);
        }
      } else {
        addMarkerObstacle(map.blockingVehicle.position, 26, 26);
      }

      const hudObstacles: ScreenBox[] = [
        { left: 0, top: 0, right: W, bottom: 132 },
        { left: 0, top: 0, right: 168, bottom: 152 },
        { left: 0, top: Math.max(0, H - 84), right: W, bottom: H },
        {
          left: Math.max(0, W - 185),
          top: Math.max(0, H - 205),
          right: W,
          bottom: H,
        },
      ];
      if (state.step >= 1) {
        hudObstacles.push({
          left: 0,
          top: Math.max(0, H - (isNarrowMapRef.current ? 124 : 230)),
          right: 242,
          bottom: H,
        });
      }

      const placedPills: ScreenBox[] = [];

      // Active corridor pill gets first claim to the cleanest visual midpoint
      if (state.step >= 4 && alternateLabelMarker) {
        const altPlaced = computeCollisionSafePillPosition(
          leafletMap,
          alternateArc,
          map.alternateRoute.labelPosition,
          alternateLabelPillText,
          false,
          containerSize,
          hudObstacles,
          markerObstacles,
          placedPills,
          -1
        );
        alternateLabelMarker.setLatLng(altPlaced.latLng);
        placedPills.push(altPlaced.box);

        if (primaryLabelMarker) {
          const priPlaced = computeCollisionSafePillPosition(
            leafletMap,
            primaryArc,
            map.primaryRoute.labelPosition,
            primaryLabelPillText,
            true,
            containerSize,
            hudObstacles,
            markerObstacles,
            placedPills,
            1
          );
          primaryLabelMarker.setLatLng(priPlaced.latLng);
          placedPills.push(priPlaced.box);
        }
      } else {
        if (primaryLabelMarker) {
          const priPlaced = computeCollisionSafePillPosition(
            leafletMap,
            primaryArc,
            map.primaryRoute.labelPosition,
            primaryLabelPillText,
            true,
            containerSize,
            hudObstacles,
            markerObstacles,
            placedPills,
            1
          );
          primaryLabelMarker.setLatLng(priPlaced.latLng);
          placedPills.push(priPlaced.box);
        }
        if (alternateLabelMarker) {
          const altPlaced = computeCollisionSafePillPosition(
            leafletMap,
            alternateArc,
            map.alternateRoute.labelPosition,
            alternateLabelPillText,
            false,
            containerSize,
            hudObstacles,
            markerObstacles,
            placedPills,
            -1
          );
          alternateLabelMarker.setLatLng(altPlaced.latLng);
          placedPills.push(altPlaced.box);
        }
      }
    };

    repositionLabelsRef.current = repositionLabels;
    repositionLabels();
    leafletMap.on('moveend zoomend', repositionLabels);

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
        <div style="font-family:'Outfit',sans-serif;width:228px;max-width:228px;white-space:normal;word-break:break-word">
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
    });

    // ── Depot HQ ──
    const depotIconHtml = `
      <div style="width:44px;height:44px;border-radius:50%;background:#F6EFE2;border:2.5px solid #8B9EA5;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 20px rgba(68,44,27,0.28);cursor:pointer">
        ${getMarkerSvgHtml(map.depot.iconType, '#442C1B', 24)}
      </div>
    `;
    L.marker(map.depot.position, { icon: createIcon(depotIconHtml, [44, 44]) })
      .addTo(layers)
      .bindTooltip(
        `
        <div style="font-family:'Outfit',sans-serif;width:220px;max-width:220px;white-space:normal;word-break:break-word">
          <div style="font-size:12px;font-weight:900;color:#CC9E4C;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${map.depot.tooltipTitle}</div>
          <div style="font-size:12px;font-weight:600;color:#F6EFE2;line-height:1.35">${map.depot.tooltipDescription}</div>
        </div>
      `,
        { ...tooltipOpts }
      );

    // ── Blocking Vehicle / Live Clicked Hazards ──
    if (state.step >= 3 && hazardsToRender) {
      for (const haz of hazardsToRender) {
        const liveCrashHtml = `
          <div style="position:relative;width:62px;height:62px;display:flex;align-items:center;justify-content:center;cursor:pointer">
            <div class="animate-crash-shockwave" style="position:absolute;inset:0;border-radius:50%;background:#6B2717;opacity:0.6"></div>
            <div class="animate-truck-crash" style="width:52px;height:52px;border-radius:50%;background:#F6EFE2;border:3px solid #6B2717;display:flex;align-items:center;justify-content:center;box-shadow:0 0 28px rgba(107,39,23,0.75);position:relative;z-index:10">
              ${getMarkerSvgHtml(map.blockingVehicle.crashIconType, '#6B2717', 28)}
            </div>
            <div style="position:absolute;bottom:-18px;left:50%;transform:translateX(-50%);background:#6B2717;color:#F6EFE2;border:1px solid #CC9E4C;font-size:9px;font-weight:900;padding:2px 7px;border-radius:4px;white-space:nowrap;letter-spacing:0.8px;font-family:monospace;box-shadow:0 2px 8px rgba(68,44,27,0.35)">
              LIVE BLOCK // ${haz.radiusM}M
            </div>
          </div>
        `;
        L.marker(haz.position, { icon: createIcon(liveCrashHtml, [62, 62]) })
          .addTo(layers)
          .bindTooltip(
            `
            <div style="font-family:'Outfit',sans-serif;width:228px;max-width:228px;white-space:normal;word-break:break-word">
              <div style="font-size:12px;font-weight:900;color:#CC9E4C;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${haz.label}</div>
              <div style="font-size:11px;font-family:monospace;color:#F6EFE2;line-height:1.35">${haz.position[0].toFixed(5)}°N, ${haz.position[1].toFixed(5)}°E · ${haz.radiusM}m exclusion</div>
            </div>
          `,
            { ...tooltipOpts }
          );
      }
    } else if (state.step >= 3) {
      const crashIconHtml = `
        <div style="position:relative;width:62px;height:62px;display:flex;align-items:center;justify-content:center;cursor:pointer">
          <div class="animate-crash-shockwave" style="position:absolute;inset:0;border-radius:50%;background:#6B2717;opacity:0.6"></div>
          <div class="animate-truck-crash" style="width:52px;height:52px;border-radius:50%;background:#F6EFE2;border:3px solid #6B2717;display:flex;align-items:center;justify-content:center;box-shadow:0 0 28px rgba(107,39,23,0.75);position:relative;z-index:10">
            ${getMarkerSvgHtml(map.blockingVehicle.crashIconType, '#6B2717', 28)}
          </div>
          <div style="position:absolute;bottom:-18px;left:50%;transform:translateX(-50%);background:#6B2717;color:#F6EFE2;border:1px solid #CC9E4C;font-size:9px;font-weight:900;padding:2px 7px;border-radius:4px;white-space:nowrap;letter-spacing:0.8px;font-family:monospace;box-shadow:0 2px 8px rgba(68,44,27,0.35)">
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
          <div style="font-family:'Outfit',sans-serif;width:220px;max-width:220px;white-space:normal;word-break:break-word">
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

    const pIconHtml = buildVehicleMarkerHtml({
      iconType: map.primaryResponder.iconType,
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
      <div style="font-family:'Outfit',sans-serif;width:228px;max-width:228px;white-space:normal;word-break:break-word">
        <div style="font-size:12px;font-weight:900;color:${pColor};text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${map.primaryResponder.label}</div>
        <div style="font-size:12px;font-weight:600;color:#F6EFE2;line-height:1.35">${pStatus}</div>
      </div>
    `,
      { ...tooltipOpts }
    );

    // ── Backup Responder (RAF Arc-Length Bypass Launch + Glowing Trail + Heading Rotation) ──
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
      const backupRunKey = `${scenarioKey}:${altPathHash}`;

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

    // ── Live Fleet Sync & Corridor Exclusion Callouts (STUCK, NEWLY_DEPLOYED, AVOIDED) ──
    if (isLive && liveSession.fleetManifest.length > 0) {
      const stuckFleet = liveSession.fleetManifest.filter(
        (u) => u.status === 'STUCK'
      );
      stuckFleet.forEach((unit, idx) => {
        const frac = clamp(0.24 + idx * 0.14, 0.12, 0.78);
        const pos =
          primaryArc.points.length >= 2
            ? sampleArcPathAtFraction(primaryArc, frac).position
            : haltPosition;
        const stuckHtml = `
          <div data-testid="map-stuck-marker" style="position:relative;display:flex;flex-direction:column;align-items:center;pointer-events:auto;cursor:pointer">
            <div style="width:36px;height:36px;border-radius:50%;background:#F6EFE2;border:3px solid #6B2717;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 16px rgba(107,39,23,0.55)">
              ${getMarkerSvgHtml('ambulance', '#6B2717', 20)}
            </div>
            <div style="margin-top:2px;background:#6B2717;color:#F6EFE2;border:1.5px solid #CC9E4C;font-size:9px;font-weight:900;padding:1.5px 6px;border-radius:6px;white-space:nowrap;font-family:monospace;box-shadow:0 2px 8px rgba(68,44,27,0.35)">
              STUCK · ${escapeHtmlAttr(unit.unit_id)}
            </div>
          </div>
        `;
        L.marker(pos, { icon: createIcon(stuckHtml, [110, 56]) })
          .addTo(layers)
          .bindTooltip(
            `<div style="font-family:'Outfit',sans-serif;width:220px;white-space:normal">
              <div style="font-size:12px;font-weight:900;color:#CC9E4C;text-transform:uppercase">${escapeHtmlAttr(unit.name)} (${escapeHtmlAttr(unit.unit_id)})</div>
              <div style="font-size:11px;font-weight:700;color:#F6EFE2;margin-top:3px">STATUS: STUCK / UNAVAILABLE</div>
              <div style="font-size:11px;color:#E0D0B6;margin-top:2px">${escapeHtmlAttr(unit.reason || 'Excluded by commander directive')}</div>
            </div>`,
            { ...tooltipOpts }
          );
      });

      const addedFleet = liveSession.fleetManifest.filter(
        (u) => u.added_by_commander && u.status !== 'STUCK'
      );
      addedFleet.forEach((unit, idx) => {
        const targetArc = alternateArc.points.length >= 2 ? alternateArc : primaryArc;
        const frac = clamp(0.18 + idx * 0.14, 0.1, 0.72);
        const pos =
          targetArc.points.length >= 2
            ? sampleArcPathAtFraction(targetArc, frac).position
            : map.depot.position;
        const addedIcon = unit.category === 'aerial' ? 'helicopter' : unit.category === 'heavy' ? 'truck' : 'ambulance';
        const addedHtml = `
          <div data-testid="map-newly-deployed-marker" style="position:relative;display:flex;flex-direction:column;align-items:center;pointer-events:auto;cursor:pointer">
            <div style="width:38px;height:38px;border-radius:50%;background:#442C1B;border:3px solid #CC9E4C;display:flex;align-items:center;justify-content:center;box-shadow:0 0 18px rgba(204,158,76,0.65)">
              ${getMarkerSvgHtml(addedIcon, '#CC9E4C', 20)}
            </div>
            <div style="margin-top:2px;background:#CC9E4C;color:#442C1B;border:1.5px solid #442C1B;font-size:9px;font-weight:900;padding:1.5px 6px;border-radius:6px;white-space:nowrap;font-family:monospace;box-shadow:0 2px 8px rgba(68,44,27,0.35)">
              NEWLY DEPLOYED · ${escapeHtmlAttr(unit.name)}
            </div>
          </div>
        `;
        L.marker(pos, { icon: createIcon(addedHtml, [160, 58]) })
          .addTo(layers)
          .bindTooltip(
            `<div style="font-family:'Outfit',sans-serif;width:225px;white-space:normal">
              <div style="font-size:12px;font-weight:900;color:#CC9E4C;text-transform:uppercase">${escapeHtmlAttr(unit.name)} (${escapeHtmlAttr(unit.unit_id)})</div>
              <div style="font-size:11px;font-weight:700;color:#F6EFE2;margin-top:3px">STATUS: NEWLY DEPLOYED (${escapeHtmlAttr(unit.category.toUpperCase())})</div>
              <div style="font-size:11px;color:#E0D0B6;margin-top:2px">${escapeHtmlAttr(unit.reason || 'Mobilized via commander natural-language directive')}</div>
            </div>`,
            { ...tooltipOpts }
          );
      });
    }

    if (isLive && liveSession.avoidedCorridors.length > 0) {
      liveSession.avoidedCorridors.slice(0, 3).forEach((corridor, idx) => {
        const frac = clamp(0.4 + idx * 0.16, 0.2, 0.82);
        const pos =
          primaryArc.points.length >= 2
            ? sampleArcPathAtFraction(primaryArc, frac).position
            : primaryHazardPos;
        const avoidHtml = `
          <div data-testid="map-avoided-corridor-badge" style="pointer-events:none;background:#442C1B;color:#F6EFE2;border:2px solid #6B2717;outline:1.5px solid #CC9E4C;padding:3px 9px;border-radius:10px;font-size:10px;font-weight:900;letter-spacing:0.6px;font-family:monospace;white-space:nowrap;box-shadow:0 4px 14px rgba(68,44,27,0.42)">
            AVOIDED: ${escapeHtmlAttr(corridor.toUpperCase())}
          </div>
        `;
        L.marker(pos, {
          interactive: false,
          icon: createIcon(avoidHtml, [160, 28]),
        }).addTo(routeLayers);
      });
    }

    // ── Agent #6 CitizenIntel Pins & Pending Pin Preview (Seal Brown #6B2717) ──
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
        const pinBg = isHit ? '#6B2717' : '#442C1B';
        const badgeText = isHit
          ? `${rep.channel_source} · IMPACTED`
          : `${rep.channel_source} · MONITORED (NO CORRIDOR IMPACT)`;
        const citHtml = `
          <div data-testid="map-citizen-report-marker" style="position:relative;display:flex;flex-direction:column;align-items:center;pointer-events:auto;cursor:pointer">
            <div style="width:34px;height:34px;border-radius:50%;background:${pinBg};border:2.5px solid #CC9E4C;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 16px rgba(107,39,23,0.55)">
              ${getMarkerSvgHtml('hazard', '#F6EFE2', 17)}
            </div>
            <div style="margin-top:2px;background:#442C1B;color:#F6EFE2;border:1.5px solid #6B2717;font-size:8px;font-weight:900;padding:1px 6px;border-radius:5px;white-space:nowrap;font-family:monospace;box-shadow:0 2px 8px rgba(68,44,27,0.38)">
              ${escapeHtmlAttr(badgeText)}
            </div>
          </div>
        `;
        L.marker(repLatLng, { icon: createIcon(citHtml, [160, 52]) })
          .addTo(layers)
          .bindTooltip(
            `<div style="font-family:'Outfit',sans-serif;width:236px;white-space:normal;word-break:break-word">
              <div style="font-size:11px;font-weight:900;color:#CC9E4C;text-transform:uppercase;letter-spacing:0.8px">${escapeHtmlAttr(rep.channel_source)} · ${escapeHtmlAttr(rep.source_mode.toUpperCase())}</div>
              <div style="font-size:10px;font-weight:800;color:${isHit ? '#E5BC6E' : '#8B9EA5'};margin-top:2px">${escapeHtmlAttr(rep.status_label)} · ${rep.distance_to_route_m.toFixed(0)}m</div>
              <div style="font-size:11px;font-weight:600;color:#F6EFE2;line-height:1.35;margin-top:4px">${escapeHtmlAttr(rep.sanitized_report)}</div>
            </div>`,
            { ...tooltipOpts }
          );
      }
    }

    // ── Agent #7 CorridorClearance Overlays (Cadet Gray LAC Rings + Satin Gold Preemption) ──
    if (
      isLive &&
      liveSession.corridorClearance &&
      (state.step >= 4 || liveSession.backendStatus === 'RESOLVED')
    ) {
      const clearance = liveSession.corridorClearance;
      for (const sec of clearance.lac_sectors) {
        const centerLatLng: [number, number] = [sec.center_coord[1], sec.center_coord[0]];
        L.circle(centerLatLng, {
          radius: Math.max(260, Math.min(sec.radius_m, 1100)),
          color: '#8B9EA5',
          weight: 2,
          opacity: 0.78,
          fillColor: '#8B9EA5',
          fillOpacity: 0.11,
          dashArray: '6 6',
          interactive: false,
        }).addTo(routeLayers);

        const lacBadgeHtml = `
          <div data-testid="map-lac-sector-badge" style="pointer-events:none;background:rgba(68,44,27,0.92);color:#F6EFE2;border:1.5px solid #8B9EA5;padding:1.5px 6px;border-radius:6px;font-size:9px;font-weight:900;letter-spacing:0.5px;font-family:monospace;white-space:nowrap;box-shadow:0 2px 8px rgba(68,44,27,0.3)">
            ${escapeHtmlAttr(sec.lac_code)}
          </div>
        `;
        L.marker(centerLatLng, {
          interactive: false,
          icon: createIcon(lacBadgeHtml, [92, 22]),
        }).addTo(routeLayers);

        const jLatLng: [number, number] = [sec.junction_coord[1], sec.junction_coord[0]];
        const pulseHtml = `
          <div data-testid="map-preemption-pulse" style="position:relative;width:30px;height:30px;display:flex;align-items:center;justify-content:center;cursor:pointer">
            <div class="animate-preemption-ring" style="position:absolute;inset:0;border-radius:50%;border:2px solid #CC9E4C;background:rgba(204,158,76,0.22)"></div>
            <div style="width:16px;height:16px;border-radius:50%;background:#442C1B;border:2.5px solid #CC9E4C;box-shadow:0 0 12px rgba(204,158,76,0.75);position:relative;z-index:2"></div>
          </div>
        `;
        const channelListHtml = clearance.clearance_channels
          .slice(0, 3)
          .map((ch) => `<div style="font-size:10px;color:#E0D0B6">· ${escapeHtmlAttr(ch.agency)} (${escapeHtmlAttr(ch.status)})</div>`)
          .join('');
        L.marker(jLatLng, { icon: createIcon(pulseHtml, [30, 30]) })
          .addTo(layers)
          .bindTooltip(
            `<div style="font-family:'Outfit',sans-serif;width:228px;white-space:normal">
              <div style="font-size:11px;font-weight:900;color:#CC9E4C;text-transform:uppercase">${escapeHtmlAttr(sec.lac_code)} // ${escapeHtmlAttr(sec.sector_name)}</div>
              <div style="font-size:10px;font-weight:700;color:#F6EFE2;margin:3px 0">Signal &amp; Corridor Clearance Active</div>
              ${channelListHtml}
            </div>`,
            { ...tooltipOpts }
          );
      }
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
      <div style="font-family:'Outfit',sans-serif;width:228px;max-width:228px;white-space:normal;word-break:break-word">
        <div style="font-size:12px;font-weight:900;color:${bColor};text-transform:uppercase;letter-spacing:1.2px;margin-bottom:5px">${backupTitle}</div>
        <div style="font-size:12px;font-weight:600;color:#F6EFE2;line-height:1.35">${bStatus}</div>
      </div>
    `,
      { ...tooltipOpts }
    );

    return () => {
      isCancelled = true;
      repositionLabelsRef.current = null;
      leafletMap.off('moveend zoomend', repositionLabels);
      activeRafIdsRef.current.forEach(window.cancelAnimationFrame);
      activeRafIdsRef.current = [];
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
    liveSession.fleetManifest,
    liveSession.avoidedCorridors,
    liveSession.citizenReports,
    liveSession.corridorClearance,
    liveSession.pendingCitizenCoord,
    liveSession.backendStatus,
  ]);

  const defaultCitizenChannel = getDefaultChannelForSite(activeScenario.id);
  const autoFeedAllowed =
    engineMode === 'live' && authRole === 'COMMANDER' && missionStarted && state.step < 4;

  const snapCitizenCoordToActiveRoute = () => {
    const activeRoute =
      liveSession.liveAlternateRoute && liveSession.liveAlternateRoute.length >= 2
        ? liveSession.liveAlternateRoute
        : primaryPath;
    if (activeRoute.length >= 2) {
      const mid = activeRoute[Math.floor(activeRoute.length / 2)];
      setPendingCitizenCoord([mid[0], mid[1]]);
    } else {
      setPendingCitizenCoord([activeScenario.location.lat, activeScenario.location.lng]);
    }
  };

  const handleCitizenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const coord =
      liveSession.pendingCitizenCoord ??
      (() => {
        const activeRoute =
          liveSession.liveAlternateRoute && liveSession.liveAlternateRoute.length >= 2
            ? liveSession.liveAlternateRoute
            : primaryPath;
        if (activeRoute.length >= 2) {
          return activeRoute[Math.floor(activeRoute.length / 2)];
        }
        return [activeScenario.location.lat, activeScenario.location.lng] as [number, number];
      })();
    const text =
      citizenReportText.trim() ||
      `${defaultCitizenChannel}: Heavy obstruction blocking active rescue lane.`;
    setIsCitizenPopoverOpen(false);
    await submitLiveCitizenReport({
      lat: coord[0],
      lng: coord[1],
      reportText: text,
      channelSource: defaultCitizenChannel,
      reporterContact: citizenContactInput.trim() || undefined,
      radiusM: citizenRadiusM,
      sourceMode: 'manual',
    });
    setCitizenReportText('');
    setCitizenContactInput('');
  };

  const baseGuidedTooltip = activeScenario.map.guidedTooltips[state.step];
  const activeGuidedTooltip =
    baseGuidedTooltip &&
    isLive &&
    state.step >= 4 &&
    liveSession.liveResponderUnitLabel
      ? {
          ...baseGuidedTooltip,
          text: `${liveSession.liveResponderUnitLabel} cleared via ${liveSession.liveAlternateRouteLabel || activeScenario.map.alternateRoute.label}.`,
        }
      : baseGuidedTooltip;
  const showInjectButton =
    engineMode === 'live' && missionStarted && state.step < 4;

  return (
    <div className="absolute inset-0 w-full h-full overflow-hidden font-mono text-[var(--re-ink)] bg-[var(--re-dark-bg)]">
      <div
        ref={mapRef}
        className="absolute inset-0 w-full h-full z-0 rounded-2xl"
      />

      {/* Top Left Telemetry Pill */}
      <div className="absolute top-2.5 left-2.5 text-[11px] font-mono font-bold tracking-wider text-[var(--re-map-hud-fg)] bg-[var(--re-map-hud-bg)] px-3 py-1.5 rounded-xl shadow-lg z-[1000] backdrop-blur-md border border-[var(--re-map-hud-border)] pointer-events-none select-none">
        SYS.COORD // {activeScenario.location.lat.toFixed(4)}°N{' '}
        {activeScenario.location.lng.toFixed(4)}°E
      </div>

      {/* Basemap Layer Toggle (Esri World Imagery vs Esri World Dark Gray Canvas) */}
      <div
        data-testid="map-layer-toggle"
        className="absolute top-[42px] left-2.5 z-[1000] inline-flex items-center gap-1 p-0.5 rounded-xl bg-[var(--re-map-hud-bg)] backdrop-blur-md border border-[var(--re-map-hud-border)] shadow-lg pointer-events-auto select-none"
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

      {/* Citizen Intel Trigger & Opt-In Auto-Feed Controls (top-left below basemap toggle, clear of banner) */}
      {engineMode === 'live' && missionStarted && state.step < 4 && (
        <div
          data-testid="citizen-intel-controls"
          className="absolute top-[76px] left-2.5 z-[1000] flex flex-col items-start gap-1.5 pointer-events-auto select-none w-[140px]"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            data-testid="citizen-intel-toggle-btn"
            disabled={state.isProcessing}
            onClick={() => {
              if (liveSession.isCitizenPickMode) {
                toggleCitizenPickMode(false);
              }
              setIsCitizenPopoverOpen((prev) => !prev);
            }}
            className={`w-full flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-mono font-black tracking-wider uppercase transition-all shadow-lg border cursor-pointer disabled:opacity-60 ${
              isCitizenPopoverOpen || liveSession.isCitizenPickMode
                ? 're-btn-accent border-[#442C1B]/50'
                : 'bg-[var(--re-map-hud-bg)] hover:bg-[var(--re-danger)] text-[var(--re-map-hud-fg)] border-[var(--re-map-hud-border)] backdrop-blur-md'
            }`}
            title={`Report field obstruction via ${defaultCitizenChannel}`}
          >
            <span className="flex items-center gap-1.5 truncate">
              <Megaphone className="w-3 h-3 shrink-0 text-[#CC9E4C]" />
              <span className="truncate">
                {liveSession.isCitizenPickMode ? 'Pick Map Pin' : 'Citizen Intel'}
              </span>
            </span>
            {liveSession.citizenReports.length > 0 && (
              <span className="px-1 py-0.2 rounded bg-[#6B2717] text-[#F6EFE2] text-[8px] font-black shrink-0">
                {liveSession.citizenReports.length}
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="auto-feed-toggle-btn"
            aria-pressed={liveSession.autoFeedEnabled && autoFeedAllowed}
            disabled={!autoFeedAllowed}
            onClick={() => toggleAutoFeed()}
            className={`w-full flex items-center justify-between gap-1 px-2.5 py-1 rounded-xl text-[9px] font-mono font-black tracking-wider uppercase transition-all shadow-md border ${
              !autoFeedAllowed
                ? 'bg-[var(--re-map-hud-bg)]/70 text-[var(--re-map-hud-fg)]/50 border-[var(--re-map-hud-border)]/40 cursor-not-allowed'
                : liveSession.autoFeedEnabled
                  ? 'bg-[#6B2717] text-[#F6EFE2] border-[#CC9E4C] cursor-pointer'
                  : 'bg-[var(--re-map-hud-bg)] hover:bg-[var(--re-dark-bg)] text-[var(--re-map-hud-fg)]/90 border-[var(--re-map-hud-border)] cursor-pointer'
            }`}
            title={
              autoFeedAllowed
                ? `Toggle simulated ${defaultCitizenChannel} auto-feed`
                : 'Auto-feed is locked OFF under OBSERVER role or resolved sessions'
            }
          >
            <span className="flex items-center gap-1 truncate">
              <RadioTower className="w-3 h-3 shrink-0 text-[#CC9E4C]" />
              <span>Auto Feed</span>
            </span>
            <span className="px-1 rounded bg-[#442C1B] text-[#CC9E4C] text-[8px]">
              {liveSession.autoFeedEnabled && autoFeedAllowed ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>
      )}

      {/* Citizen Intel Field Report Popover (centered cleanly below guided-status-banner, clear of all HUD corners) */}
      {engineMode === 'live' && missionStarted && state.step < 4 && isCitizenPopoverOpen && (
        <form
          data-testid="citizen-intel-popover"
          onSubmit={handleCitizenSubmit}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute top-[156px] left-1/2 -translate-x-1/2 w-[336px] max-w-[calc(100%-24px)] max-h-[calc(100%-232px)] overflow-y-auto custom-scrollbar z-[1050] bg-[#F6EFE2] text-[#442C1B] border-2 border-[#6B2717] rounded-2xl shadow-[0_22px_54px_rgba(68,44,27,0.42)] p-3 font-sans space-y-2 pointer-events-auto animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#8B9EA5]/40">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="px-1.5 py-0.5 rounded bg-[#6B2717] text-[#F6EFE2] text-[9px] font-mono font-black uppercase tracking-wider shrink-0">
                {defaultCitizenChannel}
              </span>
              <span className="text-[11px] font-black uppercase tracking-wide truncate">
                Field Obstruction Report
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsCitizenPopoverOpen(false)}
              aria-label="Close Citizen Intel popover"
              className="p-0.5 rounded-lg text-[#5C422E] hover:text-[#442C1B] hover:bg-[#EFE4D0] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-[10px] font-mono">
            <button
              type="button"
              data-testid="citizen-snap-route-btn"
              onClick={snapCitizenCoordToActiveRoute}
              className="flex-1 px-2 py-1 rounded-lg bg-[#EFE4D0] hover:bg-[#E8D8BC] border border-[#8B9EA5]/60 font-bold text-[#442C1B] flex items-center justify-center gap-1 cursor-pointer"
            >
              <Crosshair className="w-3 h-3 text-[#7A5412]" />
              <span>Snap Active Route</span>
            </button>
            <button
              type="button"
              data-testid="citizen-pick-map-btn"
              onClick={() => {
                setIsCitizenPopoverOpen(false);
                toggleCitizenPickMode(true);
              }}
              className="flex-1 px-2 py-1 rounded-lg bg-[#442C1B] hover:bg-[#2C1A0E] text-[#F6EFE2] border border-[#CC9E4C]/50 font-bold flex items-center justify-center gap-1 cursor-pointer"
            >
              <MapPin className="w-3 h-3 text-[#CC9E4C]" />
              <span>Pick Pin on Map</span>
            </button>
          </div>

          {liveSession.pendingCitizenCoord && (
            <div className="px-2 py-1 rounded-lg bg-[#EFE4D0] border border-[#CC9E4C]/70 text-[10px] font-mono font-bold text-[#442C1B] flex items-center justify-between">
              <span>
                PIN: {liveSession.pendingCitizenCoord[0].toFixed(5)}°N,{' '}
                {liveSession.pendingCitizenCoord[1].toFixed(5)}°E
              </span>
              <span>RADIUS: {citizenRadiusM}m</span>
            </div>
          )}

          <textarea
            data-testid="citizen-report-text-input"
            rows={2}
            value={citizenReportText}
            onChange={(e) => setCitizenReportText(e.target.value)}
            placeholder={`Describe road obstruction (${defaultCitizenChannel})...`}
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
            <span className="inline-flex items-center gap-1 text-[9px] font-mono font-bold text-[#465B63] uppercase">
              <ShieldCheck className="w-3 h-3 text-[#7A5412]" />
              PII Firewall Enforced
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
                ? 're-btn-danger border-[var(--re-danger-banner-border)] ring-4 ring-[var(--re-danger-glow)] animate-pulse'
                : 'bg-[var(--re-map-hud-bg)] hover:bg-[var(--re-danger)] text-[var(--re-danger-banner-sub)] border-[var(--re-danger-border)] backdrop-blur-md'
            }`}
            title="Click button, then click any road coordinate on the map to mark a corridor blockage"
          >
            {liveSession.isHazardInjectMode ? (
              <>
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                <span>CLICK MAP TO BLOCK</span>
              </>
            ) : (
              <>
                <Crosshair className="w-3.5 h-3.5 shrink-0" />
                <span>MARK CORRIDOR HAZARD</span>
              </>
            )}
          </button>
        </div>
      )}

      {state.step >= 1 && <SlopeDisplacementPanel defaultCompact={isNarrowMap} />}

      <div
        data-testid="map-district-badge"
        className="absolute top-2.5 right-2.5 text-[11px] font-mono font-bold tracking-wider text-[var(--re-map-hud-fg)] bg-[var(--re-map-hud-bg)] px-3 py-1 rounded-xl shadow-lg z-[1000] backdrop-blur-md border border-[var(--re-map-hud-border)] pointer-events-none select-none max-w-[62%] whitespace-nowrap truncate"
      >
        {activeScenario.badge} // {activeScenario.location.district.toUpperCase()}
      </div>

      {/* Presentation Vehicle Animation Playback Controls (Visual speed only; telemetry ETAs stay intact) */}
      <div
        data-testid="map-playback-controls"
        className="absolute top-[42px] right-2.5 z-[1000] inline-flex items-center gap-1 p-0.5 rounded-xl bg-[var(--re-map-hud-bg)] backdrop-blur-md border border-[var(--re-map-hud-border)] shadow-lg pointer-events-auto select-none"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          data-testid="playback-toggle-btn"
          aria-pressed={isPlaybackPaused}
          onClick={() => setIsPlaybackPaused((prev) => !prev)}
          title={
            isPlaybackPaused
              ? 'Resume map animation playback'
              : 'Pause map animation playback'
          }
          className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black tracking-wider uppercase transition-all cursor-pointer flex items-center gap-1 ${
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

        <div className="h-3.5 w-px bg-[var(--re-map-hud-border)] mx-0.5" />

        <Gauge className="w-3 h-3 text-[var(--re-dark-accent)] ml-0.5 shrink-0" />
        {([0.5, 1, 2, 4] as const).map((speed) => (
          <button
            key={speed}
            type="button"
            data-testid={`playback-speed-${speed}x`}
            aria-pressed={playbackSpeed === speed}
            onClick={() => setPlaybackSpeed(speed)}
            className={`px-1.5 py-1 rounded-lg text-[10px] font-mono font-black transition-all cursor-pointer ${
              playbackSpeed === speed
                ? 're-btn-accent shadow-sm'
                : 'text-[var(--re-map-hud-fg)]/80 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
            }`}
          >
            {speed}x
          </button>
        ))}
      </div>

      {activeGuidedTooltip && !state.isProcessing && (
        <div
          data-testid="guided-status-banner"
          className="absolute top-[80px] left-1/2 -translate-x-1/2 w-max max-w-[min(460px,calc(100%-320px))] bg-[var(--re-map-hud-bg)] text-[var(--re-map-hud-fg)] backdrop-blur-md px-3 py-1.5 rounded-xl shadow-[0_10px_28px_rgba(0,0,0,0.35)] border border-[var(--re-map-hud-border)] animate-in slide-in-from-top-3 fade-in duration-200 z-[990] select-none pointer-events-none flex items-center gap-2"
        >
          <div
            className={`flex items-center gap-2 uppercase tracking-wider text-xs font-black shrink-0 ${
              activeGuidedTooltip.type === 'success'
                ? 'text-[var(--re-dark-accent)]'
                : 'text-[#F6EFE2]'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                activeGuidedTooltip.type === 'success'
                  ? 'bg-[var(--re-dark-accent)]'
                  : 'bg-[var(--re-danger)] ring-2 ring-[#CC9E4C] animate-ping'
              }`}
            />
            <div
              dangerouslySetInnerHTML={{
                __html: getMarkerSvgHtml(
                  activeGuidedTooltip.iconType,
                  '#CC9E4C',
                  16
                ),
              }}
            />
            <span>{activeGuidedTooltip.title}</span>
          </div>
          <div className="h-4 w-px bg-[var(--re-map-hud-border)] shrink-0" />
          <div className="text-xs text-[var(--re-map-hud-fg)]/90 font-sans font-semibold leading-snug">
            {activeGuidedTooltip.text}
          </div>
        </div>
      )}
    </div>
  );
}
