import type { GeoJsonLngLat } from '../types/protocol';
import { MINE_CARVED_CORRIDORS } from '../scenarios/mineTopologyFallback';

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/** Canonical Sandur/Ballari Open-Cast Iron Ore Mine tangent-plane origin `[lng, lat]`. */
export const MINE_3D_ANCHOR: GeoJsonLngLat = [76.5515, 15.0905];

/** Sector 4 deepest excavation basin coordinates `[lng, lat]`. */
export const MINE_PIT_CENTER_LNGLAT: GeoJsonLngLat = [76.54372, 15.0817];

/** Medical HQ upper NE pit rim dispatch depot coordinates `[lng, lat]`. */
export const MINE_DEPOT_LNGLAT: GeoJsonLngLat = [76.5537307, 15.0928415];

/** Pit rim radius (meters) separating terraced quarry walls from outer Sandur mountains. */
export const MINE_RIM_RADIUS_M = 1620;

/** Total square side length (meters) for procedural open-pit + mountain terrain mesh. */
export const MINE_TERRAIN_SPAN_M = 11500;

export interface WorldPointXZ {
  x: number;
  z: number;
}

export interface WorldPoint3D {
  x: number;
  y: number;
  z: number;
}

export interface MineRoadCarveSample {
  /** Final physical elevation (m) combining pit bench height, flat road cut, and downhill safety berm. */
  elevationM: number;
  /** Un-carved base open-pit quarry / Sandur mountain elevation (m). */
  baseElevationM: number;
  /** `[0..1]` weight indicating compacted haul-road carriageway surface. */
  roadMask: number;
  /** `[0..1]` weight indicating raised downhill DGMS outer rock safety berm. */
  bermMask: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function assertFiniteCoords(a: number, b: number, label: string): void {
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    throw new RangeError(`${label} coordinates must be finite numbers.`);
  }
}

/**
 * Project `[lon, lat]` WGS84 coordinates onto local tangent-plane meters `(x, z)`.
 * Axis convention: `+x` is East (meters), `-z` is North (meters), `+z` is South (meters).
 */
export function lonLatToWorldXZ(
  lon: number,
  lat: number,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): WorldPointXZ {
  assertFiniteCoords(lon, lat, 'WGS84');
  const cosAnchorLat = Math.cos(anchor[1] * DEG_TO_RAD);
  const x = (lon - anchor[0]) * DEG_TO_RAD * EARTH_RADIUS_M * cosAnchorLat;
  const z = -(lat - anchor[1]) * DEG_TO_RAD * EARTH_RADIUS_M;
  return { x, z };
}

/**
 * Invert local tangent-plane `(x, z)` meters back into WGS84 `[lon, lat]`.
 */
export function worldToLonLat(
  x: number,
  z: number,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): GeoJsonLngLat {
  assertFiniteCoords(x, z, 'WorldXZ');
  const cosAnchorLat = Math.max(1e-6, Math.cos(anchor[1] * DEG_TO_RAD));
  const lon = anchor[0] + (x / (EARTH_RADIUS_M * cosAnchorLat)) * RAD_TO_DEG;
  const lat = anchor[1] - (z / EARTH_RADIUS_M) * RAD_TO_DEG;
  return [lon, lat];
}

/**
 * Return local XZ center of the Sector 4 extraction basin.
 */
export function getMinePitCenterXZ(
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): WorldPointXZ {
  return lonLatToWorldXZ(
    MINE_PIT_CENTER_LNGLAT[0],
    MINE_PIT_CENTER_LNGLAT[1],
    anchor
  );
}

/**
 * Compute underlying un-carved open-pit terraced quarry + Sandur mountain height (m)
 * synchronized to the 1620m pit rim (-84m Sector 4 sump rising +172m across 6 quarry tiers).
 */
