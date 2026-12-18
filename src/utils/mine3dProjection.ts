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

/** North rim primary ore crusher complex coordinates `[lng, lat]`. */
export const MINE_CRUSHER_LNGLAT: GeoJsonLngLat = [76.5417835, 15.0954626];

/** East Sector 1 active bench turnout coordinates `[lng, lat]`. */
export const MINE_SECTOR1_LNGLAT: GeoJsonLngLat = [76.5556829, 15.0801957];

/** Pit rim radius (meters) separating terraced quarry walls from outer Sandur mountains. */
export const MINE_RIM_RADIUS_M = 1620;

/** Number of hard-stepped quarry excavation benches between sump basin and upper pit rim. */
export const MINE_PIT_BENCH_COUNT = 7;

/** Visual quarry relief elevation bounds (meters): dramatic stepped canyon depth synchronized with corridors. */
export const MINE_SUMP_VISUAL_Y = -196;
export const MINE_RIM_VISUAL_Y = 144;

/** Total square side length (meters) for procedural open-pit + mountain terrain mesh. */
export const MINE_TERRAIN_SPAN_M = 13500;

/** Map physical GraphML pit elevation [-84m..+88m] into 3D stepped quarry relief [-196m..+144m]. */
export function toVisualQuarryY(elevM: number): number {
  return MINE_SUMP_VISUAL_Y + ((elevM - -84) / 172) * (MINE_RIM_VISUAL_Y - MINE_SUMP_VISUAL_Y);
}

export interface WorldPointXZ {
  x: number;
  z: number;
}

export interface WorldPoint3D {
  x: number;
  y: number;
  z: number;
}

export interface MineRoadDeckSample {
  /** True when `(x, z)` lies within the carved quarry road corridor envelope. */
  onRoad: boolean;
  /** Exact continuous monotonic roadbed height (m) with zero stair-step jumps. */
  roadY: number;
  /** Closest centerline lateral distance (m). */
  distM: number;
  /** Carved shoulder half-width (m) for the matched corridor segment. */
  halfWidthM: number;
  /** Unit sign indicating the downhill/pitward drop side relative to segment normal. */
  downhillSign: 1 | -1;
  /** Segment unit normal X component. */
  nx: number;
  /** Segment unit normal Z component. */
  nz: number;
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
 * Compute underlying un-carved open-pit hard-stepped quarry + Sandur mountain height (m)
 * synchronized to the 1620m pit rim (-196m Sector 4 sump rising +340m across 7 crisp quarry benches).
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
  const pitSteps = MINE_PIT_BENCH_COUNT;
  const normalizedR = clamp(r / rimRadiusM, 0, 1);

  const scaled = normalizedR * pitSteps;
  const stepIndex = Math.min(pitSteps - 1, Math.floor(scaled));
  const frac = scaled - stepIndex;

  // Crisp dead-flat horizontal quarry bench floors (84%) + steep ~60-72° linear cut rock risers (16%)
  const riserRaw = frac <= 0.84 ? 0 : clamp((frac - 0.84) / 0.16, 0, 1);
  const riserT = riserRaw * 0.88 + smoothstep01(riserRaw) * 0.12;
  const stepRise = normalizedR >= 1 ? 1 : (stepIndex + riserT) / pitSteps;

  const sumpDip = 12 * (1 - smoothstep01(r / 170));
  const reliefSpan = MINE_RIM_VISUAL_Y - MINE_SUMP_VISUAL_Y;
  const benchHeight = MINE_SUMP_VISUAL_Y + stepRise * reliefSpan - sumpDip;

  // Striated rock micro-facet relief strictly on steep cut walls (never wobbling flat bench floors)
  const riserCenterMask = riserRaw > 0.06 && riserRaw < 0.94 ? Math.sin(riserRaw * Math.PI) : 0;
  const cliffCragDetail =
    normalizedR > 0.12 && normalizedR < 1 && riserCenterMask > 0
      ? riserCenterMask *
        (Math.sin(theta * 18 + x * 0.012) * 3.8 + Math.cos(z * 0.014 - theta * 14) * 3.2)
      : 0;

