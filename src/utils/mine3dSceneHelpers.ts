import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import {
  MINE_3D_ANCHOR,
  MINE_PIT_BENCH_COUNT,
  MINE_RIM_RADIUS_M,
  MINE_RIM_VISUAL_Y,
  MINE_SUMP_VISUAL_Y,
  MINE_TERRAIN_SPAN_M,
  getMinePitCenterXZ,
  lonLatToWorld3,
  lonLatToWorldXZ,
  sampleBaseQuarryElevation,
  sampleMineElevation,
  sampleMineRoadCarveField,
  sampleMineRoadDeckElevation,
  sampleMineRoadSlopePitch,
  sampleMineRoadSurfaceY,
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
  hematiteStrata: '#5C2A1A',
  hematiteOchre: '#8C6B4A',
  basaltRiser: '#3D2E25',
  sandstone: '#D8C3A5',
  slateRock: '#7A858B',
  mountainCrest: '#63564D',
  crusherSteel: '#5A5048',
  haulRoadDark: '#473F38',
  haulRoadCompacted: '#574D45',
  haulRoadTrack: '#7C6E5E',
  haulRoadEmbankment: '#623823',
  haulRoadShoulder: '#9E683E',
} as const;

export { sampleMineRoadSlopePitch, sampleMineRoadSurfaceY };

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
    maxSegmentStepM: aerial ? 95 : 14,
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
 * Clean duplicate/backtracking vertices and gently round tight hairpin kinks along
 * the rendered 3D tactical ribbon (staying well inside the 27m roadbed without altering
 * the finalized quarry terrain mesh or carved spiral roads).
 */
export function smoothMineRouteCornerFillets(
  points: ReadonlyArray<THREE.Vector3>,
  options: {
    minSpacingM?: number;
    angleThresholdDeg?: number;
    filletRadiusM?: number;
  } = {}
): THREE.Vector3[] {
  const {
    minSpacingM = 6,
    angleThresholdDeg = 100,
    filletRadiusM = 9,
  } = options;
  if (points.length < 3) return points.map((p) => p.clone());

  // 1. Strip near-duplicate vertices that cause normal flips / tiny loops
  const deduped: THREE.Vector3[] = [points[0].clone()];
  for (let i = 1; i < points.length - 1; i += 1) {
    if (points[i].distanceTo(deduped[deduped.length - 1]) >= minSpacingM) {
      deduped.push(points[i].clone());
    }
  }
  deduped.push(points[points.length - 1].clone());
  if (deduped.length < 3) return deduped;

  // 2. Round sharp hairpins cleanly inside roadbed bounds via quadratic corner fillet
  const out: THREE.Vector3[] = [deduped[0].clone()];
  for (let i = 1; i < deduped.length - 1; i += 1) {
    const prev = deduped[i - 1];
    const curr = deduped[i];
    const next = deduped[i + 1];
    const inVec = curr.clone().sub(prev);
    const outVec = next.clone().sub(curr);
    const inLen = inVec.length();
    const outLen = outVec.length();
    if (inLen < 1e-3 || outLen < 1e-3) continue;

    const dot = clamp(
      inVec.clone().divideScalar(inLen).dot(outVec.clone().divideScalar(outLen)),
      -1,
      1
    );
    const bendDeg = (Math.acos(dot) * 180) / Math.PI;
    if (bendDeg >= angleThresholdDeg) {
      const pullIn = Math.min(filletRadiusM, inLen * 0.42);
      const pullOut = Math.min(filletRadiusM, outLen * 0.42);
      const pStart = curr.clone().addScaledVector(inVec, -pullIn / inLen);
      const pEnd = curr.clone().addScaledVector(outVec, pullOut / outLen);
      for (const t of [0.0, 0.33, 0.67, 1.0]) {
        const omt = 1 - t;
        out.push(
          new THREE.Vector3(
            omt * omt * pStart.x + 2 * omt * t * curr.x + t * t * pEnd.x,
            omt * omt * pStart.y + 2 * omt * t * curr.y + t * t * pEnd.y,
            omt * omt * pStart.z + 2 * omt * t * curr.z + t * t * pEnd.z
          )
        );
      }
    } else {
      out.push(curr.clone());
    }
  }
  out.push(deduped[deduped.length - 1].clone());
  return out;
}

/**
 * Construct a densely sampled 3D rescue corridor arc locked strictly to the continuous
 * monotonic roadbed centerline elevation (eliminating bench-cliff jumps along every slope).
 */
