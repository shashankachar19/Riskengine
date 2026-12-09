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
 * Steps down across concentric benches toward Sector 4 (-76m floor) and rises toward
 * the outer Sandur haul rim & Medical HQ approach ridge (+30m to +46m).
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

  // Slightly elongated elliptical open-pit strike axis
  const r = Math.hypot(dx / 1.15, dz / 0.94);

  const rimRadiusM = 2400;
  const pitSteps = 6;
  const normalizedR = clamp(r / rimRadiusM, 0, 1);

  const scaled = normalizedR * pitSteps;
  const stepIndex = Math.min(pitSteps - 1, Math.floor(scaled));
  const frac = scaled - stepIndex;

  // Flat haul bench shelf on inner 68% of each terrace, clean batter riser on outer 32%
  const stepRise =
    normalizedR >= 1
      ? 1
      : (stepIndex + (frac <= 0.68 ? 0 : smoothstep01((frac - 0.68) / 0.32))) /
        pitSteps;

  // Slight drainage sump bowl right around Sector 4 base (0..220m)
  const sumpDip = 4 * (1 - smoothstep01(r / 220));
  const benchHeight = -72 + stepRise * 102 - sumpDip;

  if (r <= rimRadiusM) {
    return benchHeight;
  }

  // Outer haul ridge climbing gently beyond the pit perimeter + macro Sandur relief
  const excess = r - rimRadiusM;
  const outerSlope = 14 * (1 - Math.exp(-excess / 1150));
  const reliefWeight = smoothstep01((excess - 120) / 850);
  const ridgeRelief =
    reliefWeight *
    (Math.sin(x * 0.00145 + 0.4) * 3.8 + Math.cos(z * 0.00165 - 0.2) * 3.4);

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