  if (r <= rimRadiusM) {
    return benchHeight + cliffCragDetail;
  }

  // Rim working collar + gently rolling outer mining lease plateau before peripheral Sandur ridges
  const excess = r - rimRadiusM;
  const rimShoulder = 10 * (1 - Math.exp(-excess / 460));
  const leaseUndulation =
    smoothstep01(excess / 520) *
    (Math.sin(x * 0.0017 + 0.35) * Math.cos(z * 0.0019 - 0.45) * 9.5 +
      Math.sin((x + z) * 0.0031) * 4.2);

  const depotXZ = lonLatToWorldXZ(
    MINE_DEPOT_LNGLAT[0],
    MINE_DEPOT_LNGLAT[1],
    anchor
  );
  // Keep NE valley highway corridor from HQ gate open through the outer ridge
  const roadDirX = 0.84;
  const roadDirZ = -0.54;
  const relX = x - depotXZ.x;
  const relZ = z - depotXZ.z;
  const along = relX * roadDirX + relZ * roadDirZ;
  const perp = Math.abs(-relX * roadDirZ + relZ * roadDirX);
  const highwayCorridorCut =
    along > -120 ? smoothstep01((perp - 140) / 880) : 1;

  const valleyFlatten =
    smoothstep01((Math.hypot(relX, relZ) - 340) / 1050) * highwayCorridorCut;

  // Ridged multifractal Sandur mountain peaks crowning the distant perimeter frame
  const ridge1 = 1 - Math.abs(Math.sin(x * 0.00058 + Math.cos(z * 0.00048) * 1.15));
  const ridge2 = 1 - Math.abs(Math.cos(z * 0.00066 - Math.sin(x * 0.00055) * 0.95));
  const ridge3 = 1 - Math.abs(Math.sin((x - z) * 0.00125 + 0.4));
  const sharpPeaks = Math.pow(ridge1 * 0.54 + ridge2 * 0.46, 1.38) * 580 + ridge3 * 120;

  const mountainWeight =
    smoothstep01((excess - 460) / 1450) * (0.28 + 0.72 * valleyFlatten);

  return benchHeight + rimShoulder + leaseUndulation + mountainWeight * sharpPeaks;
}

export interface ExternalAccessCorridor {
  name: string;
  halfWidthM: number;
  points: ReadonlyArray<readonly [number, number, number]>;
}

/** Build outer site access highway & crusher haul spur so the rim connects cleanly into the valley. */
export function buildMineExternalAccessCorridors(
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): ExternalAccessCorridor[] {
  const depotXZ = lonLatToWorldXZ(MINE_DEPOT_LNGLAT[0], MINE_DEPOT_LNGLAT[1], anchor);
  const crusherXZ = lonLatToWorldXZ(MINE_CRUSHER_LNGLAT[0], MINE_CRUSHER_LNGLAT[1], anchor);
  const hqY = toVisualQuarryY(88);

  const subdividePts = (
    wps: ReadonlyArray<readonly [number, number, number]>,
    stepM = 70
  ): Array<readonly [number, number, number]> => {
    const out: Array<readonly [number, number, number]> = [wps[0]];
    for (let i = 0; i < wps.length - 1; i += 1) {
      const [ax, ay, az] = wps[i];
      const [bx, by, bz] = wps[i + 1];
      const horiz = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(horiz / stepM));
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps;
        out.push([ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t]);
      }
    }
    return out;
  };

  return [
    {
      name: 'Sandur Valley Medical Access Highway',
      halfWidthM: 22,
      points: subdividePts([
        [depotXZ.x, hqY, depotXZ.z],
        [depotXZ.x + 620, hqY + 4, depotXZ.z - 390],
        [depotXZ.x + 1480, hqY + 9, depotXZ.z - 940],
        [depotXZ.x + 2650, hqY + 14, depotXZ.z - 1680],
        [depotXZ.x + 4200, hqY + 22, depotXZ.z - 2700],
      ]),
    },
    {
      name: 'North Ore Screening & Waste Spur',
      halfWidthM: 20,
      points: subdividePts([
        [crusherXZ.x, hqY, crusherXZ.z],
        [crusherXZ.x - 420, hqY + 4, crusherXZ.z - 360],
        [crusherXZ.x - 1050, hqY + 10, crusherXZ.z - 840],
        [crusherXZ.x - 1950, hqY + 16, crusherXZ.z - 1350],
      ]),
    },
  ];
}

