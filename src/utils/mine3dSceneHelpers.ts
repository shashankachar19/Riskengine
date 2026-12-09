import * as THREE from 'three';
import {
  MINE_3D_ANCHOR,
  MINE_TERRAIN_SPAN_M,
  getMinePitCenterXZ,
  lonLatToWorld3,
  sampleMineElevation,
} from './mine3dProjection';
import type { GeoJsonLngLat } from '../types/protocol';

/** Locked 5-color Dune production palette (plus light Dun surface tints). */
export const MINE_3D_COLORS = {
  bistre: '#442C1B',
  bistreDeep: '#2A190E',
  dun: '#E0D0B6',
  dunLight: '#F6EFE2',
  dunMid: '#EFE4D0',
  gold: '#CC9E4C',
  sealBrown: '#6B2717',
  cadetGray: '#8B9EA5',
} as const;

export interface WorldArcPath {
  points: THREE.Vector3[];
  cumDistM: number[];
  totalLengthM: number;
}

export interface WorldArcSample {
  position: THREE.Vector3;
  yawRad: number;
  traversed: THREE.Vector3[];
}

export interface ClampedScreenPoint {
  x: number;
  y: number;
  clamped: boolean;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Guard click handlers against camera orbit/pan drags (>= 6px pointer travel).
 */
export function isRaycastClickWithinThreshold(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  thresholdPx = 6
): boolean {
  return Math.hypot(endX - startX, endY - startY) < thresholdPx;
}

/**
 * Clamp projected screen coordinates strictly inside container dimensions so labels
 * never bleed into sibling HUD panels.
 */
export function clampProjectedScreenPoint(
  x: number,
  y: number,
  width: number,
  height: number,
  padX = 28,
  padY = padX
): ClampedScreenPoint {
  const safePadX = Math.min(padX, Math.max(4, width * 0.2));
  const safePadY = Math.min(padY, Math.max(4, height * 0.2));
  const cx = clamp(x, safePadX, Math.max(safePadX, width - safePadX));
  const cy = clamp(y, safePadY, Math.max(safePadY, height - safePadY));
  return {
    x: cx,
    y: cy,
    clamped: cx !== x || cy !== y,
  };
}

/**
 * Subdivide `[lng, lat]` WGS84 sequences cleanly across mine terrace risers so
 * 3D road lines and route tubes drape cleanly above terrain without bench clipping.
 */
export function subdivideWorldPolyline(
  lngLatPoints: ReadonlyArray<GeoJsonLngLat>,
  options: {
    yOffset?: number;
    maxSegmentStepM?: number;
    anchor?: GeoJsonLngLat;
  } = {}
): THREE.Vector3[] {
  const { yOffset = 3.2, maxSegmentStepM = 70, anchor = MINE_3D_ANCHOR } = options;
  if (lngLatPoints.length === 0) {
    return [];
  }

  const out: THREE.Vector3[] = [];
  for (let i = 0; i < lngLatPoints.length; i += 1) {
    const curr = lonLatToWorld3(lngLatPoints[i][0], lngLatPoints[i][1], yOffset, anchor);
    if (i === 0) {
      out.push(new THREE.Vector3(curr.x, curr.y, curr.z));
      continue;
    }

    const prevLngLat = lngLatPoints[i - 1];
    const nextLngLat = lngLatPoints[i];
    const prevVec = out[out.length - 1];
    const horizDist = Math.hypot(curr.x - prevVec.x, curr.z - prevVec.z);
    const subdivisions = Math.max(1, Math.ceil(horizDist / maxSegmentStepM));

    for (let step = 1; step <= subdivisions; step += 1) {
      const t = step / subdivisions;
      const lng = prevLngLat[0] + (nextLngLat[0] - prevLngLat[0]) * t;
      const lat = prevLngLat[1] + (nextLngLat[1] - prevLngLat[1]) * t;
      const sample = lonLatToWorld3(lng, lat, yOffset, anchor);
      out.push(new THREE.Vector3(sample.x, sample.y, sample.z));
    }
  }
  return out;
}

/**
 * Build a distance-indexed 3D corridor arc from `[lat, lng]` route coordinates.
 */
export function buildDrapedRouteArc(
  latLngPath: ReadonlyArray<[number, number]>,
  options: {
    yOffset?: number;
    aerial?: boolean;
    anchor?: GeoJsonLngLat;
  } = {}
): WorldArcPath {
  const { yOffset = 5.5, aerial = false, anchor = MINE_3D_ANCHOR } = options;
  if (latLngPath.length === 0) {
    return { points: [], cumDistM: [], totalLengthM: 0 };
  }

  const lngLatPoints: GeoJsonLngLat[] = latLngPath.map(([lat, lng]) => [lng, lat]);
  const rawPoints = subdivideWorldPolyline(lngLatPoints, {
    yOffset,
    maxSegmentStepM: aerial ? 95 : 65,
    anchor,
  });

  if (rawPoints.length === 0) {
    return { points: [], cumDistM: [], totalLengthM: 0 };
  }

  // Deduplicate zero-length points while measuring cumulative arc length
  const points: THREE.Vector3[] = [rawPoints[0]];
  const cumDistM: number[] = [0];

  for (let i = 1; i < rawPoints.length; i += 1) {
    const prev = points[points.length - 1];
    const curr = rawPoints[i];
    const segLen = prev.distanceTo(curr);
    if (segLen >= 0.5 || i === rawPoints.length - 1) {
      points.push(curr);
      cumDistM.push(cumDistM[cumDistM.length - 1] + segLen);
    }
  }

  const totalLengthM = cumDistM[cumDistM.length - 1] ?? 0;

  if (aerial && totalLengthM > 0 && points.length >= 2) {
    for (let i = 0; i < points.length; i += 1) {
      const frac = cumDistM[i] / totalLengthM;
      const liftM = Math.sin(Math.PI * frac) * 145;
      points[i] = new THREE.Vector3(
        points[i].x,
        points[i].y + liftM,
        points[i].z
      );
    }
    // Recompute 3D arc length including vertical climb/descent
    cumDistM[0] = 0;
    for (let i = 1; i < points.length; i += 1) {
      cumDistM[i] = cumDistM[i - 1] + points[i - 1].distanceTo(points[i]);
    }
  }

  return {
    points,
    cumDistM,
    totalLengthM: cumDistM[cumDistM.length - 1] ?? 0,
  };
}

/**
 * Sample smoothly interpolated position, yaw heading (`+Z` forward), and traversed path at `targetDistM`.
 */
export function sampleWorldArcAtDistance(
  arc: WorldArcPath,
  targetDistM: number
): WorldArcSample {
  if (arc.points.length === 0) {
    return { position: new THREE.Vector3(), yawRad: 0, traversed: [] };
  }
  if (arc.points.length === 1 || arc.totalLengthM <= 0) {
    return {
      position: arc.points[0].clone(),
      yawRad: 0,
      traversed: [arc.points[0].clone()],
    };
  }

  const dist = clamp(targetDistM, 0, arc.totalLengthM);
  let segIdx = arc.points.length - 2;
  for (let i = 0; i < arc.points.length - 1; i += 1) {
    if (dist <= arc.cumDistM[i + 1]) {
      segIdx = i;
      break;
    }
  }

  const d0 = arc.cumDistM[segIdx];
  const d1 = arc.cumDistM[segIdx + 1];
  const segLen = Math.max(1e-6, d1 - d0);
  const localT = clamp((dist - d0) / segLen, 0, 1);

  const pA = arc.points[segIdx];
  const pB = arc.points[segIdx + 1];
  const position = new THREE.Vector3().lerpVectors(pA, pB, localT);

  const dx = pB.x - pA.x;
  const dz = pB.z - pA.z;
  const yawRad = Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6 ? 0 : Math.atan2(dx, dz);

  const traversed = arc.points.slice(0, segIdx + 1).map((p) => p.clone());
  traversed.push(position.clone());

  return { position, yawRad, traversed };
}

/**
 * Build procedural Dune-shaded terraced open-pit terrain mesh (with polygonOffset)
 * and topographic bench contour rings.
 */
export function buildTerracedTerrainResources(
  options: {
    segments?: number;
    spanM?: number;
    anchor?: GeoJsonLngLat;
  } = {}
): {
  terrainMesh: THREE.Mesh;
  contourLines: THREE.LineSegments;
} {
  const {
    segments = 160,
    spanM = MINE_TERRAIN_SPAN_M,
    anchor = MINE_3D_ANCHOR,
  } = options;

  const geometry = new THREE.PlaneGeometry(spanM, spanM, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const posAttr = geometry.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;
  const colors = new Float32Array(count * 3);

  const cPitFloor = new THREE.Color(MINE_3D_COLORS.bistre);
  const cIronRiser = new THREE.Color(MINE_3D_COLORS.sealBrown);
  const cBenchTread = new THREE.Color(MINE_3D_COLORS.dun);
  const cRidgeSlope = new THREE.Color(MINE_3D_COLORS.cadetGray);
  const cWarmHighlight = new THREE.Color(MINE_3D_COLORS.dunMid);
  const scratch = new THREE.Color();

  const sampleStep = 42;
  for (let i = 0; i < count; i += 1) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = sampleMineElevation(x, z, anchor);
    posAttr.setY(i, y);

    const slopeX = Math.abs(
      sampleMineElevation(x + sampleStep, z, anchor) -
        sampleMineElevation(x - sampleStep, z, anchor)
    );
    const slopeZ = Math.abs(
      sampleMineElevation(x, z + sampleStep, anchor) -
        sampleMineElevation(x, z - sampleStep, anchor)
    );
    const slope = (slopeX + slopeZ) / (2 * sampleStep);
    const riserBlend = smoothstep01((slope - 0.06) / 0.14);

    if (y < -52) {
      const floorFade = smoothstep01((y + 68) / 16);
      scratch.copy(cPitFloor).lerp(cIronRiser, 0.22 + floorFade * 0.25);
    } else if (y < 29) {
      const benchMix = clamp((y + 52) / 80, 0, 1);
      scratch.copy(cBenchTread).lerp(cWarmHighlight, benchMix * 0.42);
      scratch.lerp(cIronRiser, riserBlend * 0.85);
    } else {
      const outerMix = clamp((y - 29) / 18, 0, 1);
      scratch.copy(cBenchTread).lerp(cRidgeSlope, 0.25 + outerMix * 0.42);
      scratch.lerp(cIronRiser, riserBlend * 0.45);
    }

    colors[i * 3] = scratch.r;
    colors[i * 3 + 1] = scratch.g;
    colors[i * 3 + 2] = scratch.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const terrainMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.06,
    flatShading: false,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });

