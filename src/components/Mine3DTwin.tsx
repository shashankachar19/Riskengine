import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Box, Eye, Layers, RotateCcw } from 'lucide-react';
import { useSimulation } from '../store/SimContext';
import { fetchSiteTopology } from '../services/riskEngineApi';
import { MINE_TOPOLOGY_FALLBACK } from '../scenarios/mineTopologyFallback';
import type { SiteTopologyResponse } from '../types/protocol';
import {
  MINE_3D_ANCHOR,
  buildMineExternalAccessCorridors,
  getMinePitCenterXZ,
  lonLatToWorld3,
  worldToLonLat,
} from '../utils/mine3dProjection';
import {
  MINE_3D_COLORS,
  type MineGlbAssetBundle,
  type WorldArcPath,
  buildDashedRouteRibbonMesh,
  buildDaylightSkyDome,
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
  loadMineAssetBundle,
  sampleMineRoadSlopePitch,
  sampleMineRoadSurfaceY,
  sampleTerrainSurfaceY,
  sampleWorldArcAtDistance,
  smoothMineRouteCornerFillets,
  subdivideWorldPolyline,
} from '../utils/mine3dSceneHelpers';
import {
  buildMedicalHqStandbyFleet,
  createUnit3DModel,
} from '../utils/mine3dUnitLibrary';
import {
  getArchetypeMeta,
  resolveUnitArchetype,
} from '../utils/unitArchetypes';
import {
  formatCorridorDisplayLabel,
  resolveLiveResponderState,
} from '../utils/liveBannerCopy';
import {
  formatCleanRouteTitle,
  formatDurationHuman,
  formatPublicAlertZoneLabel,
  sanitizePlainEnglishDisplayText,
} from '../utils/plainEnglish';
import MapHudOverlays, { type PlaybackSpeed } from './MapHudOverlays';

type CameraViewMode = 'isometric' | 'lowangle' | 'topdown';

interface HoverTooltipInfo {
  title: string;
  subtitle: string;
  badge?: string;
}

interface ActiveHoverTooltip extends HoverTooltipInfo {
  x: number;
  y: number;
}

interface ProjectedLabelSpec {
  id: string;
  testId?: string;
  text: string;
  subtext?: string;
  variant: 'depot' | 'sector' | 'hazard' | 'gold' | 'stopped' | 'lac' | 'route' | 'rl';
  worldPos: THREE.Vector3;
}

function rebuildWorldArcFromPoints(points: THREE.Vector3[]): WorldArcPath {
  const cumDistM: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += points[i].distanceTo(points[i - 1]);
    cumDistM.push(total);
  }
  return { points, cumDistM, totalLengthM: total };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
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

