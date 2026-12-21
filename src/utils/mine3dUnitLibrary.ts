import * as THREE from 'three';
import {
  MINE_3D_COLORS,
  type MineGlbAssetBundle,
  buildProceduralResponderRig,
} from './mine3dSceneHelpers';
import {
  type UnitArchetype,
  getArchetypeMeta,
} from './unitArchetypes';

export interface Unit3DRig {
  group: THREE.Group;
  beaconMesh: THREE.Mesh;
  rotorMesh: THREE.Group | null;
  archetype: UnitArchetype;
  isAerial: boolean;
}

function enableShadows(root: THREE.Object3D): void {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function addBaseHaloAndBeacon(
  group: THREE.Group,
  options: {
    accentHex: string;
    beaconY: number;
    beaconZ?: number;
    haloRadiusInner?: number;
    haloRadiusOuter?: number;
    showHalo?: boolean;
  }
): THREE.Mesh {
  const {
    accentHex,
    beaconY,
    beaconZ = 14,
    haloRadiusInner = 78,
    haloRadiusOuter = 98,
    showHalo = true,
  } = options;

  const accentMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.62,
    roughness: 0.28,
  });
  const beaconMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(12, 14, 14, 12),
    accentMat
  );
  beaconMesh.position.set(0, beaconY, beaconZ);
  group.add(beaconMesh);

  if (showHalo) {
    const haloGeo = new THREE.RingGeometry(haloRadiusInner, haloRadiusOuter, 28);
    haloGeo.rotateX(-Math.PI / 2);
    const haloMesh = new THREE.Mesh(
      haloGeo,
      new THREE.MeshBasicMaterial({
        color: accentHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
      })
    );
    haloMesh.position.set(0, 3.5, 0);
    group.add(haloMesh);
  }
  return beaconMesh;
}

function attachWheels(
  group: THREE.Group,
  zOffsets: ReadonlyArray<number>,
  halfTrackX: number,
  wheelMat: THREE.Material,
  radius = 15,
  width = 13
): void {
  const wheelGeo = new THREE.CylinderGeometry(radius, radius, width, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const wz of zOffsets) {
    const left = new THREE.Mesh(wheelGeo, wheelMat);
    left.position.set(-halfTrackX, radius, wz);
    const right = new THREE.Mesh(wheelGeo, wheelMat);
    right.position.set(halfTrackX, radius, wz);
    group.add(left, right);
  }
}

