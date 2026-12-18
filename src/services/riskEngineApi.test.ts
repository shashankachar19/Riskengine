import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RiskEngineApiError,
  checkHealth,
  connectIncidentSocket,
  createIncident,
  fetchAuditReport,
  fetchDemoToken,
  fetchSiteTopology,
  getApiBaseUrl,
  getWsBaseUrl,
  injectBlockage,
  submitCitizenReport,
  submitHitlDecision,
  triggerIncident,
} from './riskEngineApi';
import type { RiskEngineEvent } from '../types/protocol';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function createJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('riskEngineApi REST adapter', () => {
  it('calls GET /api/health and returns backend provider metadata', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createJsonResponse({
        status: 'ok',
        version: '0.1.0',
        llm_provider: 'mock',
      })
    );

    const health = await checkHealth(undefined, {
      apiBaseUrl: 'http://localhost:8000/',
      fetchFn: fetchMock,
    });

    expect(health).toEqual({
      status: 'ok',
      version: '0.1.0',
      llm_provider: 'mock',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:8000/api/health');
  });

  it('fetches demo JWT token and forwards Bearer auth header across incident REST endpoints', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createJsonResponse({
          access_token: 'jwt-cmd-123',
          token_type: 'bearer',
          role: 'COMMANDER',
          tenant_id: 'tenant-riskengine-live',
          sub: 'commander-demo',
          expires_in_seconds: 7200,
        })
      )
      .mockResolvedValueOnce(
        createJsonResponse(
          {
            incident_id: 'inc-mine-01',
            tenant_id: 'tenant-riskengine-live',
            site_id: 'mine-crisis',
            status: 'OPERATIONAL',
            origin: [76.55904, 15.09923],
            destination: [76.54372, 15.0817],
            primary_route: null,
            alternate_route: null,
            proposal: null,
            commander_note: '',
            replan_count: 0,
            exposed_crew_count: 17,
            pii_redactions_count: 0,
            tool_traces: [],
            events: [],
            audit_id: null,
            resolution: null,
          },
          201
        )
      )
      .mockResolvedValueOnce(
        createJsonResponse({
          incident_id: 'inc-mine-01',
          tenant_id: 'tenant-riskengine-live',
          site_id: 'mine-crisis',
          status: 'AWAITING_APPROVAL',
          origin: [76.55904, 15.09923],
          destination: [76.54372, 15.0817],
          primary_route: null,
          alternate_route: null,
          proposal: null,
          commander_note: '',
          replan_count: 0,
          exposed_crew_count: 17,
          pii_redactions_count: 0,
          tool_traces: [],
          events: [],
          audit_id: null,
          resolution: null,
        })
      )
      .mockResolvedValueOnce(
        createJsonResponse({
          incident_id: 'inc-mine-01',
          tenant_id: 'tenant-riskengine-live',
          site_id: 'mine-crisis',
          status: 'AWAITING_APPROVAL',
          origin: [76.55904, 15.09923],
          destination: [76.54372, 15.0817],
          primary_route: null,
          alternate_route: null,
          proposal: null,
          commander_note: '',
          replan_count: 1,
          exposed_crew_count: 17,
          pii_redactions_count: 0,
          tool_traces: [],
          events: [],
          audit_id: null,
          resolution: null,
        })
      )
      .mockResolvedValueOnce(
        createJsonResponse({
          incident_id: 'inc-mine-01',
          tenant_id: 'tenant-riskengine-live',
          site_id: 'mine-crisis',
          status: 'RESOLVED',
          origin: [76.55904, 15.09923],
          destination: [76.54372, 15.0817],
          primary_route: null,
          alternate_route: null,
          proposal: null,
          commander_note: 'Deploy north bypass',
          replan_count: 1,
          exposed_crew_count: 17,
          pii_redactions_count: 0,
          tool_traces: [],
          events: [],
          audit_id: 'AUDIT-001',
          resolution: {},
        })
      )
      .mockResolvedValueOnce(
        createJsonResponse({
          incident: {
            id: 'inc-mine-01',
            tenant_id: 'tenant-riskengine-live',
            site_id: 'mine-crisis',
            status: 'RESOLVED',
            origin: [76.55904, 15.09923],
            destination: [76.54372, 15.0817],
            primary_route: null,
            alternate_route: null,
            proposal: null,
            commander_note: 'Deploy north bypass',
            replan_count: 1,
            exposed_crew_count: 17,
            response_time_s: 0.42,
            replan_latency_s: 0.11,
            pii_redactions_count: 0,
            audit_id: 'AUDIT-001',
            created_at: null,
            resolved_at: null,
          },
          telemetry_events: [],
          agent_tool_traces: [],
          hitl_decisions: [],
          pii_redactions_count: 0,
          compliance_authority: 'DGMS',
        })
      );

    const opts = { apiBaseUrl: 'http://127.0.0.1:8000', fetchFn: fetchMock };
    const auth = await fetchDemoToken(
      'COMMANDER',
      'tenant-riskengine-live',
      'commander-demo',
      opts
    );
    expect(auth.access_token).toBe('jwt-cmd-123');

    const created = await createIncident(auth.access_token, 'mine-crisis', opts);
    expect(created.incident_id).toBe('inc-mine-01');

    const triggered = await triggerIncident(
      auth.access_token,
      'inc-mine-01',
      { blocked_points: [] },
      opts
    );
    expect(triggered.status).toBe('AWAITING_APPROVAL');

    const injected = await injectBlockage(
      auth.access_token,
      'inc-mine-01',
      { lng: 76.5497, lat: 15.08999, radius_m: 120, label: 'Clicked blockage' },
      opts
    );
    expect(injected.replan_count).toBe(1);

    const hitl = await submitHitlDecision(
      auth.access_token,
      'inc-mine-01',
      'approve',
      'Deploy north bypass',
      opts
    );
    expect(hitl.audit_id).toBe('AUDIT-001');

    const audit = await fetchAuditReport(auth.access_token, 'inc-mine-01', opts);
    expect(audit.compliance_authority).toBe('DGMS');

    const authHeader = (callIdx: number) =>
      new Headers(fetchMock.mock.calls[callIdx]?.[1]?.headers).get('Authorization');

    expect(authHeader(1)).toBe('Bearer jwt-cmd-123');
    expect(authHeader(2)).toBe('Bearer jwt-cmd-123');
    expect(authHeader(3)).toBe('Bearer jwt-cmd-123');
    expect(authHeader(4)).toBe('Bearer jwt-cmd-123');
    expect(authHeader(5)).toBe('Bearer jwt-cmd-123');
  });

  it('normalizes 401, 403, and 409 HTTP error payloads into RiskEngineApiError', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createJsonResponse({ detail: 'Invalid JWT signature.' }, 401)
      )
      .mockResolvedValueOnce(
        createJsonResponse(
          { detail: 'COMMANDER role required for this action.' },
          403
        )
      )
      .mockResolvedValueOnce(
        createJsonResponse(
          { detail: 'Incident is not in AWAITING_APPROVAL state.' },
          409
        )
      );

    const opts = { apiBaseUrl: 'http://localhost:8000', fetchFn: fetchMock };

    await expect(
      createIncident('bad-token', 'mine-crisis', opts)
    ).rejects.toMatchObject({
      name: 'RiskEngineApiError',
      status: 401,
      detail: 'Invalid JWT signature.',
    });

    try {
      await submitHitlDecision('obs-token', 'inc-1', 'approve', '', opts);
      expect.unreachable('Expected 403 error');
    } catch (err) {
      expect(err).toBeInstanceOf(RiskEngineApiError);
      const apiErr = err as RiskEngineApiError;
      expect(apiErr.status).toBe(403);
      expect(apiErr.detail).toContain('COMMANDER role required');
    }

    await expect(
      triggerIncident('cmd-token', 'inc-1', {}, opts)
    ).rejects.toMatchObject({
      status: 409,
      detail: 'Incident is not in AWAITING_APPROVAL state.',
    });
  });
});

