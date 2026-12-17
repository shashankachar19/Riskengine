import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Box, Eye, RotateCcw } from 'lucide-react';
import { useSimulation } from '../store/SimContext';
import { fetchSiteTopology } from '../services/riskEngineApi';
import { MINE_TOPOLOGY_FALLBACK } from '../scenarios/mineTopologyFallback';
import type { SiteTopologyResponse } from '../types/protocol';
import {
  MINE_3D_ANCHOR,
  MINE_PIT_CENTER_LNGLAT,
  getMinePitCenterXZ,
  lonLatToWorld3,
  worldToLonLat,
} from '../utils/mine3dProjection';
import {
  MINE_3D_COLORS,
  type MineGlbAssetBundle,
  type WorldArcPath,
  buildDaylightSkyDome,
  buildDrapedRouteArc,
  buildHaulRoadBermCurbsMesh,
  buildMedicalHqLandmark,
  buildOreCrusherComplex,
  buildPitBenchEquipmentGroup,
  buildProceduralResponderRig,
  buildRoadRibbonMesh,
  buildRockfallHazardCluster,
  buildRouteFlowChevrons,
  buildTerracedTerrainResources,
  clampProjectedScreenPoint,
  disposeObjectTree,
  isRaycastClickWithinThreshold,
  loadMineAssetBundle,
  sampleTerrainSlopePitch,
  sampleTerrainSurfaceY,
  sampleWorldArcAtDistance,
  subdivideWorldPolyline,
} from '../utils/mine3dSceneHelpers';
import MapHudOverlays, { type PlaybackSpeed } from './MapHudOverlays';

type CameraViewMode = 'isometric' | 'topdown';

interface ProjectedLabelSpec {
  id: string;
  testId?: string;
  text: string;
  subtext?: string;
  variant: 'depot' | 'sector' | 'hazard' | 'gold' | 'stopped' | 'lac' | 'route';
  worldPos: THREE.Vector3;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function easeOutCubic(t: number): number {
  const x = 1 - clamp(t, 0, 1);
  return 1 - x * x * x;
}

function easeTrapezoid(t: number, accelFrac = 0.14): number {
  const x = clamp(t, 0, 1);
  const a = clamp(accelFrac, 0.05, 0.45);
  const norm = 1 - a;
  if (x < a) return (x * x) / (2 * a * norm);
  if (x > 1 - a) {
    const r = 1 - x;
    return 1 - (r * r) / (2 * a * norm);
  }
  return (x - a * 0.5) / norm;
}

function distanceLatLngM(a: [number, number], b: [number, number]): number {
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const midLat = (((a[0] + b[0]) * 0.5) * Math.PI) / 180;
  const dLng = (((b[1] - a[1]) * Math.PI) / 180) * Math.cos(midLat);
  return 6371000 * Math.hypot(dLat, dLng);
}

function hashPathKey(pts: ReadonlyArray<[number, number]>): string {
  if (pts.length === 0) return 'empty';
  const first = pts[0];
  const last = pts[pts.length - 1];
  return `${pts.length}:${first[0].toFixed(4)},${first[1].toFixed(4)}>${last[0].toFixed(4)},${last[1].toFixed(4)}`;
}

function haversineApproxM(
  lngA: number,
  latA: number,
  lngB: number,
  latB: number
): number {
  return distanceLatLngM([latA, lngA], [latB, lngB]);
}

function createSolidLabelBadgeClass(variant: ProjectedLabelSpec['variant']): string {
  switch (variant) {
    case 'hazard':
      return 'bg-[#6B2717] text-[#F6EFE2] border-[#CC9E4C]';
    case 'stopped':
      return 'bg-[#6B2717] text-[#F6EFE2] border-[#CC9E4C] ring-1 ring-[#CC9E4C]/70';
    case 'gold':
      return 'bg-[#CC9E4C] text-[#442C1B] border-[#442C1B]';
    case 'lac':
      return 'bg-[#442C1B]/95 text-[#F6EFE2] border-[#8B9EA5]';
    case 'depot':
      return 'bg-[#F6EFE2]/95 text-[#442C1B] border-[#8B9EA5]';
    case 'route':
      return 'bg-[#EFE4D0]/95 text-[#442C1B] border-[#442C1B]/60';
    case 'sector':
    default:
      return 'bg-[#442C1B]/92 text-[#E0D0B6] border-[#CC9E4C]/75';
  }
}

function createGlbOrProceduralResponder(
  bundle: MineGlbAssetBundle | null,
  options: {
    isAerial: boolean;
    bodyHex: string;
    accentHex: string;
  }
): {
  group: THREE.Group;
  beaconMesh: THREE.Mesh;
  rotorMesh: THREE.Group | null;
} {
  const { isAerial, bodyHex, accentHex } = options;
  const tpl = isAerial ? bundle?.rescueHelicopterTemplate : bundle?.rescueVehicleTemplate;
  if (!tpl) {
    const proc = buildProceduralResponderRig({ isAerial, bodyHex, accentHex });
    proc.group.rotation.order = 'YXZ';
    return proc;
  }

  const group = new THREE.Group();
  group.rotation.order = 'YXZ';

  const glbClone = tpl.clone();
  glbClone.traverse((child) => {
    child.userData.sharedGlbClone = true;
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  group.add(glbClone);

  const beaconMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.65,
    roughness: 0.25,
  });
  const beaconMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(12, 14, 14, 12),
    beaconMat
  );
  beaconMesh.position.set(0, isAerial ? 66 : 64, 0);
  group.add(beaconMesh);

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
  haloMesh.position.set(0, 4, 0);
  group.add(haloMesh);

  return { group, beaconMesh, rotorMesh: null };
}

