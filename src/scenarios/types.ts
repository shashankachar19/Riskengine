// ─────────────────────────────────────────────────────────────
//  RiskEngine · Multi-Scenario Type Definitions
// ─────────────────────────────────────────────────────────────
import { MarkerIconType } from '../components/icons/SvgIcons';
import type {
  AddedResourceSpec,
  AgentName,
  AuditReportResponse,
  CitizenReportRecord,
  CorridorClearanceRecord,
  FleetCategory,
  FleetUnitState,
  HitlProposalPayload,
  IncidentStatus,
  OperationalTimelineEntry,
  RouteMode,
  TelemetrySeverity,
} from '../types/protocol';

export type LogLevel = 'system' | 'perception' | 'risk' | 'routing' | 'resource' | 'command';

export interface ToolCallLogMetadata {
  toolName: string;
  argsSummary: string;
  resultSummary: string;
  latencyMs: number;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  source: string;
  message: string;
  step: number;
  kind?: 'thought' | 'tool_call' | 'system' | 'decision' | 'citizen_intel' | 'corridor_clearance';
  agentName?: AgentName;
  toolCall?: ToolCallLogMetadata;
  citizenReport?: CitizenReportRecord;
  corridorClearance?: CorridorClearanceRecord;
  piiRedacted?: boolean;
}

export interface Resource {
  id: string;
  name: string;
  type: string;
  status: 'standby' | 'en_route' | 'deployed' | 'locked';
  location: string;
}

// ── Location ──────────────────────────────────────────────────
export interface LocationConfig {
  name: string;
  district: string;
  lat: number;
  lng: number;
  area: string;
  elevation: string;
  type: string;
}

// ── Map Configuration ─────────────────────────────────────────
export interface SectorGeo {
  id: string;
  label: string;
  position: [number, number];
  isHazardZone: boolean;
  workerCount: number;
  iconType?: MarkerIconType;
  tooltipItems: string[];            // Items shown when safe
  hazardTooltipItems?: string[];     // Items shown when incident active
  hazardFooter?: string;
}

export interface RouteGeo {
  label: string;
  blockedLabel: string;
  path: [number, number][];
  labelPosition: [number, number];
}

export interface AssetGeo {
  iconType: MarkerIconType;
  emoji?: string;
  label: string;
  position: [number, number];
  tooltipTitle: string;
  tooltipDescription: string;
}

export interface SensorReading {
  offsetMin: number;
  value: string;
  pct: string;
  color: string;       // Theme class or Tailwind bg class e.g. 're-gauge-nominal'
  textColor: string;    // Theme class or Tailwind text class e.g. 're-gauge-nominal-text'
}

export interface MapConfig {
  center: [number, number];
  zoom: number;

  sectors: SectorGeo[];

  primaryRoute: RouteGeo;
  alternateRoute: RouteGeo;

  depot: AssetGeo;
  primaryResponder: AssetGeo;     // Ambulance 1 / Rescue Boat 1 etc
  backupResponder: AssetGeo;      // Ambulance 2 / Helicopter etc
  blockingVehicle: AssetGeo & {   // Haul Truck / Bridge / Crane
    crashPosition: [number, number];
    crashIconType: MarkerIconType;
    crashEmoji?: string;
    crashTooltipTitle: string;
    crashTooltipDescription: string;
    crashTag?: string;
  };

  // The interpolation target: where primary responder drives to in Step 2
  primaryResponderDriveToIndex: number; // index into primaryRoute.path to drive to

  // The emergency halt index where primary responder stops before the crash in Step 3
  primaryResponderHaltIndex?: number;

  // Distance annotation shown in steps 1-2
  distanceAnnotation?: {
    text: string;
    lineStart: [number, number];
    lineEnd: [number, number];
    labelPosition: [number, number];
  };

  // Optional live sensor panel for map
  sensorPanel?: {
    title: string;
    sensorId: string;
    readings: SensorReading[];
    footer: string;
  };

  // Guided tooltip overlays per step (map top-right)
  guidedTooltips: Record<number, {
    title: string;
    text: string;
    iconType: MarkerIconType;
    icon?: string;
    type: 'warning' | 'danger' | 'success';
  }>;
}

// ── Telemetry (Right Panel at Step 0) ─────────────────────────
export interface TelemetryReading {
  label: string;
  value: string;
  percentage: number;
  status: 'nominal' | 'elevated' | 'critical' | 'saturated';
  iconType:
    | 'displacement'
    | 'piezometer'
    | 'vibration'
    | 'discharge'
    | 'hydrostatic'
    | 'seismic'
    | 'wind'
    | 'moisture'
    | 'water_level'
    | 'structural'
    | 'temperature';
}

// ── Resource Panel (Left Icon Rail) ───────────────────────────
export interface ResourcePanelItem {
  id: string;
  label: string;
  iconType: MarkerIconType;
  category?: FleetCategory | 'personnel';
  emoji?: string;
  count: number;
  badgeColor: string;   // Tailwind bg class
  iconColor: string;    // Tailwind text class
  tooltipTitle: string;
  tooltipDescription: string;
  // Simulation roles — determines dynamic styling per step
  role: 'primary_responder' | 'rescue_team' | 'static';
  // Custom SVG path data (for complex icons like fire engine, drone)
  svgPaths?: string[];
}