function cloneGlbWithTag(template: THREE.Group, target: THREE.Group): void {
  const glbClone = template.clone();
  glbClone.traverse((child) => {
    child.userData.sharedGlbClone = true;
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  target.add(glbClone);
}

/**
 * Construct a distinct, grounded, Dune-styled 3D model for any of the 8 canonical
 * transport/service archetypes (reusing loaded `.glb` templates where appropriate).
 * Oriented with forward nose along `+Z` and bottom flush on `y = 0`.
 */
export function createUnit3DModel(
  archetype: UnitArchetype,
  bundle?: MineGlbAssetBundle | null,
  options: {
    bodyHex?: string;
    accentHex?: string;
    showHalo?: boolean;
    scale?: number;
  } = {}
): Unit3DRig {
  const meta = getArchetypeMeta(archetype);
  const bodyHex = options.bodyHex ?? meta.defaultBodyHex;
  const accentHex = options.accentHex ?? meta.defaultAccentHex;
  const showHalo = options.showHalo ?? true;
  const scale = options.scale ?? 1;

  const finalize = (
    group: THREE.Group,
    beaconMesh: THREE.Mesh,
    rotorMesh: THREE.Group | null
  ): Unit3DRig => {
    group.name = `mine-unit-${archetype}`;
    group.rotation.order = 'YXZ';
    if (scale !== 1) {
      group.scale.setScalar(scale);
    }
    return {
      group,
      beaconMesh,
      rotorMesh,
      archetype,
      isAerial: meta.isAerial,
    };
  };

  // Reuse verified GLB templates for ambulance & helicopter when hydrated
  if (archetype === 'ambulance' && bundle?.rescueVehicleTemplate) {
    const group = new THREE.Group();
    cloneGlbWithTag(bundle.rescueVehicleTemplate, group);
    const beacon = addBaseHaloAndBeacon(group, {
      accentHex,
      beaconY: 64,
      beaconZ: 0,
      showHalo,
    });
    return finalize(group, beacon, null);
  }

  if (archetype === 'helicopter' && bundle?.rescueHelicopterTemplate) {
    const group = new THREE.Group();
    cloneGlbWithTag(bundle.rescueHelicopterTemplate, group);
    const beacon = addBaseHaloAndBeacon(group, {
      accentHex,
      beaconY: 68,
      beaconZ: 0,
      showHalo,
    });
    return finalize(group, beacon, null);
  }

  const group = new THREE.Group();
  const trimMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.bistre,
    roughness: 0.62,
    metalness: 0.22,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.cadetGray,
    roughness: 0.24,
    metalness: 0.55,
  });
  const dunMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.dunLight,
    roughness: 0.45,
    metalness: 0.14,
  });
  const sealMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.sealBrown,
    roughness: 0.42,
    metalness: 0.2,
  });
  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyHex,
    roughness: 0.42,
    metalness: 0.22,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.34,
    metalness: 0.3,
  });

  if (archetype === 'ambulance' || archetype === 'helicopter') {
    const proc = buildProceduralResponderRig({
      isAerial: meta.isAerial,
      bodyHex,
      accentHex,
    });
    proc.group.traverse((c) => {
      if (!showHalo && c instanceof THREE.Mesh && c.geometry instanceof THREE.RingGeometry) {
        c.visible = false;
      }
    });
    return finalize(proc.group, proc.beaconMesh, proc.rotorMesh);
  }

  if (archetype === 'fire_truck') {
    // Long Seal Brown rescue pumper engine with ladder rack & water monitor
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(74, 38, 168), sealMat);
    chassis.position.set(0, 32, -4);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(76, 8, 166), dunMat);
    stripe.position.set(0, 28, -4);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(72, 48, 52), sealMat);
    cab.position.set(0, 42, 62);
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(62, 20, 6), glassMat);
    windshield.position.set(0, 48, 88);
    // Extension ladder deck on roof
    const ladderRailL = new THREE.Mesh(new THREE.BoxGeometry(6, 7, 134), dunMat);
    ladderRailL.position.set(-16, 56, -14);
    const ladderRailR = ladderRailL.clone();
    ladderRailR.position.set(16, 56, -14);
    for (let rz = -70; rz <= 42; rz += 18) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(32, 4, 4), accentMat);
      rung.position.set(0, 56, rz);
      group.add(rung);
    }
    // Roof turret monitor
    const monitor = new THREE.Mesh(new THREE.CylinderGeometry(7, 10, 14, 10), trimMat);
    monitor.position.set(0, 72, 54);
    group.add(chassis, stripe, cab, windshield, ladderRailL, ladderRailR, monitor);
    attachWheels(group, [60, -18, -56], 39, trimMat, 16, 14);
    enableShadows(group);
    const beacon = addBaseHaloAndBeacon(group, {
      accentHex: MINE_3D_COLORS.gold,
      beaconY: 74,
      beaconZ: 68,
      showHalo,
    });
    return finalize(group, beacon, null);
  }

  if (archetype === 'extraction_bus') {
    // High-capacity crew evacuation coach with tinted window strips & roof HVAC
    const body = new THREE.Mesh(new THREE.BoxGeometry(78, 54, 198), bodyMat);
    body.position.set(0, 41, 0);
    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(72, 6, 190), dunMat);
    roofCap.position.set(0, 70, 0);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(80, 9, 198), sealMat);
    stripe.position.set(0, 26, 0);
    const sideWinL = new THREE.Mesh(new THREE.BoxGeometry(4, 19, 174), glassMat);
    sideWinL.position.set(-39, 50, 2);
    const sideWinR = sideWinL.clone();
    sideWinR.position.set(39, 50, 2);
    const frontWin = new THREE.Mesh(new THREE.BoxGeometry(68, 24, 5), glassMat);
    frontWin.position.set(0, 49, 98);
    const hvacFront = new THREE.Mesh(new THREE.BoxGeometry(36, 9, 34), trimMat);
    hvacFront.position.set(0, 76, 36);
    const hvacRear = hvacFront.clone();
    hvacRear.position.set(0, 76, -38);
    group.add(body, roofCap, stripe, sideWinL, sideWinR, frontWin, hvacFront, hvacRear);
    attachWheels(group, [64, -36, -68], 40, trimMat, 15, 13);
    enableShadows(group);
    const beacon = addBaseHaloAndBeacon(group, {
      accentHex,
      beaconY: 81,
      beaconZ: 74,
      haloRadiusInner: 96,
      haloRadiusOuter: 118,
      showHalo,
    });
    return finalize(group, beacon, null);
  }

  if (archetype === 'drone') {
    // Heavy-lift quadcopter UAV with X-frame booms, 4 spinning rotors, & optical pod
    const hull = new THREE.Mesh(new THREE.BoxGeometry(58, 22, 68), trimMat);
    hull.position.set(0, 42, 0);
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(46, 8, 52), accentMat);
    topCap.position.set(0, 56, 0);
    const pod = new THREE.Mesh(new THREE.SphereGeometry(15, 12, 10), glassMat);
    pod.position.set(0, 26, 16);
    group.add(hull, topCap, pod);

    const armPositions: ReadonlyArray<[number, number]> = [
      [-62, 62],
      [62, 62],
      [-62, -62],
      [62, -62],
    ];
    const rotorHubGroup = new THREE.Group();
    rotorHubGroup.position.set(0, 52, 0);
    rotorHubGroup.userData.isQuadRotorGroup = true;

    for (const [ax, az] of armPositions) {
      const len = Math.hypot(ax, az);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(10, 8, len), trimMat);
      arm.position.set(ax * 0.5, 42, az * 0.5);
      arm.rotation.y = Math.atan2(ax, az);
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(11, 13, 14, 10), sealMat);
      motor.position.set(ax, 46, az);
      // Compact carbon-style landing skid leg under each corner motor
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4, 34, 6), trimMat);
      leg.position.set(ax * 0.9, 17, az * 0.9);
      group.add(arm, motor, leg);

      // Spinning corner propeller rotating locally around its own motor shaft
      const prop = new THREE.Group();
      prop.position.set(ax, 4, az);
      prop.userData.isCornerProp = true;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(72, 2.5, 7), dunMat);
      const cross = new THREE.Mesh(new THREE.BoxGeometry(7, 2.5, 72), dunMat);
      const disc = new THREE.Mesh(
        new THREE.RingGeometry(24, 38, 20),
        new THREE.MeshBasicMaterial({
          color: MINE_3D_COLORS.gold,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.42,
        })
      );
      disc.rotation.x = -Math.PI / 2;
      prop.add(blade, cross, disc);
      rotorHubGroup.add(prop);
    }
    group.add(rotorHubGroup);
    enableShadows(group);
    const beacon = addBaseHaloAndBeacon(group, {
      accentHex: MINE_3D_COLORS.gold,
      beaconY: 66,
      beaconZ: 0,
      showHalo,
    });
    return finalize(group, beacon, rotorHubGroup);
  }

  if (archetype === 'heavy_recovery') {
    // Road-scaled 6-wheel Heavy Utility / Rescue Recovery Truck (NEVER clones stationary mining excavator)
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(66, 16, 160), trimMat);
    chassis.position.set(0, 22, -2);
    const flatbed = new THREE.Mesh(new THREE.BoxGeometry(70, 8, 96), bodyMat);
    flatbed.position.set(0, 32, -32);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(72, 6, 158), accentMat);
    stripe.position.set(0, 27, -2);
    // Forward armored cab oriented nose-first toward +Z
    const cab = new THREE.Mesh(new THREE.BoxGeometry(66, 46, 52), bodyMat);
    cab.position.set(0, 44, 52);
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(58, 18, 5), glassMat);
    windshield.position.set(0, 50, 78);
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(72, 12, 10), trimMat);
    bumper.position.set(0, 20, 82);
    const winchDrum = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 30, 10), sealMat);
    winchDrum.rotation.z = Math.PI / 2;
    winchDrum.position.set(0, 22, 87);
    // Rear toolboxes + compact folded hydraulic recovery crane boom stowed behind cab
    const lockerL = new THREE.Mesh(new THREE.BoxGeometry(16, 18, 52), sealMat);
    lockerL.position.set(-26, 44, -14);
    const lockerR = lockerL.clone();
    lockerR.position.set(26, 44, -14);
    const craneBase = new THREE.Mesh(new THREE.CylinderGeometry(12, 15, 22, 10), trimMat);
    craneBase.position.set(0, 47, 14);
    const foldedBoom = new THREE.Mesh(new THREE.BoxGeometry(14, 13, 86), accentMat);
    foldedBoom.position.set(0, 62, -26);
    foldedBoom.rotation.x = 0.08;
    const hookBar = new THREE.Mesh(new THREE.BoxGeometry(42, 8, 10), trimMat);
    hookBar.position.set(0, 24, -80);
    group.add(
      chassis,
      flatbed,
      stripe,
      cab,
      windshield,
      bumper,
      winchDrum,
      lockerL,
      lockerR,
      craneBase,
      foldedBoom,
      hookBar
    );
    attachWheels(group, [54, -20, -56], 36, trimMat, 15, 13);
    enableShadows(group);
    const beacon = addBaseHaloAndBeacon(group, {
      accentHex: MINE_3D_COLORS.gold,
      beaconY: 73,
      beaconZ: 52,
      haloRadiusInner: 82,
      haloRadiusOuter: 102,
      showHalo,
    });
    return finalize(group, beacon, null);
  }

  if (archetype === 'utility_pump') {
    // Mobile dewatering pump / cylindrical water tanker engineering truck
    const frame = new THREE.Mesh(new THREE.BoxGeometry(72, 16, 164), trimMat);
    frame.position.set(0, 22, 0);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(66, 44, 46), bodyMat);
    cab.position.set(0, 44, 58);
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(58, 18, 5), glassMat);
    windshield.position.set(0, 50, 81);
    const tank = new THREE.Mesh(
      new THREE.CylinderGeometry(29, 29, 98, 16),
      dunMat
    );
    tank.rotation.x = Math.PI / 2;
    tank.position.set(0, 52, -16);
    const collarA = new THREE.Mesh(new THREE.CylinderGeometry(31, 31, 6, 16), sealMat);
    collarA.rotation.x = Math.PI / 2;
    collarA.position.set(0, 52, 8);
    const collarB = collarA.clone();
    collarB.position.set(0, 52, -40);
    const pumpSkid = new THREE.Mesh(new THREE.BoxGeometry(46, 28, 28), accentMat);
    pumpSkid.position.set(0, 40, -76);
    group.add(frame, cab, windshield, tank, collarA, collarB, pumpSkid);
    attachWheels(group, [56, -24, -62], 38, trimMat, 15, 13);
    enableShadows(group);
    const beacon = addBaseHaloAndBeacon(group, {
      accentHex: MINE_3D_COLORS.gold,
      beaconY: 72,
      beaconZ: 60,
      showHalo,
    });
    return finalize(group, beacon, null);
  }

  // rescue_boat — Inflatable twin-collar RIB craft + console arch + twin outboards
  const deck = new THREE.Mesh(new THREE.BoxGeometry(58, 14, 138), bodyMat);
  deck.position.set(0, 16, -6);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(34, 48, 4), bodyMat);
  bow.rotation.x = Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.position.set(0, 18, 82);
  const tubeGeo = new THREE.CylinderGeometry(13, 13, 142, 12);
  tubeGeo.rotateX(Math.PI / 2);
  const tubeL = new THREE.Mesh(tubeGeo, sealMat);
  tubeL.position.set(-34, 20, -2);
  const tubeR = tubeL.clone();
  tubeR.position.set(34, 20, -2);
  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(34, 28, 34), dunMat);
  consoleBox.position.set(0, 34, 12);
  const consoleGlass = new THREE.Mesh(new THREE.BoxGeometry(30, 14, 6), glassMat);
  consoleGlass.position.set(0, 46, 26);
  const motorL = new THREE.Mesh(new THREE.BoxGeometry(12, 26, 18), trimMat);
  motorL.position.set(-16, 20, -82);
  const motorR = motorL.clone();
  motorR.position.set(16, 20, -82);
  group.add(deck, bow, tubeL, tubeR, consoleBox, consoleGlass, motorL, motorR);
  enableShadows(group);
  const beacon = addBaseHaloAndBeacon(group, {
    accentHex: MINE_3D_COLORS.gold,
    beaconY: 58,
    beaconZ: 12,
    showHalo,
  });
  return finalize(group, beacon, null);
}

