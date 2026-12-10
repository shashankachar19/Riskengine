import type { GeoJsonLngLat } from '../types/protocol';

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/** Canonical Sandur/Ballari Open-Cast Iron Ore Mine tangent-plane origin `[lng, lat]`. */
export const MINE_3D_ANCHOR: GeoJsonLngLat = [76.5515, 15.0905];

/** Sector 4 deepest excavation basin coordinates `[lng, lat]`. */
export const MINE_PIT_CENTER_LNGLAT: GeoJsonLngLat = [76.54372, 15.0817];

/** Medical HQ surface ridge dispatch depot coordinates `[lng, lat]`. */
export const MINE_DEPOT_LNGLAT: GeoJsonLngLat = [76.55904, 15.09923];

/** Total square side length (meters) for procedural open-pit + mountain terrain mesh. */
export const MINE_TERRAIN_SPAN_M = 13500;

export interface WorldPointXZ {
  x: number;
  z: number;
}

export interface WorldPoint3D {
  x: number;
  y: number;
  z: number;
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
 * Deterministic procedural high-relief open-pit quarry & Sandur mountain range heightfield (m).
 * Carves 6 steep angular benches dropping to Sector 4 (-340m deep pit sump), rising to the
 * upper quarry rim (+132m), and exploding outward into jagged +550m Sandur mountain peaks
 * encircling the operational canyon valley.
 */
export function sampleMineElevation(
  x: number,
  z: number,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): number {
  assertFiniteCoords(x, z, 'WorldXZ');
  const pitXZ = getMinePitCenterXZ(anchor);
  const dx = x - pitXZ.x;
  const dz = z - pitXZ.z;

  // Elongated polygonal quarry crater alignment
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

  const rimRadiusM = 2150;
  const pitSteps = 6;
  const normalizedR = clamp(r / rimRadiusM, 0, 1);

  const scaled = normalizedR * pitSteps;
  const stepIndex = Math.min(pitSteps - 1, Math.floor(scaled));
  const frac = scaled - stepIndex;

  // Wide flat haul ledges (72%) + crisp steep iron-ore cliff faces (28%)
  const riserRaw = frac <= 0.72 ? 0 : clamp((frac - 0.72) / 0.28, 0, 1);
  const riserT = smoothstep01(riserRaw);
  const stepRise =
    normalizedR >= 1 ? 1 : (stepIndex + riserT) / pitSteps;

  // Deep Sector 4 extraction basin (-340m sump) rising +460m across 6 quarry tiers to +132m rim
  const sumpDip = 12 * (1 - smoothstep01(r / 220));
  const benchHeight = -328 + stepRise * 460 - sumpDip;

  // Subtle craggy rock micro-relief on quarry cliff walls & eroded ledges
  const benchEdgeFade = smoothstep01(Math.min(frac, 1 - frac) / 0.18);
  const cliffCragDetail =
    normalizedR > 0.14 && normalizedR < 1
      ? (1 - benchEdgeFade) *
        (Math.sin(x * 0.013 + 0.5) * 4.6 + Math.cos(z * 0.014 - 0.3) * 3.8)
      : 0;

  if (r <= rimRadiusM) {
    return benchHeight + cliffCragDetail * (frac > 0.72 ? 1.1 : 0.26);
  }

  // Outer quarry shoulder climbing monotonically beyond rim into jagged Sandur Mountain Range
  const excess = r - rimRadiusM;
  const rimShoulder = 28 * (1 - Math.exp(-excess / 580));

  // Keep NE Medical HQ plateau / eastern haul valley gentler while ringing SW/W/N/SE horizon with tall peaks
  const depotDx = x - 811;
  const depotDz = z + 971;
  const depotClearingDist = Math.hypot(depotDx, depotDz);
  const valleyFlatten = smoothstep01((depotClearingDist - 450) / 1450);

  // Ridged multifractal Sandur mountain spines (+340m..+780m peaks crowning the northern/western backdrop)
  const ridge1 = 1 - Math.abs(Math.sin(x * 0.00056 + Math.cos(z * 0.00048) * 1.15));
  const ridge2 = 1 - Math.abs(Math.cos(z * 0.00066 - Math.sin(x * 0.00057) * 0.95));
  const ridge3 = 1 - Math.abs(Math.sin((x - z) * 0.00125 + 0.4));
  const sharpPeaks = Math.pow(ridge1 * 0.54 + ridge2 * 0.46, 1.45) * 620 + ridge3 * 135;

  const mountainWeight =
    smoothstep01((excess - 140) / 1350) * (0.34 + 0.66 * valleyFlatten);

  return benchHeight + rimShoulder + mountainWeight * sharpPeaks;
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
