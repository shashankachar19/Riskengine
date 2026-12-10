import * as THREE from 'three';
import {
  MINE_3D_ANCHOR,
  MINE_TERRAIN_SPAN_M,
  getMinePitCenterXZ,
  lonLatToWorld3,
  sampleMineElevation,
} from './mine3dProjection';
import type { GeoJsonLngLat } from '../types/protocol';

/** Locked 5-color Dune production palette plus warm daylight iron-ore quarry strata tones. */
export const MINE_3D_COLORS = {
  bistre: '#442C1B',
  bistreDeep: '#2A190E',
  dun: '#E0D0B6',
  dunLight: '#F6EFE2',
  dunMid: '#EFE4D0',
  gold: '#CC9E4C',
  sealBrown: '#6B2717',
  cadetGray: '#8B9EA5',
  skyDaylight: '#EAE1D2',
  skyFog: '#E4D7C3',
  hematiteRust: '#7C3322',
  hematiteOchre: '#B8733F',
  sandstone: '#D8C3A5',
  slateRock: '#7A858B',
  haulRoadDark: '#4A423C',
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
  padTop = padX,
  padBottom = padTop
): ClampedScreenPoint {
  const safePadX = Math.min(padX, Math.max(4, width * 0.2));
  const safePadTop = Math.min(padTop, Math.max(4, height * 0.24));
  const safePadBottom = Math.min(padBottom, Math.max(4, height * 0.24));
  const cx = clamp(x, safePadX, Math.max(safePadX, width - safePadX));
  const cy = clamp(y, safePadTop, Math.max(safePadTop, height - safePadBottom));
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
 * Build flat-shaded open-cast hematite quarry terrain mesh (with polygonOffset)
 * and angular polygonal bench contour lines.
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
    segments = 224,
    spanM = MINE_TERRAIN_SPAN_M,
    anchor = MINE_3D_ANCHOR,
  } = options;

  const geometry = new THREE.PlaneGeometry(spanM, spanM, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const posAttr = geometry.attributes.position as THREE.BufferAttribute;
  const uvAttr = geometry.attributes.uv as THREE.BufferAttribute;
  const count = posAttr.count;
  const halfSpan = spanM * 0.5;
  const pitCenterXZ = getMinePitCenterXZ(anchor);

  for (let i = 0; i < count; i += 1) {
    // Concentrate vertex density around pit center while keeping full terrain span
    const rawX = posAttr.getX(i);
    const rawZ = posAttr.getZ(i);
    const minX = -halfSpan;
    const maxX = halfSpan;
    const tx =
      rawX >= pitCenterXZ.x
        ? (rawX - pitCenterXZ.x) / Math.max(1, maxX - pitCenterXZ.x)
        : (rawX - pitCenterXZ.x) / Math.max(1, pitCenterXZ.x - minX);
    const tz =
      rawZ >= pitCenterXZ.z
        ? (rawZ - pitCenterXZ.z) / Math.max(1, maxX - pitCenterXZ.z)
        : (rawZ - pitCenterXZ.z) / Math.max(1, pitCenterXZ.z - minX);
    const wx = tx * (0.42 + 0.58 * tx * tx);
    const wz = tz * (0.42 + 0.58 * tz * tz);
    const x =
      rawX >= pitCenterXZ.x
        ? pitCenterXZ.x + wx * (maxX - pitCenterXZ.x)
        : pitCenterXZ.x + wx * (pitCenterXZ.x - minX);
    const z =
      rawZ >= pitCenterXZ.z
        ? pitCenterXZ.z + wz * (maxX - pitCenterXZ.z)
        : pitCenterXZ.z + wz * (pitCenterXZ.z - minX);
    posAttr.setX(i, x);
    posAttr.setZ(i, z);
    posAttr.setY(i, sampleMineElevation(x, z, anchor));
    uvAttr.setXY(i, x / spanM + 0.5, z / spanM + 0.5);
  }
  geometry.computeVertexNormals();

  // Bake razor-sharp bilinear iron-ore quarry strata into a planar DataTexture (zero diagonal vertex aliasing)
  const texSize = segments >= 128 ? 768 : 128;
  const texData = new Uint8Array(texSize * texSize * 4);
  const cSumpDeep = new THREE.Color(MINE_3D_COLORS.sealBrown);
  const cHematiteRust = new THREE.Color(MINE_3D_COLORS.hematiteRust);
  const cHematiteOchre = new THREE.Color(MINE_3D_COLORS.hematiteOchre);
  const cSandstone = new THREE.Color(MINE_3D_COLORS.sandstone);
  const cBenchLight = new THREE.Color(MINE_3D_COLORS.dun);
  const cSlateRock = new THREE.Color(MINE_3D_COLORS.slateRock);
  const scratch = new THREE.Color();
  const gradStep = 14;

  for (let py = 0; py < texSize; py += 1) {
    const wz = (py / (texSize - 1) - 0.5) * spanM;
    for (let px = 0; px < texSize; px += 1) {
      const wx = (px / (texSize - 1) - 0.5) * spanM;
      const y = sampleMineElevation(wx, wz, anchor);
      const gx =
        (sampleMineElevation(wx + gradStep, wz, anchor) -
          sampleMineElevation(wx - gradStep, wz, anchor)) /
        (2 * gradStep);
      const gz =
        (sampleMineElevation(wx, wz + gradStep, anchor) -
          sampleMineElevation(wx, wz - gradStep, anchor)) /
        (2 * gradStep);
      const euclideanSlope = Math.hypot(gx, gz);
      const riserBlend = smoothstep01((euclideanSlope - 0.06) / 0.14);
      const mineralGrain =
        0.5 + 0.5 * Math.sin(wx * 0.0042 - wz * 0.0038 + y * 0.16);

      if (y < -76) {
        const floorFade = smoothstep01((y + 112) / 36);
        scratch
          .copy(cSumpDeep)
          .lerp(cHematiteRust, 0.35 + floorFade * 0.45)
          .lerp(cHematiteOchre, mineralGrain * 0.12);
      } else if (y < 33) {
        const benchBand = clamp((y + 76) / 109, 0, 1);
        scratch
          .copy(cHematiteOchre)
          .lerp(cSandstone, 0.28 + benchBand * 0.56)
          .lerp(cBenchLight, mineralGrain * 0.12);
        const wallTone = cHematiteRust
          .clone()
          .lerp(cSumpDeep, (1 - benchBand) * 0.48);
        scratch.lerp(wallTone, riserBlend * 0.92);
      } else {
        const outerMix = clamp((y - 33) / 22, 0, 1);
        scratch
          .copy(cSandstone)
          .lerp(cBenchLight, 0.36 * (1 - outerMix))
          .lerp(cSlateRock, 0.22 + outerMix * 0.45);
        scratch.lerp(cHematiteOchre, riserBlend * 0.38);
      }

      const idx = (py * texSize + px) * 4;
      texData[idx] = Math.round(scratch.r * 255);
      texData[idx + 1] = Math.round(scratch.g * 255);
      texData[idx + 2] = Math.round(scratch.b * 255);
      texData[idx + 3] = 255;
    }
  }

  const strataTexture = new THREE.DataTexture(
    texData,
    texSize,
    texSize,
    THREE.RGBAFormat
  );
  strataTexture.colorSpace = THREE.SRGBColorSpace;
  strataTexture.minFilter = THREE.LinearFilter;
  strataTexture.magFilter = THREE.LinearFilter;
  strataTexture.wrapS = THREE.ClampToEdgeWrapping;
  strataTexture.wrapT = THREE.ClampToEdgeWrapping;
  strataTexture.flipY = false;
  strataTexture.needsUpdate = true;

  const terrainMaterial = new THREE.MeshStandardMaterial({
    map: strataTexture,
    roughness: 0.9,
    metalness: 0.04,
    flatShading: false,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });

  const terrainMesh = new THREE.Mesh(geometry, terrainMaterial);
  terrainMesh.name = 'mine-terraced-terrain';
  terrainMesh.receiveShadow = true;

  // Angular polygonal bench edge contours matching the exact quarry facet scale
  const pitXZ = getMinePitCenterXZ(anchor);
  const contourVertices: number[] = [];
  const angularSteps = 72;
  const benchCount = 7;
  const rimRadiusM = 2500;

  for (let b = 1; b <= benchCount; b += 1) {
    const rTarget = ((b - 0.14) / benchCount) * rimRadiusM;
    for (let s = 0; s < angularSteps; s += 1) {
      const a0 = (s / angularSteps) * Math.PI * 2;
      const a1 = ((s + 1) / angularSteps) * Math.PI * 2;
      const f0 =
        1 + 0.048 * Math.cos(6 * a0 - 0.55) + 0.026 * Math.cos(10 * a0 + 0.85);
      const f1 =
        1 + 0.048 * Math.cos(6 * a1 - 0.55) + 0.026 * Math.cos(10 * a1 + 0.85);
      const r0 = rTarget / f0;
      const r1 = rTarget / f1;
      const x0 = pitXZ.x + Math.cos(a0) * r0 * 1.18;
      const z0 = pitXZ.z + Math.sin(a0) * r0 * 0.92;
      const x1 = pitXZ.x + Math.cos(a1) * r1 * 1.18;
      const z1 = pitXZ.z + Math.sin(a1) * r1 * 0.92;

      contourVertices.push(
        x0,
        sampleMineElevation(x0, z0, anchor) + 1.9,
        z0,
        x1,
        sampleMineElevation(x1, z1, anchor) + 1.9,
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
    opacity: 0.42,
  });
  const contourLines = new THREE.LineSegments(contourGeom, contourMat);
  contourLines.name = 'mine-terrace-contours';

  return { terrainMesh, contourLines };
}

/**
 * Construct a single merged 3D flat ribbon mesh for `.graphml` haul roads so roads read
 * clearly as compacted slate corridors over bright iron-ore benches.
 */
export function buildRoadRibbonMesh(
  polylines: ReadonlyArray<ReadonlyArray<THREE.Vector3>>,
  options: {
    halfWidthM?: number;
    color?: string;
    opacity?: number;
    emissive?: string;
    emissiveIntensity?: number;
  } = {}
): THREE.Mesh {
  const {
    halfWidthM = 14,
    color = MINE_3D_COLORS.haulRoadDark,
    opacity = 0.95,
    emissive,
    emissiveIntensity = 0,
  } = options;

  const positions: number[] = [];
  for (const pts of polylines) {
    if (pts.length < 2) continue;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.25) continue;
      const nx = (-dz / len) * halfWidthM;
      const nz = (dx / len) * halfWidthM;

      const ax = p0.x - nx;
      const az = p0.z - nz;
      const bx = p0.x + nx;
      const bz = p0.z + nz;
      const cx = p1.x + nx;
      const cz = p1.z + nz;
      const ex = p1.x - nx;
      const ez = p1.z - nz;

      positions.push(
        ax, p0.y, az,
        bx, p0.y, bz,
        cx, p1.y, cz,
        ax, p0.y, az,
        cx, p1.y, cz,
        ex, p1.y, ez
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.85,
    metalness: 0.08,
    side: THREE.DoubleSide,
    transparent: opacity < 1,
    opacity,
    emissive: emissive ?? color,
    emissiveIntensity,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Construct a procedural Medical HQ dispatch building + raised H-Helipad + standby ambulance bay.
 */
export function buildMedicalHqLandmark(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'mine-medical-hq-landmark';

  const padMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.slateRock,
    roughness: 0.8,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.dunLight,
    roughness: 0.55,
  });
  const roofTrimMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.bistre,
    roughness: 0.65,
  });
  const crossMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.sealBrown,
    emissive: MINE_3D_COLORS.sealBrown,
    emissiveIntensity: 0.22,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.gold,
    emissive: MINE_3D_COLORS.gold,
    emissiveIntensity: 0.35,
  });

  // Base concrete compound terrace
  const basePad = new THREE.Mesh(new THREE.BoxGeometry(270, 14, 210), padMat);
  basePad.position.set(0, 7, 0);
  group.add(basePad);

  // Main dispatch hall building
  const building = new THREE.Mesh(new THREE.BoxGeometry(128, 48, 92), wallMat);
  building.position.set(-48, 38, -28);
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(134, 8, 98), roofTrimMat);
  roofCap.position.set(-48, 65, -28);
  group.add(building, roofCap);

  // Medical Cross emblem on roof
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(46, 4, 14), crossMat);
  crossH.position.set(-48, 71, -28);
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(14, 4, 46), crossMat);
  crossV.position.set(-48, 71, -28);
  group.add(crossH, crossV);

  // Raised circular Helipad beside dispatch hall
  const heliPad = new THREE.Mesh(new THREE.CylinderGeometry(58, 64, 12, 24), roofTrimMat);
  heliPad.position.set(66, 20, -18);
  const heliRingGeo = new THREE.RingGeometry(46, 54, 24);
  heliRingGeo.rotateX(-Math.PI / 2);
  const heliRing = new THREE.Mesh(heliRingGeo, goldMat);
  heliRing.position.set(66, 27, -18);
  const hLeft = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 38), wallMat);
  hLeft.position.set(52, 27, -18);
  const hRight = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 38), wallMat);
  hRight.position.set(80, 27, -18);
  const hMid = new THREE.Mesh(new THREE.BoxGeometry(28, 3, 8), wallMat);
  hMid.position.set(66, 27, -18);
  group.add(heliPad, heliRing, hLeft, hRight, hMid);

  // Standby ambulance garage bay canopy & standby truck silhouette
  const canopyRoof = new THREE.Mesh(new THREE.BoxGeometry(118, 6, 46), roofTrimMat);
  canopyRoof.position.set(-44, 42, 62);
  const bayBody = new THREE.Mesh(new THREE.BoxGeometry(42, 22, 26), wallMat);
  bayBody.position.set(-64, 25, 62);
  const bayStripe = new THREE.Mesh(new THREE.BoxGeometry(43, 5, 27), crossMat);
  bayStripe.position.set(-64, 25, 62);
  group.add(canopyRoof, bayBody, bayStripe);

  return group;
}