/**
 * Tidy row of standby emergency fleet rigs parked beside Medical HQ staging apron.
 */
export function buildMedicalHqStandbyFleet(
  bundle: MineGlbAssetBundle | null,
  sampleY: (x: number, z: number) => number,
  originX: number,
  originZ: number
): THREE.Group {
  const apronGroup = new THREE.Group();
  apronGroup.name = 'mine-hq-standby-fleet';

  const slots: ReadonlyArray<{
    archetype: UnitArchetype;
    dx: number;
    dz: number;
    yaw: number;
    scale: number;
    hoverY?: number;
    title?: string;
    subtitle?: string;
  }> = [
    { archetype: 'fire_truck', dx: -175, dz: 135, yaw: 0.45, scale: 0.72 },
    { archetype: 'extraction_bus', dx: -255, dz: 95, yaw: 0.45, scale: 0.68 },
    { archetype: 'utility_pump', dx: -120, dz: 215, yaw: 0.45, scale: 0.7 },
    {
      archetype: 'drone',
      dx: 195,
      dz: 130,
      yaw: -0.6,
      scale: 0.72,
      hoverY: 28,
      title: 'Recon Drone 1',
      subtitle: 'Standby quadcopter UAV at Medical HQ drone pad',
    },
  ];

  // Compact drone launch pad ring beneath standby quadcopter UAV
  const padX = originX + 195;
  const padZ = originZ + 130;
  const padY = sampleY(padX, padZ);
  const helipadGeo = new THREE.RingGeometry(48, 62, 24);
  helipadGeo.rotateX(-Math.PI / 2);
  const helipad = new THREE.Mesh(
    helipadGeo,
    new THREE.MeshBasicMaterial({
      color: MINE_3D_COLORS.gold,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.7,
    })
  );
  helipad.position.set(padX, padY + 2.5, padZ);
  apronGroup.add(helipad);

  for (const slot of slots) {
    const px = originX + slot.dx;
    const pz = originZ + slot.dz;
    const py = sampleY(px, pz) + (slot.hoverY ?? 0);
    const rig = createUnit3DModel(slot.archetype, bundle, {
      showHalo: false,
      scale: slot.scale,
    });
    rig.group.position.set(px, py, pz);
    rig.group.rotation.y = slot.yaw;
    if (rig.rotorMesh) {
      rig.group.userData.rotorMesh = rig.rotorMesh;
    }
    rig.group.userData.hoverTooltip = {
      title: slot.title ?? getArchetypeMeta(slot.archetype).label,
      subtitle: slot.subtitle ?? 'Standby at Medical HQ staging apron',
      badge: 'Standby',
    };
    apronGroup.add(rig.group);
  }

  return apronGroup;
}