function attachSharedGlbClone(template: THREE.Group, target: THREE.Group): THREE.Group {
  const clone = template.clone();
  clone.traverse((child) => {
    child.userData.sharedGlbClone = true;
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  target.add(clone);
  return clone;
}

/**
 * Interactive procedural + glTF Three.js 3D Digital Twin scoped exclusively to `mine-crisis`.
 * Locked strictly to the 5-color Dune production palette with real-time sun shadows.
 */
export default function Mine3DTwin() {
  const {
    state,
    activeScenario,
    openImpactReport,
    engineMode,
    missionStarted,
    liveSession,
    setPendingCitizenCoord,
    injectLiveBlockage,
  } = useSimulation();

  const mountRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelLayerRef = useRef<HTMLDivElement>(null);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const terrainMeshRef = useRef<THREE.Mesh | null>(null);
  const terrainTargetsRef = useRef<THREE.Object3D[]>([]);
  const assetBundleRef = useRef<MineGlbAssetBundle | null>(null);
  const overlayGroupRef = useRef<THREE.Group | null>(null);
  const reticleMeshRef = useRef<THREE.Mesh | null>(null);
  const shadowRefreshAtRef = useRef<number>(0);

  const openImpactReportRef = useRef(openImpactReport);
  openImpactReportRef.current = openImpactReport;

  const isLive = engineMode === 'live';
  const [topology, setTopology] = useState<SiteTopologyResponse>(MINE_TOPOLOGY_FALLBACK);
  const [cameraMode, setCameraMode] = useState<CameraViewMode>('isometric');
  const [isNarrowMap, setIsNarrowMap] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [loadingAssets, setLoadingAssets] = useState(true);
  const [glbReadyTick, setGlbReadyTick] = useState(0);

  const [isPlaybackPaused, setIsPlaybackPaused] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const isPlaybackPausedRef = useRef(false);
  isPlaybackPausedRef.current = isPlaybackPaused;
  const playbackSpeedRef = useRef<PlaybackSpeed>(1);
  playbackSpeedRef.current = playbackSpeed;

  const [isCitizenPopoverOpen, setIsCitizenPopoverOpen] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);

  // Refs shared with the rAF loop so animations & projected badges stay smooth without stale closures
  const pulseTargetsRef = useRef<
    Array<{ obj: THREE.Object3D; kind: 'ring' | 'rotor' | 'beacon'; phase: number }>
  >([]);
  const flowChevronsRef = useRef<{
    arc: WorldArcPath;
    meshes: THREE.Mesh[];
  } | null>(null);
  const projectedLabelsRef = useRef<ProjectedLabelSpec[]>([]);
  const primaryAnimRef = useRef<{
    arc: WorldArcPath;
    rig: THREE.Group | null;
    beacon: THREE.Mesh | null;
    stopRings: THREE.Group | null;
    scenarioKey: string;
    pathHash: string;
    distanceM: number;
    haltDistM: number;
    stopTriggered: boolean;
    step: number;
  } | null>(null);
  const backupAnimRef = useRef<{
    arc: WorldArcPath;
    rig: THREE.Group | null;
    beacon: THREE.Mesh | null;
    rotor: THREE.Group | null;
    trailLine: THREE.Line | null;
    runKey: string;
    virtualElapsedMs: number;
    durationMs: number;
    completed: boolean;
    active: boolean;
    isAerial: boolean;
  } | null>(null);
  const autoOpenedKeyRef = useRef<string | null>(null);
  const backupCompletedKeyRef = useRef<string | null>(null);

  const pickModeRef = useRef({
    isLive: false,
    isHazardInject: false,
    isCitizenPick: false,
  });
  pickModeRef.current = {
    isLive: engineMode === 'live',
    isHazardInject: liveSession.isHazardInjectMode,
    isCitizenPick: liveSession.isCitizenPickMode,
  };

  const applyCameraPreset = useCallback((mode: CameraViewMode) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) {
      return;
    }
    const focus = lonLatToWorld3(76.5468, 15.0858, 0, MINE_3D_ANCHOR);
    ctrl.target.set(focus.x, 8, focus.z);

    if (mode === 'topdown') {
      cam.position.set(focus.x, 4250, focus.z + 45);
    } else {
      cam.position.set(focus.x + 1680, 920, focus.z + 1880);
    }
    ctrl.update();
  }, []);

  // Load real `.graphml` road topology from FastAPI when in LIVE OPS mode
  useEffect(() => {
    if (engineMode !== 'live') {
      setTopology(MINE_TOPOLOGY_FALLBACK);
      return undefined;
    }
    let cancelled = false;
    const controller = new AbortController();
    fetchSiteTopology('mine-crisis', { signal: controller.signal })
      .then((res) => {
        if (!cancelled && res.nodes.length > 0 && res.edges.length > 0) {
          setTopology(res);
        }
      })
      .catch(() => {
        // Fallback already seeded cleanly from MINE_TOPOLOGY_FALLBACK
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [engineMode]);

  // Initialize Three.js WebGL scene, terraced terrain, OrbitControls, ResizeObserver, and rAF loop
  useEffect(() => {
    const container = mountRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) {
      return undefined;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return undefined;
    }

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);

    const initW = Math.max(container.clientWidth, 320);
    const initH = Math.max(container.clientHeight, 240);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(initW, initH, false);
    renderer.setClearColor(new THREE.Color(MINE_3D_COLORS.skyDaylight), 1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(MINE_3D_COLORS.skyDaylight);
    scene.fog = new THREE.Fog(MINE_3D_COLORS.skyFog, 4200, 13800);
    const skyDome = buildDaylightSkyDome();
    scene.add(skyDome);

    const camera = new THREE.PerspectiveCamera(44, initW / initH, 25, 36000);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.482;
    controls.minDistance = 540;
    controls.maxDistance = 9800;
    controls.screenSpacePanning = true;

    // Warm desert sky hemisphere + low-angle shadow-casting afternoon sun + cliff fill light
    const hemiLight = new THREE.HemisphereLight(
      '#FFF8EC',
      MINE_3D_COLORS.hematiteRust,
      0.82
    );
    const pitCenterXZ = getMinePitCenterXZ(MINE_3D_ANCHOR);
    const sunLight = new THREE.DirectionalLight('#FFF3DC', 1.85);
    sunLight.position.set(pitCenterXZ.x + 2850, 2200, pitCenterXZ.z + 2050);
    sunLight.target.position.set(pitCenterXZ.x, -60, pitCenterXZ.z);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 400;
    sunLight.shadow.camera.far = 9200;
    sunLight.shadow.camera.left = -3200;
    sunLight.shadow.camera.right = 3200;
    sunLight.shadow.camera.top = 3200;
    sunLight.shadow.camera.bottom = -3200;
    sunLight.shadow.bias = -0.0006;
    sunLight.shadow.normalBias = 4.5;

    const rimLight = new THREE.DirectionalLight(MINE_3D_COLORS.sandstone, 0.52);
    rimLight.position.set(pitCenterXZ.x - 2600, 1650, pitCenterXZ.z - 1950);
    scene.add(hemiLight, sunLight, sunLight.target, rimLight);

    // High-Relief Carved Open-Pit Quarry + Sandur Mountain Backdrop Terrain
    const { terrainMesh, contourLines } = buildTerracedTerrainResources({
      segments: 112,
    });
    scene.add(terrainMesh, contourLines);
    terrainTargetsRef.current = [terrainMesh];

    let assetLoadCancelled = false;
    setLoadingAssets(true);
    loadMineAssetBundle('/models/manifest.json', MINE_3D_ANCHOR)
      .then((bundle) => {
        if (assetLoadCancelled) {
          bundle.disposeAll();
          return;
        }
        assetBundleRef.current = bundle;
        if (bundle.terrainGroup) {
          terrainMesh.visible = false;
          contourLines.visible = false;
          scene.add(bundle.terrainGroup);
          terrainTargetsRef.current = [bundle.terrainGroup];
        }
        setLoadingAssets(false);
        renderer.shadowMap.needsUpdate = true;
        setGlbReadyTick((prev) => prev + 1);
      })
      .catch(() => {
        if (!assetLoadCancelled) {
          setLoadingAssets(false);
        }
      });

    // Dynamic overlays group (rebuilt smoothly whenever telemetry/routes change)
    const overlayGroup = new THREE.Group();
    overlayGroup.name = 'mine-3d-dynamic-overlays';
    scene.add(overlayGroup);

    // Hover raycast targeting reticle
    const reticleGeo = new THREE.RingGeometry(42, 66, 28);
    reticleGeo.rotateX(-Math.PI / 2);
    const reticleMat = new THREE.MeshBasicMaterial({
      color: MINE_3D_COLORS.gold,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    });
    const reticleMesh = new THREE.Mesh(reticleGeo, reticleMat);
    reticleMesh.visible = false;
    scene.add(reticleMesh);

    rendererRef.current = renderer;
    sceneRef.current = scene;
    cameraRef.current = camera;
    controlsRef.current = controls;
    terrainMeshRef.current = terrainMesh;
    overlayGroupRef.current = overlayGroup;
    reticleMeshRef.current = reticleMesh;

    applyCameraPreset('isometric');
    setSceneReady(true);

    // ResizeObserver keeps 3D canvas pixel-sharp when AI ENGINE LOGS drawer collapses/expands
    const syncSize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      setIsNarrowMap(w > 0 && w < 680);
      if (w > 0 && h > 0) {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
    resizeObserver?.observe(container);
    syncSize();

    // Pointer raycasting (hover reticle + drag-threshold-guarded click-to-block / pin-pick)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let pointerDownActive = false;

    const projectPointerToTerrain = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const targets = terrainTargetsRef.current;
      if (targets.length === 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(targets, true);
      return hits[0] ?? null;
    };

    const handlePointerMove = (ev: PointerEvent) => {
      const mode = pickModeRef.current;
      if (!mode.isLive || (!mode.isHazardInject && !mode.isCitizenPick)) {
        reticleMesh.visible = false;
        return;
      }
      const hit = projectPointerToTerrain(ev.clientX, ev.clientY);
      if (hit) {
        reticleMesh.position.set(hit.point.x, hit.point.y + 4.5, hit.point.z);
        reticleMesh.visible = true;
      } else {
        reticleMesh.visible = false;
      }
    };

    const handlePointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
      pointerDownActive = true;
    };

    const handlePointerUp = (ev: PointerEvent) => {
      if (!pointerDownActive) return;
      pointerDownActive = false;
      const mode = pickModeRef.current;
      if (!mode.isLive || (!mode.isHazardInject && !mode.isCitizenPick)) {
        return;
      }
      if (!isRaycastClickWithinThreshold(downX, downY, ev.clientX, ev.clientY, 6)) {
        return;
      }
      const hit = projectPointerToTerrain(ev.clientX, ev.clientY);
      if (!hit) return;

      const [lng, lat] = worldToLonLat(hit.point.x, hit.point.z, MINE_3D_ANCHOR);
      if (mode.isCitizenPick) {
        setPendingCitizenCoord([lat, lng]);
        setIsCitizenPopoverOpen(true);
        return;
      }
      void injectLiveBlockage(lat, lonOrFallback(lng));
    };

    function lonOrFallback(lng: number): number {
      return Number.isFinite(lng) ? lng : MINE_3D_ANCHOR[0];
    }

    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointerup', handlePointerUp);

    // Master animation + world-to-screen label projection loop
    let rafId = 0;
    let prevNow = performance.now();
    const projVec = new THREE.Vector3();

    const animateFrame = (now: number) => {
      rafId = window.requestAnimationFrame(animateFrame);
      const rawDtMs = Math.min(100, Math.max(1, now - prevNow));
      prevNow = now;
      const dtSec = rawDtMs / 1000;
      const paused = isPlaybackPausedRef.current;
      const speed = playbackSpeedRef.current;

      controls.update();

      // Pulse clearance rings, beacons, flow chevrons & aerial rotors
      const elapsedSec = now * 0.001;
      for (const item of pulseTargetsRef.current) {
        if (item.kind === 'ring') {
          const wave = 1 + 0.16 * Math.sin(elapsedSec * 3.2 + item.phase);
          item.obj.scale.set(wave, wave, 1);
        } else if (item.kind === 'beacon') {
          item.obj.rotation.y += dtSec * 3.6;
        } else if (item.kind === 'rotor' && !paused) {
          item.obj.rotation.y += dtSec * 14 * speed;
        }
      }

      const chevState = flowChevronsRef.current;
      if (chevState && chevState.arc.totalLengthM > 0 && chevState.meshes.length > 0) {
        const count = chevState.meshes.length;
        const flowPhase = paused ? 0 : (elapsedSec * 0.16 * speed) % 1;
        for (let i = 0; i < count; i += 1) {
          const frac = (i / count + flowPhase) % 1;
          const dist = chevState.arc.totalLengthM * clamp(frac, 0.03, 0.97);
          const s = sampleWorldArcAtDistance(chevState.arc, dist);
          const mesh = chevState.meshes[i];
          mesh.position.set(s.position.x, s.position.y + 18, s.position.z);
          mesh.rotation.y = s.yawRad;
        }
      }

      // Primary Responder 3D animation (Medical HQ -> halted right ahead of blockage)
      const pAnim = primaryAnimRef.current;
      if (pAnim && pAnim.rig && pAnim.arc.points.length >= 2) {
        if (!paused) {
          if (pAnim.step === 2 && !pAnim.stopTriggered) {
            const pRateMps = 225 * speed;
            const remaining = Math.max(0, pAnim.haltDistM - pAnim.distanceM);
            const decelFactor = clamp(remaining / 240, 0.25, 1);
            pAnim.distanceM = Math.min(
              pAnim.haltDistM,
              pAnim.distanceM + pRateMps * decelFactor * dtSec
            );
            if (pAnim.distanceM >= pAnim.haltDistM - 2) {
              pAnim.stopTriggered = true;
            }
          } else if (pAnim.step >= 3) {
            pAnim.distanceM = pAnim.haltDistM;
            pAnim.stopTriggered = true;
          }
        }
        const sample = sampleWorldArcAtDistance(pAnim.arc, pAnim.distanceM);
        pAnim.rig.position.copy(sample.position);
        pAnim.rig.rotation.y = sample.yawRad;
        pAnim.rig.rotation.x = sampleTerrainSlopePitch(
          sample.position.x,
          sample.position.z,
          sample.yawRad,
          terrainTargetsRef.current,
          MINE_3D_ANCHOR
        );
        if (pAnim.stopRings) {
          pAnim.stopRings.visible = pAnim.step >= 3 || pAnim.stopTriggered;
          pAnim.stopRings.position.set(
            sample.position.x,
            sample.position.y + 4,
            sample.position.z
          );
        }
      }

      // Backup / Bypass Responder 3D animation (executes on step >= 4)
      const bAnim = backupAnimRef.current;
      if (bAnim && bAnim.rig && bAnim.arc.points.length >= 2) {
        if (bAnim.active) {
          if (!bAnim.completed && !paused) {
            bAnim.virtualElapsedMs += rawDtMs * speed;
            const progress = clamp(bAnim.virtualElapsedMs / bAnim.durationMs, 0, 1);
            const eased = easeTrapezoid(progress, 0.12);
            const dist = bAnim.arc.totalLengthM * eased;
            const sample = sampleWorldArcAtDistance(bAnim.arc, dist);
            bAnim.rig.position.copy(sample.position);
            bAnim.rig.rotation.y = sample.yawRad;
            bAnim.rig.rotation.x = bAnim.isAerial
              ? -0.06
              : sampleTerrainSlopePitch(
                  sample.position.x,
                  sample.position.z,
                  sample.yawRad,
                  terrainTargetsRef.current,
                  MINE_3D_ANCHOR
                );

            if (bAnim.trailLine && sample.traversed.length >= 2) {
              bAnim.trailLine.geometry.dispose();
              bAnim.trailLine.geometry = new THREE.BufferGeometry().setFromPoints(
                sample.traversed
              );
            }

            if (progress >= 1) {
              bAnim.completed = true;
              backupCompletedKeyRef.current = bAnim.runKey;
              if (autoOpenedKeyRef.current !== bAnim.runKey) {
                autoOpenedKeyRef.current = bAnim.runKey;
                window.setTimeout(() => {
                  openImpactReportRef.current();
                }, 1200);
              }
            }
          } else if (bAnim.completed) {
            const finalSample = sampleWorldArcAtDistance(
              bAnim.arc,
              bAnim.arc.totalLengthM
            );
            bAnim.rig.position.copy(finalSample.position);
            bAnim.rig.rotation.y = finalSample.yawRad;
            bAnim.rig.rotation.x = bAnim.isAerial
              ? -0.06
              : sampleTerrainSlopePitch(
                  finalSample.position.x,
                  finalSample.position.z,
                  finalSample.yawRad,
                  terrainTargetsRef.current,
                  MINE_3D_ANCHOR
                );
          }
        }
      }

      // Sync projected world->screen badges cleanly without collisions
      const labelLayer = labelLayerRef.current;
      if (labelLayer) {
        const w = container.clientWidth;
        const h = container.clientHeight;
        const children = labelLayer.children;
        const specs = projectedLabelsRef.current;
        const placedBoxes: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < specs.length && i < children.length; i += 1) {
          const spec = specs[i];
          const el = children[i] as HTMLElement;
          projVec.copy(spec.worldPos).project(camera);
          if (projVec.z > 1 || projVec.z < -1) {
            el.style.opacity = '0';
            continue;
          }
          const rawX = (projVec.x * 0.5 + 0.5) * w;
          const rawY = (-projVec.y * 0.5 + 0.5) * h;
          const clamped = clampProjectedScreenPoint(rawX, rawY, w, h, 118, 108, 76);
          let safeX = clamped.x;
          let safeY = clamped.y;
          // Push labels clear of the top-left HUD stack (Camera + Citizen Reports + Live Feed)
          if (safeX < 280 && safeY < 182) {
            if (safeY > 140) {
              safeY = 184;
            } else {
              safeX = Math.max(safeX, 290);
            }
          }
          if (safeX < 335 && safeY > h - 240 && h > 340) {
            safeY = h - 244;
          }
          if (safeX > w - 275 && safeY > h - 165 && h > 280) {
            safeY = h - 168;
          }
          for (const prev of placedBoxes) {
            if (Math.abs(safeX - prev.x) < 166 && Math.abs(safeY - prev.y) < 24) {
              safeY = Math.max(108, prev.y - 25);
            }
          }
          placedBoxes.push({ x: safeX, y: safeY });
          el.style.opacity = clamped.clamped ? '0.86' : '0.98';
          el.style.transform = `translate3d(${safeX.toFixed(1)}px, ${safeY.toFixed(1)}px, 0) translate(-50%, -100%)`;
        }
      }

      const isVehicleMoving =
        !paused &&
        ((pAnim?.step === 2 && !pAnim.stopTriggered) ||
          Boolean(bAnim?.active && !bAnim.completed));
      if (isVehicleMoving && now >= shadowRefreshAtRef.current) {
        renderer.shadowMap.needsUpdate = true;
        shadowRefreshAtRef.current = now + 450;
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(animateFrame);

    return () => {
      assetLoadCancelled = true;
      setSceneReady(false);
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      controls.dispose();
      assetBundleRef.current?.disposeAll();
      assetBundleRef.current = null;
      disposeObjectTree(scene);
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      terrainMeshRef.current = null;
      terrainTargetsRef.current = [];
      overlayGroupRef.current = null;
      reticleMeshRef.current = null;
    };
  }, [applyCameraPreset, injectLiveBlockage, setPendingCitizenCoord]);

  // Synchronize canvas cursor when Hazard Inject or Citizen Pin Pick is armed
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const picking =
      engineMode === 'live' &&
      (liveSession.isHazardInjectMode || liveSession.isCitizenPickMode);
    canvas.style.cursor = picking ? 'crosshair' : 'grab';
  }, [engineMode, liveSession.isCitizenPickMode, liveSession.isHazardInjectMode]);

  // Derive active corridor paths consistently for both 3D geometry and MapHudOverlays
  const primaryPath =
    isLive &&
    liveSession.livePrimaryRoute &&
    liveSession.livePrimaryRoute.length >= 2
      ? liveSession.livePrimaryRoute
      : activeScenario.map.primaryRoute.path;

  const alternatePath =
    isLive &&
    liveSession.liveAlternateRoute &&
    liveSession.liveAlternateRoute.length >= 2
      ? liveSession.liveAlternateRoute
      : activeScenario.map.alternateRoute.path;

  const showAlternateRoute =
    state.step >= 4 ||
    (isLive && state.step >= 3 && Boolean(liveSession.liveAlternateRoute));

  const hazardsToRender =
    isLive && liveSession.injectedHazards.length > 0
      ? liveSession.injectedHazards
      : null;

  const activeRoutePath =
    isLive &&
    liveSession.liveAlternateRoute &&
    liveSession.liveAlternateRoute.length >= 2
      ? liveSession.liveAlternateRoute
      : primaryPath;

  // Rebuild dynamic 3D overlays (real .graphml roads, corridor tubes, vehicles, beacons, fleet, LAC clearance)
  const labelSpecs = useMemo(() => {
    if (!sceneReady || !overlayGroupRef.current) {
      return [] as ProjectedLabelSpec[];
    }

    const overlayGroup = overlayGroupRef.current;
    const terrainTargets = terrainTargetsRef.current;
    const surfaceY = (x: number, z: number) =>
      sampleTerrainSurfaceY(x, z, terrainTargets, MINE_3D_ANCHOR);
    const bundle = assetBundleRef.current;

    while (overlayGroup.children.length > 0) {
      const child = overlayGroup.children[0];
      overlayGroup.remove(child);
      disposeObjectTree(child);
    }
    pulseTargetsRef.current = [];
    flowChevronsRef.current = null;

    const labels: ProjectedLabelSpec[] = [];
    const { map } = activeScenario;

    // 1. Real .graphml road network + highlighted severed segments
    const activeBlockedZones: Array<{ lng: number; lat: number; radiusM: number }> = [];
    if (state.step >= 2) {
      if (hazardsToRender) {
        for (const h of hazardsToRender) {
          activeBlockedZones.push({
            lng: h.position[1],
            lat: h.position[0],
            radiusM: Math.max(h.radiusM, 140),
          });
        }
      } else {
        activeBlockedZones.push({
          lng: map.blockingVehicle.crashPosition[1],
          lat: map.blockingVehicle.crashPosition[0],
          radiusM: 180,
        });
      }
    }
    if (isLive) {
      for (const rep of liveSession.citizenReports) {
        if (rep.corridor_impacted) {
          activeBlockedZones.push({
            lng: rep.coord[0],
            lat: rep.coord[1],
            radiusM: Math.max(rep.radius_m, 140),
          });
        }
      }
    }

    const normalRoadPolylines: THREE.Vector3[][] = [];
    const severedRoadPolylines: THREE.Vector3[][] = [];
    const roadCenterVerts: number[] = [];
    for (const edge of topology.edges) {
      const mid = edge.coords[Math.floor(edge.coords.length / 2)];
      const isSevered = activeBlockedZones.some(
        (z) => haversineApproxM(mid[0], mid[1], z.lng, z.lat) <= z.radiusM + 85
      );
      const pts = subdivideWorldPolyline(edge.coords, {
        yOffset: isSevered ? 4.4 : 3.4,
        maxSegmentStepM: 45,
        anchor: MINE_3D_ANCHOR,
        sampleHeight: surfaceY,
      });
      if (isSevered) {
        severedRoadPolylines.push(pts);
      } else {
        normalRoadPolylines.push(pts);
        for (let i = 0; i < pts.length - 1; i += 1) {
          roadCenterVerts.push(
            pts[i].x,
            pts[i].y + 0.8,
            pts[i].z,
            pts[i + 1].x,
            pts[i + 1].y + 0.8,
            pts[i + 1].z
          );
        }
      }
    }

    if (normalRoadPolylines.length > 0) {
      overlayGroup.add(
        buildRoadRibbonMesh(normalRoadPolylines, {
          halfWidthM: 15.5,
          color: MINE_3D_COLORS.haulRoadDark,
          opacity: 0.96,
        })
      );
      overlayGroup.add(
        buildHaulRoadBermCurbsMesh(normalRoadPolylines, {
          roadHalfWidthM: 15.5,
          bermWidthM: 5.5,
          bermHeightM: 3.4,
          color: MINE_3D_COLORS.hematiteOchre,
          anchor: MINE_3D_ANCHOR,
        })
      );
    }

    if (roadCenterVerts.length > 0) {
      const centerGeo = new THREE.BufferGeometry();
      centerGeo.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(roadCenterVerts, 3)
      );
      const centerMat = new THREE.LineBasicMaterial({
        color: MINE_3D_COLORS.dun,
        transparent: true,
        opacity: 0.48,
      });
      overlayGroup.add(new THREE.LineSegments(centerGeo, centerMat));
    }

    if (severedRoadPolylines.length > 0) {
      overlayGroup.add(
        buildRoadRibbonMesh(severedRoadPolylines, {
          halfWidthM: 18,
          color: MINE_3D_COLORS.sealBrown,
          opacity: 0.96,
          emissive: MINE_3D_COLORS.sealBrown,
          emissiveIntensity: 0.25,
        })
      );
    }

    // Junction nodes from real topology draped onto active 3D surface
    if (topology.nodes.length > 0) {
      const nodeVerts = new Float32Array(topology.nodes.length * 3);
      for (let i = 0; i < topology.nodes.length; i += 1) {
        const w = lonLatToWorld3(
          topology.nodes[i].lon,
          topology.nodes[i].lat,
          0,
          MINE_3D_ANCHOR
        );
        nodeVerts[i * 3] = w.x;
        nodeVerts[i * 3 + 1] = surfaceY(w.x, w.z) + 4.2;
        nodeVerts[i * 3 + 2] = w.z;
      }
      const nodeGeo = new THREE.BufferGeometry();
      nodeGeo.setAttribute('position', new THREE.BufferAttribute(nodeVerts, 3));
      const nodeMat = new THREE.PointsMaterial({
        color: MINE_3D_COLORS.bistre,
        size: 13,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.52,
      });
      overlayGroup.add(new THREE.Points(nodeGeo, nodeMat));
    }

    // 2. Primary Rescue Corridor 3D TubeGeometry (West Spiral Haul Ramp)
    const primaryArc = buildDrapedRouteArc(primaryPath, {
      yOffset: 4.8,
      sampleHeight: surfaceY,
    });
    if (primaryArc.points.length >= 2) {
      const curve = new THREE.CatmullRomCurve3(primaryArc.points);
      const tubeGeo = new THREE.TubeGeometry(curve, 110, 14, 10, false);
      const isPrimaryBlocked = state.step >= 2;
      const tubeMat = new THREE.MeshStandardMaterial({
        color: isPrimaryBlocked ? MINE_3D_COLORS.sealBrown : MINE_3D_COLORS.cadetGray,
        emissive: isPrimaryBlocked ? MINE_3D_COLORS.sealBrown : MINE_3D_COLORS.dunMid,
        emissiveIntensity: isPrimaryBlocked ? 0.34 : 0.3,
        transparent: isPrimaryBlocked,
        opacity: isPrimaryBlocked ? 0.65 : 0.95,
        roughness: 0.38,
      });
      const primaryTube = new THREE.Mesh(tubeGeo, tubeMat);
      primaryTube.castShadow = true;
      overlayGroup.add(primaryTube);

      if (!isPrimaryBlocked) {
        const midSample = sampleWorldArcAtDistance(primaryArc, primaryArc.totalLengthM * 0.45);
        const primaryTag =
          isLive && liveSession.livePrimaryRouteLabel
            ? liveSession.livePrimaryRouteLabel
            : map.primaryRoute.label;
        labels.push({
          id: 'route-primary',
          text: primaryTag,
          variant: 'route',
          worldPos: midSample.position.clone().add(new THREE.Vector3(0, 68, 0)),
        });
      }
    }

    // 3. Alternate Rescue Corridor Tube (East Switchback Emergency Ramp) + Flow Chevrons
    const isAerialRoute =
      isLive &&
      (liveSession.liveRouteMode === 'aerial' ||
        liveSession.liveContingencyType === 'aerial_fallback');
    const alternateArc = buildDrapedRouteArc(alternatePath, {
      yOffset: 6.2,
      aerial: isAerialRoute,
      sampleHeight: surfaceY,
    });
    if (showAlternateRoute && alternateArc.points.length >= 2) {
      const curve = new THREE.CatmullRomCurve3(alternateArc.points);
      const altColor = isAerialRoute ? MINE_3D_COLORS.cadetGray : MINE_3D_COLORS.gold;
      const tubeGeo = new THREE.TubeGeometry(curve, 130, 17, 10, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: altColor,
        emissive: altColor,
        emissiveIntensity: 0.38,
        roughness: 0.28,
      });
      const altTube = new THREE.Mesh(tubeGeo, tubeMat);
      altTube.castShadow = true;
      overlayGroup.add(altTube);

      const chevrons = buildRouteFlowChevrons(7, MINE_3D_COLORS.dunLight);
      for (const ch of chevrons) {
        overlayGroup.add(ch);
      }
      flowChevronsRef.current = { arc: alternateArc, meshes: chevrons };

      const altMid = sampleWorldArcAtDistance(alternateArc, alternateArc.totalLengthM * 0.62);
      const altTag =
        isLive && liveSession.liveAlternateRouteLabel
          ? liveSession.liveAlternateRouteLabel
          : map.alternateRoute.label;
      labels.push({
        id: 'route-alternate',
        text: altTag,
        variant: isAerialRoute ? 'lac' : 'gold',
        worldPos: altMid.position.clone().add(new THREE.Vector3(0, 72, 0)),
      });
    } else if (primaryArc.points.length >= 2 && state.step < 2) {
      const chevrons = buildRouteFlowChevrons(6, MINE_3D_COLORS.gold);
      for (const ch of chevrons) {
        overlayGroup.add(ch);
      }
      flowChevronsRef.current = { arc: primaryArc, meshes: chevrons };
    }

    // 4. Mine Sectors (Radar + GLB/Procedural Equipment), North Rim Ore Crusher & Medical HQ
    for (const sec of map.sectors) {
      const worldXZ = lonLatToWorld3(sec.position[1], sec.position[0], 0, MINE_3D_ANCHOR);
      const secY = surfaceY(worldXZ.x, worldXZ.z);
      const isCrit = Boolean(sec.hazardFooter) && state.step >= 1;
      const padColor = isCrit ? MINE_3D_COLORS.sealBrown : MINE_3D_COLORS.cadetGray;
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(72, 86, 12, 16),
        new THREE.MeshStandardMaterial({
          color: padColor,
          emissive: padColor,
          emissiveIntensity: isCrit ? 0.35 : 0.1,
        })
      );
      pad.receiveShadow = true;
      pad.position.set(worldXZ.x, secY + 6, worldXZ.z);
      overlayGroup.add(pad);

      const sectorVariant = sec.label.toLowerCase().includes('4') ? 'sector4' : 'sector1';
      const benchEquip = buildPitBenchEquipmentGroup(sectorVariant);
      benchEquip.position.set(worldXZ.x, secY + 11, worldXZ.z);
      overlayGroup.add(benchEquip);

      if (sectorVariant === 'sector4' && bundle?.excavatorTemplate) {
        const excGroup = new THREE.Group();
        attachSharedGlbClone(bundle.excavatorTemplate, excGroup);
        const excX = worldXZ.x + 110;
        const excZ = worldXZ.z - 42;
        excGroup.position.set(excX, surfaceY(excX, excZ) + 2, excZ);
        excGroup.rotation.y = -0.65;
        overlayGroup.add(excGroup);
      } else if (sectorVariant === 'sector1' && bundle?.haulTruckTemplate) {
        const truckGroup = new THREE.Group();
        attachSharedGlbClone(bundle.haulTruckTemplate, truckGroup);
        const trX = worldXZ.x + 108;
        const trZ = worldXZ.z + 24;
        truckGroup.position.set(trX, surfaceY(trX, trZ) + 2, trZ);
        truckGroup.rotation.y = 0.85;
        overlayGroup.add(truckGroup);
      }

      if (isCrit) {
        const ringGeo = new THREE.RingGeometry(98, 132, 32);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
          color: MINE_3D_COLORS.sealBrown,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.set(worldXZ.x, secY + 5, worldXZ.z);
        overlayGroup.add(ring);
        pulseTargetsRef.current.push({ obj: ring, kind: 'ring', phase: 0.4 });
      }

      labels.push({
        id: `sector-${sec.label}`,
        text: sec.label,
        subtext: isCrit ? sec.hazardFooter : undefined,
        variant: isCrit ? 'hazard' : 'sector',
        worldPos: new THREE.Vector3(worldXZ.x, secY + 108, worldXZ.z),
      });
    }

    // North Rim Ore Crusher Complex & Conveyor line perched cleanly beside Ore Crusher spur
    const crusherXZ = lonLatToWorld3(76.5417835, 15.0954626, 0, MINE_3D_ANCHOR);
    const crusherPadX = crusherXZ.x - 45;
    const crusherPadZ = crusherXZ.z - 125;
    const crusherY = surfaceY(crusherPadX, crusherPadZ);
    const crusherComplex = buildOreCrusherComplex();
    crusherComplex.position.set(crusherPadX, crusherY + 4, crusherPadZ);
    crusherComplex.rotation.y = 0.35;
    overlayGroup.add(crusherComplex);

    if (bundle?.conveyorTemplate) {
      const convGroup = new THREE.Group();
      attachSharedGlbClone(bundle.conveyorTemplate, convGroup);
      const convX = crusherPadX + 185;
      const convZ = crusherPadZ - 35;
      convGroup.position.set(convX, surfaceY(convX, convZ) + 6, convZ);
      convGroup.rotation.y = -0.32;
      overlayGroup.add(convGroup);
    }

    const depotXZ = lonLatToWorld3(
      map.depot.position[1],
      map.depot.position[0],
      0,
      MINE_3D_ANCHOR
    );
    const hqBuildingX = depotXZ.x + 115;
    const hqBuildingZ = depotXZ.z - 85;
    const depotWorld = new THREE.Vector3(
      hqBuildingX,
      surfaceY(hqBuildingX, hqBuildingZ),
      hqBuildingZ
    );
    const medicalHq = buildMedicalHqLandmark();
    medicalHq.position.set(depotWorld.x, depotWorld.y + 4, depotWorld.z);
    overlayGroup.add(medicalHq);

    labels.push({
      id: 'depot-hq',
      text: map.depot.label,
      variant: 'depot',
      worldPos: new THREE.Vector3(depotWorld.x, depotWorld.y + 114, depotWorld.z),
    });

    // 5. Hazard Blockages (Rockfall Boulder Cluster & Pulsing Perimeter Ring)
    const primaryHazardLatLng =
      hazardsToRender?.[0]?.position ?? map.blockingVehicle.crashPosition;
    if (state.step >= 2) {
      const renderHazards = hazardsToRender ?? [
        {
          id: 'default-haul-crash',
          position: map.blockingVehicle.crashPosition,
          radiusM: 120,
          label: map.blockingVehicle.crashTag,
        },
      ];
      renderHazards.forEach((haz, hIdx) => {
        const hwXZ = lonLatToWorld3(haz.position[1], haz.position[0], 0, MINE_3D_ANCHOR);
        const hwY = surfaceY(hwXZ.x, hwXZ.z);
        const { cluster, hazardRing } = buildRockfallHazardCluster(haz.radiusM);
        cluster.position.set(hwXZ.x, hwY + 4, hwXZ.z);
        hazardRing.position.set(hwXZ.x, hwY + 6, hwXZ.z);
        overlayGroup.add(cluster, hazardRing);
        pulseTargetsRef.current.push({ obj: hazardRing, kind: 'ring', phase: hIdx * 0.7 });

        labels.push({
          id: `hazard-${haz.id}`,
          testId: 'mine-3d-hazard-badge',
          text: hazardsToRender
            ? `BLOCKED ROAD · ${haz.radiusM}M`
            : haz.label || 'ROAD BLOCKED',
          variant: 'hazard',
          worldPos: new THREE.Vector3(hwXZ.x, hwY + 148, hwXZ.z),
        });
      });
    }

    // 6. Agent #6 CitizenIntel Pins (PIT RADIO) & Pending Coordinate
    if (isLive && liveSession.pendingCitizenCoord) {
      const pwXZ = lonLatToWorld3(
        liveSession.pendingCitizenCoord[1],
        liveSession.pendingCitizenCoord[0],
        0,
        MINE_3D_ANCHOR
      );
      const pwY = surfaceY(pwXZ.x, pwXZ.z);
      const pinMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(42, 0),
        new THREE.MeshStandardMaterial({
          color: MINE_3D_COLORS.gold,
          emissive: MINE_3D_COLORS.gold,
          emissiveIntensity: 0.45,
        })
      );
      pinMesh.castShadow = true;
      pinMesh.position.set(pwXZ.x, pwY + 55, pwXZ.z);
      overlayGroup.add(pinMesh);
      pulseTargetsRef.current.push({ obj: pinMesh, kind: 'beacon', phase: 0 });
    }

    if (isLive && liveSession.citizenReports.length > 0) {
      liveSession.citizenReports.forEach((rep, rIdx) => {
        const isVerified = rep.verified ?? rep.status_label !== 'UNVERIFIED_NOISE';
        const confPct = Math.round((rep.confidence_score ?? 0.85) * 100);
        const cwXZ = lonLatToWorld3(rep.coord[0], rep.coord[1], 0, MINE_3D_ANCHOR);
        const cwY = surfaceY(cwXZ.x, cwXZ.z);
        const beacon = new THREE.Mesh(
          new THREE.OctahedronGeometry(36, 0),
          new THREE.MeshStandardMaterial({
            color: isVerified ? MINE_3D_COLORS.sealBrown : MINE_3D_COLORS.cadetGray,
            emissive: isVerified ? MINE_3D_COLORS.gold : MINE_3D_COLORS.cadetGray,
            emissiveIntensity: rep.corridor_impacted ? 0.5 : 0.2,
          })
        );
        beacon.castShadow = true;
        beacon.position.set(cwXZ.x, cwY + 62, cwXZ.z);
        const mast = new THREE.Mesh(
          new THREE.CylinderGeometry(6, 6, 55, 8),
          new THREE.MeshStandardMaterial({ color: MINE_3D_COLORS.bistre })
        );
        mast.castShadow = true;
        mast.position.set(cwXZ.x, cwY + 28, cwXZ.z);
        overlayGroup.add(beacon, mast);
        pulseTargetsRef.current.push({ obj: beacon, kind: 'beacon', phase: rIdx * 0.5 });

        labels.push({
          id: `citizen-${rep.report_id}`,
          testId: 'map-citizen-report-marker',
          text: !isVerified
            ? `${rep.channel_source} · UNVERIFIED ${confPct}%`
            : rep.corridor_impacted
              ? `${rep.channel_source} · VERIFIED ${confPct}%`
              : `${rep.channel_source} · MONITORED ${confPct}%`,
          variant: isVerified && rep.corridor_impacted ? 'hazard' : 'lac',
          worldPos: new THREE.Vector3(cwXZ.x, cwY + 128, cwXZ.z),
        });
      });
    }

    // 7. Live Fleet Status Markers (STUCK, NEWLY_DEPLOYED) & Avoided Corridors
    if (isLive && liveSession.fleetManifest.length > 0) {
      const stuckUnits = liveSession.fleetManifest.filter((u) => u.status === 'STUCK');
      stuckUnits.forEach((unit, idx) => {
        const frac = clamp(0.18 + idx * 0.14, 0.1, 0.72);
        const sample =
          primaryArc.points.length >= 2
            ? sampleWorldArcAtDistance(primaryArc, primaryArc.totalLengthM * frac)
            : {
                position: new THREE.Vector3(depotWorld.x, depotWorld.y + 12, depotWorld.z),
              };
        const pylon = new THREE.Mesh(
          new THREE.CylinderGeometry(18, 26, 72, 8),
          new THREE.MeshStandardMaterial({
            color: MINE_3D_COLORS.sealBrown,
            emissive: MINE_3D_COLORS.sealBrown,
            emissiveIntensity: 0.35,
          })
        );
        pylon.position.set(sample.position.x, sample.position.y + 38, sample.position.z);
        overlayGroup.add(pylon);

        labels.push({
          id: `stuck-${unit.unit_id}`,
          testId: 'map-stuck-marker',
          text: `STUCK · ${unit.unit_id}`,
          variant: 'hazard',
          worldPos: new THREE.Vector3(
            sample.position.x,
            sample.position.y + 150,
            sample.position.z
          ),
        });
      });

      const addedUnits = liveSession.fleetManifest.filter(
        (u) => u.added_by_commander && u.status !== 'STUCK'
      );
      addedUnits.forEach((unit, idx) => {
        const targetArc = alternateArc.points.length >= 2 ? alternateArc : primaryArc;
        const frac = clamp(0.2 + idx * 0.14, 0.1, 0.75);
        const sample =
          targetArc.points.length >= 2
            ? sampleWorldArcAtDistance(targetArc, targetArc.totalLengthM * frac)
            : {
                position: new THREE.Vector3(depotWorld.x, depotWorld.y + 12, depotWorld.z),
              };
        const beacon = new THREE.Mesh(
          new THREE.CylinderGeometry(16, 22, 74, 8),
          new THREE.MeshStandardMaterial({
            color: MINE_3D_COLORS.gold,
            emissive: MINE_3D_COLORS.gold,
            emissiveIntensity: 0.45,
          })
        );
        beacon.position.set(sample.position.x, sample.position.y + 38, sample.position.z);
        overlayGroup.add(beacon);

        labels.push({
          id: `added-${unit.unit_id}`,
          testId: 'map-newly-deployed-marker',
          text: `NEWLY DEPLOYED · ${unit.name}`,
          variant: 'gold',
          worldPos: new THREE.Vector3(
            sample.position.x,
            sample.position.y + 114,
            sample.position.z
          ),
        });
      });
    }

    if (isLive && liveSession.avoidedCorridors.length > 0) {
      liveSession.avoidedCorridors.slice(0, 3).forEach((corr, idx) => {
        const frac = clamp(0.42 + idx * 0.16, 0.22, 0.8);
        const sample =
          primaryArc.points.length >= 2
            ? sampleWorldArcAtDistance(primaryArc, primaryArc.totalLengthM * frac)
            : {
                position: new THREE.Vector3(depotWorld.x, depotWorld.y + 20, depotWorld.z),
              };
        labels.push({
          id: `avoid-${idx}-${corr}`,
          testId: 'map-avoided-corridor-badge',
          text: `AVOIDED: ${corr.toUpperCase()}`,
          variant: 'lac',
          worldPos: new THREE.Vector3(
            sample.position.x,
            sample.position.y + 104,
            sample.position.z
          ),
        });
      });
    }

    // 8. Post-Approval CorridorClearance (VHF/TETRA + DGMS + Ballari LAC rings & beacons)
    if (
      isLive &&
      liveSession.corridorClearance &&
      (state.step >= 4 || liveSession.backendStatus === 'RESOLVED')
    ) {
      liveSession.corridorClearance.lac_sectors.forEach((sec, idx) => {
        const centerXZ = lonLatToWorld3(
          sec.center_coord[0],
          sec.center_coord[1],
          0,
          MINE_3D_ANCHOR
        );
        const centerY = surfaceY(centerXZ.x, centerXZ.z);
        const torus = new THREE.Mesh(
          new THREE.TorusGeometry(clamp(sec.radius_m * 0.65, 190, 460), 9, 8, 48),
          new THREE.MeshBasicMaterial({
            color: MINE_3D_COLORS.cadetGray,
            transparent: true,
            opacity: 0.78,
          })
        );
        torus.rotation.x = Math.PI / 2;
        torus.position.set(centerXZ.x, centerY + 14, centerXZ.z);
        overlayGroup.add(torus);
        pulseTargetsRef.current.push({ obj: torus, kind: 'ring', phase: idx * 0.9 });

        labels.push({
          id: `lac-${sec.sector_id}`,
          testId: 'map-lac-sector-badge',
          text: sec.lac_code,
          variant: 'lac',
          worldPos: new THREE.Vector3(centerXZ.x, centerY + 88, centerXZ.z),
        });

        const juncXZ = lonLatToWorld3(
          sec.junction_coord[0],
          sec.junction_coord[1],
          0,
          MINE_3D_ANCHOR
        );
        const juncY = surfaceY(juncXZ.x, juncXZ.z);
        const pylon = new THREE.Mesh(
          new THREE.OctahedronGeometry(30, 0),
          new THREE.MeshStandardMaterial({
            color: MINE_3D_COLORS.gold,
            emissive: MINE_3D_COLORS.gold,
            emissiveIntensity: 0.55,
          })
        );
        pylon.castShadow = true;
        pylon.position.set(juncXZ.x, juncY + 52, juncXZ.z);
        const juncRingGeo = new THREE.RingGeometry(52, 74, 24);
        juncRingGeo.rotateX(-Math.PI / 2);
        const juncRing = new THREE.Mesh(
          juncRingGeo,
          new THREE.MeshBasicMaterial({
            color: MINE_3D_COLORS.gold,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.88,
          })
        );
        juncRing.position.set(juncXZ.x, juncY + 8, juncXZ.z);
        overlayGroup.add(pylon, juncRing);
        pulseTargetsRef.current.push({ obj: pylon, kind: 'beacon', phase: idx });
        pulseTargetsRef.current.push({ obj: juncRing, kind: 'ring', phase: idx + 0.3 });
      });
    }

    // 9. glTF / Procedural 3D Responder Units + Animation State Binding
    const primaryRig = createGlbOrProceduralResponder(bundle, {
      isAerial: false,
      bodyHex: MINE_3D_COLORS.dunLight,
      accentHex: MINE_3D_COLORS.gold,
    });
    overlayGroup.add(primaryRig.group);
    pulseTargetsRef.current.push({
      obj: primaryRig.beaconMesh,
      kind: 'beacon',
      phase: 0,
    });

    const stopRingsGroup = new THREE.Group();
    const stopOuterGeo = new THREE.RingGeometry(74, 96, 28);
    stopOuterGeo.rotateX(-Math.PI / 2);
    const stopOuter = new THREE.Mesh(
      stopOuterGeo,
      new THREE.MeshBasicMaterial({
        color: MINE_3D_COLORS.sealBrown,
        side: THREE.DoubleSide,
      })
    );
    const stopInnerGeo = new THREE.RingGeometry(46, 62, 24);
    stopInnerGeo.rotateX(-Math.PI / 2);
    const stopInner = new THREE.Mesh(
      stopInnerGeo,
      new THREE.MeshBasicMaterial({
        color: MINE_3D_COLORS.gold,
        side: THREE.DoubleSide,
      })
    );
    stopInner.position.y = 1.5;
    stopRingsGroup.add(stopOuter, stopInner);
    stopRingsGroup.visible = state.step >= 3;
    overlayGroup.add(stopRingsGroup);
    pulseTargetsRef.current.push({ obj: stopRingsGroup, kind: 'ring', phase: 0 });

    // Compute exact halt distance along primary corridor ahead of active hazard
    let haltDistM = primaryArc.totalLengthM * 0.45;
    if (primaryArc.points.length >= 2) {
      const hazWorld = lonLatToWorld3(
        primaryHazardLatLng[1],
        primaryHazardLatLng[0],
        6.2,
        MINE_3D_ANCHOR
      );
      let bestIdx = 0;
      let bestD = Infinity;
      for (let i = 0; i < primaryArc.points.length; i += 1) {
        const d = Math.hypot(
          primaryArc.points[i].x - hazWorld.x,
          primaryArc.points[i].z - hazWorld.z
        );
        if (d < bestD) {
          bestD = d;
          bestIdx = i;
        }
      }
      haltDistM = clamp(
        (primaryArc.cumDistM[bestIdx] ?? haltDistM) - 180,
        Math.min(180, primaryArc.totalLengthM * 0.25),
        primaryArc.totalLengthM * 0.85
      );
    }

    const scenarioKey = `${activeScenario.id}:${liveSession.incidentId ?? 'offline'}`;
    const pHash = hashPathKey(primaryPath);
    const prevPrimary = primaryAnimRef.current;
    const isSamePrimaryRun =
      prevPrimary &&
      prevPrimary.scenarioKey === scenarioKey &&
      prevPrimary.pathHash === pHash;
    const startDist =
      state.step < 2
        ? 0
        : state.step >= 3
          ? haltDistM
          : isSamePrimaryRun
            ? Math.min(prevPrimary.distanceM, haltDistM)
            : 0;

    primaryAnimRef.current = {
      arc: primaryArc,
      rig: primaryRig.group,
      beacon: primaryRig.beaconMesh,
      stopRings: stopRingsGroup,
      scenarioKey,
      pathHash: pHash,
      distanceM: startDist,
      haltDistM,
      stopTriggered: state.step >= 3,
      step: state.step,
    };
    const initPSample = sampleWorldArcAtDistance(primaryArc, startDist);
    primaryRig.group.position.copy(initPSample.position);
    primaryRig.group.rotation.y = initPSample.yawRad;
    primaryRig.group.rotation.x = sampleTerrainSlopePitch(
      initPSample.position.x,
      initPSample.position.z,
      initPSample.yawRad,
      terrainTargets,
      MINE_3D_ANCHOR
    );
    stopRingsGroup.position.set(
      initPSample.position.x,
      initPSample.position.y + 4,
      initPSample.position.z
    );

    if (state.step >= 2) {
      const haltSample = sampleWorldArcAtDistance(primaryArc, haltDistM);
      labels.push({
        id: 'primary-stopped',
        testId: 'mine-3d-stopped-badge',
        text: 'STOPPED (BUFFER)',
        variant: 'stopped',
        worldPos: haltSample.position.clone().add(new THREE.Vector3(0, 225, 0)),
      });
    }

    const backupRig = createGlbOrProceduralResponder(bundle, {
      isAerial: isAerialRoute,
      bodyHex: isAerialRoute ? MINE_3D_COLORS.cadetGray : MINE_3D_COLORS.dunMid,
      accentHex: MINE_3D_COLORS.gold,
    });
    overlayGroup.add(backupRig.group);
    pulseTargetsRef.current.push({
      obj: backupRig.beaconMesh,
      kind: 'beacon',
      phase: 1.1,
    });
    if (backupRig.rotorMesh) {
      pulseTargetsRef.current.push({
        obj: backupRig.rotorMesh,
        kind: 'rotor',
        phase: 0,
      });
    }

    const trailGeo = new THREE.BufferGeometry();
    const trailLine = new THREE.Line(
      trailGeo,
      new THREE.LineBasicMaterial({ color: MINE_3D_COLORS.gold })
    );
    overlayGroup.add(trailLine);

    const backupRunKey = `${scenarioKey}:${hashPathKey(alternatePath)}`;
    const isBackupDone = backupCompletedKeyRef.current === backupRunKey;
    const isBackupActive = state.step >= 4;
    const backupDurationMs = clamp(
      (alternateArc.totalLengthM / (isAerialRoute ? 130 : 210)) * 1000,
      14000,
      22000
    );

    if (isBackupActive) {
      backupRig.group.visible = true;
      const initB = sampleWorldArcAtDistance(
        alternateArc,
        isBackupDone ? alternateArc.totalLengthM : 0
      );
      backupRig.group.position.copy(initB.position);
      backupRig.group.rotation.y = initB.yawRad;
      backupRig.group.rotation.x = isAerialRoute
        ? -0.06
        : sampleTerrainSlopePitch(
            initB.position.x,
            initB.position.z,
            initB.yawRad,
            terrainTargets,
            MINE_3D_ANCHOR
          );
      backupAnimRef.current = {
        arc: alternateArc,
        rig: backupRig.group,
        beacon: backupRig.beaconMesh,
        rotor: backupRig.rotorMesh,
        trailLine,
        runKey: backupRunKey,
        virtualElapsedMs: isBackupDone ? backupDurationMs : 0,
        durationMs: backupDurationMs,
        completed: isBackupDone,
        active: true,
        isAerial: isAerialRoute,
      };
    } else {
      backupRig.group.visible = false;
      backupRig.group.position.set(depotWorld.x + 120, depotWorld.y + 4, depotWorld.z);
      backupAnimRef.current = {
        arc: alternateArc,
        rig: backupRig.group,
        beacon: backupRig.beaconMesh,
        rotor: backupRig.rotorMesh,
        trailLine,
        runKey: backupRunKey,
        virtualElapsedMs: 0,
        durationMs: backupDurationMs,
        completed: false,
        active: false,
        isAerial: isAerialRoute,
      };
    }

    projectedLabelsRef.current = labels;
    if (rendererRef.current) {
      rendererRef.current.shadowMap.needsUpdate = true;
    }
    return labels;
  }, [
    activeScenario,
    alternatePath,
    glbReadyTick,
    hazardsToRender,
    isLive,
    liveSession.avoidedCorridors,
    liveSession.backendStatus,
    liveSession.citizenReports,
    liveSession.corridorClearance,
    liveSession.fleetManifest,
    liveSession.incidentId,
    liveSession.liveAlternateRouteLabel,
    liveSession.liveContingencyType,
    liveSession.livePrimaryRouteLabel,
    liveSession.liveRouteMode,
    liveSession.pendingCitizenCoord,
    primaryPath,
    sceneReady,
    showAlternateRoute,
    state.step,
    topology,
  ]);

  const cameraControlsSlot = (
    <div
      data-testid="mine-3d-camera-controls"
      className="absolute top-[42px] left-2.5 z-[1000] inline-flex items-center gap-1 p-0.5 rounded-xl bg-[var(--re-map-hud-bg)] backdrop-blur-md border border-[var(--re-map-hud-border)] shadow-lg pointer-events-auto select-none"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <Box className="w-3 h-3 text-[var(--re-dark-accent)] ml-1.5 mr-0.5 shrink-0" />
      <button
        type="button"
        data-testid="mine-3d-view-isometric"
        aria-pressed={cameraMode === 'isometric'}
        onClick={() => {
          setCameraMode('isometric');
          applyCameraPreset('isometric');
        }}
        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black tracking-wider uppercase transition-all cursor-pointer ${
          cameraMode === 'isometric'
            ? 're-btn-accent shadow-sm'
            : 'text-[var(--re-map-hud-fg)]/80 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
        }`}
      >
        Isometric
      </button>
      <button
        type="button"
        data-testid="mine-3d-view-topdown"
        aria-pressed={cameraMode === 'topdown'}
        onClick={() => {
          setCameraMode('topdown');
          applyCameraPreset('topdown');
        }}
        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black tracking-wider uppercase transition-all cursor-pointer flex items-center gap-1 ${
          cameraMode === 'topdown'
            ? 're-btn-accent shadow-sm'
            : 'text-[var(--re-map-hud-fg)]/80 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
        }`}
      >
        <Eye className="w-2.5 h-2.5 shrink-0" />
        <span>Top-Down</span>
      </button>
      <div className="h-3.5 w-px bg-[var(--re-map-hud-border)] mx-0.5" />
      <button
        type="button"
        data-testid="mine-3d-reset-btn"
        onClick={() => applyCameraPreset(cameraMode)}
        title="Reset 3D pit camera"
        className="px-2 py-1 rounded-lg text-[10px] font-mono font-black tracking-wider uppercase text-[var(--re-dark-accent)] hover:bg-white/10 transition-all cursor-pointer flex items-center gap-1"
      >
        <RotateCcw className="w-2.5 h-2.5 shrink-0" />
        <span>Reset 3D View</span>
      </button>
    </div>
  );

  return (
    <div
      ref={mountRef}
      data-testid="mine-3d-container"
      className="absolute inset-0 w-full h-full overflow-hidden font-mono text-[var(--re-ink)] bg-[#EAE1D2] rounded-2xl"
    >
      {webglUnavailable ? (
        <div
          data-testid="mine-3d-fallback"
          className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#EAE1D2] text-[#442C1B]"
        >
          <div className="max-w-md bg-[#F6EFE2] border-2 border-[#CC9E4C] rounded-2xl p-5 shadow-2xl space-y-2">
            <div className="text-xs font-mono font-black uppercase tracking-widest text-[#6B2717]">
              3D WebGL Digital Twin Unavailable
            </div>
            <p className="text-xs font-sans text-[#442C1B] leading-relaxed">
              Hardware WebGL context could not be initialized on this display surface.
              All live agent workflows, telemetry alerts, and HITL approvals remain active.
            </p>
          </div>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          data-testid="mine-3d-canvas"
          className="block w-full h-full z-0 rounded-2xl outline-none"
        />
      )}

      {/* Compact Dune asset-hydration indicator while GLB models finish decoding */}
      {!webglUnavailable && loadingAssets && (
        <div
          data-testid="mine-3d-loading-badge"
          className="absolute top-[78px] left-2.5 z-[990] px-2.5 py-1 rounded-lg bg-[var(--re-map-hud-bg)] border border-[var(--re-map-hud-border)] text-[9px] font-mono font-bold tracking-wider uppercase text-[var(--re-dark-accent)] shadow-md pointer-events-none"
        >
          Loading 3D Mine Assets...
        </div>
      )}

      {/* World-to-screen projected 3D callout labels strictly clamped inside container */}
      <div
        ref={labelLayerRef}
        className="absolute inset-0 pointer-events-none overflow-hidden z-[500]"
      >
        {labelSpecs.map((spec) => (
          <div
            key={spec.id}
            data-testid={spec.testId}
            className={`absolute top-0 left-0 max-w-[210px] truncate px-2 py-0.5 rounded-lg border text-[9px] font-mono font-black tracking-wider uppercase whitespace-nowrap shadow-md transition-opacity duration-100 ${createSolidLabelBadgeClass(
              spec.variant
            )}`}
            style={{ opacity: 0 }}
          >
            <span>{spec.text}</span>
            {spec.subtext && (
              <span className="ml-1.5 text-[8px] opacity-85">· {spec.subtext}</span>
            )}
          </div>
        ))}
      </div>

      {/* Shared corner-safe HUD overlays (matching 2D scenario layout and constraints) */}
      <MapHudOverlays
        isNarrowMap={isNarrowMap}
        topLeftControls={cameraControlsSlot}
        activeRoutePath={activeRoutePath}
        isCitizenPopoverOpen={isCitizenPopoverOpen}
        onSetCitizenPopoverOpen={setIsCitizenPopoverOpen}
        isPlaybackPaused={isPlaybackPaused}
        onTogglePlaybackPaused={() => setIsPlaybackPaused((prev) => !prev)}
        playbackSpeed={playbackSpeed}
        onSetPlaybackSpeed={setPlaybackSpeed}
        pickPinLabel="Pick Pin on 3D"
      />
    </div>
  );
}