function densifyLatLngPath(
  path: ReadonlyArray<[number, number]>,
  maxStepM = 14
): Array<[number, number]> {
  if (path.length < 2) return path.map((p) => [p[0], p[1]]);
  const out: Array<[number, number]> = [[path[0][0], path[0][1]]];
  for (let i = 0; i < path.length - 1; i += 1) {
    const a = path[i];
    const b = path[i + 1];
    const dist = distanceLatLngM(a, b);
    const steps = Math.max(1, Math.ceil(dist / maxStepM));
    for (let s = 1; s <= steps; s += 1) {
      const t = s / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function cleanMineRouteLabel(rawLabel: string | null | undefined, isAlternate: boolean): string {
  const formatted = formatCorridorDisplayLabel('mine-crisis', rawLabel, isAlternate);
  return formatCleanRouteTitle(formatted, isAlternate);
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
    case 'rl':
      return 'bg-[#E0D0B6]/80 text-[#442C1B]/85 border-[#442C1B]/35 !text-[8px] !px-1.5';
    case 'route':
      return 'bg-[#EFE4D0]/95 text-[#442C1B] border-[#442C1B]/60';
    case 'sector':
    default:
      return 'bg-[#442C1B]/92 text-[#E0D0B6] border-[#CC9E4C]/75';
  }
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
  const maxAnisotropyRef = useRef<number>(8);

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
  const [hoverTooltip, setHoverTooltip] = useState<ActiveHoverTooltip | null>(null);
  const hoverTargetsRef = useRef<THREE.Object3D[]>([]);
  const lastHoverSigRef = useRef<string>('');
  const lastRouteRevisionRef = useRef<number>(0);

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
  const autoOpenTimeoutRef = useRef<number | null>(null);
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
    const focus = lonLatToWorld3(76.5448, 15.0838, 0, MINE_3D_ANCHOR);
    ctrl.target.set(focus.x, -32, focus.z);

    if (mode === 'topdown') {
      cam.position.set(focus.x, 4550, focus.z + 55);
    } else if (mode === 'lowangle') {
      cam.position.set(focus.x + 1950, 740, focus.z + 2350);
    } else {
      cam.position.set(focus.x + 2150, 1480, focus.z + 2180);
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
    scene.fog = new THREE.Fog(MINE_3D_COLORS.skyFog, 4800, 13600);
    const skyDome = buildDaylightSkyDome();
    scene.add(skyDome);

    const camera = new THREE.PerspectiveCamera(44, initW / initH, 25, 36000);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.435;
    controls.minDistance = 540;
    controls.maxDistance = 9600;
    controls.screenSpacePanning = true;

    // Subtle cool sky fill balanced against low-angle raking NW directional sunlight
    const hemiLight = new THREE.HemisphereLight(
      MINE_3D_COLORS.cadetGray,
      MINE_3D_COLORS.sealBrown,
      0.58
    );
    const pitCenterXZ = getMinePitCenterXZ(MINE_3D_ANCHOR);
    const sunLight = new THREE.DirectionalLight('#FFF3DC', 2.25);
    sunLight.position.set(pitCenterXZ.x - 2950, 1850, pitCenterXZ.z - 1450);
    sunLight.target.position.set(pitCenterXZ.x, -45, pitCenterXZ.z);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 400;
    sunLight.shadow.camera.far = 8600;
    sunLight.shadow.camera.left = -2850;
    sunLight.shadow.camera.right = 2850;
    sunLight.shadow.camera.top = 2850;
    sunLight.shadow.camera.bottom = -2850;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 3.2;

    const rimLight = new THREE.DirectionalLight(MINE_3D_COLORS.sandstone, 0.36);
    rimLight.position.set(pitCenterXZ.x + 2500, 1550, pitCenterXZ.z + 1900);
    scene.add(hemiLight, sunLight, sunLight.target, rimLight);

    // Polar Concentric Open-Pit Quarry + Creased Rock Walls + Tiled Gravel Detail + Instanced Scree
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    maxAnisotropyRef.current = maxAniso;
    const { terrainMesh, contourLines } = buildTerracedTerrainResources({
      segments: 200,
      anisotropy: maxAniso,
    });
    contourLines.visible = false;
    const wasteDumps = buildOverburdenWasteDumps(MINE_3D_ANCHOR, maxAniso);
    const rockScree = buildMineRockScreeInstances(MINE_3D_ANCHOR, maxAniso);
    const surveyGrid = buildSurveyGridOverlay(MINE_3D_ANCHOR);
    scene.add(terrainMesh, contourLines, wasteDumps, rockScree, surveyGrid);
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
      if (mode.isLive && (mode.isHazardInject || mode.isCitizenPick)) {
        if (lastHoverSigRef.current !== '') {
          lastHoverSigRef.current = '';
          setHoverTooltip(null);
        }
        const hit = projectPointerToTerrain(ev.clientX, ev.clientY);
        if (hit) {
          reticleMesh.position.set(hit.point.x, hit.point.y + 4.5, hit.point.z);
          reticleMesh.visible = true;
        } else {
          reticleMesh.visible = false;
        }
        return;
      }

      reticleMesh.visible = false;
      if (pointerDownActive || hoverTargetsRef.current.length === 0) {
        if (lastHoverSigRef.current !== '') {
          lastHoverSigRef.current = '';
          setHoverTooltip(null);
        }
        return;
      }

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hoverTargetsRef.current, true);
      let foundInfo: HoverTooltipInfo | null = null;
      for (const h of hits) {
        let cur: THREE.Object3D | null = h.object;
        while (cur) {
          if (cur.userData?.hoverTooltip) {
            foundInfo = cur.userData.hoverTooltip as HoverTooltipInfo;
            break;
          }
          cur = cur.parent;
        }
        if (foundInfo) break;
      }

      if (!foundInfo) {
        if (lastHoverSigRef.current !== '') {
          lastHoverSigRef.current = '';
          setHoverTooltip(null);
        }
        return;
      }

      const px = clamp(ev.clientX - rect.left + 14, 12, Math.max(12, rect.width - 284));
      const py = clamp(ev.clientY - rect.top + 14, 12, Math.max(12, rect.height - 116));
      const sig = `${foundInfo.title}|${foundInfo.subtitle}|${Math.round(px / 4)},${Math.round(py / 4)}`;
      if (sig !== lastHoverSigRef.current) {
        lastHoverSigRef.current = sig;
        setHoverTooltip({ ...foundInfo, x: px, y: py });
      }
    };

    const handlePointerLeave = () => {
      reticleMesh.visible = false;
      if (lastHoverSigRef.current !== '') {
        lastHoverSigRef.current = '';
        setHoverTooltip(null);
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
    canvas.addEventListener('pointerleave', handlePointerLeave);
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
          if (item.obj.userData?.isQuadRotorGroup) {
            for (const prop of item.obj.children) {
              prop.rotation.y += dtSec * 22 * speed;
            }
          } else {
            item.obj.rotation.y += dtSec * 14 * speed;
          }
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
          mesh.position.set(s.position.x, s.position.y + 2.4, s.position.z);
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
        pAnim.rig.rotation.x = sampleMineRoadSlopePitch(
          sample.position.x,
          sample.position.z,
          sample.yawRad,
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
              : sampleMineRoadSlopePitch(
                  sample.position.x,
                  sample.position.z,
                  sample.yawRad,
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
                if (autoOpenTimeoutRef.current !== null) {
                  window.clearTimeout(autoOpenTimeoutRef.current);
                }
                autoOpenTimeoutRef.current = window.setTimeout(() => {
                  autoOpenTimeoutRef.current = null;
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
              : sampleMineRoadSlopePitch(
                  finalSample.position.x,
                  finalSample.position.z,
                  finalSample.yawRad,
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
          const clamped = clampProjectedScreenPoint(rawX, rawY, w, h, 118, 62, 76);
          let safeX = clamped.x;
          let safeY = clamped.y;
          // Push labels clear of slim top-left and top-right HUD control strips
          if (safeX < 410 && safeY < 62) {
            safeY = 64;
          }
          if (safeX > w - 410 && safeY < 62) {
            safeY = 64;
          }
          if (safeX < 260 && safeY > h - 220 && h > 320) {
            safeY = h - 224;
          }
          if (safeX > w - 220 && safeY > h - 132 && h > 280) {
            safeY = h - 136;
          }
          for (let attempt = 0; attempt < 6; attempt += 1) {
            const clash = placedBoxes.find(
              (prev) =>
                Math.abs(safeX - prev.x) < 176 && Math.abs(safeY - prev.y) < 26
            );
            if (!clash) break;
            if (clash.y > 142) {
              safeY = Math.max(108, clash.y - 28);
            } else {
              safeY = Math.min(h - 78, clash.y + 28);
              safeX = clamp(
                safeX + (attempt % 2 === 0 ? 48 : -48),
                118,
                w - 118
              );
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
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      if (autoOpenTimeoutRef.current !== null) {
        window.clearTimeout(autoOpenTimeoutRef.current);
        autoOpenTimeoutRef.current = null;
      }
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

  // Cancel pending auto-open Impact Report timer when state/route resets or modal is dismissed
  useEffect(() => {
    if (state.step < 4 || state.showImpactReport) {
      if (autoOpenTimeoutRef.current !== null) {
        window.clearTimeout(autoOpenTimeoutRef.current);
        autoOpenTimeoutRef.current = null;
      }
    }
  }, [state.step, state.showImpactReport, liveSession.routeRevision]);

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
      : isLive &&
          liveSession.activeRouteCoordinates &&
          liveSession.activeRouteCoordinates.length >= 2 &&
          state.step >= 3
        ? liveSession.activeRouteCoordinates
        : activeScenario.map.alternateRoute.path;

  const showAlternateRoute =
    state.step >= 4 ||
    (isLive &&
      state.step >= 3 &&
      Boolean(liveSession.liveAlternateRoute || liveSession.activeRouteCoordinates));

  const hazardsToRender =
    isLive && liveSession.injectedHazards.length > 0
      ? liveSession.injectedHazards
      : null;

  const activeRoutePath =
    isLive &&
    liveSession.activeRouteCoordinates &&
    liveSession.activeRouteCoordinates.length >= 2
      ? liveSession.activeRouteCoordinates
      : isLive &&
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
    const roadDeckSurfaceY = (x: number, z: number) =>
      sampleMineRoadSurfaceY(x, z, MINE_3D_ANCHOR);
    const bundle = assetBundleRef.current;

    while (overlayGroup.children.length > 0) {
      const child = overlayGroup.children[0];
      overlayGroup.remove(child);
      disposeObjectTree(child);
    }
    pulseTargetsRef.current = [];
    flowChevronsRef.current = null;
    hoverTargetsRef.current = [];

    if (liveSession.routeRevision !== lastRouteRevisionRef.current) {
      lastRouteRevisionRef.current = liveSession.routeRevision;
      backupCompletedKeyRef.current = null;
      autoOpenedKeyRef.current = null;
      if (autoOpenTimeoutRef.current !== null) {
        window.clearTimeout(autoOpenTimeoutRef.current);
        autoOpenTimeoutRef.current = null;
      }
    }

    const registerHoverTarget = (obj: THREE.Object3D, info: HoverTooltipInfo) => {
      obj.userData.hoverTooltip = info;
      hoverTargetsRef.current.push(obj);
    };

    const labels: ProjectedLabelSpec[] = [];
    const { map } = activeScenario;

    // Resolve live fleet responder & archetype before building routes so aerial rigs fly smoothly
    const responderState = resolveLiveResponderState(activeScenario, liveSession);
    const activeUnitIdNorm = (responderState.activeUnitId ?? '').trim().toLowerCase();
    const activeUnitNameNorm = responderState.activeResponderLabel.trim().toLowerCase();
    const activeFleetUnit = liveSession.fleetManifest.find(
      (u) =>
        (activeUnitIdNorm && u.unit_id.trim().toLowerCase() === activeUnitIdNorm) ||
        u.name.trim().toLowerCase() === activeUnitNameNorm
    );
    const isAerialRouteFlag =
      isLive &&
      (liveSession.liveRouteMode === 'aerial' ||
        liveSession.liveContingencyType === 'aerial_fallback');
    const primaryArchetype = resolveUnitArchetype(
      map.primaryResponder.label,
      map.primaryResponder.iconType
    );
    const backupArchetype = resolveUnitArchetype(
      activeFleetUnit?.name ?? responderState.activeResponderLabel,
      activeFleetUnit?.category ?? (isAerialRouteFlag ? 'helicopter' : undefined),
      activeFleetUnit?.unit_id ?? responderState.activeUnitId
    );
    const backupIsAerial =
      isAerialRouteFlag || getArchetypeMeta(backupArchetype).isAerial;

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
        yOffset: isSevered ? 0.55 : 0,
        maxSegmentStepM: 12,
        anchor: MINE_3D_ANCHOR,
        sampleHeight: roadDeckSurfaceY,
      });
      if (isSevered) {
        severedRoadPolylines.push(pts);
      } else {
        normalRoadPolylines.push(pts);
        for (let i = 0; i < pts.length - 1; i += 1) {
          if (i % 2 === 0) {
            roadCenterVerts.push(
              pts[i].x,
              pts[i].y + 0.50,
              pts[i].z,
              pts[i + 1].x,
              pts[i + 1].y + 0.50,
              pts[i + 1].z
            );
          }
        }
      }
    }

    // Extended perimeter valley access highway & crusher waste spur
    const externalCorridors = buildMineExternalAccessCorridors(MINE_3D_ANCHOR);
    const externalPolylines = externalCorridors.map((ext) =>
      ext.points.map(([wx, , wz]) => new THREE.Vector3(wx, roadDeckSurfaceY(wx, wz), wz))
    );
    if (externalPolylines.length > 0) {
      overlayGroup.add(
        buildExtrudedHaulRoadNetworkMesh(externalPolylines, {
          deckHalfWidthM: 14.5,
          skirtHalfWidthM: 28.0,
          deckYOffset: 0.35,
          anisotropy: maxAnisotropyRef.current,
          anchor: MINE_3D_ANCHOR,
        })
      );
    }

    if (normalRoadPolylines.length > 0) {
      overlayGroup.add(
        buildExtrudedHaulRoadNetworkMesh(normalRoadPolylines, {
          deckHalfWidthM: 13.5,
          skirtHalfWidthM: 27.5,
          deckYOffset: 0.35,
          anisotropy: maxAnisotropyRef.current,
          anchor: MINE_3D_ANCHOR,
        })
      );
      overlayGroup.add(
        buildHaulRoadBermCurbsMesh(normalRoadPolylines, {
          roadHalfWidthM: 13.5,
          bermWidthM: 5.5,
          bermHeightM: 3.6,
          color: MINE_3D_COLORS.haulRoadShoulder,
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
        opacity: 0.30,
      });
      overlayGroup.add(new THREE.LineSegments(centerGeo, centerMat));
    }

    if (severedRoadPolylines.length > 0) {
      overlayGroup.add(
        buildRoadRibbonMesh(severedRoadPolylines, {
          halfWidthM: 13.8,
          color: MINE_3D_COLORS.sealBrown,
          opacity: 0.95,
          emissive: MINE_3D_COLORS.sealBrown,
          emissiveIntensity: 0.24,
        })
      );
    }

    // 2. Primary Rescue Corridor Flush Road-Bound Ribbon (West Spiral Haul Ramp)
    const densePrimaryLatLngs = densifyLatLngPath(primaryPath, 9);
    const primaryArc = buildMineRoadBoundRouteArc(densePrimaryLatLngs, {
      yOffset: 0.80,
      anchor: MINE_3D_ANCHOR,
    });
    const isPrimaryBlocked = state.step >= 2;
    const primaryTag = cleanMineRouteLabel(
      isLive && liveSession.livePrimaryRouteLabel
        ? liveSession.livePrimaryRouteLabel
        : map.primaryRoute.label,
      false
    );
    if (primaryArc.points.length >= 2) {
      if (isPrimaryBlocked) {
        const blockedRibbon = buildDashedRouteRibbonMesh(primaryArc.points, {
          halfWidthM: 6.2,
          dashLengthM: 38,
          gapLengthM: 26,
          color: MINE_3D_COLORS.sealBrown,
          opacity: 0.92,
        });
        overlayGroup.add(blockedRibbon);
        registerHoverTarget(blockedRibbon, {
          title: sanitizePlainEnglishDisplayText(primaryTag),
          subtitle: 'Blocked by active rockfall / road closure — avoided by bypass route.',
          badge: 'Blocked',
        });
      } else {
        const primaryRibbon = buildTacticalRouteRibbonMesh(primaryArc.points, {
          halfWidthM: 6.2,
          borderWidthM: 1.4,
          color: MINE_3D_COLORS.gold,
          borderColor: MINE_3D_COLORS.bistre,
          opacity: 0.96,
          emissiveIntensity: 0.36,
        });
        overlayGroup.add(primaryRibbon);
        registerHoverTarget(primaryRibbon, {
          title: sanitizePlainEnglishDisplayText(primaryTag),
          subtitle: 'Active clear haul ramp connecting Medical HQ to Sector 4.',
          badge: 'Primary Route',
        });
      }
    }

    // 3. Alternate Rescue Corridor Flush Road-Bound Ribbon (corner-fillet smoothed) + Flat Flow Chevrons
    const isAerialRoute = backupIsAerial;
    const denseAltLatLngs = densifyLatLngPath(alternatePath, 9);
    const rawAlternateArc = buildMineRoadBoundRouteArc(denseAltLatLngs, {
      yOffset: 0.80,
      aerial: isAerialRoute,
      anchor: MINE_3D_ANCHOR,
    });
    const alternateArc =
      !isAerialRoute && rawAlternateArc.points.length >= 3
        ? rebuildWorldArcFromPoints(
            smoothMineRouteCornerFillets(rawAlternateArc.points, {
              minSpacingM: 6,
              angleThresholdDeg: 100,
              filletRadiusM: 9,
            })
          )
        : rawAlternateArc;
    if (showAlternateRoute && alternateArc.points.length >= 2) {
      const altColor = isAerialRoute ? MINE_3D_COLORS.cadetGray : MINE_3D_COLORS.gold;
      const altRibbon = buildTacticalRouteRibbonMesh(alternateArc.points, {
        halfWidthM: isAerialRoute ? 6.6 : 6.2,
        borderWidthM: 1.4,
        color: altColor,
        borderColor: MINE_3D_COLORS.bistre,
        opacity: isAerialRoute ? 0.90 : 0.97,
        emissiveIntensity: isAerialRoute ? 0.30 : 0.40,
      });
      overlayGroup.add(altRibbon);

      const altTag = sanitizePlainEnglishDisplayText(
        cleanMineRouteLabel(
          isLive && liveSession.liveAlternateRouteLabel
            ? liveSession.liveAlternateRouteLabel
            : map.alternateRoute.label,
          true
        )
      );
      const distNote =
        isLive && liveSession.liveAlternateDistanceKm != null
          ? `${liveSession.liveAlternateDistanceKm.toFixed(1)} km`
          : null;
      const etaNote =
        isLive && liveSession.liveAlternateEtaSeconds != null
          ? formatDurationHuman(liveSession.liveAlternateEtaSeconds)
          : null;
      const avoidedNote =
        isLive && liveSession.blockedEdgesCount > 0
          ? `avoiding ${liveSession.blockedEdgesCount} blocked road segment${
              liveSession.blockedEdgesCount === 1 ? '' : 's'
            }`
          : 'clear detour corridor';
      registerHoverTarget(altRibbon, {
        title: altTag,
        subtitle: [
          `Assigned: ${responderState.activeResponderLabel}`,
          distNote && etaNote ? `${distNote} (${etaNote})` : distNote || etaNote,
          avoidedNote,
        ]
          .filter(Boolean)
          .join(' • '),
        badge: isAerialRoute ? 'Aerial Corridor' : 'Active Bypass',
      });

      const chevrons = buildRouteFlowChevrons(8, MINE_3D_COLORS.dunLight);
      for (const ch of chevrons) {
        overlayGroup.add(ch);
      }
      flowChevronsRef.current = { arc: alternateArc, meshes: chevrons };
    } else if (primaryArc.points.length >= 2 && state.step < 2) {
      const chevrons = buildRouteFlowChevrons(8, MINE_3D_COLORS.dunLight);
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
        new THREE.CylinderGeometry(72, 86, 8, 16),
        new THREE.MeshStandardMaterial({
          color: padColor,
          emissive: padColor,
          emissiveIntensity: isCrit ? 0.35 : 0.1,
        })
      );
      pad.receiveShadow = true;
      pad.position.set(worldXZ.x, secY + 1, worldXZ.z);
      overlayGroup.add(pad);

      const sectorVariant = sec.label.toLowerCase().includes('4') ? 'sector4' : 'sector1';
      const benchEquip = buildPitBenchEquipmentGroup(sectorVariant);
      benchEquip.position.set(worldXZ.x, secY + 5, worldXZ.z);
      overlayGroup.add(benchEquip);

      if (sectorVariant === 'sector4' && bundle?.excavatorTemplate) {
        const excGroup = new THREE.Group();
        attachSharedGlbClone(bundle.excavatorTemplate, excGroup);
        const excX = worldXZ.x + 110;
        const excZ = worldXZ.z - 42;
        excGroup.position.set(excX, surfaceY(excX, excZ), excZ);
        excGroup.rotation.y = -0.65;
        overlayGroup.add(excGroup);
      } else if (sectorVariant === 'sector1' && bundle?.haulTruckTemplate) {
        const truckGroup = new THREE.Group();
        attachSharedGlbClone(bundle.haulTruckTemplate, truckGroup);
        const trX = worldXZ.x + 108;
        const trZ = worldXZ.z + 24;
        truckGroup.position.set(trX, surfaceY(trX, trZ), trZ);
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
        ring.position.set(worldXZ.x, secY + 3, worldXZ.z);
        overlayGroup.add(ring);
        pulseTargetsRef.current.push({ obj: ring, kind: 'ring', phase: 0.4 });
      }

      const sectorHover: HoverTooltipInfo = {
        title: sec.label,
        subtitle: isCrit && sec.hazardFooter ? sec.hazardFooter : 'Open-cast bench sector',
        badge: isCrit ? 'Incident Zone' : 'Active Bench',
      };
      registerHoverTarget(pad, sectorHover);
      registerHoverTarget(benchEquip, sectorHover);

      // Keep strictly Sector 4 as permanent pit floor landmark label
      if (sectorVariant === 'sector4') {
        labels.push({
          id: `sector-${sec.label}`,
          text: 'Sector 4',
          variant: isCrit ? 'hazard' : 'sector',
          worldPos: new THREE.Vector3(worldXZ.x, secY + 102, worldXZ.z),
        });
      }
    }

    // North Rim Ore Crusher Complex & Conveyor line seated flush onto Ore Crusher apron pad
    const crusherXZ = lonLatToWorld3(76.5417835, 15.0954626, 0, MINE_3D_ANCHOR);
    const crusherPadX = crusherXZ.x - 45;
    const crusherPadZ = crusherXZ.z - 125;
    const crusherY = surfaceY(crusherPadX, crusherPadZ);
    const crusherComplex = buildOreCrusherComplex();
    crusherComplex.position.set(crusherPadX, crusherY, crusherPadZ);
    crusherComplex.rotation.y = 0.35;
    overlayGroup.add(crusherComplex);
    registerHoverTarget(crusherComplex, {
      title: 'North Rim Crusher & Conveyor',
      subtitle: 'Primary ore processing plant pad',
      badge: 'Facility',
    });

    if (bundle?.conveyorTemplate) {
      const convGroup = new THREE.Group();
      attachSharedGlbClone(bundle.conveyorTemplate, convGroup);
      const convX = crusherPadX + 185;
      const convZ = crusherPadZ - 35;
      convGroup.position.set(convX, surfaceY(convX, convZ), convZ);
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
    medicalHq.position.set(depotWorld.x, depotWorld.y, depotWorld.z);
    overlayGroup.add(medicalHq);
    registerHoverTarget(medicalHq, {
      title: map.depot.label,
      subtitle: 'Primary emergency dispatch & trauma staging hub',
      badge: 'Command Base',
    });

    // Standby core fleet rigs neatly parked beside Medical HQ staging apron
    const standbyFleet = buildMedicalHqStandbyFleet(
      bundle,
      surfaceY,
      depotWorld.x,
      depotWorld.z
    );
    overlayGroup.add(standbyFleet);
    for (const child of standbyFleet.children) {
      if (child.userData?.hoverTooltip) {
        hoverTargetsRef.current.push(child);
      }
      if (child.userData?.rotorMesh) {
        pulseTargetsRef.current.push({
          obj: child.userData.rotorMesh as THREE.Object3D,
          kind: 'rotor',
          phase: 0.2,
        });
      }
    }

    labels.push({
      id: 'depot-hq',
      text: map.depot.label,
      variant: 'depot',
      worldPos: new THREE.Vector3(depotWorld.x, depotWorld.y + 108, depotWorld.z),
    });

    // 5. Hazard Blockages (Rockfall Boulder Cluster — details shown on hover, zero billboard clutter)
    const primaryHazardLatLng =
      hazardsToRender?.[0]?.position ?? map.blockingVehicle.crashPosition;
    const primaryCorridorShort = cleanMineRouteLabel(
      isLive && liveSession.livePrimaryRouteLabel
        ? liveSession.livePrimaryRouteLabel
        : map.primaryRoute.label,
      false
    ).toLowerCase().includes('west spiral')
      ? 'West Spiral'
      : cleanMineRouteLabel(
          isLive && liveSession.livePrimaryRouteLabel
            ? liveSession.livePrimaryRouteLabel
            : map.primaryRoute.label,
          false
        );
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
        const hwY = Math.max(surfaceY(hwXZ.x, hwXZ.z), roadDeckSurfaceY(hwXZ.x, hwXZ.z) + 0.35);
        const { cluster, hazardRing } = buildRockfallHazardCluster(haz.radiusM);
        cluster.position.set(hwXZ.x, hwY, hwXZ.z);
        hazardRing.position.set(hwXZ.x, hwY + 2.5, hwXZ.z);
        overlayGroup.add(cluster, hazardRing);
        pulseTargetsRef.current.push({ obj: hazardRing, kind: 'ring', phase: hIdx * 0.7 });

        const hazTooltip: HoverTooltipInfo = {
          title:
            hIdx === 0
              ? `Blocked: ${primaryCorridorShort}`
              : sanitizePlainEnglishDisplayText(haz.label || 'Blocked Road'),
          subtitle: `Active exclusion radius: ${Math.round(haz.radiusM)} m`,
          badge: 'Road Closure',
        };
        registerHoverTarget(cluster, hazTooltip);
        registerHoverTarget(hazardRing, hazTooltip);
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

        const repTooltip: HoverTooltipInfo = {
          title: `${rep.channel_source} Report`,
          subtitle: !isVerified
            ? `Unverified (${confPct}% confidence) — ignored by router`
            : rep.corridor_impacted
              ? `Verified (${confPct}%) — corridor rerouted`
              : `Verified (${confPct}%) — off-corridor monitoring`,
          badge: !isVerified ? 'Unverified' : rep.corridor_impacted ? 'Rerouted' : 'Monitored',
        };
        registerHoverTarget(beacon, repTooltip);
        registerHoverTarget(mast, repTooltip);
      });
    }

    // 7. Live Fleet Status Markers (Hover-first STUCK pylons + 8-type 3D Newly Deployed Units)
    if (isLive && liveSession.fleetManifest.length > 0) {
      const { stuckUnits, newlyDeployedUnits: addedUnits } = responderState;
      stuckUnits.forEach((unit, idx) => {
        const frac = clamp(0.18 + idx * 0.14, 0.1, 0.55);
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
        registerHoverTarget(pylon, {
          title: unit.name || unit.unit_id,
          subtitle: `Held / unavailable (${unit.unit_id}) — excluded from dispatch`,
          badge: 'Unavailable',
        });
      });

      addedUnits.forEach((unit, idx) => {
        const unitArchetype = resolveUnitArchetype(
          unit.name,
          unit.category,
          unit.unit_id
        );
        const rig = createUnit3DModel(unitArchetype, bundle, {
          scale: 0.92,
          showHalo: true,
        });
        const targetArc = alternateArc.points.length >= 2 ? alternateArc : primaryArc;
        const frac = clamp(0.2 + idx * 0.14, 0.1, 0.75);
        const sample =
          targetArc.points.length >= 2
            ? sampleWorldArcAtDistance(targetArc, targetArc.totalLengthM * frac)
            : {
                position: new THREE.Vector3(depotWorld.x, depotWorld.y + 12, depotWorld.z),
                yawRad: 0,
              };
        const elevOffset = rig.isAerial ? 220 : 0;
        rig.group.position.set(
          sample.position.x,
          sample.position.y + elevOffset,
          sample.position.z
        );
        rig.group.rotation.y = sample.yawRad;
        overlayGroup.add(rig.group);
        pulseTargetsRef.current.push({
          obj: rig.beaconMesh,
          kind: 'beacon',
          phase: 0.4 + idx * 0.3,
        });
        if (rig.rotorMesh) {
          pulseTargetsRef.current.push({
            obj: rig.rotorMesh,
            kind: 'rotor',
            phase: idx * 0.5,
          });
        }
        registerHoverTarget(rig.group, {
          title: unit.name,
          subtitle: `Commander-requested ${getArchetypeMeta(unitArchetype).label}`,
          badge: 'Newly Deployed',
        });
      });
    }

    // 8. Post-Approval CorridorClearance (VHF/TETRA + DGMS + Ballari LAC rings & beacons — hover-only labels)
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
        const ringRadiusM = clamp(sec.radius_m * 0.65, 190, 460);
        const torus = new THREE.Mesh(
          new THREE.TorusGeometry(ringRadiusM, 9, 8, 48),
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

        const zoneLabel = formatPublicAlertZoneLabel(idx);
        registerHoverTarget(torus, {
          title: zoneLabel,
          subtitle: 'Public alert & radio clearance zone protecting the rescue route',
          badge: 'Alert Zone',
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
        registerHoverTarget(pylon, {
          title: `${zoneLabel} Checkpoint`,
          subtitle: 'Automated haulage traffic hold point cleared for rescue corridor',
          badge: 'Cleared',
        });
        pulseTargetsRef.current.push({ obj: pylon, kind: 'beacon', phase: idx });
        pulseTargetsRef.current.push({ obj: juncRing, kind: 'ring', phase: idx + 0.3 });
      });
    }

    // 9. Universal 8-Type 3D Responder Units + Animation State Binding
    const primaryRig = createUnit3DModel(primaryArchetype, bundle, {
      bodyHex: MINE_3D_COLORS.dunLight,
      accentHex: MINE_3D_COLORS.gold,
    });
    overlayGroup.add(primaryRig.group);
    registerHoverTarget(primaryRig.group, {
      title: map.primaryResponder.label,
      subtitle:
        state.step >= 3
          ? 'Stopped at safe buffer ahead of blocked haul ramp'
          : getArchetypeMeta(primaryArchetype).label,
      badge: state.step >= 3 ? 'Stopped' : 'Primary Unit',
    });
    pulseTargetsRef.current.push({
      obj: primaryRig.beaconMesh,
      kind: 'beacon',
      phase: 0,
    });
    if (primaryRig.rotorMesh) {
      pulseTargetsRef.current.push({
        obj: primaryRig.rotorMesh,
        kind: 'rotor',
        phase: 0,
      });
    }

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
    primaryRig.group.rotation.x = sampleMineRoadSlopePitch(
      initPSample.position.x,
      initPSample.position.z,
      initPSample.yawRad,
      MINE_3D_ANCHOR
    );
    stopRingsGroup.position.set(
      initPSample.position.x,
      initPSample.position.y + 1.5,
      initPSample.position.z
    );

    const backupMeta = getArchetypeMeta(backupArchetype);
    const backupRig = createUnit3DModel(backupArchetype, bundle, {
      bodyHex: isAerialRoute ? MINE_3D_COLORS.cadetGray : backupMeta.defaultBodyHex,
      accentHex: MINE_3D_COLORS.gold,
    });
    overlayGroup.add(backupRig.group);
    registerHoverTarget(backupRig.group, {
      title: responderState.activeResponderLabel,
      subtitle: `${backupMeta.label} • ${
        isAerialRoute ? 'Airborne corridor' : 'Active bypass corridor'
      }`,
      badge: state.step >= 4 ? 'Dispatched' : 'Proposed Unit',
    });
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

    const backupRunKey = `${scenarioKey}:r${liveSession.routeRevision}:${hashPathKey(alternatePath)}`;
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
        : sampleMineRoadSlopePitch(
            initB.position.x,
            initB.position.z,
            initB.yawRad,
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
      backupRig.group.position.set(
        depotWorld.x + 120,
        surfaceY(depotWorld.x + 120, depotWorld.z),
        depotWorld.z
      );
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
    liveSession.activeRouteCoordinates,
    liveSession.avoidedCorridors,
    liveSession.backendStatus,
    liveSession.blockedEdgesCount,
    liveSession.citizenReports,
    liveSession.corridorClearance,
    liveSession.fleetManifest,
    liveSession.incidentId,
    liveSession.liveAlternateDistanceKm,
    liveSession.liveAlternateEtaSeconds,
    liveSession.liveAlternateRouteLabel,
    liveSession.liveContingencyType,
    liveSession.livePrimaryRouteLabel,
    liveSession.liveProposal,
    liveSession.liveResponderUnitLabel,
    liveSession.liveRouteMode,
    liveSession.pendingCitizenCoord,
    liveSession.routeRevision,
    primaryPath,
    sceneReady,
    showAlternateRoute,
    state.step,
    topology,
  ]);

  const cameraControlsSlot = (
    <div
      data-testid="mine-3d-camera-controls"
      className="inline-flex items-center gap-0.5 pointer-events-auto select-none"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <Box className="w-3 h-3 text-[var(--re-dark-accent)] ml-1 mr-0.5 shrink-0" />
      <button
        type="button"
        data-testid="mine-3d-view-isometric"
        aria-pressed={cameraMode === 'isometric'}
        onClick={() => {
          setCameraMode('isometric');
          applyCameraPreset('isometric');
        }}
        className={`px-2 py-1 rounded-lg text-[10px] font-sans font-bold tracking-wide transition-all cursor-pointer ${
          cameraMode === 'isometric'
            ? 're-btn-accent shadow-sm'
            : 'text-[var(--re-map-hud-fg)]/80 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
        }`}
      >
        Isometric
      </button>
      <button
        type="button"
        data-testid="mine-3d-view-lowangle"
        aria-pressed={cameraMode === 'lowangle'}
        onClick={() => {
          setCameraMode('lowangle');
          applyCameraPreset('lowangle');
        }}
        className={`px-2 py-1 rounded-lg text-[10px] font-sans font-bold tracking-wide transition-all cursor-pointer flex items-center gap-1 ${
          cameraMode === 'lowangle'
            ? 're-btn-accent shadow-sm'
            : 'text-[var(--re-map-hud-fg)]/80 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
        }`}
      >
        <Layers className="w-2.5 h-2.5 shrink-0" />
        <span>Low-Angle</span>
      </button>
      <button
        type="button"
        data-testid="mine-3d-view-topdown"
        aria-pressed={cameraMode === 'topdown'}
        onClick={() => {
          setCameraMode('topdown');
          applyCameraPreset('topdown');
        }}
        className={`px-2 py-1 rounded-lg text-[10px] font-sans font-bold tracking-wide transition-all cursor-pointer flex items-center gap-1 ${
          cameraMode === 'topdown'
            ? 're-btn-accent shadow-sm'
            : 'text-[var(--re-map-hud-fg)]/80 hover:text-[var(--re-map-hud-fg)] hover:bg-white/10'
        }`}
      >
        <Eye className="w-2.5 h-2.5 shrink-0" />
        <span>Top-Down</span>
      </button>
      <button
        type="button"
        data-testid="mine-3d-reset-btn"
        onClick={() => applyCameraPreset(cameraMode)}
        title="Reset 3D pit camera"
        className="px-1.5 py-1 rounded-lg text-[10px] font-sans font-bold text-[var(--re-dark-accent)] hover:bg-white/10 transition-all cursor-pointer flex items-center gap-1"
      >
        <RotateCcw className="w-2.5 h-2.5 shrink-0" />
        <span>Reset</span>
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
          className="absolute top-[52px] left-2.5 z-[990] px-2.5 py-1 rounded-lg bg-[var(--re-map-hud-bg)] border border-[var(--re-map-hud-border)] text-[9px] font-mono font-bold tracking-wider uppercase text-[var(--re-dark-accent)] shadow-md pointer-events-none"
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

      {/* Hover-first Dune tooltip for routes, hazards, alert zones, units & facilities */}
      {hoverTooltip && (
        <div
          data-testid="mine-3d-hover-tooltip"
          className="absolute z-[985] pointer-events-none w-max min-w-[160px] max-w-[272px] whitespace-normal break-normal [overflow-wrap:break-word] rounded-xl border border-[#CC9E4C] bg-[#442C1B]/95 px-2.5 py-2 text-[#E0D0B6] shadow-2xl"
          style={{
            left: `${hoverTooltip.x}px`,
            top: `${hoverTooltip.y}px`,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-sans font-bold leading-snug text-[#F6EFE2]">
              {hoverTooltip.title}
            </span>
            {hoverTooltip.badge && (
              <span className="shrink-0 rounded-md border border-[#CC9E4C]/70 bg-[#6B2717] px-1.5 py-0.5 text-[8px] font-mono font-bold uppercase tracking-wider text-[#F6EFE2]">
                {hoverTooltip.badge}
              </span>
            )}
          </div>
          <p className="mt-1 text-[9.5px] font-sans leading-snug text-[#E0D0B6]/90">
            {hoverTooltip.subtitle}
          </p>
        </div>
      )}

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
        viewMode="3d"
      />
    </div>
  );
}