  const terrainMesh = new THREE.Mesh(geometry, terrainMaterial);
  terrainMesh.name = 'mine-terraced-terrain';
  terrainMesh.receiveShadow = true;

  // Concentric bench edge contours for crisp terrace definition
  const pitXZ = getMinePitCenterXZ(anchor);
  const contourVertices: number[] = [];
  const angularSteps = 72;
  const benchCount = 6;
  const rimRadiusM = 2400;

  for (let b = 1; b <= benchCount; b += 1) {
    const r = ((b - 0.16) / benchCount) * rimRadiusM;
    for (let s = 0; s < angularSteps; s += 1) {
      const a0 = (s / angularSteps) * Math.PI * 2;
      const a1 = ((s + 1) / angularSteps) * Math.PI * 2;
      const x0 = pitXZ.x + Math.cos(a0) * r * 1.15;
      const z0 = pitXZ.z + Math.sin(a0) * r * 0.94;
      const x1 = pitXZ.x + Math.cos(a1) * r * 1.15;
      const z1 = pitXZ.z + Math.sin(a1) * r * 0.94;

      contourVertices.push(
        x0,
        sampleMineElevation(x0, z0, anchor) + 1.8,
        z0,
        x1,
        sampleMineElevation(x1, z1, anchor) + 1.8,
        z1
      );
    }
  }

