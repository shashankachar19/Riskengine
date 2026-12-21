import { describe, expect, it } from 'vitest';
import {
  MINE_3D_ANCHOR,
  MINE_DEPOT_LNGLAT,
  MINE_PIT_CENTER_LNGLAT,
  MINE_RIM_RADIUS_M,
  getMinePitCenterXZ,
  lonLatToWorld3,
  lonLatToWorldXZ,
  sampleBaseQuarryElevation,
  sampleMineElevation,
  sampleMineRoadCarveField,
  worldToLonLat,
} from './mine3dProjection';
import { MINE_CARVED_CORRIDORS, MINE_TOPOLOGY_FALLBACK } from '../scenarios/mineTopologyFallback';

function normalizedPitRadius(x: number, z: number): number {
  const pitXZ = getMinePitCenterXZ();
  const dx = x - pitXZ.x;
  const dz = z - pitXZ.z;
  const rx = dx / 1.14;
  const rz = dz / 0.92;
  const baseR = Math.hypot(rx, rz);
  const theta = baseR > 1e-4 ? Math.atan2(rz, rx) : 0;
  const facet =
    1 +
    0.055 * Math.cos(6 * theta - 0.55) +
    0.028 * Math.cos(10 * theta + 0.85) +
    0.032 * Math.sin(3 * theta + 0.9);
  return baseR * facet;
}

describe('mine3dProjection', () => {
  it('maps +x East and -z North cleanly around the Sandur anchor', () => {
    const center = lonLatToWorldXZ(MINE_3D_ANCHOR[0], MINE_3D_ANCHOR[1]);
    expect(center.x).toBeCloseTo(0, 6);
    expect(center.z).toBeCloseTo(0, 6);

    const eastPt = lonLatToWorldXZ(MINE_3D_ANCHOR[0] + 0.01, MINE_3D_ANCHOR[1]);
    expect(eastPt.x).toBeGreaterThan(900);
    expect(Math.abs(eastPt.z)).toBeLessThan(1e-6);

    const northPt = lonLatToWorldXZ(MINE_3D_ANCHOR[0], MINE_3D_ANCHOR[1] + 0.01);
    expect(northPt.z).toBeLessThan(-1000);
    expect(Math.abs(northPt.x)).toBeLessThan(1e-6);
  });

  it('round-trips WGS84 <-> 3D coordinates within < 0.00001 degrees across Sandur bbox', () => {
    const testPoints: ReadonlyArray<[number, number]> = [
      MINE_3D_ANCHOR,
      MINE_PIT_CENTER_LNGLAT,
      MINE_DEPOT_LNGLAT,
      [76.525, 15.068],
      [76.575, 15.108],
      [76.5402604, 15.0867636],
    ];

    for (const [lng, lat] of testPoints) {
      const xz = lonLatToWorldXZ(lng, lat);
      const [backLng, backLat] = worldToLonLat(xz.x, xz.z);
      expect(Math.abs(backLng - lng)).toBeLessThan(0.00001);
      expect(Math.abs(backLat - lat)).toBeLessThan(0.00001);
    }
  });

  it('computes deterministic terraced elevation rising from Sector 4 pit floor to outer Medical HQ rim', () => {
    const pit = lonLatToWorld3(MINE_PIT_CENTER_LNGLAT[0], MINE_PIT_CENTER_LNGLAT[1]);
    const mid = lonLatToWorld3(76.5402604, 15.0867636);
    const depot = lonLatToWorld3(MINE_DEPOT_LNGLAT[0], MINE_DEPOT_LNGLAT[1]);

    expect(pit.y).toBeLessThan(-45);
    expect(mid.y).toBeGreaterThan(pit.y);
    expect(depot.y).toBeGreaterThan(mid.y);
    expect(depot.y).toBeGreaterThan(0);

    expect(sampleMineElevation(mid.x, mid.z)).toBe(sampleMineElevation(mid.x, mid.z));

    const pitXZ = getMinePitCenterXZ();
    const radiiElevations = [0, 320, 680, 1080, 1450, 1780].map((r) =>
      sampleBaseQuarryElevation(pitXZ.x + r, pitXZ.z)
    );
    for (let i = 1; i < radiiElevations.length; i += 1) {
      expect(radiiElevations[i]).toBeGreaterThanOrEqual(radiiElevations[i - 1]);
    }
  });

  it('carves flat haul ledges and raises a downhill DGMS rock safety berm along spiral corridors', () => {
    const westRamp = MINE_CARVED_CORRIDORS.find(
      (c) => c.name === 'West Spiral Haul Ramp' && c.points.length >= 6
    );
    expect(westRamp).toBeDefined();
    const midIdx = Math.floor(westRamp!.points.length / 2);
    const [cx, cy, cz] = westRamp!.points[midIdx];
    const [nx0, , nz0] = westRamp!.points[midIdx - 1];
    const [nx1, , nz1] = westRamp!.points[midIdx + 1];
    const dx = nx1 - nx0;
    const dz = nz1 - nz0;
    const len = Math.hypot(dx, dz);
    const ux = -dz / len;
    const uz = dx / len;

    const centerSample = sampleMineRoadCarveField(cx, cz);
    expect(centerSample.roadMask).toBeGreaterThan(0.85);
    expect(Math.abs(centerSample.elevationM - cy)).toBeLessThan(3.5);

    const plusSide = sampleMineRoadCarveField(cx + ux * 20.5, cz + uz * 20.5);
    const minusSide = sampleMineRoadCarveField(cx - ux * 20.5, cz - uz * 20.5);
    const maxBermMask = Math.max(plusSide.bermMask, minusSide.bermMask);
    expect(maxBermMask).toBeGreaterThan(0.35);

    const bermSideSample = plusSide.bermMask >= minusSide.bermMask ? plusSide : minusSide;
    expect(bermSideSample.elevationM).toBeGreaterThan(centerSample.elevationM + 0.8);
  });

  it('drapes world3 points strictly above terrain when given positive yOffset', () => {
    const base = lonLatToWorld3(76.5515, 15.0905, 0);
    const elevated = lonLatToWorld3(76.5515, 15.0905, 2.5);
    expect(elevated.y - base.y).toBeCloseTo(2.5, 6);
  });

  it('keeps all engineered pit haul-road nodes & edges strictly inside the quarry rim & depot shelf', () => {
    expect(MINE_TOPOLOGY_FALLBACK.site_id).toBe('mine-crisis');
    expect(MINE_TOPOLOGY_FALLBACK.nodes.length).toBe(152);
    expect(MINE_TOPOLOGY_FALLBACK.edges.length).toBeGreaterThanOrEqual(150);

    for (const edge of MINE_TOPOLOGY_FALLBACK.edges) {
      expect(edge.coords.length).toBeGreaterThanOrEqual(2);
      expect(edge.length_m).toBeGreaterThan(0);
      expect(edge.highway.startsWith('[')).toBe(false);
      for (const [lng, lat] of edge.coords) {
        const xz = lonLatToWorldXZ(lng, lat);
        const r = normalizedPitRadius(xz.x, xz.z);
        expect(r).toBeLessThanOrEqual(MINE_RIM_RADIUS_M + 85);
      }
    }
  });
});