export function sampleBaseQuarryElevation(
  x: number,
  z: number,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): number {
  assertFiniteCoords(x, z, 'WorldXZ');
  const pitXZ = getMinePitCenterXZ(anchor);
  const dx = x - pitXZ.x;
  const dz = z - pitXZ.z;

  // Elongated polygonal quarry crater alignment matching spiral generator
  const rx = dx / 1.14;
  const rz = dz / 0.92;
  const baseR = Math.hypot(rx, rz);
  const theta = baseR > 1e-4 ? Math.atan2(rz, rx) : 0;
  const facetScale =
    1 +
    0.055 * Math.cos(6 * theta - 0.55) +
    0.028 * Math.cos(10 * theta + 0.85) +
    0.032 * Math.sin(3 * theta + 0.9);
  const r = baseR * facetScale;

  const rimRadiusM = MINE_RIM_RADIUS_M;
  const pitSteps = 6;
  const normalizedR = clamp(r / rimRadiusM, 0, 1);

  const scaled = normalizedR * pitSteps;
  const stepIndex = Math.min(pitSteps - 1, Math.floor(scaled));
  const frac = scaled - stepIndex;

  // Wide flat haul benches (72%) + steep high-relief faceted cliff risers (28%)
  const riserRaw = frac <= 0.72 ? 0 : clamp((frac - 0.72) / 0.28, 0, 1);
  const riserT = smoothstep01(riserRaw);
  const stepRise = normalizedR >= 1 ? 1 : (stepIndex + riserT) / pitSteps;

  // Deep Sector 4 extraction basin (-84m sump) rising +172m across 6 benches to +88m pit crest
  const sumpDip = 6 * (1 - smoothstep01(r / 200));
  const benchHeight = -78 + stepRise * 166 - sumpDip;

  // Subtle craggy rock micro-relief on quarry cliff walls
  const benchEdgeFade = smoothstep01(Math.min(frac, 1 - frac) / 0.18);
  const cliffCragDetail =
    normalizedR > 0.12 && normalizedR < 1
      ? (1 - benchEdgeFade) *
        (Math.sin(x * 0.015 + 0.5) * 3.2 + Math.cos(z * 0.016 - 0.3) * 2.8)
      : 0;

  if (r <= rimRadiusM) {
    return benchHeight + cliffCragDetail * (frac > 0.72 ? 1.0 : 0.22);
  }

  // Gentle rim plateau shelf hosting Rim Loop, Ore Crusher, and Medical HQ before mountain ascent
  const excess = r - rimRadiusM;
  const rimShoulder = 12 * (1 - Math.exp(-excess / 420));

  const depotXZ = lonLatToWorldXZ(
    MINE_DEPOT_LNGLAT[0],
    MINE_DEPOT_LNGLAT[1],
    anchor
  );
  const valleyFlatten = smoothstep01(
    (Math.hypot(x - depotXZ.x, z - depotXZ.z) - 240) / 950
  );

  // Ridged multifractal Sandur mountain peaks crowning the outer background horizon
  const ridge1 = 1 - Math.abs(Math.sin(x * 0.00068 + Math.cos(z * 0.00056) * 1.15));
  const ridge2 = 1 - Math.abs(Math.cos(z * 0.00078 - Math.sin(x * 0.00066) * 0.95));
  const ridge3 = 1 - Math.abs(Math.sin((x - z) * 0.0014 + 0.4));
  const sharpPeaks = Math.pow(ridge1 * 0.54 + ridge2 * 0.46, 1.42) * 540 + ridge3 * 115;

  const mountainWeight =
    smoothstep01((excess - 180) / 1150) * (0.36 + 0.64 * valleyFlatten);

  return benchHeight + rimShoulder + mountainWeight * sharpPeaks;
}

interface CarvedSegment {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  dx: number;
  dz: number;
  lenSq: number;
  nx: number;
  nz: number;
  halfWidthM: number;
  downhillSign: 1 | -1;
}

interface SpatialCarveIndex {
  anchorKey: string;
  segments: CarvedSegment[];
  cellSize: number;
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  buckets: number[][];
}

let cachedCarveIndex: SpatialCarveIndex | null = null;
const CARVE_INFLUENCE_PAD_M = 40;

