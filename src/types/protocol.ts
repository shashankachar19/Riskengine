/**
 * Canonical REST and WebSocket protocol schemas for RiskEngine.
 * Mirrors `backend/app/schemas/protocol.py` and `shared/protocol.md`.
 */

export type LlmProvider = 'ollama' | 'gemini' | 'cloud' | 'mock';

export type AgentName =
  | 'Perception'
  | 'RiskAnalyst'
  | 'CitizenIntel'
  | 'RouteNavigator'
  | 'CorridorClearance'
  | 'FleetDispatcher'
  | 'AuditSafety';

export type TelemetrySeverity = 'elevated' | 'critical' | 'extreme';

export type RouteMode = 'ground' | 'aerial';

export type ContingencyType = 'none' | 'aerial_fallback' | 'staging_extraction';

export interface CommanderConstraintsSummary {
  allow_aerial: boolean;
  force_aerial: boolean;
  avoid_keywords: string[];
  contingency_preference: string;
  widen_perimeter: boolean;
  excluded_units?: string[];
  excluded_unit_ids?: string[];
  switch_resource?: boolean;
  applied_constraint_badges?: string[];
}

export type HitlDecisionType = 'approve' | 'reject_replan';

export type TimelineSource = 'AI_COMPUTE' | 'FIELD_OPS';

export interface OperationalTimelineEntry {
  phase: string;
  offset_seconds: number;
  label: string;
  detail: string;
  source: TimelineSource;
  measured_ai_ms?: number | null;
}

export type CitizenSourceMode = 'manual' | 'auto_feed';

export type CitizenHazardType =
  | 'vehicle_obstruction'
  | 'debris'
  | 'flooding'
  | 'structural_crack';

export type FleetUnitStatus =
  | 'AVAILABLE'
  | 'DISPATCHED'
  | 'STUCK'
  | 'NEWLY_DEPLOYED';

export type FleetCategory = 'medical' | 'rescue' | 'heavy' | 'aerial';

export type FleetModeCapability = 'ground' | 'staging' | 'aerial';

export interface AddedResourceSpec {
  name: string;
  category: FleetCategory;
  mode_capability: FleetModeCapability;
  capacity: number;
  note?: string;
}

export interface FleetUnitState {
  unit_id: string;
  name: string;
  category: FleetCategory;
  mode_capability: FleetModeCapability;
  status: FleetUnitStatus;
  capacity: number;
  equipment: string[];
  base_location: string;
  added_by_commander?: boolean;
  reason?: string;
}

export type IncidentStatus =
  | 'OPERATIONAL'
  | 'AWAITING_APPROVAL'
  | 'REPLANNING'
  | 'RESOLVED'
  | 'FAILED';

/**
 * GeoJSON coordinate tuple ordered as `[lng, lat]` per RFC 7946.
 * Note: Module 4 Leaflet adapters (`L.polyline`, `L.marker`) MUST swap
 * each tuple to `[lat, lng]` before rendering on the map.
 */
export type GeoJsonLngLat = [lng: number, lat: number];

export type RiskEngineEventType =
  | 'SESSION_READY'
  | 'TELEMETRY_BREACH'
  | 'AGENT_THOUGHT'
  | 'TOOL_CALL'
  | 'ROUTE_COMPUTED'
  | 'FLEET_UPDATED'
  | 'CITIZEN_REPORT_INGESTED'
  | 'CORRIDOR_CLEARANCE_DISPATCHED'
  | 'HITL_REQUIRED'
  | 'HITL_DECISION'
  | 'DISPATCH_CONFIRMED'
  | 'INCIDENT_RESOLVED'
  | 'ERROR';

export interface BaseProtocolEvent {
  type: RiskEngineEventType;
  event_id: string;
  incident_id: string;
  timestamp: string;
}

export interface SessionReadyEvent extends BaseProtocolEvent {
  type: 'SESSION_READY';
  scenario_id: string;
  protocol_version: string;
  llm_provider: LlmProvider;
  message: string;
}

