import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  dubaiScenario,
  getScenarioById,
} from '../scenarios';
import type {
  LiveHazardMarker,
  LiveSessionState,
  LogEntry,
  LogLevel,
  ScenarioConfig,
  SimulationState,
} from '../scenarios/types';
import {
  RiskEngineApiError,
  checkHealth,
  connectIncidentSocket,
  createIncident,
  fetchAuditReport,
  fetchDemoToken,
  injectBlockage,
  submitCitizenReport,
  submitHitlDecision,
  triggerIncident,
  type IncidentSocketHandle,
} from '../services/riskEngineApi';
import type {
  AgentName,
  AuthRole,
  CitizenReportRequest,
  HitlDecisionType,
  IncidentStateResponse,
  LlmProvider,
  RiskEngineEvent,
} from '../types/protocol';
import {
  DEFAULT_AUTO_FEED_ENABLED,
  createCitizenFeedController,
  shouldAutoFeedFire,
} from '../utils/citizenFeedAdapter';
import {
  coordsSignature,
  geoJsonPolylineToLeaflet,
  isPointNearPolyline,
  leafletToGeoJson,
  polylineMidpoint,
} from '../utils/geo';
import {
  getPlainAgentRole,
  sanitizePlainEnglishDisplayText,
} from '../utils/plainEnglish';

export type EngineMode = 'live' | 'offline';
type WorkflowPhase = 'idle' | 'triggered' | 'hazard_active' | 'resolved';

const DEMO_TENANT_ID = 'tenant-riskengine-live';
const BACKEND_OFFLINE_MESSAGE = 'Backend Offline — Start FastAPI on :8000';

interface SimContextType {
  state: SimulationState;
  activeScenario: ScenarioConfig;
  missionStarted: boolean;
  engineMode: EngineMode;
  isCheckingBackend: boolean;
  retryBackendConnection: () => Promise<boolean>;
  llmProvider: LlmProvider | null;
  authRole: AuthRole;
  liveSession: LiveSessionState;
  rbacBanner: string | null;
  clearRbacBanner: () => void;
  connectionErrorBanner: string | null;
  clearConnectionErrorBanner: () => void;
  switchRole: (role: AuthRole) => Promise<void>;
  toggleHazardInjectMode: (nextValue?: boolean) => void;
  toggleCitizenPickMode: (nextValue?: boolean) => void;
  setPendingCitizenCoord: (coord: [number, number] | null) => void;
  toggleAutoFeed: (nextValue?: boolean) => void;
  submitLiveCitizenReport: (payload: {
    lat: number;
    lng: number;
    reportText: string;
    channelSource?: string;
    reporterContact?: string;
    radiusM?: number;
    sourceMode?: 'manual' | 'auto_feed';
    hazardType?: 'vehicle_obstruction' | 'debris' | 'flooding' | 'structural_crack';
    mediaRef?: string;
  }) => Promise<void>;
  injectLiveBlockage: (
    lat: number,
    lng: number,
    radiusM?: number,
    label?: string
  ) => Promise<void>;
  submitLiveHitlDecision: (
    decision: HitlDecisionType,
    commanderNote?: string
  ) => Promise<void>;
  selectScenario: (scenarioOrId: ScenarioConfig | string) => void;
  startMission: () => void;
  returnToHome: () => void;
  resetSimulation: () => void;
  goToStep: (step: number) => void;
  nextStep: () => void;
  visibleLogs: LogEntry[];
  openApprovalModal: () => void;
  closeApprovalModal: () => void;
  openImpactReport: () => void;
  closeImpactReport: () => void;
}

const SimContext = createContext<SimContextType | undefined>(undefined);

function formatClockTime(isoOrUndefined?: string): string {
  const date = isoOrUndefined ? new Date(isoOrUndefined) : new Date();
  if (Number.isNaN(date.getTime())) {
    return new Date().toLocaleTimeString('en-GB', { hour12: false });
  }
  return date.toLocaleTimeString('en-GB', { hour12: false });
}

function mapAgentToLogLevel(agentName: AgentName): LogLevel {
  switch (agentName) {
    case 'Perception':
      return 'perception';
    case 'RiskAnalyst':
    case 'CitizenIntel':
      return 'risk';
    case 'RouteNavigator':
      return 'routing';
    case 'FleetDispatcher':
      return 'resource';
    case 'CorridorClearance':
    case 'AuditSafety':
    default:
      return 'command';
  }
}

function containsPiiRedactionToken(text: string): boolean {
  return /\[PII_[A-Z0-9_]+\]/i.test(text);
}

function isProtocolEventObject(value: unknown): value is RiskEngineEvent {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.type === 'string' &&
    typeof obj.event_id === 'string' &&
    typeof obj.incident_id === 'string'
  );
}

function createInitialLiveSession(siteId: string): LiveSessionState {
  return {
    incidentId: null,
    tenantId: DEMO_TENANT_ID,
    siteId,
    backendStatus: null,
    livePrimaryRoute: null,
    livePrimaryRouteLabel: null,
    livePrimaryDistanceKm: null,
    livePrimaryEtaSeconds: null,
    liveAlternateRoute: null,
    liveAlternateRouteLabel: null,
    liveAlternateDistanceKm: null,
    liveAlternateEtaSeconds: null,
    activeRouteCoordinates: null,
    routeRevision: 0,
    liveRouteMode: null,
    liveContingencyType: null,
    liveResponderUnitLabel: null,
    blockedEdgesCount: 0,
    injectedHazards: [],
    fleetManifest: [],
    addedResources: [],
    excludedUnits: [],
    avoidedCorridors: [],
    operationalTimeline: [],
    citizenReports: [],
    corridorClearance: null,
    liveProposal: null,
    liveAuditReport: null,
    liveTelemetryReading: null,
    toolCallsCount: 0,
    piiRedactionsCount: 0,
    replanCount: 0,
    lastDecisionNote: '',
    isReplanning: false,
    isHazardInjectMode: false,
    isCitizenPickMode: false,
    autoFeedEnabled: DEFAULT_AUTO_FEED_ENABLED,
    pendingCitizenCoord: null,
    responseTimeSeconds: null,
    replanLatencySeconds: null,
    auditId: null,
  };
}

function createInitialState(scenario: ScenarioConfig): SimulationState {
  return {
    step: 0,
    isProcessing: false,
    processingMessage: '',
    siteStatus: scenario.steps[0].siteStatus,
    statusLabel: scenario.steps[0].statusLabel,
    visibleLogs: scenario.logs
      .filter((l) => l.step === 0)
      .slice(0, 1)
      .map((l) => ({
        ...l,
        timestamp: formatClockTime(),
        kind: 'system',
      })),
    resources: scenario.resources,
    showApprovalModal: false,
    showImpactReport: false,
  };
}

function extractProposalFromResponse(
  proposalRaw: IncidentStateResponse['proposal']
): LiveSessionState['liveProposal'] {
  if (!proposalRaw || typeof proposalRaw !== 'object') {
    return null;
  }
  const obj = proposalRaw as Record<string, unknown>;
  if (
    typeof obj.proposal_summary !== 'string' ||
    !obj.primary_vs_alternate_delta ||
    typeof obj.primary_vs_alternate_delta !== 'object'
  ) {
    return null;
  }
  return obj as unknown as NonNullable<LiveSessionState['liveProposal']>;
}