// ── Step Configuration ────────────────────────────────────────
export interface StepConfig {
  // HoverBottomNav
  navText: string;
  navButton: string;
  explainerTitle: string;
  explainerText: string;

  // Header status
  siteStatus: 'OPERATIONAL' | 'INCIDENT' | 'AWAITING_APPROVAL' | 'SECONDARY_INCIDENT' | 'RESOLVED';
  statusLabel: string;

  // AI Processing phases (shown sequentially during transition)
  processingPhases: { message: string; duration: number }[];
}

// ── Impact Report ─────────────────────────────────────────────
export interface ImpactMetric {
  label: string;
  simType: string;
  result: string;
  resultColor: string;
}

export interface ImpactReportConfig {
  totalWorkers: number;
  exposedWorkers: number;
  coordCycleTime: string;
  replanningTime: string;
  metrics: ImpactMetric[];
}

// ── Plan Panel Content ────────────────────────────────────────
export interface PlanStep {
  title: string;
  description: string;
  color: 'orange' | 'accent' | 'red' | 'blue';
}

export interface PlanPanelConfig {
  planSteps: PlanStep[];              // Shown at step 1
  executionMessage: string;           // Shown at step 2
  executionSubMessage: string;        // Sub-line at step 2
  replanTitle: string;                // Shown at step 3
  replanDescription: string;          // Shown at step 3
}

// ══════════════════════════════════════════════════════════════
//  THE MAIN SCENARIO CONFIG
// ══════════════════════════════════════════════════════════════
export interface ScenarioConfig {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  hazardType: string;
  riskLevel: 'ELEVATED' | 'HIGH' | 'CRITICAL' | 'EXTREME';
  badge: string;
  backgroundImage: string;

  location: LocationConfig;
  map: MapConfig;

  baselineTelemetry?: TelemetryReading[];
  crisisTelemetry?: TelemetryReading[];
  telemetry: TelemetryReading[];
  resourcePanel: ResourcePanelItem[];
  resources: Resource[];
  logs: LogEntry[];
  steps: [StepConfig, StepConfig, StepConfig, StepConfig, StepConfig]; // exactly 5 steps (0-4)

  planPanel: PlanPanelConfig;
  impactReport: ImpactReportConfig;
}

// ── Live Session State (Modules 0-4) ──────────────────────────
export interface LiveHazardMarker {
  id: string;
  position: [number, number];
  radiusM: number;
  label: string;
  timestamp: string;
}

export interface LiveTelemetrySnapshot {
  sensorId: string;
  metricName: string;
  readingValue: number;
  unit: string;
  thresholdValue: number;
  severity: TelemetrySeverity;
  sectorId: string;
  exposedWorkersCount: number;
}

export interface LiveSessionState {
  incidentId: string | null;
  tenantId: string;
  siteId: string;
  backendStatus: IncidentStatus | null;
  livePrimaryRoute: [number, number][] | null;
  livePrimaryRouteLabel: string | null;
  livePrimaryDistanceKm: number | null;
  livePrimaryEtaSeconds: number | null;
  liveAlternateRoute: [number, number][] | null;
  liveAlternateRouteLabel: string | null;
  liveAlternateDistanceKm: number | null;
  liveAlternateEtaSeconds: number | null;
  activeRouteCoordinates: [number, number][] | null;
  routeRevision: number;
  liveRouteMode: RouteMode | null;
  liveContingencyType: import('../types/protocol').ContingencyType | null;
  liveResponderUnitLabel: string | null;
  blockedEdgesCount: number;
  injectedHazards: LiveHazardMarker[];
  fleetManifest: FleetUnitState[];
  addedResources: AddedResourceSpec[];
  excludedUnits: string[];
  avoidedCorridors: string[];
  operationalTimeline: OperationalTimelineEntry[];
  citizenReports: CitizenReportRecord[];
  corridorClearance: CorridorClearanceRecord | null;
  liveProposal: HitlProposalPayload | null;
  liveAuditReport: AuditReportResponse | null;
  liveTelemetryReading: LiveTelemetrySnapshot | null;
  toolCallsCount: number;
  piiRedactionsCount: number;
  replanCount: number;
  lastDecisionNote: string;
  isReplanning: boolean;
  isHazardInjectMode: boolean;
  isCitizenPickMode: boolean;
  autoFeedEnabled: boolean;
  pendingCitizenCoord: [number, number] | null;
  responseTimeSeconds: number | null;
  replanLatencySeconds: number | null;
  auditId: string | null;
}

// ── Simulation State (generic, scenario-agnostic) ─────────────
export interface SimulationState {
  step: number;
  isProcessing: boolean;
  processingMessage: string;
  siteStatus: string;
  statusLabel: string;
  cameraTarget?: string;
  hazardSector?: string;
  blockedRoute?: string;
  activeRoute?: string;
  visibleLogs: LogEntry[];
  resources: Resource[];
  showApprovalModal: boolean;
  showImpactReport: boolean;
}