export interface TelemetryBreachEvent extends BaseProtocolEvent {
  type: 'TELEMETRY_BREACH';
  sensor_id: string;
  metric_name: string;
  reading_value: number;
  unit: string;
  threshold_value: number;
  severity: TelemetrySeverity;
  sector_id: string;
  exposed_workers_count: number;
}

export interface AgentThoughtEvent extends BaseProtocolEvent {
  type: 'AGENT_THOUGHT';
  agent_name: AgentName;
  step: string;
  summary: string;
}

export interface ToolCallEvent extends BaseProtocolEvent {
  type: 'TOOL_CALL';
  agent_name: AgentName;
  tool_name: string;
  args_summary: string;
  result_summary: string;
  latency_ms: number;
}

export interface RouteComputedEvent extends BaseProtocolEvent {
  type: 'ROUTE_COMPUTED';
  route_id: string;
  route_label: string;
  /** GeoJSON coordinate pairs strictly ordered as `[lng, lat]`. */
  coordinates: GeoJsonLngLat[];
  distance_km: number;
  eta_seconds: number;
  mode: RouteMode;
  blocked_edges_count: number;
  contingency_type?: ContingencyType;
  operational_timeline?: OperationalTimelineEntry[];
}

export interface FleetUpdatedEvent extends BaseProtocolEvent {
  type: 'FLEET_UPDATED';
  fleet_manifest: FleetUnitState[];
  excluded_unit_ids: string[];
  added_resources: AddedResourceSpec[];
  avoided_corridors: string[];
  operational_timeline?: OperationalTimelineEntry[];
}

export interface CitizenReportRecord {
  report_id: string;
  site_id: string;
  channel_source: string;
  source_mode: CitizenSourceMode;
  coord: GeoJsonLngLat;
  snapped_coord: GeoJsonLngLat;
  radius_m: number;
  sanitized_report: string;
  reporter_contact_redacted: boolean;
  pii_redactions_count: number;
  corridor_impacted: boolean;
  distance_to_route_m: number;
  invalidated_edges_count: number;
  impacted_road_names: string[];
  hazard_type?: CitizenHazardType;
  media_ref?: string | null;
  verified?: boolean;
  confidence_score?: number;
  corroborating_signals?: string[];
  status_label: string;
  reported_at: string;
}

export interface CitizenReportIngestedEvent extends BaseProtocolEvent {
  type: 'CITIZEN_REPORT_INGESTED';
  report: CitizenReportRecord;
  operational_timeline?: OperationalTimelineEntry[];
}

export interface LacSectorSpec {
  sector_id: string;
  lac_code: string;
  cell_id: string;
  sector_name: string;
  center_coord: GeoJsonLngLat;
  radius_m: number;
  junction_coord: GeoJsonLngLat;
}

export interface ClearanceChannelDispatch {
  channel_id: string;
  agency: string;
  protocol: string;
  target_scope: string;
  message: string;
  status: 'DISPATCHED' | 'ACTIVE';
}

export interface CorridorClearanceRecord {
  clearance_id: string;
  site_id: string;
  authority: string;
  responder_unit: string;
  route_id: string;
  lac_sectors: LacSectorSpec[];
  clearance_channels: ClearanceChannelDispatch[];
  signal_preemptions_count: number;
  signals_preempted?: number;
  dms_gantries_updated?: number;
  estimated_time_saved_s?: number;
  v2x_buffer_radius_m?: number;
  escort_dispatch_ref?: string;
  agencies_notified?: string[];
  summary: string;
  dispatched_at: string;
}

export interface CorridorClearanceDispatchedEvent extends BaseProtocolEvent {
  type: 'CORRIDOR_CLEARANCE_DISPATCHED';
  clearance: CorridorClearanceRecord;
  operational_timeline?: OperationalTimelineEntry[];
}

export interface CitizenReportRequest {
  coord: GeoJsonLngLat;
  report_text: string;
  channel_source?: string | null;
  reporter_contact?: string | null;
  radius_m?: number;
  source_mode?: CitizenSourceMode;
  hazard_type?: CitizenHazardType;
  media_ref?: string | null;
}