interface CarvedPad {
  x: number;
  y: number;
  z: number;
  radiusM: number;
  blendM: number;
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
  allowBerm: boolean;
}

interface SpatialCarveIndex {
  anchorKey: string;
  segments: CarvedSegment[];
  pads: CarvedPad[];
  cellSize: number;
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  buckets: number[][];
}

let cachedCarveIndex: SpatialCarveIndex | null = null;
const CARVE_INFLUENCE_PAD_M = 66;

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

  const pushCorridor = (
    pts: ReadonlyArray<readonly [number, number, number]>,
    halfWidthM: number,
    allowBerm: boolean
  ) => {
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
        halfWidthM,
        downhillSign,
        allowBerm,
      });

      const pad = halfWidthM + CARVE_INFLUENCE_PAD_M;
      minX = Math.min(minX, ax - pad, bx - pad);
      maxX = Math.max(maxX, ax + pad, bx + pad);
      minZ = Math.min(minZ, az - pad, bz - pad);
      maxZ = Math.max(maxZ, az + pad, bz + pad);
    }
  };

  for (const corridor of MINE_CARVED_CORRIDORS) {
    pushCorridor(corridor.points, corridor.halfWidthM, true);
  }
  for (const extCorridor of buildMineExternalAccessCorridors(anchor)) {
    pushCorridor(extCorridor.points, extCorridor.halfWidthM, false);
  }

  const depotXZ = lonLatToWorldXZ(MINE_DEPOT_LNGLAT[0], MINE_DEPOT_LNGLAT[1], anchor);
  const crusherXZ = lonLatToWorldXZ(MINE_CRUSHER_LNGLAT[0], MINE_CRUSHER_LNGLAT[1], anchor);
  const sector1XZ = lonLatToWorldXZ(MINE_SECTOR1_LNGLAT[0], MINE_SECTOR1_LNGLAT[1], anchor);
  const pads: CarvedPad[] = [
    { x: depotXZ.x, y: toVisualQuarryY(88), z: depotXZ.z, radiusM: 105, blendM: 55 },
    { x: crusherXZ.x, y: toVisualQuarryY(88), z: crusherXZ.z, radiusM: 92, blendM: 48 },
    { x: sector1XZ.x, y: toVisualQuarryY(42), z: sector1XZ.z, radiusM: 56, blendM: 36 },
    { x: pitCenterXZ.x, y: toVisualQuarryY(-78), z: pitCenterXZ.z, radiusM: 88, blendM: 42 },
  ];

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

  cachedCarveIndex = { anchorKey, segments, pads, cellSize, minX, minZ, cols, rows, buckets };
  return cachedCarveIndex;
}

/**
 * Evaluate full coupled quarry terrain + carved haul-road ledge + flattened site pads + DGMS safety berm height.
 */
interface InternalMatchedSeg {
  seg: CarvedSegment;
  t: number;
  dSq: number;
  segY: number;
}