function getRoadCarveIndex(anchor: GeoJsonLngLat): SpatialCarveIndex {
  const anchorKey = `${anchor[0].toFixed(5)},${anchor[1].toFixed(5)}`;
  if (cachedCarveIndex && cachedCarveIndex.anchorKey === anchorKey) {
    return cachedCarveIndex;
  }

  const segments: CarvedSegment[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const pitCenterXZ = getMinePitCenterXZ(anchor);
  for (const corridor of MINE_CARVED_CORRIDORS) {
    const pts = corridor.points;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [ax, ay, az] = pts[i];
      const [bx, by, bz] = pts[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1) continue;
      const len = Math.sqrt(lenSq);
      const nx = -dz / len;
      const nz = dx / len;
      const midX = (ax + bx) * 0.5;
      const midZ = (az + bz) * 0.5;
      const yPlus = sampleBaseQuarryElevation(midX + nx * 28, midZ + nz * 28, anchor);
      const yMinus = sampleBaseQuarryElevation(midX - nx * 28, midZ - nz * 28, anchor);
      const toPitDot = (pitCenterXZ.x - midX) * nx + (pitCenterXZ.z - midZ) * nz;
      const downhillSign: 1 | -1 =
        Math.abs(yPlus - yMinus) >= 2.0 ? (yPlus <= yMinus ? 1 : -1) : toPitDot >= 0 ? 1 : -1;

      segments.push({
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        dx,
        dz,
        lenSq,
        nx,
        nz,
        halfWidthM: corridor.halfWidthM,
        downhillSign,
      });

      const pad = corridor.halfWidthM + CARVE_INFLUENCE_PAD_M;
      minX = Math.min(minX, ax - pad, bx - pad);
      maxX = Math.max(maxX, ax + pad, bx + pad);
      minZ = Math.min(minZ, az - pad, bz - pad);
      maxZ = Math.max(maxZ, az + pad, bz + pad);
    }
  }

  const cellSize = 85;
  const cols = Math.max(1, Math.ceil((maxX - minX) / cellSize) + 1);
  const rows = Math.max(1, Math.ceil((maxZ - minZ) / cellSize) + 1);
  const buckets: number[][] = Array.from({ length: cols * rows }, () => []);

  for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
    const s = segments[sIdx];
    const pad = s.halfWidthM + CARVE_INFLUENCE_PAD_M;
    const c0 = clamp(Math.floor((Math.min(s.ax, s.bx) - pad - minX) / cellSize), 0, cols - 1);
    const c1 = clamp(Math.floor((Math.max(s.ax, s.bx) + pad - minX) / cellSize), 0, cols - 1);
    const r0 = clamp(Math.floor((Math.min(s.az, s.bz) - pad - minZ) / cellSize), 0, rows - 1);
    const r1 = clamp(Math.floor((Math.max(s.az, s.bz) + pad - minZ) / cellSize), 0, rows - 1);
    for (let rr = r0; rr <= r1; rr += 1) {
      for (let cc = c0; cc <= c1; cc += 1) {
        buckets[rr * cols + cc].push(sIdx);
      }
    }
  }

  cachedCarveIndex = { anchorKey, segments, cellSize, minX, minZ, cols, rows, buckets };
  return cachedCarveIndex;
}

/**
 * Evaluate full coupled quarry terrain + carved haul-road ledge + downhill DGMS safety berm height.
 */