export interface PrimaryVsAlternateDelta {
  primary_status: string;
  alternate_route_label: string;
  distance_delta_km: number;
  eta_delta_seconds: number;
  safety_notes: string;
  contingency_type?: ContingencyType;
  responder_unit_label?: string | null;
}

export interface HitlRequiredEvent extends BaseProtocolEvent {
  type: 'HITL_REQUIRED';
  protocol_code: 'HITL-409';
  proposal_summary: string;
  primary_vs_alternate_delta: PrimaryVsAlternateDelta;
}

export interface HitlDecisionEvent extends BaseProtocolEvent {
  type: 'HITL_DECISION';
  decision: HitlDecisionType;
  commander_note: string;
}

export interface DispatchConfirmedEvent extends BaseProtocolEvent {
  type: 'DISPATCH_CONFIRMED';
  unit_id: string;
  unit_label: string;
  route_id: string;
  authorized_by: string;
}

export interface IncidentResolvedEvent extends BaseProtocolEvent {
  type: 'INCIDENT_RESOLVED';
  response_time_s: number;
  replan_latency_s: number;
  tool_calls_count: number;
  audit_id: string;
  workers_accounted: number;
  casualties: number;
  operational_timeline?: OperationalTimelineEntry[];
}

export interface ProtocolErrorEvent extends BaseProtocolEvent {
  type: 'ERROR';
  code: string;
  message: string;
  recoverable: boolean;
  details?: string | null;
}

export type RiskEngineEvent =
  | SessionReadyEvent
  | TelemetryBreachEvent
  | AgentThoughtEvent
  | ToolCallEvent
  | RouteComputedEvent
  | FleetUpdatedEvent
  | CitizenReportIngestedEvent
  | CorridorClearanceDispatchedEvent
  | HitlRequiredEvent
  | HitlDecisionEvent
  | DispatchConfirmedEvent
  | IncidentResolvedEvent
  | ProtocolErrorEvent;

export interface HealthResponse {
  status: 'ok' | 'degraded';
  version: string;
  llm_provider: LlmProvider;
  llm_configured_keys?: number;
  llm_models?: string[];
  llm_mode_label?: string;
}

export type AuthRole = 'COMMANDER' | 'OBSERVER';

export interface AuthTokenResponse {
  access_token: string;
  token_type: 'bearer';
  role: AuthRole;
  tenant_id: string;
  sub: string;
  expires_in_seconds: number;
}

export interface InjectBlockageRequest {
  /** GeoJSON longitude in [-180, 180]. */
  lng: number;
  /** GeoJSON latitude in [-90, 90]. */
  lat: number;
  radius_m?: number;
  label?: string;
  /** Full cumulative active hazards so NetworkX avoids old + newly dropped blockages. */
  blocked_points?: Array<{ lng: number; lat: number; radius_m?: number }>;
}

export interface TelemetryIngestionRequest {
  sensor_id: string;
  metric_name: string;
  reading_value: number;
  unit: string;
  sector_id?: string;
  metadata?: Record<string, unknown>;
}

export interface AuditTelemetryEntry {
  id: number;
  sensor_id: string;
  metric_name: string;
  value: number;
  unit: string;
  threshold: number;
  breached: boolean;
  recorded_at: string | null;
}

export interface AuditToolTraceEntry {
  id: number;
  agent_name: string;
  tool_name: string;
  args_summary: string;
  result_summary: string;
  latency_ms: number;
  created_at: string | null;
}

export interface AuditHitlDecisionEntry {
  id: number;
  commander_id: string;
  decision: HitlDecisionType | string;
  commander_note: string;
  decided_at: string | null;
}

export interface AuditIncidentSummary {
  id: string;
  tenant_id: string;
  site_id: string;
  status: string;
  origin: GeoJsonLngLat | null;
  destination: GeoJsonLngLat | null;
  primary_route: Record<string, unknown> | null;
  alternate_route: Record<string, unknown> | null;
  proposal: Record<string, unknown> | null;
  commander_note: string;
  replan_count: number;
  exposed_crew_count: number;
  response_time_s: number | null;
  replan_latency_s: number | null;
  pii_redactions_count: number;
  audit_id: string | null;
  created_at: string | null;
  resolved_at: string | null;
}