function queryRoadCorridorProximity(
  x: number,
  z: number,
  index: SpatialCarveIndex
): {
  best: InternalMatchedSeg | null;
  bestDistM: number;
  roadY: number;
  halfWidth: number;
} {
  const cellX = Math.floor((x - index.minX) / index.cellSize);
  const cellZ = Math.floor((z - index.minZ) / index.cellSize);
  const candidates =
    cellX >= 0 && cellX < index.cols && cellZ >= 0 && cellZ < index.rows
      ? index.buckets[cellZ * index.cols + cellX]
      : [];

  let best: InternalMatchedSeg | null = null;
  let bestNormDist = Infinity;
  const matched: InternalMatchedSeg[] = [];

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
    const item: InternalMatchedSeg = { seg, t, dSq, segY };
    matched.push(item);

    const normDist = Math.sqrt(dSq) / seg.halfWidthM;
    if (normDist < bestNormDist || (normDist === bestNormDist && dSq < (best?.dSq ?? Infinity))) {
      bestNormDist = normDist;
      best = item;
    }
  }

  if (!best) {
    return { best: null, bestDistM: Infinity, roadY: 0, halfWidth: 19 };
  }

  const bestDistM = Math.sqrt(best.dSq);
  // Smooth C1 decay across intersecting corridor branches so exiting another road's radius never causes step kinks
  const blendWindowM = 12.0;
  let weightSum = 0;
  let weightedRoadY = 0;
  let weightedHalfW = 0;

  for (let i = 0; i < matched.length; i += 1) {
    const m = matched[i];
    const dist = Math.sqrt(m.dSq);
    const deltaD = dist - bestDistM;
    if (deltaD >= blendWindowM) continue;
    const fade = smoothstep01(1 - deltaD / blendWindowM);
    const w = (fade * fade) / (m.dSq + 16);
    weightSum += w;
    weightedRoadY += m.segY * w;
    weightedHalfW += m.seg.halfWidthM * w;
  }

  return {
    best,
    bestDistM,
    roadY: weightSum > 0 ? weightedRoadY / weightSum : best.segY,
    halfWidth: weightSum > 0 ? weightedHalfW / weightSum : best.seg.halfWidthM,
  };
}

/**
 * Sample continuous monotonic haul-road deck elevation directly from engineered road splines
 * without raycasting coarse stepped pit bench triangles.
 */
export function sampleMineRoadDeckElevation(
  x: number,
  z: number,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): MineRoadDeckSample {
  assertFiniteCoords(x, z, 'WorldXZ');
  const index = getRoadCarveIndex(anchor);
  const { best, bestDistM, roadY, halfWidth } = queryRoadCorridorProximity(x, z, index);

  if (best && bestDistM <= halfWidth + 24) {
    return {
      onRoad: true,
      roadY,
      distM: bestDistM,
      halfWidthM: halfWidth,
      downhillSign: best.seg.downhillSign,
      nx: best.seg.nx,
      nz: best.seg.nz,
    };
  }

  return {
    onRoad: false,
    roadY: sampleBaseQuarryElevation(x, z, anchor),
    distM: bestDistM,
    halfWidthM: halfWidth,
    downhillSign: best?.seg.downhillSign ?? 1,
    nx: best?.seg.nx ?? 0,
    nz: best?.seg.nz ?? 1,
  };
}

/**
 * Return exact continuous road-deck surface height inside haul corridors, falling back to quarry heightfield off-road.
 */
export function sampleMineRoadSurfaceY(
  x: number,
  z: number,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): number {
  const deck = sampleMineRoadDeckElevation(x, z, anchor);
  if (deck.onRoad) {
    return deck.roadY;
  }
  return sampleMineElevation(x, z, anchor);
}

/**
 * Compute smooth signed pitch (`rotation.x`, YXZ order) along the continuous haul-roadbed centerline.
 */
export function sampleMineRoadSlopePitch(
  x: number,
  z: number,
  yawRad: number,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR,
  stepM = 16
): number {
  const dx = Math.sin(yawRad) * stepM;
  const dz = Math.cos(yawRad) * stepM;
  const yAhead = sampleMineRoadSurfaceY(x + dx, z + dz, anchor);
  const yBehind = sampleMineRoadSurfaceY(x - dx, z - dz, anchor);
  return clamp(-Math.atan2(yAhead - yBehind, 2 * stepM), -0.45, 0.45);
}

