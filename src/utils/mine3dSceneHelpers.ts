import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import {
  MINE_3D_ANCHOR,
  MINE_RIM_RADIUS_M,
  MINE_TERRAIN_SPAN_M,
  getMinePitCenterXZ,
  lonLatToWorld3,
  sampleBaseQuarryElevation,
  sampleMineElevation,
  sampleMineRoadCarveField,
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
  skyZenith: '#CFD6DA',
  hematiteRust: '#7C3322',
  hematiteOchre: '#B8733F',
  sandstone: '#D8C3A5',
  slateRock: '#7A858B',
  mountainCrest: '#63564D',
  crusherSteel: '#5A5048',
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
    sampleHeight?: (x: number, z: number) => number;
  } = {}
): THREE.Vector3[] {
  const {
    yOffset = 3.2,
    maxSegmentStepM = 70,
    anchor = MINE_3D_ANCHOR,
    sampleHeight,
  } = options;
  if (lngLatPoints.length === 0) {
    return [];
  }

  const projectVertex = (lng: number, lat: number): THREE.Vector3 => {
    const pt = lonLatToWorld3(lng, lat, yOffset, anchor);
    if (!sampleHeight) {
      return new THREE.Vector3(pt.x, pt.y, pt.z);
    }
    return new THREE.Vector3(pt.x, sampleHeight(pt.x, pt.z) + yOffset, pt.z);
  };

  const out: THREE.Vector3[] = [];
  for (let i = 0; i < lngLatPoints.length; i += 1) {
    const curr = projectVertex(lngLatPoints[i][0], lngLatPoints[i][1]);
    if (i === 0) {
      out.push(curr);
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
      out.push(projectVertex(lng, lat));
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
    sampleHeight?: (x: number, z: number) => number;
  } = {}
): WorldArcPath {
  const {
    yOffset = 5.5,
    aerial = false,
    anchor = MINE_3D_ANCHOR,
    sampleHeight,
  } = options;
  if (latLngPath.length === 0) {
    return { points: [], cumDistM: [], totalLengthM: 0 };
  }

  const lngLatPoints: GeoJsonLngLat[] = latLngPath.map(([lat, lng]) => [lng, lat]);
  const rawPoints = subdivideWorldPolyline(lngLatPoints, {
    yOffset,
    maxSegmentStepM: aerial ? 95 : 65,
    anchor,
    sampleHeight,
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
    segments = 112,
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
    // Concentrate vertex density tightly across the carved quarry pit walls and benches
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
    const wx = tx * (0.20 + 0.80 * tx * tx);
    const wz = tz * (0.20 + 0.80 * tz * tz);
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

  // Bake high-relief iron-ore strata, carved roadbed surfaces & DGMS rock safety berms (single-pass cache)
  const texSize = segments >= 64 ? 448 : 128;
  const texData = new Uint8Array(texSize * texSize * 4);
  const roughData = new Uint8Array(texSize * texSize * 4);
  const normSize = segments >= 64 ? 256 : 64;
  const normData = new Uint8Array(normSize * normSize * 4);

  const elevGrid = new Float32Array(texSize * texSize);
  const roadGrid = new Float32Array(texSize * texSize);
  const bermGrid = new Float32Array(texSize * texSize);
  for (let py = 0; py < texSize; py += 1) {
    const wz = (py / (texSize - 1) - 0.5) * spanM;
    for (let px = 0; px < texSize; px += 1) {
      const wx = (px / (texSize - 1) - 0.5) * spanM;
      const carve = sampleMineRoadCarveField(wx, wz, anchor);
      const cell = py * texSize + px;
      elevGrid[cell] = carve.elevationM;
      roadGrid[cell] = carve.roadMask;
      bermGrid[cell] = carve.bermMask;
    }
  }

  const cSumpDeep = new THREE.Color(MINE_3D_COLORS.sealBrown);
  const cHematiteRust = new THREE.Color(MINE_3D_COLORS.hematiteRust);
  const cHematiteOchre = new THREE.Color(MINE_3D_COLORS.hematiteOchre);
  const cSandstone = new THREE.Color(MINE_3D_COLORS.sandstone);
  const cBenchLight = new THREE.Color(MINE_3D_COLORS.dun);
  const cSlateRock = new THREE.Color(MINE_3D_COLORS.slateRock);
  const cMountainCrest = new THREE.Color(MINE_3D_COLORS.mountainCrest);
  const cRoadbed = new THREE.Color(MINE_3D_COLORS.haulRoadDark);
  const cRoadTrackDark = new THREE.Color('#37302B');
  const scratch = new THREE.Color();
  const cellSpanM = spanM / Math.max(1, texSize - 1);

  for (let py = 0; py < texSize; py += 1) {
    const wz = (py / (texSize - 1) - 0.5) * spanM;
    const py0 = Math.max(0, py - 1);
    const py1 = Math.min(texSize - 1, py + 1);
    for (let px = 0; px < texSize; px += 1) {
      const wx = (px / (texSize - 1) - 0.5) * spanM;
      const px0 = Math.max(0, px - 1);
      const px1 = Math.min(texSize - 1, px + 1);
      const cell = py * texSize + px;
      const y = elevGrid[cell];
      const gx = (elevGrid[py * texSize + px1] - elevGrid[py * texSize + px0]) / Math.max(1, (px1 - px0) * cellSpanM);
      const gz = (elevGrid[py1 * texSize + px] - elevGrid[py0 * texSize + px]) / Math.max(1, (py1 - py0) * cellSpanM);
      const euclideanSlope = Math.hypot(gx, gz);
      const riserBlend = smoothstep01((euclideanSlope - 0.12) / 0.28);
      const mineralGrain =
        0.5 +
        0.34 * Math.sin(wx * 0.0095 + wz * 0.0081) +
        0.16 * Math.cos(wx * 0.021 - wz * 0.017);

      if (y < -52) {
        const floorFade = smoothstep01((y + 88) / 36);
        scratch
          .copy(cHematiteRust)
          .lerp(cHematiteOchre, 0.26 + floorFade * 0.44 + mineralGrain * 0.16)
          .lerp(cSumpDeep, (1 - floorFade) * 0.42);
      } else if (y < 89) {
        const benchBand = clamp((y + 52) / 141, 0, 1);
        scratch
          .copy(cHematiteOchre)
          .lerp(cSandstone, 0.34 + benchBand * 0.48)
          .lerp(cBenchLight, mineralGrain * 0.18);
        const wallTone = cHematiteRust
          .clone()
          .lerp(cSumpDeep, (1 - benchBand) * 0.32);
        scratch.lerp(wallTone, riserBlend * 0.84);
      } else {
        const peakMix = clamp((y - 89) / 360, 0, 1);
        scratch
          .copy(cSandstone)
          .lerp(cSlateRock, 0.36 + peakMix * 0.44)
          .lerp(cMountainCrest, peakMix * 0.54 + mineralGrain * 0.14);
        scratch.lerp(cHematiteRust, riserBlend * 0.3);
      }

      const roadMask = roadGrid[cell];
      const bermMask = bermGrid[cell];

      // Paint compacted slate/iron-dust haul carriageway into the carved road ledge
      if (roadMask > 0.05) {
        const trackTone = cRoadbed.clone().lerp(cRoadTrackDark, 0.25 + mineralGrain * 0.2);
        scratch.lerp(trackTone, roadMask * 0.88);
      }

      // Paint sunlit coarse crushed rock onto the downhill DGMS safety berm shoulder
      if (bermMask > 0.08) {
        const bermTone = cHematiteOchre.clone().lerp(cBenchLight, 0.42 + mineralGrain * 0.22);
        scratch.lerp(bermTone, bermMask * 0.85);
      }

      const idx = cell * 4;
      texData[idx] = Math.round(scratch.r * 255);
      texData[idx + 1] = Math.round(scratch.g * 255);
      texData[idx + 2] = Math.round(scratch.b * 255);
      texData[idx + 3] = 255;

      const roadSmoothFactor = roadMask * 0.16;
      const bermRoughBoost = bermMask * 0.12;
      const roughByte = Math.round(
        clamp(0.78 + riserBlend * 0.17 + bermRoughBoost - roadSmoothFactor, 0.6, 0.98) * 255
      );
      roughData[idx] = roughByte;
      roughData[idx + 1] = roughByte;
      roughData[idx + 2] = roughByte;
      roughData[idx + 3] = 255;
    }
  }

  for (let py = 0; py < normSize; py += 1) {
    const wz = (py / (normSize - 1) - 0.5) * spanM;
    for (let px = 0; px < normSize; px += 1) {
      const wx = (px / (normSize - 1) - 0.5) * spanM;
      const dnx =
        0.24 * Math.cos(wx * 0.015 + wz * 0.008) +
        0.14 * Math.cos(wx * 0.042 - wz * 0.036);
      const dny =
        0.24 * Math.sin(wz * 0.014 - wx * 0.007) +
        0.14 * Math.sin(wz * 0.039 + wx * 0.031);
      const nx = -dnx;
      const ny = -dny;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const idx = (py * normSize + px) * 4;
      normData[idx] = Math.round(((nx * invLen) * 0.5 + 0.5) * 255);
      normData[idx + 1] = Math.round(((ny * invLen) * 0.5 + 0.5) * 255);
      normData[idx + 2] = Math.round(((nz * invLen) * 0.5 + 0.5) * 255);
      normData[idx + 3] = 255;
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

  const roughnessMap = new THREE.DataTexture(
    roughData,
    texSize,
    texSize,
    THREE.RGBAFormat
  );
  roughnessMap.minFilter = THREE.LinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.flipY = false;
  roughnessMap.needsUpdate = true;

  const normalMap = new THREE.DataTexture(
    normData,
    normSize,
    normSize,
    THREE.RGBAFormat
  );
  normalMap.minFilter = THREE.LinearFilter;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.flipY = false;
  normalMap.needsUpdate = true;

  const terrainMaterial = new THREE.MeshStandardMaterial({
    map: strataTexture,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.94,
    metalness: 0.05,
    flatShading: false,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });

  const terrainMesh = new THREE.Mesh(geometry, terrainMaterial);
  terrainMesh.name = 'mine-terraced-terrain';
  terrainMesh.castShadow = true;
  terrainMesh.receiveShadow = true;

  // Angular polygonal bench edge contours broken cleanly wherever haul ramps cut through ledges
  const pitXZ = getMinePitCenterXZ(anchor);
  const contourVertices: number[] = [];
  const angularSteps = 96;
  const benchCount = 6;
  const rimRadiusM = MINE_RIM_RADIUS_M;

  for (let b = 1; b <= benchCount; b += 1) {
    const rTarget = ((b - 0.16) / benchCount) * rimRadiusM;
    for (let s = 0; s < angularSteps; s += 1) {
      const a0 = (s / angularSteps) * Math.PI * 2;
      const a1 = ((s + 1) / angularSteps) * Math.PI * 2;
      const f0 =
        1 +
        0.055 * Math.cos(6 * a0 - 0.55) +
        0.028 * Math.cos(10 * a0 + 0.85) +
        0.032 * Math.sin(3 * a0 + 0.9);
      const f1 =
        1 +
        0.055 * Math.cos(6 * a1 - 0.55) +
        0.028 * Math.cos(10 * a1 + 0.85) +
        0.032 * Math.sin(3 * a1 + 0.9);
      const r0 = rTarget / f0;
      const r1 = rTarget / f1;
      const x0 = pitXZ.x + Math.cos(a0) * r0 * 1.14;
      const z0 = pitXZ.z + Math.sin(a0) * r0 * 0.92;
      const x1 = pitXZ.x + Math.cos(a1) * r1 * 1.14;
      const z1 = pitXZ.z + Math.sin(a1) * r1 * 0.92;

      const s0 = sampleMineRoadCarveField(x0, z0, anchor);
      const s1 = sampleMineRoadCarveField(x1, z1, anchor);
      if (s0.roadMask >= 0.35 || s1.roadMask >= 0.35) {
        continue;
      }

      contourVertices.push(
        x0,
        s0.elevationM + 2.2,
        z0,
        x1,
        s1.elevationM + 2.2,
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
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Construct raised triangular 3D DGMS safety berm boulder windrows strictly along the
 * downhill outer shoulder of open-pit haul roads.
 */
export function buildHaulRoadBermCurbsMesh(
  polylines: ReadonlyArray<ReadonlyArray<THREE.Vector3>>,
  options: {
    roadHalfWidthM?: number;
    bermWidthM?: number;
    bermHeightM?: number;
    color?: string;
    anchor?: GeoJsonLngLat;
  } = {}
): THREE.Mesh {
  const {
    roadHalfWidthM = 15.5,
    bermWidthM = 5.4,
    bermHeightM = 3.2,
    color = MINE_3D_COLORS.hematiteOchre,
    anchor = MINE_3D_ANCHOR,
  } = options;

  const pitXZ = getMinePitCenterXZ(anchor);
  const positions: number[] = [];
  for (const pts of polylines) {
    if (pts.length < 2) continue;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const midX = (p0.x + p1.x) * 0.5;
      const midZ = (p0.z + p1.z) * 0.5;
      if (Math.hypot(midX - pitXZ.x, midZ - pitXZ.z) < 220) continue;
      const yPlus = sampleBaseQuarryElevation(midX + nx * 28, midZ + nz * 28, anchor);
      const yMinus = sampleBaseQuarryElevation(midX - nx * 28, midZ - nz * 28, anchor);
      const toPitDot = (pitXZ.x - midX) * nx + (pitXZ.z - midZ) * nz;
      const sign =
        Math.abs(yPlus - yMinus) >= 2.0 ? (yPlus <= yMinus ? 1 : -1) : toPitDot >= 0 ? 1 : -1;
      const inOff = (roadHalfWidthM - 0.5) * sign;
      const peakOff = (roadHalfWidthM + bermWidthM * 0.45) * sign;
      const outOff = (roadHalfWidthM + bermWidthM) * sign;

      const aIn = new THREE.Vector3(p0.x + nx * inOff, p0.y - 0.4, p0.z + nz * inOff);
      const aPeak = new THREE.Vector3(p0.x + nx * peakOff, p0.y + bermHeightM, p0.z + nz * peakOff);
      const aOut = new THREE.Vector3(p0.x + nx * outOff, p0.y - 1.2, p0.z + nz * outOff);

      const bIn = new THREE.Vector3(p1.x + nx * inOff, p1.y - 0.4, p1.z + nz * inOff);
      const bPeak = new THREE.Vector3(p1.x + nx * peakOff, p1.y + bermHeightM, p1.z + nz * peakOff);
      const bOut = new THREE.Vector3(p1.x + nx * outOff, p1.y - 1.2, p1.z + nz * outOff);

      // Inner berm slope + outer drop slope quads
      positions.push(
        aIn.x, aIn.y, aIn.z, aPeak.x, aPeak.y, aPeak.z, bPeak.x, bPeak.y, bPeak.z,
        aIn.x, aIn.y, aIn.z, bPeak.x, bPeak.y, bPeak.z, bIn.x, bIn.y, bIn.z,
        aPeak.x, aPeak.y, aPeak.z, aOut.x, aOut.y, aOut.z, bOut.x, bOut.y, bOut.z,
        aPeak.x, aPeak.y, aPeak.z, bOut.x, bOut.y, bOut.z, bPeak.x, bPeak.y, bPeak.z
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.94,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'mine-haul-safety-berms';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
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
  enableShadowFlags(group);

  return group;
}

/**
 * Construct a high-detail procedural primary jaw ore crusher & silo complex for the upper pit rim.
 */
export function buildOreCrusherComplex(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'mine-ore-crusher-complex';

  const steelMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.crusherSteel,
    roughness: 0.62,
    metalness: 0.35,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.slateRock,
    roughness: 0.72,
    metalness: 0.15,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.sandstone,
    roughness: 0.88,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.gold,
    emissive: MINE_3D_COLORS.gold,
    emissiveIntensity: 0.25,
    roughness: 0.45,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.bistre,
    roughness: 0.7,
  });

  // Concrete foundation apron
  const apron = new THREE.Mesh(new THREE.BoxGeometry(280, 18, 210), concreteMat);
  apron.position.set(0, 9, 0);
  group.add(apron);

  // Main multi-tier crusher house + receiving dump hopper funnel
  const house = new THREE.Mesh(new THREE.BoxGeometry(118, 86, 108), wallMat);
  house.position.set(-48, 60, -14);
  const hopper = new THREE.Mesh(new THREE.CylinderGeometry(54, 24, 42, 4), steelMat);
  hopper.rotation.y = Math.PI / 4;
  hopper.position.set(-48, 120, -14);
  const roofFrame = new THREE.Mesh(new THREE.BoxGeometry(126, 10, 116), roofMat);
  roofFrame.position.set(-48, 105, -14);
  group.add(house, hopper, roofFrame);

  // Twin vertical iron-ore storage silos
  for (const offsetZ of [-42, 42]) {
    const silo = new THREE.Mesh(new THREE.CylinderGeometry(36, 36, 104, 16), steelMat);
    silo.position.set(66, 70, offsetZ);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(38, 22, 16), accentMat);
    cap.position.set(66, 132, offsetZ);
    group.add(silo, cap);
  }

  // Elevated conveyor feed bridge linking crusher house to twin silos
  const gantry = new THREE.Mesh(new THREE.BoxGeometry(132, 16, 26), steelMat);
  gantry.position.set(8, 106, 0);
  const band = new THREE.Mesh(new THREE.BoxGeometry(134, 4, 28), accentMat);
  band.position.set(8, 114, 0);
  group.add(gantry, band);

  enableShadowFlags(group);
  return group;
}

/**
 * Enable castShadow / receiveShadow uniformly across structural 3D landmark meshes.
 */
function enableShadowFlags(root: THREE.Object3D): void {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const geo = child.geometry;
      if (!(geo instanceof THREE.RingGeometry)) {
        child.castShadow = true;
      }
      child.receiveShadow = true;
    }
  });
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

  enableShadowFlags(group);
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

  enableShadowFlags(cluster);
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

  enableShadowFlags(group);
  return { group, beaconMesh, rotorMesh };
}

/**
 * Construct a warm daylight plateau sky dome shader mesh (`BackSide`, depthWrite false)
 * so the 3D quarry horizon blends naturally into distant Sandur ridge atmosphere.
 */
export function buildDaylightSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(16500, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      horizonColor: { value: new THREE.Color(MINE_3D_COLORS.skyFog) },
      midColor: { value: new THREE.Color(MINE_3D_COLORS.skyDaylight) },
      zenithColor: { value: new THREE.Color(MINE_3D_COLORS.skyZenith) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 horizonColor;
      uniform vec3 midColor;
      uniform vec3 zenithColor;
      varying vec3 vWorldPos;
      void main() {
        float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.22, h));
        col = mix(col, zenithColor, smoothstep(0.22, 0.78, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(geo, mat);
  skyDome.name = 'mine-daylight-sky-dome';
  skyDome.renderOrder = -10;
  return skyDome;
}

const _surfaceRaycaster = new THREE.Raycaster();
const _surfaceRayOrigin = new THREE.Vector3();
const _surfaceRayDir = new THREE.Vector3(0, -1, 0);

/**
 * Sample true 3D surface elevation at `(x, z)` by raycasting down onto active terrain meshes
 * (loaded `.glb` or procedural quarry mesh), falling back cleanly to analytical `sampleMineElevation`.
 */
export function sampleTerrainSurfaceY(
  x: number,
  z: number,
  terrainTargets: ReadonlyArray<THREE.Object3D>,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): number {
  if (terrainTargets.length > 0) {
    _surfaceRayOrigin.set(x, 2800, z);
    _surfaceRaycaster.set(_surfaceRayOrigin, _surfaceRayDir);
    _surfaceRaycaster.near = 0;
    _surfaceRaycaster.far = 5600;
    const hits = _surfaceRaycaster.intersectObjects(
      terrainTargets as THREE.Object3D[],
      true
    );
    if (hits.length > 0 && Number.isFinite(hits[0].point.y)) {
      return hits[0].point.y;
    }
  }
  return sampleMineElevation(x, z, anchor);
}

/**
 * Sample signed pitch (`rotation.x`, YXZ order, `+Z` forward) matching haul-road slope along `yawRad`.
 */
export function sampleTerrainSlopePitch(
  x: number,
  z: number,
  yawRad: number,
  terrainTargets: ReadonlyArray<THREE.Object3D>,
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR,
  stepM = 20
): number {
  const dx = Math.sin(yawRad) * stepM;
  const dz = Math.cos(yawRad) * stepM;
  const yAhead = sampleTerrainSurfaceY(x + dx, z + dz, terrainTargets, anchor);
  const yBehind = sampleTerrainSurfaceY(x - dx, z - dz, terrainTargets, anchor);
  const rawPitch = -Math.atan2(yAhead - yBehind, 2 * stepM);
  return clamp(rawPitch, -0.45, 0.45);
}

export interface MineGlbManifest {
  terrainGlb: string | null;
  rescueVehicleGlb: string | null;
  rescueHelicopterGlb: string | null;
  haulTruckGlb: string | null;
  excavatorGlb: string | null;
  conveyorGlb: string | null;
}

export interface MineGlbAssetBundle {
  terrainGroup: THREE.Group | null;
  rescueVehicleTemplate: THREE.Group | null;
  rescueHelicopterTemplate: THREE.Group | null;
  haulTruckTemplate: THREE.Group | null;
  excavatorTemplate: THREE.Group | null;
  conveyorTemplate: THREE.Group | null;
  disposeAll: () => void;
}

/**
 * Normalize an arbitrary loaded glTF scene so its largest dimension matches `targetSpanM`,
 * its bottom rests at `y = 0`, and its XZ footprint centers on `(0, 0)`.
 */
export function normalizeLoadedGlbAsset(
  root: THREE.Object3D,
  options: {
    targetSpanM: number;
    yawOffsetRad?: number;
    enableShadows?: boolean;
  }
): THREE.Group {
  const { targetSpanM, yawOffsetRad = 0, enableShadows = true } = options;
  root.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  rawBox.getSize(size);
  rawBox.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
  const uniformScale = targetSpanM / maxDim;

  root.scale.multiplyScalar(uniformScale);
  root.position.set(
    -center.x * uniformScale,
    -rawBox.min.y * uniformScale,
    -center.z * uniformScale
  );

  const container = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.rotation.y = yawOffsetRad;
  pivot.add(root);
  container.add(pivot);

  if (enableShadows) {
    container.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
  }
  return container;
}

/**
 * Build a Three.js `GLTFLoader` pre-wired with local `/draco/` WASM decoder files.
 */
export function createConfiguredGltfLoader(): {
  loader: GLTFLoader;
  draco: DRACOLoader;
} {
  const draco = new DRACOLoader();
  draco.setDecoderPath('/draco/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  return { loader, draco };
}

async function safeLoadGlbNormalized(
  loader: GLTFLoader,
  url: string | null | undefined,
  targetSpanM: number,
  yawOffsetRad = 0
): Promise<THREE.Group | null> {
  if (!url) return null;
  try {
    const gltf = await loader.loadAsync(url);
    return normalizeLoadedGlbAsset(gltf.scene, {
      targetSpanM,
      yawOffsetRad,
      enableShadows: true,
    });
  } catch {
    return null;
  }
}

/**
 * Load `/models/manifest.json` and hydrate all configured local `.glb` assets cleanly
 * without firing 404 requests for unconfigured entries (`terrainGlb: null`).
 */
export async function loadMineAssetBundle(
  manifestUrl = '/models/manifest.json',
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): Promise<MineGlbAssetBundle> {
  const emptyBundle: MineGlbAssetBundle = {
    terrainGroup: null,
    rescueVehicleTemplate: null,
    rescueHelicopterTemplate: null,
    haulTruckTemplate: null,
    excavatorTemplate: null,
    conveyorTemplate: null,
    disposeAll: () => undefined,
  };

  let manifest: Partial<MineGlbManifest> = {};
  try {
    const res = await fetch(manifestUrl);
    if (!res.ok) return emptyBundle;
    manifest = (await res.json()) as Partial<MineGlbManifest>;
  } catch {
    return emptyBundle;
  }

  const { loader, draco } = createConfiguredGltfLoader();
  try {
    const pitCenterXZ = getMinePitCenterXZ(anchor);
    const [
      terrainRaw,
      rescueVehicleTemplate,
      rescueHelicopterTemplate,
      haulTruckTemplate,
      excavatorTemplate,
      conveyorTemplate,
    ] = await Promise.all([
      safeLoadGlbNormalized(loader, manifest.terrainGlb, 5600, 0),
      safeLoadGlbNormalized(loader, manifest.rescueVehicleGlb, 165, 0),
      safeLoadGlbNormalized(loader, manifest.rescueHelicopterGlb, 220, 0),
      safeLoadGlbNormalized(loader, manifest.haulTruckGlb, 145, 0),
      safeLoadGlbNormalized(loader, manifest.excavatorGlb, 220, 0),
      safeLoadGlbNormalized(loader, manifest.conveyorGlb, 320, 0),
    ]);

    if (terrainRaw) {
      terrainRaw.name = 'mine-external-terrain-glb';
      terrainRaw.position.set(pitCenterXZ.x, -340, pitCenterXZ.z);
    }

    const templates = [
      terrainRaw,
      rescueVehicleTemplate,
      rescueHelicopterTemplate,
      haulTruckTemplate,
      excavatorTemplate,
      conveyorTemplate,
    ];

    return {
      terrainGroup: terrainRaw,
      rescueVehicleTemplate,
      rescueHelicopterTemplate,
      haulTruckTemplate,
      excavatorTemplate,
      conveyorTemplate,
      disposeAll: () => {
        for (const tpl of templates) {
          if (tpl) disposeObjectTree(tpl);
        }
      },
    };
  } finally {
    draco.dispose();
  }
}

/**
 * Recursively dispose every BufferGeometry, Material, and Texture in a Three.js subtree,
 * skipping subtrees explicitly tagged `userData.sharedGlbClone` (owned by the template bundle).
 */
export function disposeObjectTree(root: THREE.Object3D): void {
  if (root.userData?.sharedGlbClone) {
    return;
  }
  const meshLike = root as THREE.Mesh | THREE.Line | THREE.Points;
  if (meshLike.geometry && typeof meshLike.geometry.dispose === 'function') {
    meshLike.geometry.dispose();
  }
  const rawMat = (meshLike as { material?: THREE.Material | THREE.Material[] }).material;
  if (rawMat) {
    const materials = Array.isArray(rawMat) ? rawMat : [rawMat];
    for (const mat of materials) {
      const matWithMaps = mat as THREE.MeshStandardMaterial;
      matWithMaps.map?.dispose?.();
      matWithMaps.normalMap?.dispose?.();
      matWithMaps.roughnessMap?.dispose?.();
      matWithMaps.bumpMap?.dispose?.();
      matWithMaps.metalnessMap?.dispose?.();
      matWithMaps.aoMap?.dispose?.();
      matWithMaps.alphaMap?.dispose?.();
      matWithMaps.emissiveMap?.dispose?.();
      mat.dispose();
    }
  }
  for (const child of root.children) {
    disposeObjectTree(child);
  }
}