  const contourGeom = new THREE.BufferGeometry();
  contourGeom.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(contourVertices, 3)
  );
  const contourMat = new THREE.LineBasicMaterial({
    color: MINE_3D_COLORS.bistreDeep,
    transparent: true,
    opacity: 0.45,
  });
  const contourLines = new THREE.LineSegments(contourGeom, contourMat);
  contourLines.name = 'mine-terrace-contours';

  return { terrainMesh, contourLines };
}

/**
 * Construct a procedural 3D emergency responder rig (`+Z` forward) with zero external `.glb`.
 */
export function buildProceduralResponderRig(options: {
  isAerial?: boolean;
  bodyHex?: string;
  accentHex?: string;
} = {}): {
  group: THREE.Group;
  beaconMesh: THREE.Mesh;
  rotorMesh: THREE.Group | null;
} {
  const {
    isAerial = false,
    bodyHex = MINE_3D_COLORS.dunLight,
    accentHex = MINE_3D_COLORS.gold,
  } = options;

  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyHex,
    roughness: 0.45,
    metalness: 0.25,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.bistre,
    roughness: 0.6,
    metalness: 0.2,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.4,
    roughness: 0.35,
  });

  // Main chassis / fuselage
  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(isAerial ? 52 : 56, isAerial ? 30 : 34, isAerial ? 120 : 108),
    bodyMat
  );
  chassis.position.set(0, isAerial ? 26 : 24, 0);
  group.add(chassis);

  // Forward cab / cockpit nose oriented +Z
  const cab = new THREE.Mesh(
    new THREE.BoxGeometry(isAerial ? 40 : 48, isAerial ? 22 : 26, 36),
    trimMat
  );
  cab.position.set(0, isAerial ? 22 : 20, 60);
  group.add(cab);

  // Directional nose wedge
  const nose = new THREE.Mesh(new THREE.ConeGeometry(22, 32, 4), accentMat);
  nose.rotation.x = Math.PI / 2;
  nose.rotation.y = Math.PI / 4;
  nose.position.set(0, 22, 86);
  group.add(nose);

  let rotorMesh: THREE.Group | null = null;
  if (isAerial) {
    // Landing skids + twin spinning rotor assembly
    const skidL = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 110), trimMat);
    skidL.position.set(-28, 6, 0);
    const skidR = skidL.clone();
    skidR.position.set(28, 6, 0);
    group.add(skidL, skidR);

    rotorMesh = new THREE.Group();
    rotorMesh.position.set(0, 48, 0);
    const bladeA = new THREE.Mesh(new THREE.BoxGeometry(175, 3, 14), trimMat);
    const bladeB = new THREE.Mesh(new THREE.BoxGeometry(14, 3, 175), trimMat);
    rotorMesh.add(bladeA, bladeB);
    group.add(rotorMesh);
  } else {
    // 4 heavy mine-terrain tires
    const wheelGeo = new THREE.CylinderGeometry(14, 14, 12, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelOffsets: ReadonlyArray<[number, number]> = [
      [-30, 34],
      [30, 34],
      [-30, -34],
      [30, -34],
    ];
    for (const [wx, wz] of wheelOffsets) {
      const wheel = new THREE.Mesh(wheelGeo, trimMat);
      wheel.position.set(wx, 14, wz);
      group.add(wheel);
    }
  }

  // Emergency roof strobe dome
  const beaconMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(11, 13, 14, 12),
    accentMat
  );
  beaconMesh.position.set(0, isAerial ? 44 : 46, 20);
  group.add(beaconMesh);

  return { group, beaconMesh, rotorMesh };
}

/**
 * Recursively dispose every BufferGeometry, Material, and Texture in a Three.js subtree.
 */
export function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const meshLike = obj as THREE.Mesh | THREE.Line | THREE.Points;
    if (meshLike.geometry && typeof meshLike.geometry.dispose === 'function') {
      meshLike.geometry.dispose();
    }
    const rawMat = (meshLike as { material?: THREE.Material | THREE.Material[] }).material;
    if (!rawMat) {
      return;
    }
    const materials = Array.isArray(rawMat) ? rawMat : [rawMat];
    for (const mat of materials) {
      const matWithMaps = mat as THREE.MeshStandardMaterial;
      matWithMaps.map?.dispose?.();
      matWithMaps.emissiveMap?.dispose?.();
      mat.dispose();
    }
  });
}
