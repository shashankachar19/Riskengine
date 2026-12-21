import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  MINE_3D_COLORS,
  buildDashedRouteRibbonMesh,
  buildDaylightSkyDome,
  buildDrapedRouteArc,
  buildExtrudedHaulRoadNetworkMesh,
  buildHaulRoadBermCurbsMesh,
  buildMedicalHqLandmark,
  buildMineRoadBoundRouteArc,
  buildMineRockScreeInstances,
  buildOreCrusherComplex,
  buildOverburdenWasteDumps,
  buildPitBenchEquipmentGroup,
  buildRoadRibbonMesh,
  buildRockfallHazardCluster,
  buildRouteFlowChevrons,
  buildSurveyGridOverlay,
  buildTacticalRouteRibbonMesh,
  buildTerracedTerrainResources,
  clampProjectedScreenPoint,
  disposeObjectTree,
  isRaycastClickWithinThreshold,
  normalizeLoadedGlbAsset,
  sampleMineRoadSurfaceY,
  sampleTerrainSlopePitch,
  sampleTerrainSurfaceY,
  sampleWorldArcAtDistance,
  subdivideWorldPolyline,
} from '../utils/mine3dSceneHelpers';
import {
  buildMineExternalAccessCorridors,
  sampleMineElevation,
  sampleMineRoadDeckElevation,
} from '../utils/mine3dProjection';
import { mineScenario } from '../scenarios/mineScenario';
import { MINE_TOPOLOGY_FALLBACK } from '../scenarios/mineTopologyFallback';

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

  it('samples terrain Y via downward Raycaster against meshes and computes signed ramp pitch', () => {
    const slabGeo = new THREE.PlaneGeometry(400, 400);
    slabGeo.rotateX(-Math.PI / 2);
    // Incline slab linearly along +Z by 0.2 rad
    slabGeo.rotateX(-0.2);
    const slab = new THREE.Mesh(slabGeo, new THREE.MeshBasicMaterial());
    slab.position.set(0, 42, 0);
    slab.updateMatrixWorld(true);

    expect(sampleTerrainSurfaceY(0, 0, [slab])).toBeCloseTo(42, 1);
    const uphillPitch = sampleTerrainSlopePitch(0, 0, 0, [slab]);
    expect(uphillPitch).toBeLessThan(-0.1);

    // Off-mesh coordinates fall back cleanly to analytical quarry elevation
    const fallbackY = sampleTerrainSurfaceY(9500, 9500, [slab]);
    expect(fallbackY).toBeCloseTo(sampleMineElevation(9500, 9500), 3);
    disposeObjectTree(slab);
  });

  it('constructs sky dome, ore crusher complex, normalizes glTF scenes, and skips sharedGlbClone on dispose', () => {
    const sky = buildDaylightSkyDome();
    const skyMat = sky.material as THREE.ShaderMaterial;
    expect(skyMat.side).toBe(THREE.BackSide);
    expect(skyMat.depthWrite).toBe(false);

    const crusher = buildOreCrusherComplex();
    expect(crusher.children.length).toBeGreaterThanOrEqual(8);

    const rawBoxGroup = new THREE.Group();
    const rawMesh = new THREE.Mesh(
      new THREE.BoxGeometry(10, 20, 40),
      new THREE.MeshStandardMaterial({
        normalMap: new THREE.DataTexture(new Uint8Array(16), 2, 2),
        roughnessMap: new THREE.DataTexture(new Uint8Array(16), 2, 2),
      })
    );
    rawMesh.position.set(50, -30, 10);
    rawBoxGroup.add(rawMesh);

    const normalized = normalizeLoadedGlbAsset(rawBoxGroup, { targetSpanM: 200 });
    normalized.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(normalized);
    const size = new THREE.Vector3();
    box.getSize(size);
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(200, 1);
    expect(box.min.y).toBeCloseTo(0, 1);

    // Verify sharedGlbClone skips child disposal, while direct disposal hits normalMap & roughnessMap
    const normDisposeSpy = vi.spyOn(
      (rawMesh.material as THREE.MeshStandardMaterial).normalMap!,
      'dispose'
    );
    const roughDisposeSpy = vi.spyOn(
      (rawMesh.material as THREE.MeshStandardMaterial).roughnessMap!,
      'dispose'
    );
    const cloneWrapper = new THREE.Group();
    const cloned = normalized.clone();
    cloned.userData.sharedGlbClone = true;
    cloneWrapper.add(cloned);
    disposeObjectTree(cloneWrapper);
    expect(normDisposeSpy).toHaveBeenCalledTimes(0);

    disposeObjectTree(normalized);
    expect(normDisposeSpy).toHaveBeenCalledTimes(1);
    expect(roughDisposeSpy).toHaveBeenCalledTimes(1);

    disposeObjectTree(sky);
    disposeObjectTree(crusher);
  });

  it('constructs raised downhill DGMS haul-road safety berms and disposes them cleanly', () => {
    const slopedCorridor = [
      new THREE.Vector3(-420, 44, -920),
      new THREE.Vector3(-620, 12, -480),
      new THREE.Vector3(-820, -24, 60),
    ];
    const bermMesh = buildHaulRoadBermCurbsMesh([slopedCorridor], {
      roadHalfWidthM: 15.5,
      bermWidthM: 5.5,
      bermHeightM: 3.4,
    });
    expect(bermMesh.name).toBe('mine-haul-safety-berms');
    expect(bermMesh.geometry.attributes.position.count).toBeGreaterThan(0);
    expect(bermMesh.castShadow).toBe(true);
    expect(bermMesh.receiveShadow).toBe(true);
    disposeObjectTree(bermMesh);
  });

  it('builds polar concentric stepped terrain with tiled rock textures, surface ribbons, and faceted spoil ridges cleanly', () => {
    const creased = buildTerracedTerrainResources({ segments: 160, anisotropy: 12 });
    const cMat = creased.terrainMesh.material as THREE.MeshStandardMaterial;
    expect(cMat.flatShading).toBe(false);
    expect(cMat.vertexColors).toBe(true);
    expect(cMat.map?.wrapS).toBe(THREE.RepeatWrapping);
    expect(cMat.map?.wrapT).toBe(THREE.RepeatWrapping);
    expect(cMat.map?.anisotropy).toBe(12);
    expect(cMat.normalMap?.wrapS).toBe(THREE.RepeatWrapping);
    expect(creased.terrainMesh.geometry.getIndex()).toBeNull();
    expect(creased.terrainMesh.geometry.attributes.color).toBeDefined();
    expect(creased.terrainMesh.geometry.attributes.position.count).toBeGreaterThan(128 * 128);

    const ribbonPts = [
      new THREE.Vector3(-420, 44, -920),
      new THREE.Vector3(-620, 12, -480),
      new THREE.Vector3(-820, -24, 60),
    ];
    const tacticalRibbon = buildTacticalRouteRibbonMesh(ribbonPts);
    expect(tacticalRibbon.name).toBe('mine-tactical-route-ribbon');
    expect(tacticalRibbon.children.length).toBe(2);

    const dashedRibbon = buildDashedRouteRibbonMesh(ribbonPts);
    expect(dashedRibbon.name).toBe('mine-dashed-blocked-ribbon');
    expect(dashedRibbon.geometry.attributes.position.count).toBeGreaterThan(0);

    const chevrons = buildRouteFlowChevrons(3, MINE_3D_COLORS.dunLight);
    expect(chevrons).toHaveLength(3);

    const dumps = buildOverburdenWasteDumps(undefined, 12);
    expect(dumps.name).toBe('mine-overburden-waste-dumps');
    expect(dumps.children.length).toBe(4);
    const firstSpoilMesh = dumps.children[0].children[0] as THREE.Mesh;
    const spoilMat = firstSpoilMesh.material as THREE.MeshStandardMaterial;
    expect(spoilMat.vertexColors).toBe(true);
    expect(spoilMat.map?.wrapS).toBe(THREE.RepeatWrapping);
    expect(firstSpoilMesh.geometry.attributes.position.count).toBeGreaterThan(200);

    const grid = buildSurveyGridOverlay();
    expect(grid.name).toBe('mine-gis-survey-grid');
    expect(grid.geometry.attributes.position.count).toBeGreaterThan(0);

    const extCorridors = buildMineExternalAccessCorridors();
    expect(extCorridors.length).toBe(2);

    disposeObjectTree(creased.terrainMesh);
    disposeObjectTree(creased.contourLines);
    disposeObjectTree(tacticalRibbon);
    disposeObjectTree(dashedRibbon);
    chevrons.forEach((c) => disposeObjectTree(c));
    disposeObjectTree(dumps);
    disposeObjectTree(grid);
  });

  it('locks both primary (West Spiral) and alternate (East Switchback) 3D routes strictly inside continuous roadbeds with zero cliff drops', () => {
    const routes = [
      { name: 'primary', path: mineScenario.map.primaryRoute.path },
      { name: 'alternate', path: mineScenario.map.alternateRoute.path },
    ];

    for (const route of routes) {
      const arc = buildMineRoadBoundRouteArc(route.path, { yOffset: 0.80 });
      expect(arc.points.length).toBeGreaterThanOrEqual(150);

      for (let i = 0; i < arc.points.length; i += 1) {
        const pt = arc.points[i];
        const deck = sampleMineRoadDeckElevation(pt.x, pt.z);
        expect(deck.onRoad).toBe(true);
        expect(deck.distM).toBeLessThanOrEqual(deck.halfWidthM);
        expect(pt.y).toBeGreaterThan(sampleMineElevation(pt.x, pt.z));

        if (i < arc.points.length - 1) {
          const next = arc.points[i + 1];
          const horiz = Math.hypot(next.x - pt.x, next.z - pt.z);
          const dy = Math.abs(next.y - pt.y);
          if (horiz > 0.2) {
            expect(
              dy / horiz,
              `${route.name} seg ${i}: horiz=${horiz.toFixed(2)} dy=${dy.toFixed(2)} from (${pt.x.toFixed(1)},${pt.y.toFixed(1)},${pt.z.toFixed(1)}) to (${next.x.toFixed(1)},${next.y.toFixed(1)},${next.z.toFixed(1)})`
            ).toBeLessThanOrEqual(0.35);
          }
        }
      }
    }
  });

  it('builds extruded solid haul roadway embankments and instanced angular rock scree safely', () => {
    const roadPolys = MINE_TOPOLOGY_FALLBACK.edges.slice(0, 24).map((edge) =>
      subdivideWorldPolyline(edge.coords, {
        yOffset: 0,
        maxSegmentStepM: 12,
        sampleHeight: (x, z) => sampleMineRoadSurfaceY(x, z),
      })
    );
    const extruded = buildExtrudedHaulRoadNetworkMesh(roadPolys, { anisotropy: 8 });
    const extMat = extruded.material as THREE.MeshStandardMaterial;
    expect(extruded.name).toBe('mine-extruded-haul-network');
    expect(extruded.castShadow).toBe(true);
    expect(extruded.receiveShadow).toBe(true);
    expect(extMat.vertexColors).toBe(true);
    expect(extruded.geometry.attributes.position.count).toBeGreaterThan(100);

    const screeGroup = buildMineRockScreeInstances(undefined, 8);
    expect(screeGroup.name).toBe('mine-rock-scree-instances');
    expect(screeGroup.children.length).toBeGreaterThanOrEqual(2);
    const firstBatch = screeGroup.children[0] as THREE.InstancedMesh;
    expect(firstBatch.castShadow).toBe(true);
    expect(firstBatch.count).toBeGreaterThan(100);

    disposeObjectTree(extruded);
    disposeObjectTree(screeGroup);
  });
});
