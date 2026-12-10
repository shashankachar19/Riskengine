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

/** Total square side length (meters) for procedural open-pit terrain mesh. */
export const MINE_TERRAIN_SPAN_M = 16500;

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
 * Deterministic procedural terraced open-pit heightfield in meters relative to datum.
 * Carves 7 crisp faceted open-cast iron-ore benches dropping to Sector 4 (-112m pit sump)
 * and rising to the Medical HQ & Sandur outer quarry plateau (+36m to +54m).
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

  // Elongated faceted open-pit quarry strike geometry (polygonal quarry benches rather than circular ripples)
  const rx = dx / 1.18;
  const rz = dz / 0.92;
  const baseR = Math.hypot(rx, rz);
  const theta = baseR > 1e-4 ? Math.atan2(rz, rx) : 0;
  const facetScale =
    1 +
    0.048 * Math.cos(6 * theta - 0.55) +
    0.026 * Math.cos(10 * theta + 0.85);
  const r = baseR * facetScale;

  const rimRadiusM = 2500;
  const pitSteps = 7;
  const normalizedR = clamp(r / rimRadiusM, 0, 1);

  const scaled = normalizedR * pitSteps;
  const stepIndex = Math.min(pitSteps - 1, Math.floor(scaled));
  const frac = scaled - stepIndex;

  // Flat haul bench shelf on inner 68% of each terrace, smooth steep batter wall on outer 32%
  const riserRaw = frac <= 0.68 ? 0 : clamp((frac - 0.68) / 0.32, 0, 1);
  const riserT = smoothstep01(riserRaw);
  const stepRise =
    normalizedR >= 1 ? 1 : (stepIndex + riserT) / pitSteps;

  // Deep Sector 4 extraction sump bowl (-112m floor) climbing +144m across 7 quarry tiers
  const sumpDip = 4 * (1 - smoothstep01(r / 240));
  const benchHeight = -108 + stepRise * 144 - sumpDip;

  // Subtle ironstone quarry rock micro-relief on walls/ridges (monotonically bounded inside bench floor)
  const benchEdgeFade = smoothstep01(Math.min(frac, 1 - frac) / 0.25);
  const rockFacetDetail =
    normalizedR > 0.14 && normalizedR < 1
      ? (1 - benchEdgeFade) *
        (Math.sin(x * 0.011 + 0.5) * 1.1 + Math.cos(z * 0.012 - 0.3) * 0.9)
      : 0;

  if (r <= rimRadiusM) {
    return benchHeight + rockFacetDetail * (frac > 0.68 ? 1 : 0.25);
  }

  // Outer Sandur laterite ridge + broad plateau relief fading softly toward the daylight horizon
  const excess = r - rimRadiusM;
  const outerSlope = 15 * (1 - Math.exp(-excess / 950));
  const reliefWeight =
    smoothstep01((excess - 90) / 720) * Math.exp(-excess / 5200);
  const ridgeRelief =
    reliefWeight *
    (Math.sin(x * 0.0011 + 0.35) * 6.5 +
      Math.cos(z * 0.00125 - 0.25) * 5.2 +
      Math.sin((x + z) * 0.00075) * 3.8);

  return benchHeight + outerSlope + ridgeRelief;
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
