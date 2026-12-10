import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  MINE_3D_COLORS,
  buildDrapedRouteArc,
  buildMedicalHqLandmark,
  buildPitBenchEquipmentGroup,
  buildRoadRibbonMesh,
  buildRockfallHazardCluster,
  buildRouteFlowChevrons,
  buildTerracedTerrainResources,
  clampProjectedScreenPoint,
  disposeObjectTree,
  isRaycastClickWithinThreshold,
  sampleWorldArcAtDistance,
} from '../utils/mine3dSceneHelpers';
import { sampleMineElevation } from '../utils/mine3dProjection';

describe('Mine3DTwin scene & interaction helpers', () => {
  it('enforces strict 5-color Dune hex palette with zero green/emerald/teal/cyan values', () => {
    const paletteValues = Object.values(MINE_3D_COLORS).join(' ').toLowerCase();
    expect(paletteValues).toContain('#442c1b');
    expect(paletteValues).toContain('#e0d0b6');
    expect(paletteValues).toContain('#cc9e4c');
    expect(paletteValues).toContain('#6b2717');
    expect(paletteValues).toContain('#8b9ea5');

    const forbidden = ['#10b981', '#059669', '#047857', '#065f46', '#34d399', '#38bdf8'];
    for (const hex of forbidden) {
      expect(paletteValues).not.toContain(hex);
    }
    expect(paletteValues).toContain('#eae1d2');
    expect(paletteValues).toContain('#7c3322');
  });

  it('guards raycast click handling with < 6px drag threshold', () => {
    expect(isRaycastClickWithinThreshold(100, 200, 102, 203)).toBe(true);
    expect(isRaycastClickWithinThreshold(100, 200, 100, 200)).toBe(true);
    expect(isRaycastClickWithinThreshold(100, 200, 106, 200)).toBe(false);
    expect(isRaycastClickWithinThreshold(100, 200, 104, 205)).toBe(false);
  });

  it('drapes ground routes above sampleMineElevation and arcs aerial routes overhead', () => {
    const sampleLatLngs: ReadonlyArray<[number, number]> = [
      [15.09923, 76.55904],
      [15.092, 76.5515],
      [15.0817, 76.54372],
    ];

    const groundArc = buildDrapedRouteArc(sampleLatLngs, { yOffset: 2.8, aerial: false });
    expect(groundArc.points.length).toBeGreaterThanOrEqual(3);
    expect(groundArc.totalLengthM).toBeGreaterThan(1500);
    for (const pt of groundArc.points) {
      expect(pt.y).toBeGreaterThanOrEqual(sampleMineElevation(pt.x, pt.z) + 2.75);
    }

    const midGround = sampleWorldArcAtDistance(groundArc, groundArc.totalLengthM * 0.5);
    expect(Number.isFinite(midGround.yawRad)).toBe(true);

    const aerialArc = buildDrapedRouteArc(sampleLatLngs, { yOffset: 4, aerial: true });
    const midAerial = sampleWorldArcAtDistance(aerialArc, aerialArc.totalLengthM * 0.5);
    expect(midAerial.position.y).toBeGreaterThan(
      sampleMineElevation(midAerial.position.x, midAerial.position.z) + 95
    );
  });

  it('builds terraced terrain mesh with crisp stepped normals and polygonOffset enabled', () => {
    const { terrainMesh, contourLines } = buildTerracedTerrainResources({ segments: 32 });
    const mat = terrainMesh.material as THREE.MeshStandardMaterial;
    expect(mat.polygonOffset).toBe(true);
    expect(mat.polygonOffsetFactor).toBeGreaterThan(0);
    expect(mat.flatShading).toBe(false);
    expect(terrainMesh.geometry.attributes.position.count).toBe(33 * 33);
    expect(contourLines.geometry.attributes.position.count).toBeGreaterThan(0);
    disposeObjectTree(terrainMesh);
    disposeObjectTree(contourLines);
  });

  it('constructs procedural daylight quarry landmarks, road ribbons, rockfalls, and flow chevrons', () => {
    const hq = buildMedicalHqLandmark();
    const s1 = buildPitBenchEquipmentGroup('sector1');
    const s4 = buildPitBenchEquipmentGroup('sector4');
    const { cluster, hazardRing } = buildRockfallHazardCluster(120);
    const roadMesh = buildRoadRibbonMesh([
      [new THREE.Vector3(0, 5, 0), new THREE.Vector3(120, 5, 80)],
    ]);
    const chevrons = buildRouteFlowChevrons(4);

    expect(hq.children.length).toBeGreaterThanOrEqual(8);
    expect(s1.children.length).toBeGreaterThanOrEqual(4);
    expect(s4.children.length).toBeGreaterThanOrEqual(4);
    expect(cluster.children.length).toBeGreaterThanOrEqual(4);
    expect(hazardRing.geometry.attributes.position.count).toBeGreaterThan(0);
    expect(roadMesh.geometry.attributes.position.count).toBe(6);
    expect(chevrons).toHaveLength(4);

    disposeObjectTree(hq);
    disposeObjectTree(s1);
    disposeObjectTree(s4);
    disposeObjectTree(cluster);
    disposeObjectTree(hazardRing);
    disposeObjectTree(roadMesh);
    chevrons.forEach((c) => disposeObjectTree(c));
  });

  it('disposes nested geometries and materials cleanly without throwing', () => {
    const group = new THREE.Group();
    const geom1 = new THREE.BoxGeometry(10, 10, 10);
    const mat1 = new THREE.MeshStandardMaterial({ color: 0xcc9e4c });
    const geom2 = new THREE.CylinderGeometry(4, 4, 8, 8);
    const mat2a = new THREE.MeshBasicMaterial({ color: 0x6b2717 });
    const mat2b = new THREE.MeshBasicMaterial({ color: 0x8b9ea5 });

    const g1Dispose = vi.spyOn(geom1, 'dispose');
    const m1Dispose = vi.spyOn(mat1, 'dispose');
    const g2Dispose = vi.spyOn(geom2, 'dispose');
    const m2aDispose = vi.spyOn(mat2a, 'dispose');
    const m2bDispose = vi.spyOn(mat2b, 'dispose');

    group.add(new THREE.Mesh(geom1, mat1));
    group.add(new THREE.Mesh(geom2, [mat2a, mat2b]));

    disposeObjectTree(group);
    expect(g1Dispose).toHaveBeenCalledTimes(1);
    expect(m1Dispose).toHaveBeenCalledTimes(1);
    expect(g2Dispose).toHaveBeenCalledTimes(1);
    expect(m2aDispose).toHaveBeenCalledTimes(1);
    expect(m2bDispose).toHaveBeenCalledTimes(1);
  });

  it('clamps world-to-screen projected labels cleanly inside viewport boundaries', () => {
    expect(clampProjectedScreenPoint(-40, 20, 800, 500, 44)).toEqual({
      x: 44,
      y: 44,
      clamped: true,
    });
    expect(clampProjectedScreenPoint(920, 610, 800, 500, 44)).toEqual({
      x: 756,
      y: 456,
      clamped: true,
    });
    expect(clampProjectedScreenPoint(400, 250, 800, 500, 44)).toEqual({
      x: 400,
      y: 250,
      clamped: false,
    });
  });
});