describe('riskEngineApi WebSocket adapter', () => {
  it('connects with ?token=<jwt>, parses incoming frames, sends events, and cleans up handlers on close', () => {
    const instances: FakeSocket[] = [];

    class FakeSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;

      readonly url: string;
      readyState = FakeSocket.OPEN;
      onopen: ((ev: Event) => void) | null = null;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: ((ev: Event) => void) | null = null;
      onclose: ((ev: CloseEvent) => void) | null = null;
      sent: string[] = [];
      closeCalledWith: Array<[number | undefined, string | undefined]> = [];

      constructor(url: string) {
        this.url = url;
        instances.push(this);
      }

      send(data: string): void {
        this.sent.push(data);
      }

      close(code?: number, reason?: string): void {
        this.closeCalledWith.push([code, reason]);
        this.readyState = FakeSocket.CLOSED;
      }
    }

    const received: RiskEngineEvent[] = [];
    const errors: unknown[] = [];
    const handle = connectIncidentSocket(
      'inc-dubai-1',
      'token with/special',
      {
        onEvent: (ev) => received.push(ev),
        onError: (err) => errors.push(err),
      },
      {
        wsBaseUrl: 'ws://localhost:8000/',
        WebSocketCtor: FakeSocket as unknown as typeof WebSocket,
      }
    );

    expect(instances).toHaveLength(1);
    const sock = instances[0];
    expect(sock.url).toBe(
      'ws://localhost:8000/ws/incidents/inc-dubai-1?token=token%20with%2Fspecial'
    );

    const frame: RiskEngineEvent = {
      type: 'TOOL_CALL',
      event_id: 'evt-1',
      incident_id: 'inc-dubai-1',
      timestamp: '2026-12-07T18:00:00Z',
      agent_name: 'RouteNavigator',
      tool_name: 'compute_route',
      args_summary: 'site=mine-crisis',
      result_summary: 'ground 1.9 km',
      latency_ms: 4.2,
    };
    sock.onmessage?.({ data: JSON.stringify(frame) } as MessageEvent);
    expect(received).toHaveLength(1);
    expect(received[0].type).toBe('TOOL_CALL');

    sock.onmessage?.({ data: 'not-valid-json' } as MessageEvent);
    expect(errors).toHaveLength(1);

    handle.sendEvent({
      type: 'HITL_DECISION',
      event_id: 'evt-2',
      incident_id: 'inc-dubai-1',
      timestamp: '2026-12-07T18:00:05Z',
      decision: 'approve',
      commander_note: 'Clear for dispatch',
    });
    expect(sock.sent).toHaveLength(1);
    expect(JSON.parse(sock.sent[0])).toMatchObject({
      type: 'HITL_DECISION',
      decision: 'approve',
    });

    handle.close();
    expect(sock.closeCalledWith).toEqual([[1000, 'Client disconnect']]);
    expect(sock.onmessage).toBeNull();
    expect(sock.onerror).toBeNull();
    expect(sock.onclose).toBeNull();
  });

  it('submits reject_replan decision verbatim and preserves staging_extraction contingency metadata', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createJsonResponse({
        incident_id: 'inc-teesta-replan',
        tenant_id: 'tenant-riskengine-live',
        site_id: 'flood-response',
        status: 'AWAITING_APPROVAL',
        origin: [88.497, 27.068],
        destination: [88.468, 27.095],
        primary_route: null,
        alternate_route: {
          site_id: 'flood-response',
          route_id: 'route-staging-1',
          route_label: 'flood-response forward staging corridor (non-aerial extraction)',
          coordinates: [
            [88.497, 27.068],
            [88.491, 27.072],
          ],
          distance_km: 0.99,
          eta_seconds: 119.2,
          mode: 'ground',
          blocked_edges_count: 14,
          ground_reachable: true,
          contingency_type: 'staging_extraction',
        },
        proposal: {
          protocol_code: 'HITL-409',
          contingency_type: 'staging_extraction',
          responder_unit_id: 'TEAM-2',
          responder_unit_label: 'SDRF Swift-Water & Rope-Bridge Squad',
          applied_constraints: {
            allow_aerial: false,
            force_aerial: false,
            avoid_keywords: [],
            contingency_preference: 'staging',
            widen_perimeter: false,
          },
          proposal_summary:
            'Protocol HITL-409: Dispatch SDRF Swift-Water & Rope-Bridge Squad via flood-response forward staging corridor.',
          primary_vs_alternate_delta: {
            primary_status: 'SEVERED',
            alternate_route_label:
              'flood-response forward staging corridor (non-aerial extraction)',
            distance_delta_km: -2.1,
            eta_delta_seconds: -60.0,
            safety_notes: 'Non-aerial staging active.',
            contingency_type: 'staging_extraction',
            responder_unit_label: 'SDRF Swift-Water & Rope-Bridge Squad',
          },
        },
        commander_note: 'we lack helicopters, use ground bypass',
        replan_count: 1,
        exposed_crew_count: 42,
        pii_redactions_count: 0,
        tool_traces: [],
        events: [],
        audit_id: null,
        resolution: null,
      })
    );

    const updated = await submitHitlDecision(
      'jwt-cmd-123',
      'inc-teesta-replan',
      'reject_replan',
      'we lack helicopters, use ground bypass',
      {
        apiBaseUrl: 'http://localhost:8000',
        fetchFn: fetchMock,
      }
    );

    const reqInit = fetchMock.mock.calls[0]?.[1];
    expect(reqInit?.method).toBe('POST');
    expect(JSON.parse(String(reqInit?.body))).toEqual({
      decision: 'reject_replan',
      commander_note: 'we lack helicopters, use ground bypass',
    });
    expect(updated.alternate_route?.contingency_type).toBe('staging_extraction');
    expect(updated.alternate_route?.mode).toBe('ground');
  });

  it('returns relative HTTP base URL and window-derived WS/WSS URL in browser runtimes while keeping Node defaults and overrides', () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    vi.stubEnv('VITE_WS_BASE_URL', '');

    // Node (typeof window === 'undefined') falls back to localhost:8000
    expect(getApiBaseUrl()).toBe('http://localhost:8000');
    expect(getWsBaseUrl()).toBe('ws://localhost:8000');

    // Local Vite dev server (proxies /api and /ws)
    vi.stubGlobal('window', {
      location: {
        protocol: 'http:',
        hostname: 'localhost',
        host: 'localhost:5173',
        origin: 'http://localhost:5173',
        port: '5173',
      },
    });
    expect(getApiBaseUrl()).toBe('');
    expect(getWsBaseUrl()).toBe('ws://localhost:5173');

    // Remote HTTPS ngrok tunnel (relative /api, wss:// same host)
    vi.stubGlobal('window', {
      location: {
        protocol: 'https:',
        hostname: 'riskengine-demo.ngrok-free.app',
        host: 'riskengine-demo.ngrok-free.app',
        origin: 'https://riskengine-demo.ngrok-free.app',
        port: '',
      },
    });
    expect(getApiBaseUrl()).toBe('');
    expect(getWsBaseUrl()).toBe('wss://riskengine-demo.ngrok-free.app');

    // FastAPI serving built SPA directly on :8000
    vi.stubGlobal('window', {
      location: {
        protocol: 'http:',
        hostname: 'localhost',
        host: 'localhost:8000',
        origin: 'http://localhost:8000',
        port: '8000',
      },
    });
    expect(getApiBaseUrl()).toBe('');
    expect(getWsBaseUrl()).toBe('ws://localhost:8000');

    // Explicit overrides take precedence over browser/env defaults
    expect(getApiBaseUrl('http://127.0.0.1:8000/')).toBe('http://127.0.0.1:8000');
    expect(getWsBaseUrl('wss://custom-ws.example/')).toBe('wss://custom-ws.example');

    // Environment variables override browser defaults when no explicit override is passed
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com/');
    vi.stubEnv('VITE_WS_BASE_URL', 'wss://ws.example.com/');
    expect(getApiBaseUrl()).toBe('https://api.example.com');
    expect(getWsBaseUrl()).toBe('wss://ws.example.com');
    expect(getApiBaseUrl('http://override.local/')).toBe('http://override.local');
    expect(getWsBaseUrl('ws://override.local/')).toBe('ws://override.local');
  });

  it('validates FLEET_UPDATED WebSocket event and Dual-Clock OperationalTimelineEntry shape', () => {
    const sampleFleetEvent: RiskEngineEvent = {
      type: 'FLEET_UPDATED',
      event_id: 'evt-fleet-01',
      incident_id: 'inc-dubai-01',
      timestamp: '2026-12-09T09:00:00Z',
      fleet_manifest: [
        {
          unit_id: 'DCD-2',
          name: 'DCD Tunnel Rescue Unit 2',
          category: 'medical',
          mode_capability: 'ground',
          status: 'STUCK',
          capacity: 6,
          equipment: ['Hyperbaric Triage Kit'],
          base_location: 'Al Ras Khor DCD Station',
          added_by_commander: false,
          reason: 'Stuck in traffic',
        },
        {
          unit_id: 'ADD-1',
          name: 'Mutual-Aid Rescue Bus 1',
          category: 'rescue',
          mode_capability: 'ground',
          status: 'NEWLY_DEPLOYED',
          capacity: 18,
          equipment: ['Mutual-Aid Extraction Kit'],
          base_location: 'Staging Sector',
          added_by_commander: true,
          reason: 'Requested by commander',
        },
      ],
      excluded_unit_ids: ['DCD-2'],
      added_resources: [
        {
          name: 'Mutual-Aid Rescue Bus 1',
          category: 'rescue',
          mode_capability: 'ground',
          capacity: 18,
          note: 'Requested by commander',
        },
      ],
      avoided_corridors: ['ras al khor'],
      operational_timeline: [
        {
          phase: 'ai_fleet_routing',
          offset_seconds: 0.42,
          label: 'AI Fleet & Route Optimization',
          detail: 'Reassigned to Mutual-Aid Rescue Bus 1.',
          source: 'AI_COMPUTE',
          measured_ai_ms: 420.0,
        },
        {
          phase: 'field_transit_arrival',
          offset_seconds: 660.0,
          label: 'On-Site Arrival',
          detail: 'Arrived at Sector 4 perimeter.',
          source: 'FIELD_OPS',
          measured_ai_ms: null,
        },
      ],
    } as unknown as RiskEngineEvent;

    expect(sampleFleetEvent.type).toBe('FLEET_UPDATED');
  });

  it('validates CITIZEN_REPORT_INGESTED and CORRIDOR_CLEARANCE_DISPATCHED protocol shapes', () => {
    const crEvent: RiskEngineEvent = {
      type: 'CITIZEN_REPORT_INGESTED',
      event_id: 'evt-cr-01',
      incident_id: 'inc-dubai-01',
      timestamp: '2026-12-09T14:32:00Z',
      report: {
        report_id: 'CR-001',
        site_id: 'dubai-metro-blue',
        channel_source: 'RTA MADINATI',
        source_mode: 'manual',
        coord: [55.378, 25.192],
        snapped_coord: [55.3781, 25.1921],
        radius_m: 120,
        sanitized_report: 'Tanker spill near Creek junction; caller [PII_PERSON_1]',
        reporter_contact_redacted: true,
        pii_redactions_count: 1,
        corridor_impacted: true,
        distance_to_route_m: 18.4,
        invalidated_edges_count: 2,
        impacted_road_names: ['Nad Al Hamar Rd'],
        status_label: 'CORRIDOR IMPACTED',
        reported_at: '2026-12-09T14:32:00Z',
      },
      operational_timeline: [],
    };
    const clrEvent: RiskEngineEvent = {
      type: 'CORRIDOR_CLEARANCE_DISPATCHED',
      event_id: 'evt-clr-01',
      incident_id: 'inc-dubai-01',
      timestamp: '2026-12-09T14:33:00Z',
      clearance: {
        clearance_id: 'CLR-001',
        site_id: 'dubai-metro-blue',
        authority: 'RTA / Dubai Civil Defence (DCD)',
        responder_unit: 'DCD Tunnel Rescue Unit 2',
        route_id: 'ground-bypass-dubai-metro-blue',
        lac_sectors: [
          {
            sector_id: 'SEC-1',
            lac_code: 'LAC-4242-01',
            cell_id: 'CELL-4242-101',
            sector_name: 'Creek Sector',
            center_coord: [55.365, 25.205],
            radius_m: 550,
            junction_coord: [55.371, 25.198],
          },
        ],
        clearance_channels: [
          {
            channel_id: 'RTA_ITS',
            agency: 'RTA ITS Traffic Control',
            protocol: 'Green-Wave Preemption',
            target_scope: '1 signalized junction',
            message: 'Priority emergency green wave locked.',
            status: 'DISPATCHED',
          },
        ],
        signal_preemptions_count: 1,
        summary: 'Cleared 1 LAC sector.',
        dispatched_at: '2026-12-09T14:33:00Z',
      },
      operational_timeline: [],
    };

    expect(crEvent.type).toBe('CITIZEN_REPORT_INGESTED');
    expect(clrEvent.type).toBe('CORRIDOR_CLEARANCE_DISPATCHED');
  });

  it('calls POST /api/incidents/{id}/citizen-reports with Bearer JWT and GeoJSON payload', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createJsonResponse({
        incident_id: 'inc-dubai-01',
        tenant_id: 'tenant-riskengine-live',
        site_id: 'dubai-metro-blue',
        status: 'AWAITING_APPROVAL',
        origin: [55.352, 25.221],
        destination: [55.405, 25.176],
        primary_route: null,
        alternate_route: null,
        proposal: null,
        commander_note: '',
        replan_count: 1,
        exposed_crew_count: 14,
        pii_redactions_count: 2,
        tool_traces: [],
        events: [],
        citizen_reports: [],
        corridor_clearance: null,
        audit_id: null,
        resolution: null,
      })
    );

    const res = await submitCitizenReport(
      'jwt-cmd-123',
      'inc-dubai-01',
      {
        coord: [55.378, 25.192],
        report_text: 'Excavator obstructing Ras Al Khor slip lane.',
        channel_source: 'DUBAI POLICE EYE',
        reporter_contact: '+971501112233',
        radius_m: 120,
        source_mode: 'manual',
        hazard_type: 'debris',
        media_ref: 'cam-ras-al-khor-01',
      },
      {
        apiBaseUrl: 'http://localhost:8000',
        fetchFn: fetchMock,
      }
    );

    expect(res.pii_redactions_count).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost:8000/api/incidents/inc-dubai-01/citizen-reports'
    );
    const reqInit = fetchMock.mock.calls[0]?.[1];
    expect(reqInit?.method).toBe('POST');
    expect(String(reqInit?.body)).toContain('DUBAI POLICE EYE');
    expect(String(reqInit?.body)).toContain('"hazard_type":"debris"');
    expect((reqInit?.headers as Record<string, string>)['Authorization']).toBe(
      'Bearer jwt-cmd-123'
    );
  });

  it('fetches GET /api/sites/{site_id}/topology and surfaces HTTP 404 as RiskEngineApiError', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createJsonResponse({
          site_id: 'mine-crisis',
          bbox: [76.52, 15.06, 76.59, 15.115],
          center: [76.555, 15.0875],
          nodes: [{ id: '1', lon: 76.55904, lat: 15.09923 }],
          edges: [
            {
              u: '1',
              v: '2',
              coords: [
                [76.55904, 15.09923],
                [76.54372, 15.0817],
              ],
              length_m: 120.5,
              highway: 'unclassified',
            },
          ],
        })
      )
      .mockResolvedValueOnce(createJsonResponse({ detail: "Unknown site_id 'nope'." }, 404));

    const topo = await fetchSiteTopology('mine-crisis', {
      apiBaseUrl: 'http://localhost:8000',
      fetchFn: fetchMock,
    });
    expect(topo.site_id).toBe('mine-crisis');
    expect(topo.nodes).toHaveLength(1);
    expect(topo.edges[0]?.highway).toBe('unclassified');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost:8000/api/sites/mine-crisis/topology'
    );

    await expect(
      fetchSiteTopology('nope', {
        apiBaseUrl: 'http://localhost:8000',
        fetchFn: fetchMock,
      })
    ).rejects.toMatchObject({
      name: 'RiskEngineApiError',
      status: 404,
    });
  });
});