export function sampleMineRoadCarveField(
  x: number,
  z: number,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): MineRoadCarveSample {
  const baseElevationM = sampleBaseQuarryElevation(x, z, anchor);
  const index = getRoadCarveIndex(anchor);

  const cellX = Math.floor((x - index.minX) / index.cellSize);
  const cellZ = Math.floor((z - index.minZ) / index.cellSize);
  if (cellX < 0 || cellX >= index.cols || cellZ < 0 || cellZ >= index.rows) {
    return { elevationM: baseElevationM, baseElevationM, roadMask: 0, bermMask: 0 };
  }

  const candidates = index.buckets[cellZ * index.cols + cellX];
  if (candidates.length === 0) {
    return { elevationM: baseElevationM, baseElevationM, roadMask: 0, bermMask: 0 };
  }

  let bestSeg: CarvedSegment | null = null;
  let bestT = 0;
  let bestDistSq = Infinity;
  let bestNormDist = Infinity;

  // Inverse-distance junction Y smoothing across nearby corridors so intersections have zero steps
  let weightSum = 0;
  let weightedRoadY = 0;
  let weightedHalfW = 0;
  let weightHalfWSum = 0;

  for (let i = 0; i < candidates.length; i += 1) {
    const seg = index.segments[candidates[i]];
    const px = x - seg.ax;
    const pz = z - seg.az;
    const t = clamp((px * seg.dx + pz * seg.dz) / seg.lenSq, 0, 1);
    const cx = seg.ax + seg.dx * t;
    const cz = seg.az + seg.dz * t;
    const dSq = (x - cx) * (x - cx) + (z - cz) * (z - cz);
    const influenceMax = seg.halfWidthM + CARVE_INFLUENCE_PAD_M;
    if (dSq > influenceMax * influenceMax) {
      continue;
    }

    const segY = seg.ay + (seg.by - seg.ay) * t;
    const w = 1 / (dSq + 36);
    weightSum += w;
    weightedRoadY += segY * w;
    weightedHalfW += seg.halfWidthM * w;
    weightHalfWSum += w;

    const normDist = Math.sqrt(dSq) / seg.halfWidthM;
    if (normDist < bestNormDist || (normDist === bestNormDist && dSq < bestDistSq)) {
      bestNormDist = normDist;
      bestDistSq = dSq;
      bestSeg = seg;
      bestT = t;
    }
  }

  if (!bestSeg || weightSum <= 0) {
    return { elevationM: baseElevationM, baseElevationM, roadMask: 0, bermMask: 0 };
  }

  const distM = Math.sqrt(bestDistSq);
  const halfWidth = weightHalfWSum > 0 ? weightedHalfW / weightHalfWSum : bestSeg.halfWidthM;
  const roadY = weightedRoadY / weightSum;

  const roadMask =
    distM <= halfWidth
      ? clamp(1 - Math.pow(distM / Math.max(halfWidth, 1), 4) * 0.25, 0, 1)
      : smoothstep01(1 - (distM - halfWidth) / 5.5) * 0.55;

  // Determine signed lateral offset toward downhill drop-off vs uphill rock highwall cut
  const cx = bestSeg.ax + bestSeg.dx * bestT;
  const cz = bestSeg.az + bestSeg.dz * bestT;
  const lateralOffset = (x - cx) * bestSeg.nx + (z - cz) * bestSeg.nz;
  const isDownhillSide = lateralOffset * bestSeg.downhillSign > 0;

  // Raised +2.6m DGMS boulder safety berm strictly along pitward/downhill drop-off edge
  let bermMask = 0;
  let bermLiftM = 0;
  const pitCenterXZ = getMinePitCenterXZ(anchor);
  const radialFromPit = Math.hypot(cx - pitCenterXZ.x, cz - pitCenterXZ.z);
  const needsSafetyBerm = radialFromPit > 220;

  if (isDownhillSide && needsSafetyBerm) {
    const bermPeakDist = halfWidth + 1.5;
    const bermHalfSpan = 5.2;
    const delta = Math.abs(distM - bermPeakDist);
    if (delta < bermHalfSpan) {
      bermMask = smoothstep01(1 - delta / bermHalfSpan);
      bermLiftM = bermMask * 2.8;
    }
  }

  // Flat cut-and-fill haul bench across `distM <= halfWidth`, tapering cleanly into slope beyond shoulder
  const outerFalloff =
    distM <= halfWidth
      ? 1.0
      : 1.0 - smoothstep01((distM - halfWidth) / CARVE_INFLUENCE_PAD_M);

  const carvedY = baseElevationM + (roadY - baseElevationM) * outerFalloff + bermLiftM;
  return {
    elevationM: carvedY,
    baseElevationM,
    roadMask,
    bermMask,
  };
}

/**
 * Deterministic procedural high-relief carved open-pit quarry & Sandur mountain range heightfield (m).
 */
export function sampleMineElevation(
  x: number,
  z: number,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): number {
  return sampleMineRoadCarveField(x, z, anchor).elevationM;
}

/**
 * Project `[lon, lat]` WGS84 coordinates onto draped 3D world `(x, y, z)` meters.
 */
export function lonLatToWorld3(
  lon: number,
  lat: number,
  yOffset = 0,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): WorldPoint3D {
  const { x, z } = lonLatToWorldXZ(lon, lat, anchor);
  const y = sampleMineElevation(x, z, anchor) + yOffset;
  return { x, y, z };
}
