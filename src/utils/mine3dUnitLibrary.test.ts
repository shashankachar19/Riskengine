import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ALL_UNIT_ARCHETYPES } from './unitArchetypes';
import {
  buildMedicalHqStandbyFleet,
  createUnit3DModel,
} from './mine3dUnitLibrary';
import { smoothMineRouteCornerFillets } from './mine3dSceneHelpers';

describe('mine3dUnitLibrary & corner-fillet smoothing', () => {
  it('constructs valid Three.js Group meshes for all 8 archetypes without throwing', () => {
    for (const archetype of ALL_UNIT_ARCHETYPES) {
      const rig = createUnit3DModel(archetype, null);
      expect(rig.group).toBeInstanceOf(THREE.Group);
      expect(rig.group.name).toBe(`mine-unit-${archetype}`);
      expect(rig.archetype).toBe(archetype);
      expect(rig.beaconMesh).toBeInstanceOf(THREE.Mesh);
      expect(rig.group.children.length).toBeGreaterThan(1);

      if (archetype === 'drone' || archetype === 'helicopter') {
        expect(rig.isAerial).toBe(true);
        expect(rig.rotorMesh).toBeInstanceOf(THREE.Group);
      } else {
        expect(rig.isAerial).toBe(false);
      }
    }
  });

  it('builds a tidy standby fleet beside Medical HQ with helipad and hover metadata', () => {
    const fleet = buildMedicalHqStandbyFleet(null, () => 42, 100, -50);
    expect(fleet.name).toBe('mine-hq-standby-fleet');
    const unitGroups = fleet.children.filter((c) => c instanceof THREE.Group);
    expect(unitGroups).toHaveLength(4);
    for (const grp of unitGroups) {
      expect(grp.userData.hoverTooltip?.title).toBeTruthy();
      expect(grp.userData.hoverTooltip?.badge).toBe('Standby');
    }
  });

  it('smooths tight Sector 1 style hairpin kinks cleanly without collapsing endpoints', () => {
    const sharpHairpin = [
      new THREE.Vector3(0, 10, 0),
      new THREE.Vector3(60, 8, 0),
      new THREE.Vector3(62, 8, 1), // near-duplicate
      new THREE.Vector3(5, 6, 8), // sharp switchback > 150 deg
      new THREE.Vector3(-45, 4, 16),
    ];
    const smoothed = smoothMineRouteCornerFillets(sharpHairpin, {
      minSpacingM: 6,
      angleThresholdDeg: 100,
      filletRadiusM: 9,
    });
    expect(smoothed.length).toBeGreaterThan(sharpHairpin.length - 1);
    expect(smoothed[0].distanceTo(sharpHairpin[0])).toBeLessThan(1e-6);
    expect(
      smoothed[smoothed.length - 1].distanceTo(sharpHairpin[sharpHairpin.length - 1])
    ).toBeLessThan(1e-6);
  });
});