/**
 * Construct low-poly geotechnical slope radar tripod, parked haul truck & mining excavator.
 */
export function buildPitBenchEquipmentGroup(
  variant: 'sector1' | 'sector4' | 'hazard'
): THREE.Group {
  const group = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.bistre,
    roughness: 0.7,
  });
  const ochreMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.gold,
    roughness: 0.48,
  });
  const rustMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.hematiteOchre,
    roughness: 0.55,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.dunLight,
    roughness: 0.45,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: variant === 'sector4' || variant === 'hazard' ? MINE_3D_COLORS.sealBrown : MINE_3D_COLORS.gold,
    emissive: variant === 'sector4' || variant === 'hazard' ? MINE_3D_COLORS.sealBrown : MINE_3D_COLORS.gold,
    emissiveIntensity: 0.45,
  });

  // Geotechnical slope radar watchtower / tripod
  const towerMatBase = new THREE.Mesh(new THREE.CylinderGeometry(24, 34, 14, 8), darkMat);
  towerMatBase.position.set(0, 7, 0);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(6, 12, 64, 6), darkMat);
  mast.position.set(0, 44, 0);
  const radarHead = new THREE.Mesh(new THREE.BoxGeometry(26, 18, 22), beaconMat);
  radarHead.position.set(0, 78, 0);
  group.add(towerMatBase, mast, radarHead);

  if (variant === 'sector4') {
    // Low-poly mining excavator next to Sector 4 cut wall
    const tracks = new THREE.Mesh(new THREE.BoxGeometry(48, 12, 68), darkMat);
    tracks.position.set(-76, 6, 36);
    const cabHouse = new THREE.Mesh(new THREE.BoxGeometry(40, 26, 44), rustMat);
    cabHouse.position.set(-76, 25, 36);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(12, 12, 66), ochreMat);
    boom.rotation.x = -0.55;
    boom.position.set(-76, 48, 68);
    group.add(tracks, cabHouse, boom);
  } else {
    // Parked heavy iron-ore haul truck silhouette
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(40, 16, 72), darkMat);
    chassis.position.set(74, 14, 24);
    const dumpBed = new THREE.Mesh(new THREE.BoxGeometry(42, 24, 52), ochreMat);
    dumpBed.position.set(74, 30, 14);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(30, 20, 20), whiteMat);
    cab.position.set(74, 28, 48);
    group.add(chassis, dumpBed, cab);
  }

  return group;
}

