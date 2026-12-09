import { describe, expect, it } from 'vitest';
import {
  MINE_3D_ANCHOR,
  MINE_DEPOT_LNGLAT,
  MINE_PIT_CENTER_LNGLAT,
  lonLatToWorld3,
  lonLatToWorldXZ,
  sampleMineElevation,
  worldToLonLat,
} from './mine3dProjection';
import { MINE_TOPOLOGY_FALLBACK } from '../scenarios/mineTopologyFallback';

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
      [76.52, 15.06],
      [76.59, 15.115],
      [76.5497, 15.08999],
    ];

    for (const [lng, lat] of testPoints) {
      const xz = lonLatToWorldXZ(lng, lat);
      const [backLng, backLat] = worldToLonLat(xz.x, xz.z);
      expect(Math.abs(backLng - lng)).toBeLessThan(0.00001);
      expect(Math.abs(backLat - lat)).toBeLessThan(0.00001);
    }
  });

  it('computes deterministic terraced elevation rising from Sector 4 pit floor to outer Medical HQ ridge', () => {
    const pit = lonLatToWorld3(MINE_PIT_CENTER_LNGLAT[0], MINE_PIT_CENTER_LNGLAT[1]);
    const mid = lonLatToWorld3(76.5497, 15.08999);
    const depot = lonLatToWorld3(MINE_DEPOT_LNGLAT[0], MINE_DEPOT_LNGLAT[1]);

    expect(pit.y).toBeLessThan(-45);
    expect(mid.y).toBeGreaterThan(pit.y);
    expect(depot.y).toBeGreaterThan(mid.y);
    expect(depot.y).toBeGreaterThan(0);

    // Deterministic output across repeated evaluations
    expect(sampleMineElevation(mid.x, mid.z)).toBe(sampleMineElevation(mid.x, mid.z));

    // Radial terrace monotonicity along positive outward radial direction
    const pitXZ = lonLatToWorldXZ(MINE_PIT_CENTER_LNGLAT[0], MINE_PIT_CENTER_LNGLAT[1]);
    const radiiElevations = [0, 350, 750, 1200, 1750, 2300].map((r) =>
      sampleMineElevation(pitXZ.x + r, pitXZ.z)
    );
    for (let i = 1; i < radiiElevations.length; i += 1) {
      expect(radiiElevations[i]).toBeGreaterThanOrEqual(radiiElevations[i - 1]);
    }
  });

  it('drapes world3 points strictly above terrain when given positive yOffset', () => {
    const base = lonLatToWorld3(76.5515, 15.0905, 0);
    const elevated = lonLatToWorld3(76.5515, 15.0905, 2.5);
    expect(elevated.y - base.y).toBeCloseTo(2.5, 6);
  });

  it('provides full real Ballari road graph nodes and deduplicated edges in MINE_TOPOLOGY_FALLBACK', () => {
    expect(MINE_TOPOLOGY_FALLBACK.site_id).toBe('mine-crisis');
    expect(MINE_TOPOLOGY_FALLBACK.nodes.length).toBe(304);
    expect(MINE_TOPOLOGY_FALLBACK.edges.length).toBeGreaterThanOrEqual(390);
    for (const edge of MINE_TOPOLOGY_FALLBACK.edges.slice(0, 20)) {
      expect(edge.coords.length).toBeGreaterThanOrEqual(2);
      expect(edge.length_m).toBeGreaterThan(0);
      expect(edge.highway.startsWith('[')).toBe(false);
    }
  });
});