export function buildMineRoadBoundRouteArc(
  latLngPath: ReadonlyArray<[number, number]>,
  options: {
    yOffset?: number;
    aerial?: boolean;
    anchor?: GeoJsonLngLat;
  } = {}
): WorldArcPath {
  const {
    yOffset = 0.80,
    aerial = false,
    anchor = MINE_3D_ANCHOR,
  } = options;
  return buildDrapedRouteArc(latLngPath, {
    yOffset,
    aerial,
    anchor,
    sampleHeight: (x, z) => sampleMineRoadSurfaceY(x, z, anchor),
  });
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

export interface RockDetailTextureSet {
  detailMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  normalMap: THREE.DataTexture;
}

/** Integer periodic hash in [0, 1) guaranteed seamless over period `period`. */
function periodicHash(ix: number, iy: number, period: number, seed: number): number {
  const px = ((ix % period) + period) % period;
  const py = ((iy % period) + period) % period;
  let h = (px * 374761393 + py * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

/** Smooth periodic value noise in [0, 1) tileable seamlessly across [0..1) UVs. */
function periodicValueNoise(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells;
  const y = v * cells;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = periodicHash(x0, y0, cells, seed);
  const n10 = periodicHash(x0 + 1, y0, cells, seed);
  const n01 = periodicHash(x0, y0 + 1, cells, seed);
  const n11 = periodicHash(x0 + 1, y0 + 1, cells, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/**
 * Generate seamless, high-frequency tiled procedural rock/gravel detail, roughness, and normal maps
 * (`RepeatWrapping`) so macro terrain & rock-spoil ridges read crisp at close zoom.
 */
export function createSeamlessRockDetailTextures(
  size = 512,
  anisotropy = 8
): RockDetailTextureSet {
  const total = size * size;
  const heightField = new Float32Array(total);
  const texData = new Uint8Array(total * 4);
  const roughData = new Uint8Array(total * 4);
  const normData = new Uint8Array(total * 4);

  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      // Sharp high-frequency mineral/gravel grain + anisotropic geological bedding striations (zero large grid spots)
      const n32 = periodicValueNoise(u, v, 32, 29);
      const n96 = periodicValueNoise(u, v, 96, 53);
      const n192 = periodicValueNoise(u, v, 192, 97);
      const n320 = periodicValueNoise(u, v, 320, 173);
      const bedding = periodicValueNoise((u * 0.25 + n32 * 0.08) % 1, (v * 3.0 + n96 * 0.06) % 1, 64, 211);
      const fracture = periodicValueNoise((u * 1.5 - v * 0.5 + 10) % 1, (v * 2.5 + u * 0.4) % 1, 128, 251);
      const pebbleSpeckle = (periodicHash(px, py, size, 131) - 0.5) * 0.16;
      const h = clamp(
        n32 * 0.09 +
          n96 * 0.21 +
          n192 * 0.28 +
          n320 * 0.24 +
          bedding * 0.10 +
          fracture * 0.08 +
          pebbleSpeckle,
        0,
        1
      );

      const cell = py * size + px;
      heightField[cell] = h;

      // Crisp micro-albedo contrast across high-freq grains [0.83..1.03] so planes never look polka-dotted or putty-smooth
      const grainShade = clamp(0.83 + h * 0.20, 0.80, 1.03);
      const warmTint = clamp(grainShade * 1.01, 0, 1);
      const coolTint = clamp(grainShade * 0.98, 0, 1);
      const idx = cell * 4;
      texData[idx] = Math.round(warmTint * 255);
      texData[idx + 1] = Math.round(clamp(grainShade, 0, 1) * 255);
      texData[idx + 2] = Math.round(coolTint * 255);
      texData[idx + 3] = 255;

      // Mineral sparkle vs flat clay dust across roughness [0.46..0.98]
      const roughByte = Math.round(clamp(0.50 + (1 - h) * 0.46, 0.44, 0.98) * 255);
      roughData[idx] = roughByte;
      roughData[idx + 1] = roughByte;
      roughData[idx + 2] = roughByte;
      roughData[idx + 3] = 255;
    }
  }

  for (let py = 0; py < size; py += 1) {
    const py0 = (py - 1 + size) % size;
    const py1 = (py + 1) % size;
    for (let px = 0; px < size; px += 1) {
      const px0 = (px - 1 + size) % size;
      const px1 = (px + 1) % size;
      const dnx = (heightField[py * size + px1] - heightField[py * size + px0]) * 3.1;
      const dny = (heightField[py1 * size + px] - heightField[py0 * size + px]) * 3.1;
      const nx = -dnx;
      const ny = -dny;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const idx = (py * size + px) * 4;
      normData[idx] = Math.round(((nx * invLen) * 0.5 + 0.5) * 255);
      normData[idx + 1] = Math.round(((ny * invLen) * 0.5 + 0.5) * 255);
      normData[idx + 2] = Math.round(((nz * invLen) * 0.5 + 0.5) * 255);
      normData[idx + 3] = 255;
    }
  }

  const safeAniso = clamp(Math.floor(anisotropy), 1, 16);
  const configureTex = (data: Uint8Array, srgb: boolean): THREE.DataTexture => {
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = safeAniso;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    detailMap: configureTex(texData, true),
    roughnessMap: configureTex(roughData, false),
    normalMap: configureTex(normData, false),
  };
}

function pitFacetScale(theta: number): number {
  return (
    1 +
    0.055 * Math.cos(6 * theta - 0.55) +
    0.028 * Math.cos(10 * theta + 0.85) +
    0.032 * Math.sin(3 * theta + 0.9)
  );
}

interface PolarRingSpec {
  rM: number;
  outerBlend: number;
}

/**
 * Build a custom polar concentric ring BufferGeometry aligned natively to every bench lip & toe
 * (`angularSegments` wedges around 360°), eliminating square-grid diagonal sawtooth aliasing.
 */
function buildPolarQuarryIndexedGeometry(
  angularSegments: number,
  tileSizeM: number,
  anchor: GeoJsonLngLat
): {
  geometry: THREE.BufferGeometry;
  roadMasks: Float32Array;
  bermMasks: Float32Array;
} {
  const pitXZ = getMinePitCenterXZ(anchor);
  const pitSteps = MINE_PIT_BENCH_COUNT;
  const stepW = MINE_RIM_RADIUS_M / pitSteps;
  const ringSpecs: PolarRingSpec[] = [];

  // Concentric pit rings placed precisely along flat shelves and sharp bench lip/toe pairs
  const sumpFracs = [0.08, 0.22, 0.40, 0.58, 0.74, 0.815, 0.838, 0.844, 0.90, 0.96, 0.996];
  for (const f of sumpFracs) {
    ringSpecs.push({ rM: f * stepW, outerBlend: 0 });
  }
  const benchFracs = [0.004, 0.14, 0.28, 0.44, 0.60, 0.74, 0.822, 0.838, 0.844, 0.90, 0.96, 0.996];
  for (let b = 1; b < pitSteps; b += 1) {
    for (const f of benchFracs) {
      ringSpecs.push({ rM: (b + f) * stepW, outerBlend: 0 });
    }
  }

  // Exact rim crest + outer apron plateau rings blending smoothly out to Sandur hills horizon
  const outerRadii = [
    MINE_RIM_RADIUS_M,
    MINE_RIM_RADIUS_M + 18,
    MINE_RIM_RADIUS_M + 48,
    MINE_RIM_RADIUS_M + 95,
    1820,
    1940,
    2100,
    2300,
    2550,
    2850,
    3200,
    3620,
    4120,
    4720,
    5420,
    6250,
    7250,
    8450,
    9800,
  ];
  for (const rOuter of outerRadii) {
    const blend = smoothstep01((rOuter - MINE_RIM_RADIUS_M) / 1900);
    ringSpecs.push({ rM: rOuter, outerBlend: blend });
  }

  const numRings = ringSpecs.length;
  const totalVerts = 1 + numRings * angularSegments;
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const roadMasks = new Float32Array(totalVerts);
  const bermMasks = new Float32Array(totalVerts);

  const centerCarve = sampleMineRoadCarveField(pitXZ.x, pitXZ.z, anchor);
  positions[0] = pitXZ.x;
  positions[1] = centerCarve.elevationM;
  positions[2] = pitXZ.z;
  uvs[0] = pitXZ.x / tileSizeM;
  uvs[1] = pitXZ.z / tileSizeM;
  roadMasks[0] = centerCarve.roadMask;
  bermMasks[0] = centerCarve.bermMask;

  let vIdx = 1;
  for (let rIdx = 0; rIdx < numRings; rIdx += 1) {
    const { rM, outerBlend } = ringSpecs[rIdx];
    for (let s = 0; s < angularSegments; s += 1) {
      const th = (s / angularSegments) * Math.PI * 2;
      const facet = pitFacetScale(th);
      const effFacet = facet + (1 - facet) * outerBlend;
      const scaleX = 1.14 + (1.0 - 1.14) * outerBlend;
      const scaleZ = 0.92 + (1.0 - 0.92) * outerBlend;
      const baseR = rM / Math.max(0.5, effFacet);

      const x = pitXZ.x + Math.cos(th) * baseR * scaleX;
      const z = pitXZ.z + Math.sin(th) * baseR * scaleZ;
      const carve = sampleMineRoadCarveField(x, z, anchor);

      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = carve.elevationM;
      positions[vIdx * 3 + 2] = z;
      uvs[vIdx * 2] = x / tileSizeM;
      uvs[vIdx * 2 + 1] = z / tileSizeM;
      roadMasks[vIdx] = carve.roadMask;
      bermMasks[vIdx] = carve.bermMask;
      vIdx += 1;
    }
  }

  const indices: number[] = [];
  // Inner triangle fan around sump center (CW/CCW verified so upward normal points +Y!)
  for (let s = 0; s < angularSegments; s += 1) {
    const sNext = (s + 1) % angularSegments;
    indices.push(0, 1 + sNext, 1 + s);
  }
  // Concentric quad rings
  for (let rIdx = 0; rIdx < numRings - 1; rIdx += 1) {
    const rowA = 1 + rIdx * angularSegments;
    const rowB = 1 + (rIdx + 1) * angularSegments;
    for (let s = 0; s < angularSegments; s += 1) {
      const sNext = (s + 1) % angularSegments;
      const a0 = rowA + s;
      const a1 = rowA + sNext;
      const b0 = rowB + s;
      const b1 = rowB + sNext;
      indices.push(a0, a1, b1, a0, b1, b0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return { geometry: geo, roadMasks, bermMasks };
}

/**
 * Split indexed terrain geometry along dihedral corners exceeding `creaseAngleDeg`,
 * snap flat horizontal benches to pure `(0,1,0)`, and bake rich per-vertex iron-ore geology,
 * horizontal rock strata seams, bench-toe crevice AO, compacted dark-slate roadbeds & safety berms.
 */
function buildCreasedQuarryGeometryWithGeology(
  indexedGeo: THREE.BufferGeometry,
  roadMasks: Float32Array,
  bermMasks: Float32Array,
  creaseAngleDeg = 24
): THREE.BufferGeometry {
  const index = indexedGeo.getIndex();
  const posAttr = indexedGeo.attributes.position as THREE.BufferAttribute;
  const uvAttr = indexedGeo.attributes.uv as THREE.BufferAttribute;
  if (!index) {
    indexedGeo.computeVertexNormals();
    return indexedGeo;
  }

  const indices = index.array;
  const numTris = Math.floor(indices.length / 3);
  const creaseCos = Math.cos((creaseAngleDeg * Math.PI) / 180);

  const triNormals = new Float32Array(numTris * 3);
  const vertToTris: number[][] = Array.from({ length: posAttr.count }, () => []);

  for (let t = 0; t < numTris; t += 1) {
    const i0 = indices[t * 3];
    const i1 = indices[t * 3 + 1];
    const i2 = indices[t * 3 + 2];

    const ax = posAttr.getX(i0);
    const ay = posAttr.getY(i0);
    const az = posAttr.getZ(i0);
    const ux = posAttr.getX(i1) - ax;
    const uy = posAttr.getY(i1) - ay;
    const uz = posAttr.getZ(i1) - az;
    const vx = posAttr.getX(i2) - ax;
    const vy = posAttr.getY(i2) - ay;
    const vz = posAttr.getZ(i2) - az;

    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    triNormals[t * 3] = nx;
    triNormals[t * 3 + 1] = ny;
    triNormals[t * 3 + 2] = nz;

    vertToTris[i0].push(t);
    vertToTris[i1].push(t);
    vertToTris[i2].push(t);
  }

  const cSumpDeep = new THREE.Color(MINE_3D_COLORS.sealBrown);
  const cBasaltRiser = new THREE.Color(MINE_3D_COLORS.basaltRiser);
  const cHematiteRust = new THREE.Color(MINE_3D_COLORS.hematiteStrata);
  const cHematiteOchre = new THREE.Color(MINE_3D_COLORS.hematiteOchre);
  const cSandstone = new THREE.Color(MINE_3D_COLORS.sandstone);
  const cBenchLight = new THREE.Color(MINE_3D_COLORS.dun);
  const cSlateRock = new THREE.Color(MINE_3D_COLORS.slateRock);
  const cMountainCrest = new THREE.Color(MINE_3D_COLORS.mountainCrest);
  const cRoadCompacted = new THREE.Color(MINE_3D_COLORS.haulRoadCompacted);
  const cRoadTrackDark = new THREE.Color(MINE_3D_COLORS.haulRoadDark);
  const cBermRock = new THREE.Color(MINE_3D_COLORS.haulRoadShoulder);
  const scratch = new THREE.Color();
  const wallScratch = new THREE.Color();
  const reliefSpan = MINE_RIM_VISUAL_Y - MINE_SUMP_VISUAL_Y;

  const outPos = new Float32Array(numTris * 9);
  const outNorm = new Float32Array(numTris * 9);
  const outUv = new Float32Array(numTris * 6);
  const outColor = new Float32Array(numTris * 9);

  for (let t = 0; t < numTris; t += 1) {
    const baseNx = triNormals[t * 3];
    const baseNy = triNormals[t * 3 + 1];
    const baseNz = triNormals[t * 3 + 2];
    const isFlatShelf = baseNy > 0.965;
    const triSlope = Math.hypot(baseNx, baseNz);
    const riserBlend = smoothstep01((triSlope - 0.16) / 0.42);

    for (let corner = 0; corner < 3; corner += 1) {
      const vi = indices[t * 3 + corner];
      const vOut = (t * 3 + corner) * 3;
      const uvOut = (t * 3 + corner) * 2;

      const vx = posAttr.getX(vi);
      const vy = posAttr.getY(vi);
      const vz = posAttr.getZ(vi);
      outPos[vOut] = vx;
      outPos[vOut + 1] = vy;
      outPos[vOut + 2] = vz;
      outUv[uvOut] = uvAttr.getX(vi);
      outUv[uvOut + 1] = uvAttr.getY(vi);

      let maxNeighborDot = 1;
      let neighborYAvg = vy;
      const adj = vertToTris[vi];
      if (isFlatShelf) {
        outNorm[vOut] = 0;
        outNorm[vOut + 1] = 1;
        outNorm[vOut + 2] = 0;
        for (let k = 0; k < adj.length; k += 1) {
          const ot = adj[k];
          const dot =
            baseNx * triNormals[ot * 3] +
            baseNy * triNormals[ot * 3 + 1] +
            baseNz * triNormals[ot * 3 + 2];
          maxNeighborDot = Math.min(maxNeighborDot, dot);
        }
      } else {
        let sx = 0;
        let sy = 0;
        let sz = 0;
        for (let k = 0; k < adj.length; k += 1) {
          const ot = adj[k];
          const onx = triNormals[ot * 3];
          const ony = triNormals[ot * 3 + 1];
          const onz = triNormals[ot * 3 + 2];
          const dot = baseNx * onx + baseNy * ony + baseNz * onz;
          maxNeighborDot = Math.min(maxNeighborDot, dot);
          if (dot >= creaseCos) {
            sx += onx;
            sy += ony;
            sz += onz;
          }
        }
        const slen = Math.hypot(sx, sy, sz) || 1;
        outNorm[vOut] = sx / slen;
        outNorm[vOut + 1] = sy / slen;
        outNorm[vOut + 2] = sz / slen;
      }

      // Compute authentic bench-toe crevice AO using incident triangle slopes around vertex
      let higherNeighborSlope = 0;
      for (let k = 0; k < adj.length; k += 1) {
        const ot = adj[k];
        if (triNormals[ot * 3 + 1] < 0.78) {
          higherNeighborSlope = 1;
          break;
        }
      }
      const isToeCrevice = maxNeighborDot < 0.74 && higherNeighborSlope > 0;
      const toeAO = isToeCrevice ? 0.76 : isFlatShelf ? 1.03 : 0.96;
      const driftWaveA = Math.sin(vx * 0.0011 + vz * 0.00083 + Math.cos(vz * 0.0029) * 0.9);
      const driftWaveB = Math.cos(vx * 0.0037 - vz * 0.0041 + Math.sin(vx * 0.0079) * 0.7);
      const driftWaveC = Math.sin(vx * 0.013 + vz * 0.0107);
      const macroVar = clamp(0.5 + 0.24 * driftWaveA + 0.16 * driftWaveB + 0.10 * driftWaveC, 0, 1);
      const beddingWarp = vx * 0.0021 - vz * 0.0018 + driftWaveB * 0.55;
      const strataHarmonic =
        0.5 +
        0.34 * Math.sin(vy * 0.44 + beddingWarp) +
        0.16 * Math.cos(vy * 1.18 - beddingWarp * 0.7);
      void neighborYAvg;

      if (vy < -130) {
        const floorFade = smoothstep01((vy - (MINE_SUMP_VISUAL_Y - 12)) / 78);
        scratch
          .copy(cHematiteRust)
          .lerp(cHematiteOchre, 0.26 + floorFade * 0.44 + macroVar * 0.18)
          .lerp(cSumpDeep, (1 - floorFade) * 0.42);
      } else if (vy < MINE_RIM_VISUAL_Y + 3) {
        const benchBand = clamp((vy - MINE_SUMP_VISUAL_Y) / Math.max(1, reliefSpan), 0, 1);
        const depthShade = 0.72 + 0.28 * benchBand;
        scratch
          .copy(cSandstone)
          .lerp(cBenchLight, 0.28 + benchBand * 0.38 + macroVar * 0.14)
          .multiplyScalar(depthShade);
        // Distinct sedimentary horizontal strata layers alternating basalt (#3D2E25), rust hematite (#5C2A1A) & ochre seam (#8C6B4A)
        wallScratch
          .copy(cBasaltRiser)
          .lerp(cHematiteRust, smoothstep01((strataHarmonic - 0.18) / 0.48))
          .lerp(cHematiteOchre, smoothstep01((strataHarmonic - 0.66) / 0.30) * 0.75)
          .multiplyScalar(0.84 + 0.16 * benchBand);
        scratch.lerp(wallScratch, riserBlend * 0.96);
      } else {
        const peakMix = clamp((vy - (MINE_RIM_VISUAL_Y + 3)) / 420, 0, 1);
        const leasePatch = clamp(
          0.5 +
            0.28 * Math.sin(vx * 0.0014 - vz * 0.0011 + driftWaveB * 0.6) +
            0.22 * Math.cos(vx * 0.0049 + vz * 0.0038),
          0,
          1
        );
        const oreStreak = clamp(0.5 + 0.5 * Math.sin(vx * 0.0021 + vz * 0.0063 + driftWaveA * 1.4), 0, 1);
        scratch
          .copy(cSandstone)
          .lerp(cHematiteOchre, leasePatch * 0.22 + oreStreak * 0.12)
          .lerp(cSlateRock, 0.24 + peakMix * 0.48 + driftWaveC * 0.04)
          .lerp(cMountainCrest, peakMix * 0.56 + macroVar * 0.14);
        scratch.lerp(cHematiteRust, riserBlend * 0.34);
      }

      scratch.multiplyScalar(toeAO);

      const roadMask = roadMasks[vi] ?? 0;
      const bermMask = bermMasks[vi] ?? 0;
      if (roadMask > 0.05) {
        const wearTone = cRoadCompacted
          .clone()
          .lerp(cRoadTrackDark, 0.32 + macroVar * 0.24);
        scratch.lerp(wearTone, clamp(roadMask * 0.92, 0, 0.94));
      }
      if (bermMask > 0.08) {
        const bermTone = cBermRock.clone().lerp(cBenchLight, 0.32 + macroVar * 0.22);
        scratch.lerp(bermTone, clamp(bermMask * 0.90, 0, 0.92));
      }

      outColor[vOut] = clamp(scratch.r, 0, 1);
      outColor[vOut + 1] = clamp(scratch.g, 0, 1);
      outColor[vOut + 2] = clamp(scratch.b, 0, 1);
    }
  }

  const creased = new THREE.BufferGeometry();
  creased.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  creased.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  creased.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  creased.setAttribute('color', new THREE.BufferAttribute(outColor, 3));
  return creased;
}

/**
 * Build polar concentric stepped hematite quarry terrain mesh (or small-grid smoke geometry for tests)
 * with tiled procedural rock/gravel detail textures and angular bench contour lines.
 */
export function buildTerracedTerrainResources(
  options: {
    segments?: number;
    spanM?: number;
    anchor?: GeoJsonLngLat;
    anisotropy?: number;
  } = {}
): {
  terrainMesh: THREE.Mesh;
  contourLines: THREE.LineSegments;
} {
  const {
    segments = 160,
    spanM = MINE_TERRAIN_SPAN_M,
    anchor = MINE_3D_ANCHOR,
    anisotropy = 8,
  } = options;

  const tileSizeM = 190;
  const usePolarCreased = segments >= 128;
  let geometry: THREE.BufferGeometry;

  if (usePolarCreased) {
    const angularSegments = Math.max(160, Math.min(220, segments));
    const {
      geometry: polarBase,
      roadMasks,
      bermMasks,
    } = buildPolarQuarryIndexedGeometry(angularSegments, tileSizeM, anchor);
    geometry = buildCreasedQuarryGeometryWithGeology(
      polarBase,
      roadMasks,
      bermMasks,
      24
    );
    polarBase.dispose();
  } else {
    geometry = new THREE.PlaneGeometry(spanM, spanM, segments, segments);
    geometry.rotateX(-Math.PI / 2);
    const posAttr = geometry.attributes.position as THREE.BufferAttribute;
    const uvAttr = geometry.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i += 1) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      posAttr.setY(i, sampleMineElevation(x, z, anchor));
      uvAttr.setXY(i, x / tileSizeM, z / tileSizeM);
    }
    geometry.computeVertexNormals();
  }

  const texRes = usePolarCreased ? 512 : 128;
  const { detailMap, roughnessMap, normalMap } = createSeamlessRockDetailTextures(
    texRes,
    anisotropy
  );

  const terrainMaterial = new THREE.MeshStandardMaterial({
    map: detailMap,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(1.65, 1.65),
    roughness: 0.92,
    metalness: 0.04,
    vertexColors: usePolarCreased,
    color: usePolarCreased ? '#FFFFFF' : MINE_3D_COLORS.sandstone,
    flatShading: false,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });

  const terrainMesh = new THREE.Mesh(geometry, terrainMaterial);
  terrainMesh.name = 'mine-terraced-terrain';
  terrainMesh.castShadow = true;
  terrainMesh.receiveShadow = true;

  // Angular polygonal bench crest contour lines aligned tightly with polar concentric shelves
  const pitXZ = getMinePitCenterXZ(anchor);
  const contourVertices: number[] = [];
  const angularSteps = 180;
  const benchCount = MINE_PIT_BENCH_COUNT;
  const rimRadiusM = MINE_RIM_RADIUS_M;

  for (let b = 1; b <= benchCount; b += 1) {
    const rTarget = ((b - 0.16) / benchCount) * rimRadiusM;
    for (let s = 0; s < angularSteps; s += 1) {
      const a0 = (s / angularSteps) * Math.PI * 2;
      const a1 = ((s + 1) / angularSteps) * Math.PI * 2;
      const r0 = rTarget / pitFacetScale(a0);
      const r1 = rTarget / pitFacetScale(a1);
      const x0 = pitXZ.x + Math.cos(a0) * r0 * 1.14;
      const z0 = pitXZ.z + Math.sin(a0) * r0 * 0.92;
      const x1 = pitXZ.x + Math.cos(a1) * r1 * 1.14;
      const z1 = pitXZ.z + Math.sin(a1) * r1 * 0.92;

      const s0 = sampleMineRoadCarveField(x0, z0, anchor);
      const s1 = sampleMineRoadCarveField(x1, z1, anchor);
      if (s0.roadMask >= 0.30 || s1.roadMask >= 0.30) {
        continue;
      }

      contourVertices.push(
        x0,
        s0.elevationM + 1.4,
        z0,
        x1,
        s1.elevationM + 1.4,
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
    color: MINE_3D_COLORS.sandstone,
    transparent: true,
    opacity: 0.08,
  });
  const contourLines = new THREE.LineSegments(contourGeom, contourMat);
  contourLines.name = 'mine-terrace-contours';

  return { terrainMesh, contourLines };
}

/**
 * Construct a single merged 3D flat ribbon mesh for `.graphml` haul roads so roads read
 * clearly as wide compacted haulage corridors across benches.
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
    halfWidthM = 18.5,
    color = MINE_3D_COLORS.haulRoadCompacted,
    opacity = 0.94,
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
    roughness: 0.86,
    metalness: 0.04,
    side: THREE.DoubleSide,
    transparent: opacity < 1,
    opacity,
    emissive: emissive ?? color,
    emissiveIntensity,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Chain touching polyline segments (`<= 1.5m` endpoint gap) so extruded haul decks and side embankments
 * run continuously across curved road chunks without seam cracks or discontinuities.
 */
function chainTouchingPolylines(
  polylines: ReadonlyArray<ReadonlyArray<THREE.Vector3>>
): THREE.Vector3[][] {
  const remaining = polylines
    .filter((pts) => pts.length >= 2)
    .map((pts) => pts.map((p) => p.clone()));
  if (remaining.length === 0) return [];

  const chains: THREE.Vector3[][] = [];
  const used = new Uint8Array(remaining.length);
  const epsSq = 1.6 * 1.6;

  const distSqXZ = (a: THREE.Vector3, b: THREE.Vector3) =>
    (a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z);

  for (let i = 0; i < remaining.length; i += 1) {
    if (used[i]) continue;
    used[i] = 1;
    const chain = remaining[i];

    let extended = true;
    while (extended) {
      extended = false;
      const head = chain[0];
      const tail = chain[chain.length - 1];
      for (let j = 0; j < remaining.length; j += 1) {
        if (used[j]) continue;
        const cand = remaining[j];
        const cHead = cand[0];
        const cTail = cand[cand.length - 1];
        if (distSqXZ(tail, cHead) <= epsSq) {
          used[j] = 1;
          for (let k = 1; k < cand.length; k += 1) chain.push(cand[k]);
          extended = true;
        } else if (distSqXZ(tail, cTail) <= epsSq) {
          used[j] = 1;
          for (let k = cand.length - 2; k >= 0; k -= 1) chain.push(cand[k]);
          extended = true;
        } else if (distSqXZ(head, cTail) <= epsSq) {
          used[j] = 1;
          for (let k = cand.length - 2; k >= 0; k -= 1) chain.unshift(cand[k]);
          extended = true;
        } else if (distSqXZ(head, cHead) <= epsSq) {
          used[j] = 1;
          for (let k = 1; k < cand.length; k += 1) chain.unshift(cand[k]);
          extended = true;
        }
      }
    }
    chains.push(chain);
  }
  return chains;
}

/**
 * Build a unified, solid 3D Extruded Roadway & Sloped Rock-Fill Support Embankment Mesh
 * for all connected haul roads: 27m compacted dark-slate/gravel deck with lighter wheel-track ruts,
 * subtle crown, and solid sloped rock-fill side batters anchored into underlying pit benches.
 */
export function buildExtrudedHaulRoadNetworkMesh(
  polylines: ReadonlyArray<ReadonlyArray<THREE.Vector3>>,
  options: {
    deckHalfWidthM?: number;
    skirtHalfWidthM?: number;
    deckYOffset?: number;
    anisotropy?: number;
    anchor?: GeoJsonLngLat;
  } = {}
): THREE.Mesh {
  const {
    deckHalfWidthM = 13.5,
    skirtHalfWidthM = 27.5,
    deckYOffset = 0.35,
    anisotropy = 8,
    anchor = MINE_3D_ANCHOR,
  } = options;

  const chains = chainTouchingPolylines(polylines);
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];

  const cSkirtDeep = new THREE.Color('#472216');
  const cSkirtRock = new THREE.Color(MINE_3D_COLORS.haulRoadEmbankment);
  const cShoulderEdge = new THREE.Color('#3C342D');
  const cDeckSlate = new THREE.Color(MINE_3D_COLORS.haulRoadCompacted);
  const cWheelRut = new THREE.Color(MINE_3D_COLORS.haulRoadTrack);
  const cCrownDust = new THREE.Color('#665A4F');

  // Normalized lateral profile: [sFactor (-1..1 on deck, beyond +-1 for skirt), yOffsetRelDeck, color]
  const profile: ReadonlyArray<{ offM: number; dy: number; col: THREE.Color }> = [
    { offM: -skirtHalfWidthM, dy: -22, col: cSkirtDeep },
    { offM: -deckHalfWidthM * 1.32, dy: -6.5, col: cSkirtRock },
    { offM: -deckHalfWidthM, dy: 0.0, col: cShoulderEdge },
    { offM: -deckHalfWidthM * 0.80, dy: 0.05, col: cDeckSlate },
    { offM: -deckHalfWidthM * 0.44, dy: 0.04, col: cWheelRut },
    { offM: -deckHalfWidthM * 0.22, dy: 0.08, col: cDeckSlate },
    { offM: 0, dy: 0.11, col: cCrownDust },
    { offM: deckHalfWidthM * 0.22, dy: 0.08, col: cDeckSlate },
    { offM: deckHalfWidthM * 0.44, dy: 0.04, col: cWheelRut },
    { offM: deckHalfWidthM * 0.80, dy: 0.05, col: cDeckSlate },
    { offM: deckHalfWidthM, dy: 0.0, col: cShoulderEdge },
    { offM: deckHalfWidthM * 1.32, dy: -6.5, col: cSkirtRock },
    { offM: skirtHalfWidthM, dy: -22, col: cSkirtDeep },
  ];

  const colsCount = profile.length;

  for (const chain of chains) {
    if (chain.length < 2) continue;

    // Deduplicate micro-steps < 1.0m
    const pts: THREE.Vector3[] = [chain[0]];
    for (let i = 1; i < chain.length; i += 1) {
      const prev = pts[pts.length - 1];
      if (Math.hypot(chain[i].x - prev.x, chain[i].z - prev.z) >= 1.0 || i === chain.length - 1) {
        pts.push(chain[i]);
      }
    }
    if (pts.length < 2) continue;

    const normals: THREE.Vector2[] = [];
    const miterScale: number[] = [];
    for (let i = 0; i < pts.length; i += 1) {
      const pPrev = pts[Math.max(0, i - 1)];
      const pCurr = pts[i];
      const pNext = pts[Math.min(pts.length - 1, i + 1)];
      const dx0 = pCurr.x - pPrev.x;
      const dz0 = pCurr.z - pPrev.z;
      const l0 = Math.hypot(dx0, dz0);
      const dx1 = pNext.x - pCurr.x;
      const dz1 = pNext.z - pCurr.z;
      const l1 = Math.hypot(dx1, dz1);

      const n0x = l0 > 0.1 ? -dz0 / l0 : -dz1 / Math.max(0.1, l1);
      const n0z = l0 > 0.1 ? dx0 / l0 : dx1 / Math.max(0.1, l1);
      const n1x = l1 > 0.1 ? -dz1 / l1 : n0x;
      const n1z = l1 > 0.1 ? dx1 / l1 : n0z;

      let mx = n0x + n1x;
      let mz = n0z + n1z;
      const mLen = Math.hypot(mx, mz) || 1;
      mx /= mLen;
      mz /= mLen;
      const dot = clamp(mx * n0x + mz * n0z, 0.62, 1.0);
      normals.push(new THREE.Vector2(mx, mz));
      miterScale.push(Math.min(1.5, 1 / dot));
    }

    const stationRings: Array<Array<{ x: number; y: number; z: number; u: number; v: number; col: THREE.Color }>> = [];
    let alongDist = 0;

    for (let i = 0; i < pts.length; i += 1) {
      if (i > 0) {
        alongDist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      }
      const p = pts[i];
      const n = normals[i];
      const m = miterScale[i];
      const ring: Array<{ x: number; y: number; z: number; u: number; v: number; col: THREE.Color }> = [];

      for (let j = 0; j < colsCount; j += 1) {
        const spec = profile[j];
        const lat = spec.offM * m;
        const wx = p.x + n.x * lat;
        const wz = p.z + n.y * lat;
        let wy = p.y + deckYOffset + spec.dy;
        if (Math.abs(spec.offM) > deckHalfWidthM) {
          const baseUnder = sampleBaseQuarryElevation(wx, wz, anchor);
          const minAnchor = Math.min(p.y - 16, baseUnder - 26);
          wy = Math.abs(spec.offM) >= skirtHalfWidthM * 0.95 ? minAnchor : Math.min(wy, p.y + deckYOffset - 4.5);
        }
        ring.push({
          x: wx,
          y: wy,
          z: wz,
          u: spec.offM / 34 + 0.5,
          v: alongDist / 34,
          col: spec.col,
        });
      }
      stationRings.push(ring);
    }

    const pushTri = (
      a: { x: number; y: number; z: number; u: number; v: number; col: THREE.Color },
      b: { x: number; y: number; z: number; u: number; v: number; col: THREE.Color },
      c: { x: number; y: number; z: number; u: number; v: number; col: THREE.Color }
    ) => {
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      uvs.push(a.u, a.v, b.u, b.v, c.u, c.v);
      colors.push(
        a.col.r, a.col.g, a.col.b,
        b.col.r, b.col.g, b.col.b,
        c.col.r, c.col.g, c.col.b
      );
    };

    for (let i = 0; i < stationRings.length - 1; i += 1) {
      const r0 = stationRings[i];
      const r1 = stationRings[i + 1];
      for (let j = 0; j < colsCount - 1; j += 1) {
        // Right cross forward points +Y upward cleanly
        pushTri(r0[j], r0[j + 1], r1[j + 1]);
        pushTri(r0[j], r1[j + 1], r1[j]);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const { detailMap, roughnessMap, normalMap } = createSeamlessRockDetailTextures(256, anisotropy);
  const mat = new THREE.MeshStandardMaterial({
    map: detailMap,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughness: 0.90,
    metalness: 0.04,
    vertexColors: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'mine-extruded-haul-network';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

/**
 * Construct a sleek, miter-joined flat tactical route corridor ribbon with dark outline border
 * sitting flush along the graded haul road surface (replaces floating cylindrical tubes).
 */
export function buildTacticalRouteRibbonMesh(
  points: ReadonlyArray<THREE.Vector3>,
  options: {
    halfWidthM?: number;
    borderWidthM?: number;
    color?: string;
    borderColor?: string;
    opacity?: number;
    emissiveIntensity?: number;
  } = {}
): THREE.Group {
  const {
    halfWidthM = 11.2,
    borderWidthM = 2.6,
    color = MINE_3D_COLORS.gold,
    borderColor = MINE_3D_COLORS.bistre,
    opacity = 0.96,
    emissiveIntensity = 0.34,
  } = options;

  const group = new THREE.Group();
  group.name = 'mine-tactical-route-ribbon';
  if (points.length < 2) return group;

  const buildStripGeo = (hw: number, yLift: number): THREE.BufferGeometry => {
    const positions: number[] = [];
    const normalsList: THREE.Vector2[] = [];
    for (let i = 0; i < points.length; i += 1) {
      const prev = points[Math.max(0, i - 1)];
      const next = points[Math.min(points.length - 1, i + 1)];
      let dx = next.x - prev.x;
      let dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      normalsList.push(new THREE.Vector2(-dz, dx));
    }

    for (let i = 0; i < points.length - 1; i += 1) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const n0 = normalsList[i];
      const n1 = normalsList[i + 1];

      const ax = p0.x - n0.x * hw;
      const az = p0.z - n0.y * hw;
      const bx = p0.x + n0.x * hw;
      const bz = p0.z + n0.y * hw;
      const cx = p1.x + n1.x * hw;
      const cz = p1.z + n1.y * hw;
      const ex = p1.x - n1.x * hw;
      const ez = p1.z - n1.y * hw;

      positions.push(
        ax, p0.y + yLift, az,
        bx, p0.y + yLift, bz,
        cx, p1.y + yLift, cz,
        ax, p0.y + yLift, az,
        cx, p1.y + yLift, cz,
        ex, p1.y + yLift, ez
      );
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.computeVertexNormals();
    return g;
  };

  const borderMesh = new THREE.Mesh(
    buildStripGeo(halfWidthM + borderWidthM, 0),
    new THREE.MeshBasicMaterial({
      color: borderColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: opacity * 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  borderMesh.renderOrder = 2;

  const coreMesh = new THREE.Mesh(
    buildStripGeo(halfWidthM, 0.08),
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity,
      roughness: 0.38,
      metalness: 0.12,
      side: THREE.DoubleSide,
      transparent: opacity < 1,
      opacity,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  coreMesh.renderOrder = 3;

  group.add(borderMesh, coreMesh);
  return group;
}

/**
 * Construct a surface-hugging dashed warning ribbon along severed / blocked quarry haulage segments.
 */
export function buildDashedRouteRibbonMesh(
  points: ReadonlyArray<THREE.Vector3>,
  options: {
    halfWidthM?: number;
    dashLengthM?: number;
    gapLengthM?: number;
    color?: string;
    opacity?: number;
  } = {}
): THREE.Mesh {
  const {
    halfWidthM = 9.2,
    dashLengthM = 40,
    gapLengthM = 28,
    color = MINE_3D_COLORS.sealBrown,
    opacity = 0.88,
  } = options;

  const positions: number[] = [];
  const cycleM = dashLengthM + gapLengthM;
  let accumM = 0;

  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.25) continue;
    const phase = accumM % cycleM;
    accumM += segLen;
    if (phase > dashLengthM) continue;

    const nx = (-dz / segLen) * halfWidthM;
    const nz = (dx / segLen) * halfWidthM;
    positions.push(
      p0.x - nx, p0.y, p0.z - nz,
      p0.x + nx, p0.y, p0.z + nz,
      p1.x + nx, p1.y, p1.z + nz,
      p0.x - nx, p0.y, p0.z - nz,
      p1.x + nx, p1.y, p1.z + nz,
      p1.x - nx, p1.y, p1.z - nz
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  mesh.name = 'mine-dashed-blocked-ribbon';
  mesh.renderOrder = 2;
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

  // Base concrete compound terrace embedded deeply into plateau shelf (zero edge daylight)
  const basePad = new THREE.Mesh(new THREE.BoxGeometry(270, 22, 210), padMat);
  basePad.position.set(0, 3, 0);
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

  // Concrete foundation apron embedded solidly into terrain plateau
  const apron = new THREE.Mesh(new THREE.BoxGeometry(280, 24, 210), concreteMat);
  apron.position.set(0, 6, 0);
  group.add(apron);

  // Conical crushed iron-ore & fines stockpile mounds flanking the primary silos
  const pileMatMain = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.hematiteRust,
    roughness: 0.94,
    metalness: 0.04,
    flatShading: true,
  });
  const pileMatFine = new THREE.MeshStandardMaterial({
    color: MINE_3D_COLORS.hematiteOchre,
    roughness: 0.92,
    metalness: 0.03,
    flatShading: true,
  });
  const stockpiles: ReadonlyArray<{ x: number; z: number; r: number; h: number; mat: THREE.MeshStandardMaterial }> = [
    { x: 162, z: -36, r: 58, h: 48, mat: pileMatMain },
    { x: 168, z: 46, r: 46, h: 38, mat: pileMatFine },
    { x: -158, z: 54, r: 42, h: 34, mat: pileMatMain },
  ];
  for (const sp of stockpiles) {
    const mound = new THREE.Mesh(new THREE.ConeGeometry(sp.r, sp.h, 11), sp.mat);
    mound.position.set(sp.x, sp.h * 0.44 - 4, sp.z);
    group.add(mound);
  }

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
 * Build an irregular, weathered, faceted rock-spoil ridge mesh blending iron-oxide strata
 * and world-space tiled rock textures into the surrounding Bellary hills.
 */
function buildFacetedRockSpoilRidgeGeometry(
  seed: number,
  radiusXM: number,
  radiusZM: number,
  heightM: number,
  tileSizeM = 190
): THREE.BufferGeometry {
  const angSegs = 28;
  const radRings = 9;
  const verts: Array<{ x: number; y: number; z: number; hFrac: number }> = [];

  verts.push({ x: 0, y: heightM * 0.88, z: 0, hFrac: 1 });
  for (let ri = 1; ri <= radRings; ri += 1) {
    const rFrac = ri / radRings;
    for (let s = 0; s < angSegs; s += 1) {
      const th = (s / angSegs) * Math.PI * 2;
      const lobeMod =
        1.0 +
        0.24 * Math.cos(2 * th + seed) +
        0.16 * Math.sin(3 * th - seed * 1.3) +
        0.11 * Math.cos(5 * th + seed * 0.7) +
        0.06 * Math.sin(7 * th - seed * 2.1);
      const x = Math.cos(th) * radiusXM * rFrac * lobeMod;
      const z = Math.sin(th) * radiusZM * rFrac * lobeMod;

      // Stepped & eroded asymmetric ridge slope burying -18m skirt below plateau floor
      const ridgeCrest = Math.cos(th - seed * 0.6) * 0.16 + 0.12 * Math.sin(2 * th + seed);
      const gullyCut = Math.max(0, Math.sin(4 * th + seed * 1.7)) * 0.18 * smoothstep01(rFrac);
      const stepShelf = rFrac < 0.32 ? 1.0 - rFrac * 0.28 : Math.max(0, 1.0 - Math.pow((rFrac - 0.18) / 0.82, 1.15));
      const hFrac = clamp(stepShelf + ridgeCrest * (1 - rFrac * 0.8) - gullyCut, 0, 1);
      const y = ri === radRings ? -18 : heightM * hFrac - 6 * (1 - hFrac);
      verts.push({ x, y, z, hFrac });
    }
  }

  const indices: number[] = [];
  for (let s = 0; s < angSegs; s += 1) {
    const sNext = (s + 1) % angSegs;
    indices.push(0, 1 + sNext, 1 + s);
  }
  for (let ri = 0; ri < radRings - 1; ri += 1) {
    const rowA = 1 + ri * angSegs;
    const rowB = 1 + (ri + 1) * angSegs;
    for (let s = 0; s < angSegs; s += 1) {
      const sNext = (s + 1) % angSegs;
      const a0 = rowA + s;
      const a1 = rowA + sNext;
      const b0 = rowB + s;
      const b1 = rowB + sNext;
      indices.push(a0, a1, b1, a0, b1, b0);
    }
  }

  const numTris = Math.floor(indices.length / 3);
  const outPos = new Float32Array(numTris * 9);
  const outNorm = new Float32Array(numTris * 9);
  const outUv = new Float32Array(numTris * 6);
  const outCol = new Float32Array(numTris * 9);

  const cRust = new THREE.Color(MINE_3D_COLORS.hematiteRust);
  const cOchre = new THREE.Color(MINE_3D_COLORS.hematiteOchre);
  const cBasalt = new THREE.Color(MINE_3D_COLORS.basaltRiser);
  const cSand = new THREE.Color(MINE_3D_COLORS.sandstone);
  const scratch = new THREE.Color();

  for (let t = 0; t < numTris; t += 1) {
    const va = verts[indices[t * 3]];
    const vb = verts[indices[t * 3 + 1]];
    const vc = verts[indices[t * 3 + 2]];

    const ux = vb.x - va.x;
    const uy = vb.y - va.y;
    const uz = vb.z - va.z;
    const wx = vc.x - va.x;
    const wy = vc.y - va.y;
    const wz = vc.z - va.z;
    let nx = uy * wz - uz * wy;
    let ny = uz * wx - ux * wz;
    let nz = ux * wy - uy * wx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    const cornerArr = [va, vb, vc];
    for (let k = 0; k < 3; k += 1) {
      const p = cornerArr[k];
      const o = (t * 3 + k) * 3;
      const uo = (t * 3 + k) * 2;
      outPos[o] = p.x;
      outPos[o + 1] = p.y;
      outPos[o + 2] = p.z;
      outNorm[o] = nx;
      outNorm[o + 1] = ny;
      outNorm[o + 2] = nz;
      outUv[uo] = p.x / tileSizeM;
      outUv[uo + 1] = p.z / tileSizeM;

      const strata = 0.5 + 0.5 * Math.sin(p.y * 0.22 + seed);
      scratch
        .copy(cBasalt)
        .lerp(cRust, 0.35 + strata * 0.40)
        .lerp(cOchre, p.hFrac * 0.52)
        .lerp(cSand, Math.max(0, ny - 0.65) * 0.85);
      outCol[o] = clamp(scratch.r, 0, 1);
      outCol[o + 1] = clamp(scratch.g, 0, 1);
      outCol[o + 2] = clamp(scratch.b, 0, 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  return geo;
}

/**
 * Construct irregular, weathered, faceted rock-spoil overburden ridges across the outer lease
 * sharing crisp tiled rock texture + strata shading so they blend naturally into Bellary hills.
 */
export function buildOverburdenWasteDumps(
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR,
  anisotropy = 8
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'mine-overburden-waste-dumps';
  const pitXZ = getMinePitCenterXZ(anchor);
  const { detailMap, roughnessMap, normalMap } = createSeamlessRockDetailTextures(
    256,
    anisotropy
  );

  const spoilMat = new THREE.MeshStandardMaterial({
    map: detailMap,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(1.55, 1.55),
    roughness: 0.94,
    metalness: 0.03,
    vertexColors: true,
    flatShading: false,
  });

  const dumpSpecs: ReadonlyArray<{
    dx: number;
    dz: number;
    rotY: number;
    rx: number;
    rz: number;
    h: number;
    seed: number;
  }> = [
    { dx: -2520, dz: -1200, rotY: 0.42, rx: 520, rz: 360, h: 112, seed: 1.4 },
    { dx: -2240, dz: 1480, rotY: -0.65, rx: 460, rz: 330, h: 98, seed: 3.1 },
    { dx: 2020, dz: 1650, rotY: 0.88, rx: 490, rz: 340, h: 104, seed: 4.8 },
    { dx: 2620, dz: 240, rotY: -0.25, rx: 410, rz: 295, h: 90, seed: 6.2 },
  ];

  for (const spec of dumpSpecs) {
    const wx = pitXZ.x + spec.dx;
    const wz = pitXZ.z + spec.dz;
    const baseY = sampleMineElevation(wx, wz, anchor);
    const dump = new THREE.Group();
    dump.position.set(wx, baseY, wz);
    dump.rotation.y = spec.rotY;

    const mainRidge = new THREE.Mesh(
      buildFacetedRockSpoilRidgeGeometry(spec.seed, spec.rx, spec.rz, spec.h),
      spoilMat
    );
    const shoulderSpur = new THREE.Mesh(
      buildFacetedRockSpoilRidgeGeometry(spec.seed + 2.3, spec.rx * 0.56, spec.rz * 0.62, spec.h * 0.68),
      spoilMat
    );
    shoulderSpur.position.set(-spec.rx * 0.36, -6, spec.rz * 0.28);

    dump.add(mainRidge, shoulderSpur);
    group.add(dump);
  }

  enableShadowFlags(group);
  return group;
}

/**
 * Scatter deterministic instanced angular low-poly rock boulders and scree rubble along pit bench toes,
 * upper rim outcrops, and overburden waste dump aprons — keeping clear of all haul roads & site pads.
 */
export function buildMineRockScreeInstances(
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR,
  anisotropy = 8
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'mine-rock-scree-instances';
  const pitXZ = getMinePitCenterXZ(anchor);
  const { detailMap, roughnessMap, normalMap } = createSeamlessRockDetailTextures(256, anisotropy);

  const buildCraggyBoulderGeo = (seed: number): THREE.BufferGeometry => {
    const base = new THREE.DodecahedronGeometry(1, 0);
    const nonIdx = base.index ? base.toNonIndexed() : base.clone();
    base.dispose();
    const pos = nonIdx.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i += 1) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const jitter =
        0.78 +
        0.34 *
          Math.abs(
            Math.sin(vx * 7.3 + vy * 11.1 + vz * 5.7 + seed * 3.1)
          );
      pos.setXYZ(i, vx * jitter * 1.15, vy * jitter * 0.68, vz * jitter * 1.05);
    }
    nonIdx.computeVertexNormals();
    return nonIdx;
  };

  const placementsA: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number; tilt: number; tone: number }> = [];
  const placementsB: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number; tilt: number; tone: number }> = [];

  const depotXZ = lonLatToWorldXZ(76.5537307, 15.0928415, anchor);
  const crusherXZ = lonLatToWorldXZ(76.5417835, 15.0954626, anchor);
  const sector1XZ = lonLatToWorldXZ(76.5556829, 15.0801957, anchor);
  const isClearOfRoadsAndPads = (x: number, z: number): boolean => {
    if (
      Math.hypot(x - depotXZ.x, z - depotXZ.z) < 165 ||
      Math.hypot(x - crusherXZ.x, z - crusherXZ.z) < 155 ||
      Math.hypot(x - sector1XZ.x, z - sector1XZ.z) < 115 ||
      Math.hypot(x - pitXZ.x, z - pitXZ.z) < 145
    ) {
      return false;
    }
    const carve = sampleMineRoadCarveField(x, z, anchor);
    return carve.roadMask < 0.08 && carve.bermMask < 0.15;
  };

  const stepW = MINE_RIM_RADIUS_M / MINE_PIT_BENCH_COUNT;
  // 1. Bench-toe rockfall scree across all 7 excavation risers
  for (let b = 0; b < MINE_PIT_BENCH_COUNT; b += 1) {
    const samplesInBench = 22 + b * 6;
    for (let s = 0; s < samplesInBench; s += 1) {
      const n = periodicHash(b * 41 + s, b * 17 + s * 3, 997, 73);
      const th = (s / samplesInBench) * Math.PI * 2 + (n - 0.5) * 0.22;
      const radialOffset = (0.76 + 0.10 * ((s * 7 + b * 3) % 5) / 4);
      const rM = (b + radialOffset) * stepW;
      const rEff = rM / pitFacetScale(th);
      const wx = pitXZ.x + Math.cos(th) * rEff * 1.14;
      const wz = pitXZ.z + Math.sin(th) * rEff * 0.92;
      if (!isClearOfRoadsAndPads(wx, wz)) continue;

      const wy = sampleMineElevation(wx, wz, anchor);
      const baseScale = 7.5 + n * 11.5;
      const targetList = (b + s) % 2 === 0 ? placementsA : placementsB;
      targetList.push({
        x: wx,
        y: wy + baseScale * 0.18,
        z: wz,
        sx: baseScale * (0.9 + (s % 3) * 0.25),
        sy: baseScale * (0.65 + n * 0.35),
        sz: baseScale * (0.85 + ((s + b) % 4) * 0.2),
        yaw: n * Math.PI * 2,
        tilt: (n - 0.5) * 0.36,
        tone: n,
      });
    }
  }

  // 2. Outer pit rim outcrops & overburden dump apron boulders
  for (let i = 0; i < 140; i += 1) {
    const n1 = periodicHash(i * 13, i * 29 + 7, 1021, 199);
    const n2 = periodicHash(i * 31 + 5, i * 19, 1021, 311);
    const th = (i / 140) * Math.PI * 2 + n1 * 0.08;
    const rOuter = i < 80 ? MINE_RIM_RADIUS_M + 40 + n2 * 165 : MINE_RIM_RADIUS_M + 420 + n2 * 780;
    const rEff = rOuter / pitFacetScale(th);
    const wx = pitXZ.x + Math.cos(th) * rEff * 1.14;
    const wz = pitXZ.z + Math.sin(th) * rEff * 0.92;
    if (!isClearOfRoadsAndPads(wx, wz)) continue;

    const wy = sampleMineElevation(wx, wz, anchor);
    const sc = 9.5 + n1 * 15.0;
    const targetList = i % 2 === 0 ? placementsA : placementsB;
    targetList.push({
      x: wx,
      y: wy + sc * 0.12,
      z: wz,
      sx: sc * 1.2,
      sy: sc * (0.55 + n2 * 0.35),
      sz: sc,
      yaw: n2 * Math.PI * 2,
      tilt: (n1 - 0.5) * 0.3,
      tone: n2,
    });
  }

  const dummy = new THREE.Object3D();
  const colorA = new THREE.Color(MINE_3D_COLORS.hematiteStrata);
  const colorB = new THREE.Color(MINE_3D_COLORS.basaltRiser);
  const colorC = new THREE.Color(MINE_3D_COLORS.hematiteOchre);
  const tint = new THREE.Color();

  const createBatch = (
    name: string,
    seed: number,
    list: typeof placementsA
  ): THREE.InstancedMesh => {
    const geo = buildCraggyBoulderGeo(seed);
    const mat = new THREE.MeshStandardMaterial({
      map: detailMap,
      roughnessMap,
      normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughness: 0.95,
      metalness: 0.04,
      flatShading: true,
    });
    const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    inst.name = name;
    inst.castShadow = true;
    inst.receiveShadow = true;
    for (let i = 0; i < list.length; i += 1) {
      const p = list[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.tilt, p.yaw, p.tilt * 0.6);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      tint.copy(colorA).lerp(colorB, p.tone).lerp(colorC, (i % 5) * 0.14);
      inst.setColorAt(i, tint);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    return inst;
  };

  if (placementsA.length > 0) {
    group.add(createBatch('mine-scree-hematite-boulders', 1.7, placementsA));
  }
  if (placementsB.length > 0) {
    group.add(createBatch('mine-scree-basalt-boulders', 4.3, placementsB));
  }

  return group;
}

/**
 * Build subtle terrain-draped GIS mine survey coordinate grid lines across the lease footprint
 * so Top-Down view carries unmistakable engineering & pit-control precision.
 */
export function buildSurveyGridOverlay(
  anchor: GeoJsonLngLat = MINE_3D_ANCHOR
): THREE.LineSegments {
  const pitXZ = getMinePitCenterXZ(anchor);
  const vertices: number[] = [];
  const halfExtent = 4200;
  const gridSpacing = 600;
  const sampleStep = 140;

  for (let offset = -halfExtent; offset <= halfExtent; offset += gridSpacing) {
    // East-West grid lines
    for (let u = -halfExtent; u < halfExtent; u += sampleStep) {
      const uNext = Math.min(halfExtent, u + sampleStep);
      const x0 = pitXZ.x + u;
      const z0 = pitXZ.z + offset;
      const x1 = pitXZ.x + uNext;
      const z1 = pitXZ.z + offset;
      vertices.push(
        x0,
        sampleMineElevation(x0, z0, anchor) + 1.5,
        z0,
        x1,
        sampleMineElevation(x1, z1, anchor) + 1.5,
        z1
      );
    }
    // North-South grid lines
    for (let v = -halfExtent; v < halfExtent; v += sampleStep) {
      const vNext = Math.min(halfExtent, v + sampleStep);
      const x0 = pitXZ.x + offset;
      const z0 = pitXZ.z + v;
      const x1 = pitXZ.x + offset;
      const z1 = pitXZ.z + vNext;
      vertices.push(
        x0,
        sampleMineElevation(x0, z0, anchor) + 1.5,
        z0,
        x1,
        sampleMineElevation(x1, z1, anchor) + 1.5,
        z1
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const mat = new THREE.LineBasicMaterial({
    color: MINE_3D_COLORS.bistreDeep,
    transparent: true,
    opacity: 0.11,
  });
  const grid = new THREE.LineSegments(geo, mat);
  grid.name = 'mine-gis-survey-grid';
  return grid;
}

/**
 * Create sleek, low-profile flat directional chevron arrow blades that glide smoothly along the corridor ribbon.
 */
export function buildRouteFlowChevrons(
  count = 6,
  colorHex: string = MINE_3D_COLORS.gold
): THREE.Mesh[] {
  const chevrons: THREE.Mesh[] = [];
  // Craft a compact, sleek V-shaped directional blade oriented +Z forward lying flush over the route ribbon
  const shape = new THREE.Shape();
  shape.moveTo(0, 11.5);
  shape.lineTo(9.5, -6.5);
  shape.lineTo(4.2, -9.2);
  shape.lineTo(0, 2.5);
  shape.lineTo(-4.2, -9.2);
  shape.lineTo(-9.5, -6.5);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.3,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.75, 0);

  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.48,
    roughness: 0.32,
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