/**
 * Construct an angular rockfall / landslide boulder pile with outer hazard perimeter ring.
 */
export function buildRockfallHazardCluster(radiusM: number): {
  cluster: THREE.Group;
  hazardRing: THREE.Mesh;
} {
  const cluster = new THREE.Group();
  const boulderSpecs: ReadonlyArray<{ x: number; y: number; z: number; r: number; color: string }> = [
    { x: 0, y: 26, z: 0, r: 38, color: MINE_3D_COLORS.sealBrown },
    { x: -34, y: 18, z: 22, r: 28, color: MINE_3D_COLORS.hematiteRust },
    { x: 36, y: 16, z: -18, r: 26, color: MINE_3D_COLORS.haulRoadDark },
    { x: 18, y: 20, z: 32, r: 24, color: MINE_3D_COLORS.hematiteRust },
    { x: -24, y: 14, z: -30, r: 22, color: MINE_3D_COLORS.sealBrown },
  ];

  for (const spec of boulderSpecs) {
    const geo = new THREE.DodecahedronGeometry(spec.r, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: spec.color,
      roughness: 0.92,
      flatShading: true,
    });
    const rock = new THREE.Mesh(geo, mat);
    rock.position.set(spec.x, spec.y, spec.z);
    rock.rotation.set(spec.x * 0.03, spec.z * 0.04, spec.r * 0.05);
    rock.scale.set(1.15, 0.78, 1.05);
    cluster.add(rock);
  }

  const ringGeo = new THREE.RingGeometry(
    clamp(radiusM * 0.75, 72, 195),
    clamp(radiusM * 0.96, 92, 225),
    32
  );
  ringGeo.rotateX(-Math.PI / 2);
  const hazardRing = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({
      color: MINE_3D_COLORS.sealBrown,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    })
  );

  return { cluster, hazardRing };
}