export interface AuditReportResponse {
  incident: AuditIncidentSummary;
  telemetry_events: AuditTelemetryEntry[];
  agent_tool_traces: AuditToolTraceEntry[];
  hitl_decisions: AuditHitlDecisionEntry[];
  pii_redactions_count: number;
  compliance_authority: string;
  fleet_manifest?: FleetUnitState[];
  added_resources?: AddedResourceSpec[];
  excluded_units?: string[];
  avoided_corridors?: string[];
  operational_timeline?: OperationalTimelineEntry[];
  citizen_reports?: CitizenReportRecord[];
  corridor_clearance?: CorridorClearanceRecord | null;
}

export interface BlockedPointRequest {
  /** GeoJSON longitude in [-180, 180]. */
  lng: number;
  /** GeoJSON latitude in [-90, 90]. */
  lat: number;
  radius_m?: number;
}

export interface SensorBreachInput {
  sensor_id?: string | null;
  metric_name?: string | null;
  reading_value?: number | null;
  unit?: string | null;
  sector_id?: string | null;
}

export interface TriggerIncidentRequest {
  sensor_reading?: SensorBreachInput | null;
  blocked_points?: BlockedPointRequest[] | null;
}

export interface HitlDecisionRequest {
  decision: HitlDecisionType;
  commander_note?: string;
}

export interface ToolTraceResponse {
  tool_name: string;
  args_summary: string;
  result_summary: string;
  latency_ms: number;
}

export interface RoutePayloadResponse {
  site_id: string;
  route_id: string;
  route_label: string;
  /** GeoJSON coordinate pairs strictly ordered as `[lng, lat]`. */
  coordinates: GeoJsonLngLat[];
  distance_km: number;
  eta_seconds: number;
  mode: RouteMode;
  blocked_edges_count: number;
  ground_reachable: boolean;
  contingency_type?: ContingencyType;
}

export interface HitlProposalPayload {
  protocol_code?: string;
  incident_id?: string;
  site_id?: string;
  replan_count?: number;
  contingency_type?: ContingencyType;
  selected_unit_id?: string;
  selected_unit_name?: string;
  responder_unit_id?: string;
  responder_unit_label?: string;
  tactical_summary?: string;
  safety_rationale?: string;
  applied_constraint_badges?: string[];
  applied_constraints?: CommanderConstraintsSummary;
  proposal_summary: string;
  primary_vs_alternate_delta: PrimaryVsAlternateDelta;
  invalidated_edges_checked?: number;
  guardrail_status?: string;
  raw_directive_redacted?: string;
}

export interface IncidentStateResponse {
  incident_id: string;
  tenant_id: string;
  site_id: string;
  status: IncidentStatus;
  origin: GeoJsonLngLat;
  destination: GeoJsonLngLat;
  primary_route: RoutePayloadResponse | null;
  alternate_route: RoutePayloadResponse | null;
  proposal: HitlProposalPayload | Record<string, unknown> | null;
  commander_note: string;
  replan_count: number;
  exposed_crew_count: number;
  pii_redactions_count: number;
  tool_traces: ToolTraceResponse[];
  events: Array<RiskEngineEvent | Record<string, unknown>>;
  fleet_manifest?: FleetUnitState[];
  added_resources?: AddedResourceSpec[];
  excluded_units?: string[];
  avoided_corridors?: string[];
  operational_timeline?: OperationalTimelineEntry[];
  citizen_reports?: CitizenReportRecord[];
  corridor_clearance?: CorridorClearanceRecord | null;
  audit_id: string | null;
  resolution: Record<string, unknown> | null;
}

export interface TopologyNode {
  id: string;
  lon: number;
  lat: number;
}

export interface TopologyEdge {
  u: string;
  v: string;
  coords: GeoJsonLngLat[];
  length_m: number;
  highway: string;
}

export interface SiteTopologyResponse {
  site_id: string;
  bbox: [number, number, number, number];
  center: GeoJsonLngLat;
  nodes: TopologyNode[];
  edges: TopologyEdge[];
}