/**
 * Evaluate full coupled quarry terrain + carved haul-road ledge + flattened site pads + DGMS safety berm height.
 */
export function sampleMineRoadCarveField(
  x: number,
  z: number,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): MineRoadCarveSample {
  const baseElevationM = sampleBaseQuarryElevation(x, z, anchor);
  const index = getRoadCarveIndex(anchor);
  const { best, bestDistM: distM, roadY, halfWidth } = queryRoadCorridorProximity(x, z, index);

  let elevationM = baseElevationM;
  let roadMask = 0;
  let bermMask = 0;

  if (best) {
    const bestSeg = best.seg;
    const bestT = best.t;

    roadMask =
      distM <= halfWidth
        ? clamp(1 - Math.pow(distM / Math.max(halfWidth, 1), 4) * 0.18, 0, 1)
        : smoothstep01(1 - (distM - halfWidth) / 5.5) * 0.5;

    const cx = bestSeg.ax + bestSeg.dx * bestT;
    const cz = bestSeg.az + bestSeg.dz * bestT;
    const lateralOffset = (x - cx) * bestSeg.nx + (z - cz) * bestSeg.nz;
    const isDownhillSide = lateralOffset * bestSeg.downhillSign > 0;

    let bermLiftM = 0;
    const pitCenterXZ = getMinePitCenterXZ(anchor);
    const radialFromPit = Math.hypot(cx - pitCenterXZ.x, cz - pitCenterXZ.z);
    const needsSafetyBerm = bestSeg.allowBerm && radialFromPit > 220;

    if (isDownhillSide && needsSafetyBerm) {
      const bermPeakDist = halfWidth + 1.6;
      const bermHalfSpan = 5.4;
      const delta = Math.abs(distM - bermPeakDist);
      if (delta < bermHalfSpan) {
        bermMask = smoothstep01(1 - delta / bermHalfSpan);
        bermLiftM = bermMask * 3.2;
      }
    }

    // Hold terrain depressed (-0.85m clearance) beneath the extruded roadbed & extra uphill cut shoulder so rocks never poke through
    const isUphillRockCut = !isDownhillSide && baseElevationM > roadY - 0.5;
    const effectiveFlatHalfW = isUphillRockCut ? halfWidth + 10 : halfWidth;
    const carveTargetY = isDownhillSide ? roadY - 0.75 : roadY - 0.85;
    const outerFalloff =
      distM <= effectiveFlatHalfW
        ? 1.0
        : 1.0 -
          smoothstep01(
            (distM - effectiveFlatHalfW) /
              Math.max(12, CARVE_INFLUENCE_PAD_M - (isUphillRockCut ? 10 : 0))
          );

    elevationM = baseElevationM + (carveTargetY - baseElevationM) * outerFalloff + bermLiftM;
  }

  // Blend crisp flat bench pads for HQ, Crusher Complex, Sector 1, and Sector 4 Sump
  for (let pIdx = 0; pIdx < index.pads.length; pIdx += 1) {
    const pad = index.pads[pIdx];
    const dPad = Math.hypot(x - pad.x, z - pad.z);
    if (dPad < pad.radiusM + pad.blendM) {
      const padT =
        dPad <= pad.radiusM ? 1 : 1 - smoothstep01((dPad - pad.radiusM) / pad.blendM);
      const targetPadY =
        roadMask > 0.2 ? Math.min(pad.y - 0.85 * roadMask, elevationM) : pad.y;
      elevationM = elevationM + (targetPadY - elevationM) * padT;
      if (dPad <= pad.radiusM * 0.85) {
        bermMask *= 1 - padT;
      }
    }
  }

  return {
    elevationM,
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