/**
 * Create evenly spaced directional flow chevrons that glide along an active corridor arc.
 */
export function buildRouteFlowChevrons(
  count = 6,
  colorHex: string = MINE_3D_COLORS.gold
): THREE.Mesh[] {
  const chevrons: THREE.Mesh[] = [];
  const geo = new THREE.ConeGeometry(16, 38, 4);
  geo.rotateX(Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.55,
    roughness: 0.3,
  });

  for (let i = 0; i < count; i += 1) {
    const mesh = new THREE.Mesh(geo, mat);
    chevrons.push(mesh);
  }
  return chevrons;
}

/**
 * Construct a procedural 3D emergency responder rig (`+Z` forward) with ground beacon ring.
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
    roughness: 0.42,
    metalness: 0.22,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.bistre,
    roughness: 0.6,
    metalness: 0.2,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.sealBrown,
    roughness: 0.45,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.55,
    roughness: 0.3,
  });

  // Main chassis / fuselage (scaled for clear isometric legibility across 2.5km pit)
  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(isAerial ? 62 : 70, isAerial ? 36 : 44, isAerial ? 140 : 132),
    bodyMat
  );
  chassis.position.set(0, isAerial ? 32 : 30, 0);
  group.add(chassis);

  // High-contrast emergency side stripe
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(isAerial ? 64 : 72, 10, isAerial ? 136 : 128),
    stripeMat
  );
  stripe.position.set(0, isAerial ? 32 : 30, 0);
  group.add(stripe);

  // Forward cab / cockpit nose oriented +Z
  const cab = new THREE.Mesh(
    new THREE.BoxGeometry(isAerial ? 48 : 60, isAerial ? 26 : 32, 44),
    trimMat
  );
  cab.position.set(0, isAerial ? 26 : 24, 72);
  group.add(cab);

  // Directional nose wedge
  const nose = new THREE.Mesh(new THREE.ConeGeometry(28, 40, 4), accentMat);
  nose.rotation.x = Math.PI / 2;
  nose.rotation.y = Math.PI / 4;
  nose.position.set(0, 28, 104);
  group.add(nose);

  let rotorMesh: THREE.Group | null = null;
  if (isAerial) {
    const skidL = new THREE.Mesh(new THREE.BoxGeometry(10, 7, 130), trimMat);
    skidL.position.set(-34, 8, 0);
    const skidR = skidL.clone();
    skidR.position.set(34, 8, 0);
    group.add(skidL, skidR);

    rotorMesh = new THREE.Group();
    rotorMesh.position.set(0, 58, 0);
    const bladeA = new THREE.Mesh(new THREE.BoxGeometry(210, 4, 16), trimMat);
    const bladeB = new THREE.Mesh(new THREE.BoxGeometry(16, 4, 210), trimMat);
    rotorMesh.add(bladeA, bladeB);
    group.add(rotorMesh);
  } else {
    const wheelGeo = new THREE.CylinderGeometry(16, 16, 14, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelOffsets: ReadonlyArray<[number, number]> = [
      [-37, 42],
      [37, 42],
      [-37, -42],
      [37, -42],
    ];
    for (const [wx, wz] of wheelOffsets) {
      const wheel = new THREE.Mesh(wheelGeo, trimMat);
      wheel.position.set(wx, 16, wz);
      group.add(wheel);
    }
  }

  // Emergency roof lightbar strobe dome
  const beaconMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(14, 16, 16, 12),
    accentMat
  );
  beaconMesh.position.set(0, isAerial ? 54 : 58, 24);
  group.add(beaconMesh);

  // Ground halo ring under chassis so vehicle tracks effortlessly at any zoom
  const haloGeo = new THREE.RingGeometry(82, 102, 28);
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
  haloMesh.position.set(0, 3, 12);
  group.add(haloMesh);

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