export function SimProvider({ children }: { children: ReactNode }) {
  const [activeScenario, setActiveScenario] =
    useState<ScenarioConfig>(dubaiScenario);
  const activeScenarioRef = useRef<ScenarioConfig>(dubaiScenario);
  activeScenarioRef.current = activeScenario;

  const [engineMode, setEngineMode] = useState<EngineMode>('offline');
  const engineModeRef = useRef<EngineMode>(engineMode);
  engineModeRef.current = engineMode;
  const [isCheckingBackend, setIsCheckingBackend] = useState<boolean>(true);

  const [llmProvider, setLlmProvider] = useState<LlmProvider | null>(null);
  const [authRole, setAuthRole] = useState<AuthRole>('COMMANDER');
  const authRoleRef = useRef<AuthRole>('COMMANDER');
  authRoleRef.current = authRole;
  const authTokenRef = useRef<string | null>(null);

  const [state, setState] = useState<SimulationState>(() =>
    createInitialState(dubaiScenario)
  );
  const stateRef = useRef<SimulationState>(state);
  stateRef.current = state;

  const [liveSession, setLiveSession] = useState<LiveSessionState>(() =>
    createInitialLiveSession(dubaiScenario.id)
  );
  const liveSessionRef = useRef<LiveSessionState>(liveSession);
  liveSessionRef.current = liveSession;

  const [missionStarted, setMissionStarted] = useState(false);
  const [rbacBanner, setRbacBanner] = useState<string | null>(null);
  const [connectionErrorBanner, setConnectionErrorBanner] = useState<string | null>(
    null
  );
  const [sessionNonce, setSessionNonce] = useState(0);

  const socketRef = useRef<IncidentSocketHandle | null>(null);
  const sessionEpochRef = useRef(0);
  const activeAbortControllersRef = useRef<Set<AbortController>>(new Set());
  const emittedFeedKeysRef = useRef<Set<string>>(new Set());
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const loggedSessionReadyRef = useRef<string | null>(null);
  const workflowPhaseRef = useRef<WorkflowPhase>('idle');
  const liveInitPromiseRef = useRef<Promise<void> | null>(null);

  const createRequestController = useCallback(() => {
    const controller = new AbortController();
    activeAbortControllersRef.current.add(controller);
    return controller;
  }, []);

  const releaseRequestController = useCallback((controller: AbortController) => {
    activeAbortControllersRef.current.delete(controller);
  }, []);

  const abortAllInFlightRequests = useCallback(() => {
    sessionEpochRef.current += 1;
    activeAbortControllersRef.current.forEach((ctrl) => ctrl.abort());
    activeAbortControllersRef.current.clear();
    emittedFeedKeysRef.current.clear();
    socketRef.current?.close();
    socketRef.current = null;
    seenEventIdsRef.current.clear();
    loggedSessionReadyRef.current = null;
    workflowPhaseRef.current = 'idle';
  }, []);

  useEffect(() => {
    return () => {
      abortAllInFlightRequests();
    };
  }, [abortAllInFlightRequests]);

  const clearRbacBanner = useCallback(() => setRbacBanner(null), []);
  const clearConnectionErrorBanner = useCallback(
    () => setConnectionErrorBanner(null),
    []
  );

  const appendLiveLog = useCallback((entry: LogEntry) => {
    const cleanIncoming = sanitizePlainEnglishDisplayText(entry.message).toLowerCase();
    setState((prev) => {
      const last = prev.visibleLogs[prev.visibleLogs.length - 1];
      if (
        last &&
        sanitizePlainEnglishDisplayText(last.message).toLowerCase() === cleanIncoming
      ) {
        return prev;
      }
      return {
        ...prev,
        visibleLogs: [...prev.visibleLogs, entry],
      };
    });
  }, []);

  const hydrateAuditReport = useCallback(
    async (incidentId: string, token: string | null) => {
      if (!token) {
        return;
      }
      const reqEpoch = sessionEpochRef.current;
      const controller = createRequestController();
      try {
        const report = await fetchAuditReport(token, incidentId, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || sessionEpochRef.current !== reqEpoch) {
          return;
        }
        setLiveSession((prev) => {
          if (prev.incidentId !== incidentId) {
            return prev;
          }
          return {
            ...prev,
            liveAuditReport: report,
            fleetManifest:
              report.fleet_manifest && report.fleet_manifest.length > 0
                ? report.fleet_manifest
                : prev.fleetManifest,
            addedResources: report.added_resources ?? prev.addedResources,
            excludedUnits: report.excluded_units ?? prev.excludedUnits,
            avoidedCorridors: report.avoided_corridors ?? prev.avoidedCorridors,
            operationalTimeline:
              report.operational_timeline && report.operational_timeline.length > 0
                ? report.operational_timeline
                : prev.operationalTimeline,
            citizenReports:
              report.citizen_reports && report.citizen_reports.length > 0
                ? report.citizen_reports
                : prev.citizenReports,
            corridorClearance: report.corridor_clearance ?? prev.corridorClearance,
            piiRedactionsCount: Math.max(
              prev.piiRedactionsCount,
              report.pii_redactions_count
            ),
            toolCallsCount: Math.max(
              prev.toolCallsCount,
              report.agent_tool_traces.length
            ),
            replanCount: Math.max(prev.replanCount, report.incident.replan_count),
          };
        });
      } catch {
        // Non-fatal: modal falls back to accumulated live session metrics.
      } finally {
        releaseRequestController(controller);
      }
    },
    [createRequestController, releaseRequestController]
  );

  const applyProtocolEvent = useCallback(
    (event: RiskEngineEvent) => {
      if (!event.event_id || seenEventIdsRef.current.has(event.event_id)) {
        return;
      }
      seenEventIdsRef.current.add(event.event_id);

      const timeStr = formatClockTime(event.timestamp);
      const currentScenario = activeScenarioRef.current;

      switch (event.type) {
        case 'SESSION_READY': {
          setLlmProvider(event.llm_provider);
          if (loggedSessionReadyRef.current === event.incident_id) {
            return;
          }
          loggedSessionReadyRef.current = event.incident_id;
          appendLiveLog({
            id: event.event_id,
            timestamp: timeStr,
            level: 'system',
            source: 'TELEMETRY LINK // VERIFIED',
            message: `Encrypted command stream active for ${currentScenario.name}.`,
            step: stateRef.current.step,
            kind: 'system',
          });
          return;
        }

        case 'TELEMETRY_BREACH': {
          const piiFlag =
            containsPiiRedactionToken(event.sensor_id) ||
            containsPiiRedactionToken(event.sector_id);
          setLiveSession((prev) => ({
            ...prev,
            liveTelemetryReading: {
              sensorId: event.sensor_id,
              metricName: event.metric_name,
              readingValue: event.reading_value,
              unit: event.unit,
              thresholdValue: event.threshold_value,
              severity: event.severity,
              sectorId: event.sector_id,
              exposedWorkersCount: event.exposed_workers_count,
            },
          }));
          setState((prev) => ({
            ...prev,
            step: Math.max(prev.step, 1),
            siteStatus: 'INCIDENT',
            statusLabel: currentScenario.steps[1].statusLabel,
            visibleLogs: [
              ...prev.visibleLogs,
              {
                id: event.event_id,
                timestamp: timeStr,
                level: 'perception',
                source: `${event.sensor_id} // ${event.severity.toUpperCase()}`,
                message: `Threshold breached: ${sanitizePlainEnglishDisplayText(`${event.metric_name}=${event.reading_value}${event.unit}`)} (limit ${event.threshold_value}${event.unit}) in Sector ${event.sector_id} (${event.exposed_workers_count} crew exposed).`,
                step: Math.max(prev.step, 1),
                kind: 'system',
                agentName: 'Perception',
                piiRedacted: piiFlag,
              },
            ],
          }));
          return;
        }

        case 'AGENT_THOUGHT': {
          const level = mapAgentToLogLevel(event.agent_name);
          const piiFlag = containsPiiRedactionToken(event.summary);
          const cleanSummary = sanitizePlainEnglishDisplayText(event.summary);
          const plainRole = getPlainAgentRole(event.agent_name);
          setState((prev) => {
            const isCitizenNoiseDuplicate =
              event.agent_name === 'CitizenIntel' &&
              (event.step === 'citizen_report_verified' ||
                event.step === 'citizen_report_ingested' ||
                event.step === 'corridor_impact_checked');
            const last = prev.visibleLogs[prev.visibleLogs.length - 1];
            const isDup =
              isCitizenNoiseDuplicate ||
              (last &&
                sanitizePlainEnglishDisplayText(last.message).toLowerCase() ===
                  cleanSummary.toLowerCase());
            return {
              ...prev,
              processingMessage: prev.isProcessing
                ? `${plainRole}: ${cleanSummary.slice(0, 72)}`
                : prev.processingMessage,
              visibleLogs: isDup
                ? prev.visibleLogs
                : [
                    ...prev.visibleLogs,
                    {
                      id: event.event_id,
                      timestamp: timeStr,
                      level,
                      source: `${event.agent_name} // ${event.step.replace(/_/g, ' ').toUpperCase()}`,
                      message: cleanSummary,
                      step: prev.step,
                      kind: 'thought',
                      agentName: event.agent_name,
                      piiRedacted: piiFlag,
                    },
                  ],
            };
          });
          return;
        }

        case 'TOOL_CALL': {
          const level = mapAgentToLogLevel(event.agent_name);
          const piiFlag =
            containsPiiRedactionToken(event.args_summary) ||
            containsPiiRedactionToken(event.result_summary);
          const plainRole = getPlainAgentRole(event.agent_name);
          setLiveSession((prev) => ({
            ...prev,
            toolCallsCount: prev.toolCallsCount + 1,
          }));
          setState((prev) => ({
            ...prev,
            processingMessage: prev.isProcessing
              ? `${plainRole}: Checking live rescue options...`
              : prev.processingMessage,
            visibleLogs: [
              ...prev.visibleLogs,
              {
                id: event.event_id,
                timestamp: timeStr,
                level,
                source: `${event.agent_name} // TOOL_CALL`,
                message: `${event.tool_name}: ${event.result_summary}`,
                step: prev.step,
                kind: 'tool_call',
                agentName: event.agent_name,
                toolCall: {
                  toolName: event.tool_name,
                  argsSummary: event.args_summary,
                  resultSummary: event.result_summary,
                  latencyMs: event.latency_ms,
                },
                piiRedacted: piiFlag,
              },
            ],
          }));
          return;
        }

        case 'ROUTE_COMPUTED': {
          const leafletPath = geoJsonPolylineToLeaflet(event.coordinates);
          setLiveSession((prev) => ({
            ...prev,
            liveAlternateRoute: leafletPath,
            liveAlternateRouteLabel: event.route_label,
            liveAlternateDistanceKm: event.distance_km,
            liveAlternateEtaSeconds: event.eta_seconds,
            activeRouteCoordinates: leafletPath,
            routeRevision: prev.routeRevision + 1,
            liveRouteMode: event.mode,
            liveContingencyType: event.contingency_type ?? 'none',
            blockedEdgesCount: event.blocked_edges_count,
            operationalTimeline:
              event.operational_timeline && event.operational_timeline.length > 0
                ? event.operational_timeline
                : prev.operationalTimeline,
          }));
          appendLiveLog({
            id: event.event_id,
            timestamp: timeStr,
            level: 'routing',
            source: `ROUTE_COMPUTED // ${event.mode.toUpperCase()}`,
            message: `${sanitizePlainEnglishDisplayText(event.route_label)}: ${event.distance_km.toFixed(2)} km, ETA ${event.eta_seconds.toFixed(1)}s (avoiding ${event.blocked_edges_count} blocked road ${event.blocked_edges_count === 1 ? 'segment' : 'segments'}).`,
            step: stateRef.current.step,
            kind: 'system',
            agentName: 'RouteNavigator',
          });
          return;
        }

        case 'FLEET_UPDATED': {
          const newlyAdded = event.fleet_manifest.filter(
            (u) => u.added_by_commander && u.status !== 'STUCK'
          );
          const stuckList = event.fleet_manifest.filter(
            (u) => u.status === 'STUCK'
          );
          setLiveSession((prev) => ({
            ...prev,
            fleetManifest: event.fleet_manifest,
            excludedUnits: event.excluded_unit_ids,
            addedResources: event.added_resources,
            avoidedCorridors: event.avoided_corridors,
            operationalTimeline:
              event.operational_timeline && event.operational_timeline.length > 0
                ? event.operational_timeline
                : prev.operationalTimeline,
          }));
          const summaryBits: string[] = [];
          if (newlyAdded.length > 0) {
            const verb = stateRef.current.step >= 4 ? 'Deployed' : 'Proposed Unit';
            summaryBits.push(
              `${verb}: ${newlyAdded.map((u) => u.name).join(', ')}`
            );
          }
          if (stuckList.length > 0) {
            summaryBits.push(
              `Unavailable: ${stuckList.map((u) => u.unit_id).join(', ')}`
            );
          }
          if (event.avoided_corridors.length > 0) {
            summaryBits.push(
              `Avoided: ${event.avoided_corridors.join(', ')}`
            );
          }
          if (summaryBits.length > 0) {
            appendLiveLog({
              id: event.event_id,
              timestamp: timeStr,
              level: 'resource',
              source: 'FLEET_SYNC // LIVE ROSTER',
              message: summaryBits.join(' | '),
              step: stateRef.current.step,
              kind: 'system',
              agentName: 'FleetDispatcher',
            });
          }
          return;
        }

        case 'CITIZEN_REPORT_INGESTED': {
          const rep = event.report;
          const piiFlag =
            rep.pii_redactions_count > 0 ||
            rep.reporter_contact_redacted ||
            containsPiiRedactionToken(rep.sanitized_report);
          setLiveSession((prev) => {
            const exists = prev.citizenReports.some(
              (r) => r.report_id === rep.report_id
            );
            return {
              ...prev,
              citizenReports: exists
                ? prev.citizenReports
                : [...prev.citizenReports, rep],
              piiRedactionsCount:
                prev.piiRedactionsCount + (exists ? 0 : rep.pii_redactions_count),
              operationalTimeline:
                event.operational_timeline && event.operational_timeline.length > 0
                  ? event.operational_timeline
                  : prev.operationalTimeline,
            };
          });
          const confPct = Math.round((rep.confidence_score ?? 0.85) * 100);
          appendLiveLog({
            id: event.event_id,
            timestamp: timeStr,
            level: 'risk',
            source: `CITIZEN REPORTS // ${rep.channel_source}`,
            message: `${rep.sanitized_report} (${rep.status_label} · ${confPct}%)`,
            step: stateRef.current.step,
            kind: 'citizen_intel',
            agentName: 'CitizenIntel',
            citizenReport: rep,
            piiRedacted: piiFlag,
          });
          return;
        }

        case 'CORRIDOR_CLEARANCE_DISPATCHED': {
          const clr = event.clearance;
          setLiveSession((prev) => ({
            ...prev,
            corridorClearance: clr,
            operationalTimeline:
              event.operational_timeline && event.operational_timeline.length > 0
                ? event.operational_timeline
                : prev.operationalTimeline,
          }));
          appendLiveLog({
            id: event.event_id,
            timestamp: timeStr,
            level: 'command',
            source: `CORRIDOR CLEARANCE // ${clr.lac_sectors.length} LAC SECTORS`,
            message: clr.summary,
            step: Math.max(stateRef.current.step, 4),
            kind: 'corridor_clearance',
            agentName: 'CorridorClearance',
            corridorClearance: clr,
          });
          return;
        }

        case 'HITL_REQUIRED': {
          setLiveSession((prev) => ({
            ...prev,
            backendStatus: 'AWAITING_APPROVAL',
            isReplanning: false,
            liveContingencyType:
              event.primary_vs_alternate_delta.contingency_type ??
              prev.liveContingencyType,
            liveResponderUnitLabel:
              event.primary_vs_alternate_delta.responder_unit_label ??
              prev.liveResponderUnitLabel,
            liveProposal: {
              protocol_code: event.protocol_code,
              incident_id: event.incident_id,
              site_id: prev.siteId,
              replan_count: prev.replanCount,
              contingency_type:
                event.primary_vs_alternate_delta.contingency_type ??
                prev.liveContingencyType ??
                'none',
              responder_unit_label:
                event.primary_vs_alternate_delta.responder_unit_label ??
                prev.liveResponderUnitLabel ??
                undefined,
              proposal_summary: event.proposal_summary,
              primary_vs_alternate_delta: event.primary_vs_alternate_delta,
            },
          }));

          const isHazardActive = workflowPhaseRef.current === 'hazard_active';
          const altLabelClean = sanitizePlainEnglishDisplayText(
            event.primary_vs_alternate_delta.alternate_route_label ||
              'alternate rescue route'
          );
          const hitlLogMsg = isHazardActive
            ? `Proposed bypass route (${altLabelClean}) is ready for commander approval.`
            : 'Crisis detected and initial rescue plan prepared.';
          setState((prev) => {
            const last = prev.visibleLogs[prev.visibleLogs.length - 1];
            const isDup =
              last &&
              sanitizePlainEnglishDisplayText(last.message).toLowerCase() ===
                hitlLogMsg.toLowerCase();
            return {
              ...prev,
              step: isHazardActive ? 3 : Math.max(prev.step, 1),
              isProcessing: false,
              processingMessage: '',
              siteStatus: isHazardActive ? 'AWAITING_APPROVAL' : 'INCIDENT',
              statusLabel: isHazardActive
                ? currentScenario.steps[3].statusLabel
                : currentScenario.steps[1].statusLabel,
              showApprovalModal: isHazardActive ? true : prev.showApprovalModal,
              visibleLogs: isDup
                ? prev.visibleLogs
                : [
                    ...prev.visibleLogs,
                    {
                      id: event.event_id,
                      timestamp: timeStr,
                      level: 'command',
                      source: `PROTOCOL // ${event.protocol_code}`,
                      message: hitlLogMsg,
                      step: isHazardActive ? 3 : 1,
                      kind: 'decision',
                      agentName: 'AuditSafety',
                      piiRedacted: containsPiiRedactionToken(event.proposal_summary),
                    },
                  ],
            };
          });
          return;
        }

        case 'HITL_DECISION': {
          const cleanDecisionNote = sanitizePlainEnglishDisplayText(
            event.commander_note
          );
          const piiFlag = containsPiiRedactionToken(event.commander_note);
          setLiveSession((prev) => ({
            ...prev,
            lastDecisionNote: cleanDecisionNote,
            isReplanning: event.decision === 'reject_replan',
          }));
          appendLiveLog({
            id: event.event_id,
            timestamp: timeStr,
            level: 'command',
            source: `HITL DECISION // ${event.decision.toUpperCase()}`,
            message: cleanDecisionNote,
            step: stateRef.current.step,
            kind: 'decision',
            piiRedacted: piiFlag,
          });
          return;
        }

        case 'DISPATCH_CONFIRMED': {
          setLiveSession((prev) => ({
            ...prev,
            liveResponderUnitLabel:
              event.unit_label || prev.liveResponderUnitLabel,
          }));
          appendLiveLog({
            id: event.event_id,
            timestamp: timeStr,
            level: 'resource',
            source: `DISPATCH CONFIRMED // ${event.unit_id}`,
            message: `${event.unit_label} cleared onto route ${event.route_id} (${event.authorized_by}).`,
            step: 4,
            kind: 'system',
            agentName: 'FleetDispatcher',
          });
          return;
        }

        case 'INCIDENT_RESOLVED': {
          workflowPhaseRef.current = 'resolved';
          setLiveSession((prev) => ({
            ...prev,
            backendStatus: 'RESOLVED',
            isReplanning: false,
            isHazardInjectMode: false,
            responseTimeSeconds: event.response_time_s,
            replanLatencySeconds: event.replan_latency_s,
            toolCallsCount: Math.max(prev.toolCallsCount, event.tool_calls_count),
            auditId: event.audit_id,
            operationalTimeline:
              event.operational_timeline && event.operational_timeline.length > 0
                ? event.operational_timeline
                : prev.operationalTimeline,
          }));
          setState((prev) => {
            const activeUnitLabel = (
              liveSessionRef.current.liveResponderUnitLabel || ''
            ).toLowerCase();
            const matchedResource = currentScenario.resources.find(
              (r) =>
                activeUnitLabel &&
                (activeUnitLabel.includes(r.name.toLowerCase()) ||
                  activeUnitLabel.includes(r.id.toLowerCase()))
            );
            const backupId =
              matchedResource?.id ?? currentScenario.resources[1]?.id;
            const hazardSector =
              currentScenario.map.sectors.find((s) => s.isHazardZone)?.label ||
              'Hazard Zone';
            return {
              ...prev,
              step: 4,
              isProcessing: false,
              processingMessage: '',
              siteStatus: 'RESOLVED',
              statusLabel: currentScenario.steps[4].statusLabel,
              showApprovalModal: false,
              resources: prev.resources.map((r) =>
                r.id === backupId
                  ? { ...r, status: 'deployed', location: hazardSector }
                  : r
              ),
              visibleLogs: [
                ...prev.visibleLogs,
                {
                  id: event.event_id,
                  timestamp: timeStr,
                  level: 'command',
                  source: `RESOLVED // ${event.audit_id}`,
                  message: `Mission closed cleanly: ${event.workers_accounted} personnel secured, ${event.casualties} casualties (${event.response_time_s.toFixed(2)}s cycle).`,
                  step: 4,
                  kind: 'decision',
                  agentName: 'AuditSafety',
                },
              ],
            };
          });
          void hydrateAuditReport(event.incident_id, authTokenRef.current);
          return;
        }

        case 'ERROR': {
          const isForbidden = event.code === 'FORBIDDEN_ROLE';
          if (isForbidden) {
            setRbacBanner(`Access Denied (${event.code}): ${event.message}`);
          } else {
            setConnectionErrorBanner(`Backend Fault (${event.code}): ${event.message}`);
          }
          setLiveSession((prev) => ({
            ...prev,
            isReplanning: false,
          }));
          setState((prev) => ({
            ...prev,
            isProcessing: false,
            processingMessage: '',
            visibleLogs: [
              ...prev.visibleLogs,
              {
                id: event.event_id,
                timestamp: timeStr,
                level: 'risk',
                source: `ERROR // ${event.code}`,
                message: event.message,
                step: prev.step,
                kind: 'system',
              },
            ],
          }));
        }
      }
    },
    [appendLiveLog, hydrateAuditReport]
  );

  const syncFromIncidentResponse = useCallback(
    (response: IncidentStateResponse) => {
      for (const rawEvent of response.events) {
        if (isProtocolEventObject(rawEvent)) {
          applyProtocolEvent(rawEvent);
        }
      }

      const parsedProposal = extractProposalFromResponse(response.proposal);
      setLiveSession((prev) => {
        const nextPrimary = response.primary_route
          ? geoJsonPolylineToLeaflet(response.primary_route.coordinates)
          : prev.livePrimaryRoute;
        const nextAlternate = response.alternate_route
          ? geoJsonPolylineToLeaflet(response.alternate_route.coordinates)
          : prev.liveAlternateRoute;
        const nextActiveCoords =
          nextAlternate && nextAlternate.length >= 2
            ? nextAlternate
            : nextPrimary && nextPrimary.length >= 2
              ? nextPrimary
              : prev.activeRouteCoordinates;
        const routeChanged =
          coordsSignature(nextActiveCoords) !== coordsSignature(prev.activeRouteCoordinates) ||
          coordsSignature(nextPrimary) !== coordsSignature(prev.livePrimaryRoute);
        return {
          ...prev,
          incidentId: response.incident_id,
          tenantId: response.tenant_id,
          siteId: response.site_id,
          backendStatus: response.status,
          livePrimaryRoute: nextPrimary,
          livePrimaryRouteLabel:
            response.primary_route?.route_label ?? prev.livePrimaryRouteLabel,
          livePrimaryDistanceKm:
            response.primary_route?.distance_km ?? prev.livePrimaryDistanceKm,
          livePrimaryEtaSeconds:
            response.primary_route?.eta_seconds ?? prev.livePrimaryEtaSeconds,
          liveAlternateRoute: nextAlternate,
          liveAlternateRouteLabel:
            response.alternate_route?.route_label ?? prev.liveAlternateRouteLabel,
          liveAlternateDistanceKm:
            response.alternate_route?.distance_km ?? prev.liveAlternateDistanceKm,
          liveAlternateEtaSeconds:
            response.alternate_route?.eta_seconds ?? prev.liveAlternateEtaSeconds,
          activeRouteCoordinates: nextActiveCoords,
          routeRevision: routeChanged ? prev.routeRevision + 1 : prev.routeRevision,
          liveRouteMode: response.alternate_route?.mode ?? prev.liveRouteMode,
          liveContingencyType:
            response.alternate_route?.contingency_type ??
            parsedProposal?.contingency_type ??
            prev.liveContingencyType,
          liveResponderUnitLabel:
            parsedProposal?.responder_unit_label ??
            parsedProposal?.primary_vs_alternate_delta?.responder_unit_label ??
            prev.liveResponderUnitLabel,
          blockedEdgesCount:
            response.alternate_route?.blocked_edges_count ?? prev.blockedEdgesCount,
          fleetManifest:
            response.fleet_manifest && response.fleet_manifest.length > 0
              ? response.fleet_manifest
              : prev.fleetManifest,
          addedResources: response.added_resources ?? prev.addedResources,
          excludedUnits: response.excluded_units ?? prev.excludedUnits,
          avoidedCorridors: response.avoided_corridors ?? prev.avoidedCorridors,
          operationalTimeline:
            response.operational_timeline &&
            response.operational_timeline.length > 0
              ? response.operational_timeline
              : prev.operationalTimeline,
          citizenReports:
            response.citizen_reports && response.citizen_reports.length > 0
              ? response.citizen_reports
              : prev.citizenReports,
          corridorClearance: response.corridor_clearance ?? prev.corridorClearance,
          liveProposal: parsedProposal ?? prev.liveProposal,
          replanCount: response.replan_count,
          piiRedactionsCount: Math.max(
            prev.piiRedactionsCount,
            response.pii_redactions_count
          ),
          toolCallsCount: Math.max(prev.toolCallsCount, response.tool_traces.length),
          auditId: response.audit_id ?? prev.auditId,
          lastDecisionNote: response.commander_note || prev.lastDecisionNote,
        };
      });
    },
    [applyProtocolEvent]
  );

  const probeBackendHealth = useCallback(
    async (signal?: AbortSignal): Promise<boolean> => {
      try {
        const health = await checkHealth(signal);
        if (signal?.aborted) {
          return false;
        }
        setEngineMode('live');
        engineModeRef.current = 'live';
        setLlmProvider(health.llm_provider);
        setIsCheckingBackend(false);
        setConnectionErrorBanner((prev) =>
          prev === BACKEND_OFFLINE_MESSAGE ? null : prev
        );
        return true;
      } catch {
        if (signal?.aborted) {
          return false;
        }
        setEngineMode('offline');
        engineModeRef.current = 'offline';
        setLlmProvider(null);
        setIsCheckingBackend(false);
        setConnectionErrorBanner(BACKEND_OFFLINE_MESSAGE);
        return false;
      }
    },
    []
  );

  const retryBackendConnection = useCallback(async (): Promise<boolean> => {
    setIsCheckingBackend(true);
    return probeBackendHealth();
  }, [probeBackendHealth]);

  // Continuously verify live FastAPI backend on :8000 (auto-recovers when uvicorn starts)
  useEffect(() => {
    const controller = new AbortController();
    void probeBackendHealth(controller.signal);

    if (engineMode === 'live') {
      return () => {
        controller.abort();
      };
    }

    const pollId = setInterval(() => {
      void probeBackendHealth(controller.signal);
    }, 3000);

    return () => {
      controller.abort();
      clearInterval(pollId);
    };
  }, [engineMode, probeBackendHealth]);

  // Initialize tenant JWT, backend incident, baseline graph route & WS stream
  useEffect(() => {
    if (engineMode !== 'live' || !missionStarted) {
      socketRef.current?.close();
      socketRef.current = null;
      return;
    }

    const controller = new AbortController();
    const myEpoch = sessionEpochRef.current + 1;
    sessionEpochRef.current = myEpoch;
    socketRef.current?.close();
    socketRef.current = null;
    seenEventIdsRef.current.clear();
    loggedSessionReadyRef.current = null;
    workflowPhaseRef.current = 'idle';

    const scenario = activeScenarioRef.current;
    setState(createInitialState(scenario));
    setLiveSession(createInitialLiveSession(scenario.id));
    setRbacBanner(null);
    setConnectionErrorBanner(null);

    const initLiveIncident = async () => {
      try {
        const cmdAuth = await fetchDemoToken(
          'COMMANDER',
          DEMO_TENANT_ID,
          'commander-demo',
          { signal: controller.signal }
        );
        if (controller.signal.aborted || sessionEpochRef.current !== myEpoch) {
          return;
        }

        const created = await createIncident(cmdAuth.access_token, scenario.id, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || sessionEpochRef.current !== myEpoch) {
          return;
        }

        let activeToken = cmdAuth.access_token;
        if (authRoleRef.current === 'OBSERVER') {
          const obsAuth = await fetchDemoToken(
            'OBSERVER',
            DEMO_TENANT_ID,
            'observer-demo',
            { signal: controller.signal }
          );
          if (controller.signal.aborted || sessionEpochRef.current !== myEpoch) {
            return;
          }
          activeToken = obsAuth.access_token;
        }
        authTokenRef.current = activeToken;
        syncFromIncidentResponse(created);

        const socketHandle = connectIncidentSocket(
          created.incident_id,
          activeToken,
          {
            onEvent: (ev) => {
              if (sessionEpochRef.current === myEpoch) {
                applyProtocolEvent(ev);
              }
            },
            onError: () => {
              // Surface recoverable connection warnings only if still active
            },
          }
        );
        if (controller.signal.aborted || sessionEpochRef.current !== myEpoch) {
          socketHandle.close();
          return;
        }
        socketRef.current = socketHandle;
      } catch (err) {
        if (controller.signal.aborted || sessionEpochRef.current !== myEpoch) {
          return;
        }
        if (!(err instanceof RiskEngineApiError)) {
          setEngineMode('offline');
          engineModeRef.current = 'offline';
          setLlmProvider(null);
          setConnectionErrorBanner(BACKEND_OFFLINE_MESSAGE);
          setState(createInitialState(scenario));
          return;
        }
        setConnectionErrorBanner(
          `Live session init failed (${err.status}): ${err.detail}`
        );
      }
    };

    const initPromise = initLiveIncident();
    liveInitPromiseRef.current = initPromise;

    return () => {
      controller.abort();
      if (liveInitPromiseRef.current === initPromise) {
        liveInitPromiseRef.current = null;
      }
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [
    engineMode,
    missionStarted,
    activeScenario.id,
    sessionNonce,
    applyProtocolEvent,
    syncFromIncidentResponse,
  ]);

  const handleApiFailure = useCallback(
    (err: unknown, contextLabel: string) => {
      const timeStr = formatClockTime();
      if (err instanceof RiskEngineApiError) {
        if (err.status === 403 || err.status === 401) {
          setRbacBanner(`Permission Denied (HTTP ${err.status}): ${err.detail}`);
        } else {
          setConnectionErrorBanner(`${contextLabel} (HTTP ${err.status}): ${err.detail}`);
        }
        appendLiveLog({
          id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: timeStr,
          level: 'risk',
          source: `HTTP ${err.status} // ${err.status === 403 || err.status === 401 ? 'RBAC_POLICY' : 'BACKEND_ERROR'}`,
          message: err.detail,
          step: stateRef.current.step,
          kind: 'system',
        });
      } else {
        const message =
          err instanceof Error ? err.message : 'Network connection interrupted.';
        setConnectionErrorBanner(`${contextLabel}: ${message}`);
        appendLiveLog({
          id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: timeStr,
          level: 'risk',
          source: 'CONNECTION // FAULT',
          message,
          step: stateRef.current.step,
          kind: 'system',
        });
      }
      setLiveSession((prev) => ({
        ...prev,
        isReplanning: false,
      }));
      setState((prev) => ({
        ...prev,
        isProcessing: false,
        processingMessage: '',
      }));
    },
    [appendLiveLog]
  );

  const switchRole = useCallback(
    async (role: AuthRole) => {
      setAuthRole(role);
      authRoleRef.current = role;
      setRbacBanner(null);
      setConnectionErrorBanner(null);

      if (engineModeRef.current !== 'live') {
        setConnectionErrorBanner(BACKEND_OFFLINE_MESSAGE);
        void probeBackendHealth();
        return;
      }
      if (liveInitPromiseRef.current) {
        await liveInitPromiseRef.current;
      }

      try {
        const tokenResp = await fetchDemoToken(
          role,
          DEMO_TENANT_ID,
          role === 'COMMANDER' ? 'commander-demo' : 'observer-demo'
        );
        authTokenRef.current = tokenResp.access_token;

        const currentIncidentId = liveSessionRef.current.incidentId;
        const currentEpoch = sessionEpochRef.current;
        if (currentIncidentId) {
          socketRef.current?.close();
          socketRef.current = connectIncidentSocket(
            currentIncidentId,
            tokenResp.access_token,
            {
              onEvent: (ev) => {
                if (sessionEpochRef.current === currentEpoch) {
                  applyProtocolEvent(ev);
                }
              },
            }
          );
        }

        appendLiveLog({
          id: `auth-${Date.now()}`,
          timestamp: formatClockTime(),
          level: 'system',
          source: `AUTH // ${role}`,
          message:
            role === 'OBSERVER'
              ? 'Switched to OBSERVER JWT (read-only telemetry & audits; write actions return 403).'
              : 'Switched to COMMANDER JWT (full incident control & HITL-409 authorization).',
          step: stateRef.current.step,
          kind: 'system',
        });
      } catch (err) {
        handleApiFailure(err, 'Role switch failed');
      }
    },
    [appendLiveLog, applyProtocolEvent, handleApiFailure]
  );

  const toggleHazardInjectMode = useCallback((nextValue?: boolean) => {
    setLiveSession((prev) => {
      const next =
        typeof nextValue === 'boolean' ? nextValue : !prev.isHazardInjectMode;
      return {
        ...prev,
        isHazardInjectMode: next,
        isCitizenPickMode: next ? false : prev.isCitizenPickMode,
      };
    });
  }, []);

  const toggleCitizenPickMode = useCallback((nextValue?: boolean) => {
    setLiveSession((prev) => {
      const next =
        typeof nextValue === 'boolean' ? nextValue : !prev.isCitizenPickMode;
      return {
        ...prev,
        isCitizenPickMode: next,
        isHazardInjectMode: next ? false : prev.isHazardInjectMode,
      };
    });
  }, []);

  const setPendingCitizenCoord = useCallback(
    (coord: [number, number] | null) => {
      setLiveSession((prev) => ({
        ...prev,
        pendingCitizenCoord: coord,
        isCitizenPickMode: coord !== null ? false : prev.isCitizenPickMode,
      }));
    },
    []
  );

  const toggleAutoFeed = useCallback((nextValue?: boolean) => {
    setLiveSession((prev) => ({
      ...prev,
      autoFeedEnabled:
        typeof nextValue === 'boolean' ? nextValue : !prev.autoFeedEnabled,
    }));
  }, []);

  const submitLiveCitizenReport = useCallback(
    async ({
      lat,
      lng,
      reportText,
      channelSource,
      reporterContact,
      radiusM = 120,
      sourceMode = 'manual',
      hazardType = 'vehicle_obstruction',
      mediaRef,
    }: {
      lat: number;
      lng: number;
      reportText: string;
      channelSource?: string;
      reporterContact?: string;
      radiusM?: number;
      sourceMode?: 'manual' | 'auto_feed';
      hazardType?: 'vehicle_obstruction' | 'debris' | 'flooding' | 'structural_crack';
      mediaRef?: string;
    }) => {
      if (engineModeRef.current !== 'live') {
        setConnectionErrorBanner(BACKEND_OFFLINE_MESSAGE);
        void probeBackendHealth();
        return;
      }
      const reqEpoch = sessionEpochRef.current;
      if (liveInitPromiseRef.current) {
        await liveInitPromiseRef.current;
      }
      if (sessionEpochRef.current !== reqEpoch) {
        return;
      }

      const incidentId = liveSessionRef.current.incidentId;
      const token = authTokenRef.current;
      if (!incidentId || !token) {
        return;
      }

      const [geoLng, geoLat] = leafletToGeoJson([lat, lng]);
      const requestPayload: CitizenReportRequest = {
        coord: [geoLng, geoLat],
        report_text: reportText.trim(),
        channel_source: channelSource?.trim() || undefined,
        reporter_contact: reporterContact?.trim() || undefined,
        radius_m: radiusM,
        source_mode: sourceMode,
        hazard_type: hazardType,
        media_ref: mediaRef?.trim() || undefined,
      };

      const previousPhase = workflowPhaseRef.current;
      const controller = createRequestController();
      setRbacBanner(null);
      setLiveSession((prev) => ({
        ...prev,
        isCitizenPickMode: false,
      }));
      setState((prev) => ({
        ...prev,
        isProcessing: true,
        processingMessage: 'Checking public report and route impact...',
      }));

      try {
        const res = await submitCitizenReport(token, incidentId, requestPayload, {
          signal: controller.signal,
        });
        if (
          controller.signal.aborted ||
          sessionEpochRef.current !== reqEpoch ||
          liveSessionRef.current.incidentId !== incidentId
        ) {
          return;
        }
        const latestReport = res.citizen_reports?.[res.citizen_reports.length - 1];
        const corridorImpacted = Boolean(latestReport?.corridor_impacted);

        if (corridorImpacted) {
          workflowPhaseRef.current = 'hazard_active';
        }
        syncFromIncidentResponse(res);

        if (corridorImpacted && res.status === 'AWAITING_APPROVAL') {
          setLiveSession((prev) => {
            if (!latestReport) {
              return { ...prev, pendingCitizenCoord: null };
            }
            const nextId = `cit-haz-${latestReport.report_id}`;
            const nextCoordKey = `${latestReport.coord[1].toFixed(4)},${latestReport.coord[0].toFixed(4)}`;
            const alreadyPresent = prev.injectedHazards.some(
              (h) =>
                h.id === nextId ||
                `${h.position[0].toFixed(4)},${h.position[1].toFixed(4)}` === nextCoordKey
            );
            return {
              ...prev,
              pendingCitizenCoord: null,
              injectedHazards: alreadyPresent
                ? prev.injectedHazards
                : [
                    ...prev.injectedHazards,
                    {
                      id: nextId,
                      position: [latestReport.coord[1], latestReport.coord[0]],
                      radiusM: latestReport.radius_m,
                      label: `${latestReport.channel_source}: ${latestReport.sanitized_report}`,
                      timestamp: formatClockTime(latestReport.reported_at),
                    },
                  ],
            };
          });
          setState((prev) => ({
            ...prev,
            step: 3,
            isProcessing: false,
            processingMessage: '',
            siteStatus: 'AWAITING_APPROVAL',
            statusLabel: activeScenarioRef.current.steps[3].statusLabel,
            showApprovalModal: true,
          }));
        } else {
          setLiveSession((prev) => ({
            ...prev,
            pendingCitizenCoord: null,
          }));
          setState((prev) => ({
            ...prev,
            isProcessing: false,
            processingMessage: '',
          }));
        }
      } catch (err) {
        if (controller.signal.aborted || sessionEpochRef.current !== reqEpoch) {
          return;
        }
        workflowPhaseRef.current = previousPhase;
        handleApiFailure(err, 'Citizen report rejected');
      } finally {
        releaseRequestController(controller);
      }
    },
    [
      createRequestController,
      handleApiFailure,
      releaseRequestController,
      syncFromIncidentResponse,
    ]
  );

  // Guardrail 3: Auto-Feed safety controller (defaults OFF, stops cleanly on OBSERVER/OFFLINE/RESOLVED/reset)
  useEffect(() => {
    const canRun = shouldAutoFeedFire({
      enabled: liveSession.autoFeedEnabled,
      engineMode,
      authRole,
      missionStarted,
      backendStatus: liveSession.backendStatus,
      step: state.step,
    });
    if (!canRun) {
      return undefined;
    }

    const controller = createCitizenFeedController({
      siteId: activeScenario.id,
      intervalMs: 12000,
      emittedKeys: emittedFeedKeysRef.current,
      onEmit: async (sample) => {
        if (stateRef.current.isProcessing || stateRef.current.step >= 4) {
          return;
        }
        await submitLiveCitizenReport({
          lat: sample.coord[1],
          lng: sample.coord[0],
          reportText: sample.report_text,
          channelSource: sample.channel_source ?? undefined,
          reporterContact: sample.reporter_contact ?? undefined,
          radiusM: sample.radius_m ?? 120,
          sourceMode: 'auto_feed',
          hazardType: sample.hazard_type ?? 'vehicle_obstruction',
          mediaRef: sample.media_ref ?? undefined,
        });
      },
      onComplete: () => {
        setLiveSession((prev) =>
          prev.autoFeedEnabled ? { ...prev, autoFeedEnabled: false } : prev
        );
      },
    });
    controller.start();
    return () => {
      controller.stop();
    };
  }, [
    activeScenario.id,
    authRole,
    engineMode,
    liveSession.autoFeedEnabled,
    liveSession.backendStatus,
    missionStarted,
    state.step,
    submitLiveCitizenReport,
  ]);

  const injectLiveBlockage = useCallback(
    async (lat: number, lng: number, radiusM?: number, label?: string) => {
      if (engineModeRef.current !== 'live') {
        setConnectionErrorBanner(BACKEND_OFFLINE_MESSAGE);
        void probeBackendHealth();
        return;
      }
      const reqEpoch = sessionEpochRef.current;
      if (liveInitPromiseRef.current) {
        await liveInitPromiseRef.current;
      }
      if (sessionEpochRef.current !== reqEpoch) {
        return;
      }

      const incidentId = liveSessionRef.current.incidentId;
      const token = authTokenRef.current;
      if (!incidentId || !token) {
        return;
      }

      const scenario = activeScenarioRef.current;
      const effectiveRadius =
        radiusM ?? (scenario.id === 'flood-response' ? 500 : 120);
      const effectiveLabel = label ?? 'Live Map Click Hazard';
      const [geoLng, geoLat] = leafletToGeoJson([lat, lng]);

      const previousPhase = workflowPhaseRef.current;
      const controller = createRequestController();
      const existingActiveCoords =
        liveSessionRef.current.activeRouteCoordinates ||
        liveSessionRef.current.liveAlternateRoute ||
        liveSessionRef.current.livePrimaryRoute ||
        scenario.map.primaryRoute.path;
      const hitActiveRoute = isPointNearPolyline(
        [lat, lng],
        existingActiveCoords,
        effectiveRadius + 75
      );
      const cumulativeBlockedPoints = [
        ...liveSessionRef.current.injectedHazards.map((h) => {
          const [hLng, hLat] = leafletToGeoJson(h.position);
          return { lng: hLng, lat: hLat, radius_m: h.radiusM };
        }),
        { lng: geoLng, lat: geoLat, radius_m: effectiveRadius },
      ];

      workflowPhaseRef.current = 'hazard_active';
      setRbacBanner(null);
      setLiveSession((prev) => ({
        ...prev,
        isHazardInjectMode: false,
      }));
      setState((prev) => ({
        ...prev,
        isProcessing: true,
        processingMessage: hitActiveRoute
          ? 'Active route obstructed — computing safe bypass around all blockages...'
          : 'Calculating a safe alternate route around all active blockages...',
        showApprovalModal: false,
      }));

      try {
        const res = await injectBlockage(
          token,
          incidentId,
          {
            lng: geoLng,
            lat: geoLat,
            radius_m: effectiveRadius,
            label: effectiveLabel,
            blocked_points: cumulativeBlockedPoints,
          },
          { signal: controller.signal }
        );
        if (
          controller.signal.aborted ||
          sessionEpochRef.current !== reqEpoch ||
          liveSessionRef.current.incidentId !== incidentId
        ) {
          return;
        }

        const newHazard: LiveHazardMarker = {
          id: `haz-${Date.now()}`,
          position: [lat, lng],
          radiusM: effectiveRadius,
          label: effectiveLabel,
          timestamp: formatClockTime(),
        };

        setLiveSession((prev) => ({
          ...prev,
          injectedHazards: [...prev.injectedHazards, newHazard],
          routeRevision: prev.routeRevision + 1,
        }));
        syncFromIncidentResponse(res);

        const primaryId = scenario.resources[0]?.id;
        const obstacleId = scenario.resources[3]?.id;
        setState((prev) => ({
          ...prev,
          step: 3,
          isProcessing: false,
          processingMessage: '',
          siteStatus: 'AWAITING_APPROVAL',
          statusLabel: scenario.steps[3].statusLabel,
          showApprovalModal: true,
          showImpactReport: false,
          resources: prev.resources.map((r) =>
            r.id === primaryId || r.id === obstacleId
              ? {
                  ...r,
                  status: 'locked',
                  location: scenario.map.primaryRoute.label,
                }
              : r
          ),
        }));
      } catch (err) {
        if (controller.signal.aborted || sessionEpochRef.current !== reqEpoch) {
          return;
        }
        workflowPhaseRef.current = previousPhase;
        handleApiFailure(err, 'Hazard injection blocked');
      } finally {
        releaseRequestController(controller);
      }
    },
    [
      createRequestController,
      handleApiFailure,
      releaseRequestController,
      syncFromIncidentResponse,
    ]
  );

  const submitLiveHitlDecision = useCallback(
    async (decision: HitlDecisionType, commanderNote = '') => {
      if (engineModeRef.current !== 'live') {
        setConnectionErrorBanner(BACKEND_OFFLINE_MESSAGE);
        void probeBackendHealth();
        return;
      }
      const reqEpoch = sessionEpochRef.current;
      if (liveInitPromiseRef.current) {
        await liveInitPromiseRef.current;
      }
      if (sessionEpochRef.current !== reqEpoch) {
        return;
      }

      const incidentId = liveSessionRef.current.incidentId;
      const token = authTokenRef.current;
      if (!incidentId || !token) {
        return;
      }

      const controller = createRequestController();
      setRbacBanner(null);
      setLiveSession((prev) => ({
        ...prev,
        isReplanning: decision === 'reject_replan',
      }));
      setState((prev) => ({
        ...prev,
        isProcessing: true,
        processingMessage:
          decision === 'reject_replan'
            ? 'Calculating an alternate plan with your instruction...'
            : 'Approving rescue dispatch and clearing corridor...',
      }));

      try {
        const res = await submitHitlDecision(
          token,
          incidentId,
          decision,
          commanderNote,
          { signal: controller.signal }
        );
        if (
          controller.signal.aborted ||
          sessionEpochRef.current !== reqEpoch ||
          liveSessionRef.current.incidentId !== incidentId
        ) {
          return;
        }
        syncFromIncidentResponse(res);

        if (decision === 'reject_replan') {
          setLiveSession((prev) => ({
            ...prev,
            isReplanning: false,
          }));
          setState((prev) => ({
            ...prev,
            isProcessing: false,
            processingMessage: '',
            siteStatus: res.status === 'FAILED' ? 'SECONDARY_INCIDENT' : 'AWAITING_APPROVAL',
            showApprovalModal: true,
          }));
        } else {
          workflowPhaseRef.current = 'resolved';
          const scenario = activeScenarioRef.current;
          const proposalResponder =
            typeof res.proposal?.responder_unit_label === 'string'
              ? res.proposal.responder_unit_label
              : typeof res.proposal?.selected_unit_name === 'string'
                ? res.proposal.selected_unit_name
                : '';
          const activeUnitLabel = (
            proposalResponder ||
            liveSessionRef.current.liveResponderUnitLabel ||
            ''
          ).toLowerCase();
          const matchedResource = scenario.resources.find(
            (r) =>
              activeUnitLabel &&
              (activeUnitLabel.includes(r.name.toLowerCase()) ||
                activeUnitLabel.includes(r.id.toLowerCase()))
          );
          const backupId = matchedResource?.id ?? scenario.resources[1]?.id;
          const hazardSector =
            scenario.map.sectors.find((s) => s.isHazardZone)?.label ||
            'Hazard Zone';
          setState((prev) => ({
            ...prev,
            step: 4,
            isProcessing: false,
            processingMessage: '',
            siteStatus: 'RESOLVED',
            statusLabel: scenario.steps[4].statusLabel,
            showApprovalModal: false,
            resources: prev.resources.map((r) =>
              r.id === backupId
                ? { ...r, status: 'deployed', location: hazardSector }
                : r
            ),
          }));
          void hydrateAuditReport(incidentId, token);
        }
      } catch (err) {
        if (controller.signal.aborted || sessionEpochRef.current !== reqEpoch) {
          return;
        }
        handleApiFailure(err, 'HITL decision rejected');
      } finally {
        releaseRequestController(controller);
      }
    },
    [
      createRequestController,
      handleApiFailure,
      hydrateAuditReport,
      releaseRequestController,
      syncFromIncidentResponse,
    ]
  );

  const selectScenario = (scenarioOrId: ScenarioConfig | string) => {
    abortAllInFlightRequests();
    const nextScenario =
      typeof scenarioOrId === 'string'
        ? getScenarioById(scenarioOrId)
        : scenarioOrId;
    setActiveScenario(nextScenario);
    activeScenarioRef.current = nextScenario;
    setState(createInitialState(nextScenario));
    setLiveSession(createInitialLiveSession(nextScenario.id));
    setRbacBanner(null);
    setConnectionErrorBanner(
      engineModeRef.current === 'offline' && !isCheckingBackend
        ? BACKEND_OFFLINE_MESSAGE
        : null
    );
  };

  const startMission = () => {
    if (engineModeRef.current !== 'live') {
      void retryBackendConnection();
    }
    setMissionStarted(true);
  };

  const returnToHome = () => {
    abortAllInFlightRequests();
    setMissionStarted(false);
    setState(createInitialState(activeScenarioRef.current));
    setLiveSession(createInitialLiveSession(activeScenarioRef.current.id));
    setRbacBanner(null);
    setConnectionErrorBanner(
      engineModeRef.current === 'offline' && !isCheckingBackend
        ? BACKEND_OFFLINE_MESSAGE
        : null
    );
  };

  const resetSimulation = () => {
    abortAllInFlightRequests();
    setRbacBanner(null);
    setConnectionErrorBanner(
      engineModeRef.current === 'offline' && !isCheckingBackend
        ? BACKEND_OFFLINE_MESSAGE
        : null
    );
    setState(createInitialState(activeScenarioRef.current));
    setLiveSession(createInitialLiveSession(activeScenarioRef.current.id));
    if (engineModeRef.current === 'live') {
      setSessionNonce((n) => n + 1);
    } else {
      void retryBackendConnection();
    }
  };

  const runLiveStepTransition = async (targetStep: number) => {
    const reqEpoch = sessionEpochRef.current;
    if (liveInitPromiseRef.current) {
      await liveInitPromiseRef.current;
    }
    if (sessionEpochRef.current !== reqEpoch) {
      return;
    }
    const scenario = activeScenarioRef.current;
    const incidentId = liveSessionRef.current.incidentId;
    const token = authTokenRef.current;

    if (targetStep === 1) {
      if (!incidentId || !token) {
        return;
      }
      const controller = createRequestController();
      workflowPhaseRef.current = 'triggered';
      setRbacBanner(null);
      setState((prev) => ({
        ...prev,
        isProcessing: true,
        processingMessage: 'Running crisis risk assessment...',
      }));
      try {
        const res = await triggerIncident(
          token,
          incidentId,
          { blocked_points: [] },
          { signal: controller.signal }
        );
        if (
          controller.signal.aborted ||
          sessionEpochRef.current !== reqEpoch ||
          liveSessionRef.current.incidentId !== incidentId
        ) {
          return;
        }
        syncFromIncidentResponse(res);
        setState((prev) => ({
          ...prev,
          step: 1,
          isProcessing: false,
          processingMessage: '',
          siteStatus: 'INCIDENT',
          statusLabel: scenario.steps[1].statusLabel,
        }));
      } catch (err) {
        if (controller.signal.aborted || sessionEpochRef.current !== reqEpoch) {
          return;
        }
        workflowPhaseRef.current = 'idle';
        handleApiFailure(err, 'Trigger blocked');
      } finally {
        releaseRequestController(controller);
      }
      return;
    }

    if (targetStep === 2) {
      const primaryId = scenario.resources[0]?.id;
      const rescueId = scenario.resources[2]?.id;
      const activeLabel =
        liveSessionRef.current.livePrimaryRouteLabel ||
        scenario.map.primaryRoute.label;
      setState((prev) => ({
        ...prev,
        step: 2,
        isProcessing: false,
        processingMessage: '',
        siteStatus: scenario.steps[2].siteStatus,
        statusLabel: scenario.steps[2].statusLabel,
        resources: prev.resources.map((r) =>
          r.id === primaryId || r.id === rescueId
            ? { ...r, status: 'en_route', location: activeLabel }
            : r
        ),
        visibleLogs: [
          ...prev.visibleLogs,
          {
            id: `deploy-primary-${Date.now()}`,
            timestamp: formatClockTime(),
            level: 'resource',
            source: 'FLEET DISPATCH // PRIMARY UNIT',
            message: `Primary rescue unit deployed along ${activeLabel}. Click [BLOCK ROAD / ADD HAZARD] or use the action bar to test dynamic rerouting.`,
            step: 2,
            kind: 'system',
            agentName: 'FleetDispatcher',
          },
        ],
      }));
      return;
    }

    if (targetStep === 3) {
      const routePath =
        liveSessionRef.current.livePrimaryRoute || scenario.map.primaryRoute.path;
      const targetPos =
        polylineMidpoint(routePath) || scenario.map.blockingVehicle.crashPosition;
      const presetRadius = scenario.id === 'flood-response' ? 500 : 120;
      await injectLiveBlockage(
        targetPos[0],
        targetPos[1],
        presetRadius,
        scenario.map.blockingVehicle.crashTooltipTitle ||
          'Cascading Corridor Failure'
      );
      return;
    }

    if (targetStep === 4) {
      await submitLiveHitlDecision(
        'approve',
        liveSessionRef.current.lastDecisionNote ||
          'Commander authorized emergency bypass override.'
      );
    }
  };

  const goToStep = (targetStep: number) => {
    if (engineModeRef.current !== 'live') {
      setConnectionErrorBanner(BACKEND_OFFLINE_MESSAGE);
      void retryBackendConnection();
      return;
    }
    void runLiveStepTransition(targetStep);
  };

  const nextStep = () => {
    if (stateRef.current.step < 4) {
      goToStep(stateRef.current.step + 1);
    }
  };

  const openApprovalModal = () =>
    setState((prev) => ({ ...prev, showApprovalModal: true }));
  const closeApprovalModal = () =>
    setState((prev) => ({ ...prev, showApprovalModal: false }));
  const openImpactReport = () =>
    setState((prev) => ({ ...prev, showImpactReport: true }));
  const closeImpactReport = () =>
    setState((prev) => ({ ...prev, showImpactReport: false }));

  return (
    <SimContext.Provider
      value={{
        state,
        activeScenario,
        missionStarted,
        engineMode,
        isCheckingBackend,
        retryBackendConnection,
        llmProvider,
        authRole,
        liveSession,
        rbacBanner,
        clearRbacBanner,
        connectionErrorBanner,
        clearConnectionErrorBanner,
        switchRole,
        toggleHazardInjectMode,
        toggleCitizenPickMode,
        setPendingCitizenCoord,
        toggleAutoFeed,
        submitLiveCitizenReport,
        injectLiveBlockage,
        submitLiveHitlDecision,
        selectScenario,
        startMission,
        returnToHome,
        resetSimulation,
        goToStep,
        nextStep,
        visibleLogs: state.visibleLogs,
        openApprovalModal,
        closeApprovalModal,
        openImpactReport,
        closeImpactReport,
      }}
    >
      {children}
    </SimContext.Provider>
  );
}

export function useSimulation() {
  const context = useContext(SimContext);
  if (context === undefined) {
    throw new Error('useSimulation must be used within SimProvider');
  }
  return context;
}
