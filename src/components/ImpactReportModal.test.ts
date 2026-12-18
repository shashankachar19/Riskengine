import { describe, expect, it } from 'vitest';
import {
  buildAuditReportPrintHtml,
  formatExecutiveDuration,
  summarizeToolTracePlainEnglish,
} from './ImpactReportModal';
import { getRiskEngineLogoSvgHtml } from './icons/SvgIcons';

const FORBIDDEN_GREENS_AND_TEALS = [
  '#10b981',
  '#059669',
  '#047857',
  '#065f46',
  '#064e3b',
  '#34d399',
  '#6ee7b7',
  '#ecfdf5',
  '#d1fae5',
  '#a7f3d0',
  '#dcfce7',
  '#166534',
  '#86efac',
  '#16a34a',
  '#22c55e',
  '#15803d',
  'emerald-',
  'teal-',
  'cyan-',
  '#38bdf8',
];

const FORBIDDEN_CSS_COLOR_REGEX =
  /\b(?:bg|text|border|ring|from|to|via|fill|stroke)-(?:emerald|green|teal|cyan)-(?:\d{2,3}|[a-z]+)\b|(?:emerald|green|teal|cyan)-\d{2,3}/i;

describe('ImpactReportModal print PDF & SVG 5-color Dune palette output', () => {
  const baseInput = {
    scenarioName: 'Alpha-4 Open-Pit Slope Instability',
    locationName: 'Open-Pit Quarry Alpha-4',
    lat: 12.9716,
    lng: 77.5946,
    auditId: 'AUD-MINE-001',
    authority: 'DGMS',
    dateStr: '8 December 2026',
    timeStr: '12:00:00',
    piiRedactionsCount: 1,
    totalWorkers: 42,
    replanCount: 1,
    displayCoordTime: '4.50s',
    displayReplanTime: '1.25s',
    isLive: true,
    responderLabel: 'Ambulance 1 - Backup Trauma',
    routeLabel: 'Bravo-2 Haul Road Bypass',
    distanceKm: 2.34,
    etaSeconds: 185.0,
    blockedEdgesCount: 3,
    toolTraces: [],
    hitlDecisions: [
      {
        commander_id: 'COMMANDER',
        decision: 'reject_replan',
        commander_note: 'Ambulance 2 is stuck in traffic, make use of other resources which is available',
      },
      {
        commander_id: 'COMMANDER',
        decision: 'approve',
        commander_note: 'Authorized backup trauma unit',
      },
    ],
    metrics: [],
  };

  it('generates 5-color Dune audit PDF HTML and SVG emblem with zero emerald/green/teal', () => {
    const html = buildAuditReportPrintHtml(baseInput);
    const lowered = html.toLowerCase();

    for (const token of FORBIDDEN_GREENS_AND_TEALS) {
      expect(lowered).not.toContain(token);
    }
    expect(html).not.toMatch(FORBIDDEN_CSS_COLOR_REGEX);
    expect(lowered).toContain('#442c1b');
    expect(lowered).toContain('#f6efe2');
    expect(lowered).toContain('#cc9e4c');
    expect(lowered).toContain('#6b2717');
    expect(lowered).toContain('#8b9ea5');
    expect(html).toContain('Ambulance 1 - Backup Trauma');

    const logoSvg = getRiskEngineLogoSvgHtml(38).toLowerCase();
    for (const token of FORBIDDEN_GREENS_AND_TEALS) {
      expect(logoSvg).not.toContain(token);
    }
    expect(logoSvg).toContain('#442c1b');
    expect(logoSvg).toContain('#cc9e4c');
    expect(logoSvg).toContain('#8b9ea5');
  });

  it('uses production audit heading in drill breakdown mode', () => {
    const html = buildAuditReportPrintHtml({
      ...baseInput,
      isLive: false,
    });
    expect(html).toContain('Operational Telemetry &amp; Performance Audit');
    expect(html).not.toContain('Simulation Parameters');
  });

  it('renders Operational Dual-Clock Timeline separating AI_COMPUTE ms from FIELD_OPS timestamps without greens or emojis', () => {
    const html = buildAuditReportPrintHtml({
      ...baseInput,
      operationalTimeline: [
        {
          phase: 'ai_fleet_routing',
          offset_seconds: 0.28,
          label: 'AI Fleet & Road-Graph Solve',
          detail: 'Solved Festival City bypass cleanly.',
          source: 'AI_COMPUTE',
          measured_ai_ms: 14.8,
        },
        {
          phase: 'field_transit_arrival',
          offset_seconds: 665.0,
          label: 'On-Site Arrival at Hazard Sector',
          detail: 'Arrived via E44 detour.',
          source: 'FIELD_OPS',
          measured_ai_ms: null,
        },
      ],
    } as typeof baseInput);

    expect(html).toContain('Operational Dual-Clock Timeline');
    expect(html).toContain('AI COMPUTE');
    expect(html).toContain('14.8 ms');
    expect(html).toContain('FIELD OPS');
    expect(html).toContain('T+11:05');

    const lowered = html.toLowerCase();
    for (const token of FORBIDDEN_GREENS_AND_TEALS) {
      expect(lowered).not.toContain(token);
    }
    expect(html).not.toMatch(FORBIDDEN_CSS_COLOR_REGEX);
  });

  it('renders Citizen Intel & Corridor Clearance Broadcasts tables cleanly in Dune print PDF without forbidden colors', () => {
    const html = buildAuditReportPrintHtml({
      ...baseInput,
      citizenReports: [
        {
          report_id: 'CR-001',
          site_id: 'dubai-metro-blue',
          channel_source: 'RTA MADINATI',
          source_mode: 'manual',
          coord: [55.378, 25.192],
          snapped_coord: [55.3781, 25.1921],
          radius_m: 120,
          sanitized_report: 'Fuel truck breakdown near Creek ramp; caller [PII_PERSON_1].',
          reporter_contact_redacted: true,
          pii_redactions_count: 2,
          corridor_impacted: true,
          distance_to_route_m: 14.5,
          invalidated_edges_count: 3,
          impacted_road_names: ['Nad Al Hamar Rd'],
          status_label: 'CORRIDOR IMPACTED',
          hazard_type: 'debris',
          verified: true,
          confidence_score: 0.91,
          corroborating_signals: ['RTA Madinati Official Channel', 'Route Proximity <= 60m'],
          reported_at: '2026-12-09T14:32:00Z',
        },
        {
          report_id: 'CR-002',
          site_id: 'dubai-metro-blue',
          channel_source: 'DUBAI POLICE EYE',
          source_mode: 'manual',
          coord: [55.379, 25.193],
          snapped_coord: [55.3791, 25.1931],
          radius_m: 120,
          sanitized_report: 'Unconfirmed rumor near service lane.',
          reporter_contact_redacted: false,
          pii_redactions_count: 0,
          corridor_impacted: false,
          distance_to_route_m: 18.0,
          invalidated_edges_count: 0,
          impacted_road_names: [],
          hazard_type: 'structural_crack',
          verified: false,
          confidence_score: 0.58,
          corroborating_signals: ['Dubai Police Eye Verified Feed'],
          status_label: 'UNVERIFIED_NOISE',
          reported_at: '2026-12-09T14:32:30Z',
        },
      ],
      corridorClearance: {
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
            sector_name: 'Ras Al Khor Crossing',
            center_coord: [55.37, 25.2],
            radius_m: 650,
            junction_coord: [55.375, 25.195],
          },
        ],
        clearance_channels: [
          {
            channel_id: 'RTA_EC3_ITS',
            agency: 'Traffic Light Green Wave (RTA)',
            protocol: 'RTA ITS / EC3 SCATS Emergency Preemption (EVP)',
            target_scope: '12 signalized junctions',
            message: 'Priority emergency green phase active.',
            status: 'ACTIVE',
          },
        ],
        signal_preemptions_count: 12,
        signals_preempted: 12,
        dms_gantries_updated: 5,
        estimated_time_saved_s: 214,
        v2x_buffer_radius_m: 500,
        escort_dispatch_ref: 'ESC-DXB-001',
        agencies_notified: ['RTA_EC3', 'DUBAI_POLICE_TRAFFIC', 'DUBAI_CIVIL_DEFENCE', 'DCAS'],
        summary: 'Propagated clearance across 1 LAC sector.',
        dispatched_at: '2026-12-09T14:33:00Z',
      },
    } as typeof baseInput);

    expect(html).toContain('Citizen Reports');
    expect(html).toContain('RTA MADINATI');
    expect(html).toContain('DUBAI POLICE EYE');
    expect(html).toContain('VERIFIED · 91%');
    expect(html).toContain('UNVERIFIED NOISE · 58%');
    expect(html).toContain('Corridor Clearance Broadcasts');
    expect(html).toContain('Traffic Light Green Wave (RTA)');
    expect(html).toContain('LAC-4242-01');
    expect(html).toContain('Signals Preempted: 12');
    expect(html).toContain('Highway Signs: 5');
    expect(html).toContain('Est. Time Saved: ~3.6 min');
    expect(html).not.toContain('(~214s)');
    expect(html).toContain('ESC-DXB-001');
    expect(html).toContain('RTA_EC3');

    const lowered = html.toLowerCase();
    for (const token of FORBIDDEN_GREENS_AND_TEALS) {
      expect(lowered).not.toContain(token);
    }
    expect(html).not.toMatch(FORBIDDEN_CSS_COLOR_REGEX);
  });

  it('formats long durations and agent tool traces into plain-English executive copy', () => {
    expect(formatExecutiveDuration(1271.03)).toBe('21.2 min');
    expect(formatExecutiveDuration(185)).toBe('3.1 min');
    expect(formatExecutiveDuration(45)).toBe('45 sec');
    expect(formatExecutiveDuration(12.4)).toBe('12.4 sec');

    const summary = summarizeToolTracePlainEnglish({
      tool_name: 'compute_route',
      args_summary: 'site_id=dubai-metro-blue',
      result_summary: 'mode=ground, distance_km=18.14, eta_s=1271.03, blocked_edges=13',
    });
    expect(summary).toContain('18.14 km');
    expect(summary).toContain('13 blocked segment(s)');
    expect(summary).toContain('21.2 min drive');

    const mineClearanceSummary = summarizeToolTracePlainEnglish({
      tool_name: 'dispatch_corridor_clearance',
      args_summary: 'site_id=mine-crisis, unit=Mine Rescue Squad Alpha',
      result_summary: 'signals=4, dms=2, saved_s=95.0',
    });
    expect(mineClearanceSummary).toBe(
      'Cleared 4 haulage ramp checkpoint(s) and 2 pit dispatch signboard(s) (~1.6 min saved)'
    );

    const dubaiClearanceSummary = summarizeToolTracePlainEnglish({
      tool_name: 'dispatch_corridor_clearance',
      args_summary: 'site_id=dubai-metro-blue, unit=DCD Tunnel Rescue Unit 2',
      result_summary: 'signals=12, dms=5, saved_s=214.0',
    });
    expect(dubaiClearanceSummary).toBe(
      'Cleared 12 traffic signal(s) and 5 highway sign(s) (~3.6 min saved)'
    );

    const html = buildAuditReportPrintHtml({
      ...baseInput,
      toolTraces: [
        {
          agent_name: 'RouteNavigator',
          tool_name: 'compute_route',
          args_summary: 'site_id=dubai-metro-blue',
          result_summary: 'mode=ground, distance_km=18.14, eta_s=1271.03, blocked_edges=13',
          latency_ms: 42.3,
        },
      ],
      hitlDecisions: [
        {
          commander_id: 'commander-demo',
          decision: 'approve',
          commander_note: 'Commander authorized HITL-409 override.',
        },
      ],
    });
    expect(html).toContain('Verified AI Action Log');
    expect(html).toContain('Route Planner');
    expect(html).toContain('Calculated 18.14 km ground rescue route avoiding 13 blocked segment(s) (21.2 min drive)');
    expect(html).not.toContain('site_id=dubai-metro-blue');
    expect(html).not.toContain('eta_s=1271.03');
    expect(html).toContain('Commander Approval Log');
    expect(html).toContain('Commander approved the alternate rescue route.');
    expect(html).not.toContain('commander-demo');
    expect(html).not.toContain('HITL-409 Commander');
  });

  it('uses mine-specific clearance labels for mine-crisis, preserves Dubai/Teesta signal labels, and includes simulated-data disclosure', () => {
    const mineClearanceHtml = buildAuditReportPrintHtml({
      ...baseInput,
      siteId: 'mine-crisis',
      corridorClearance: {
        clearance_id: 'CLR-MINE01',
        site_id: 'mine-crisis',
        authority: 'DGMS',
        responder_unit: 'Mine Rescue Squad Alpha',
        route_id: 'ALT-EAST-01',
        lac_sectors: [
          {
            sector_id: 'SEC-1',
            lac_code: 'LAC-4045-01',
            cell_id: 'CELL-4045-101',
            sector_name: 'Pit Head Weighbridge Sector',
            center_coord: [76.548, 15.089],
            radius_m: 520,
            junction_coord: [76.546, 15.086],
          },
        ],
        clearance_channels: [
          {
            channel_id: 'MINE_VHF_TETRA',
            agency: 'Mine Pit Radio Haulage Halt (VHF/TETRA)',
            protocol: 'Pit Radio Emergency Halt Order',
            target_scope: '4 haulage ramp checkpoint(s)',
            message: 'ALL HAUL TRUCKS HALT & PULL CLEAR',
            status: 'ACTIVE',
          },
        ],
        signal_preemptions_count: 4,
        signals_preempted: 4,
        dms_gantries_updated: 2,
        estimated_time_saved_s: 60.0,
        v2x_buffer_radius_m: 450,
        escort_dispatch_ref: 'ESC-BLR-01',
        agencies_notified: ['DGMS_CONTROL', 'MINE_VHF_TETRA'],
        summary: '[DGMS] Cleared 4 haulage checkpoints and 2 pit signboards.',
        dispatched_at: '2026-12-17T12:00:00Z',
      },
    });

    expect(mineClearanceHtml).toContain('Haulage Checkpoints: 4');
    expect(mineClearanceHtml).toContain('Pit Signboards: 2');
    expect(mineClearanceHtml).toContain('4 Haulage Checkpoint(s)');
    expect(mineClearanceHtml).not.toContain('Signals Preempted:');
    expect(mineClearanceHtml).not.toContain('Highway Signs:');
    expect(mineClearanceHtml).toContain('Simulated Telemetry &amp; Agency Broadcasts');

    const dubaiClearanceHtml = buildAuditReportPrintHtml({
      ...baseInput,
      siteId: 'dubai-metro-blue',
      authority: 'RTA / Dubai Civil Defence (DCD)',
      corridorClearance: {
        clearance_id: 'CLR-DXB02',
        site_id: 'dubai-metro-blue',
        authority: 'RTA / Dubai Civil Defence (DCD)',
        responder_unit: 'DCD Tunnel Rescue Unit 2',
        route_id: 'ALT-DXB-02',
        lac_sectors: [
          {
            sector_id: 'SEC-1',
            lac_code: 'LAC-4242-01',
            cell_id: 'CELL-4242-101',
            sector_name: 'Festival City Approach Sector',
            center_coord: [55.365, 25.21],
            radius_m: 650,
            junction_coord: [55.369, 25.206],
          },
        ],
        clearance_channels: [],
        signal_preemptions_count: 10,
        signals_preempted: 10,
        dms_gantries_updated: 4,
        estimated_time_saved_s: 177.0,
        v2x_buffer_radius_m: 500,
        escort_dispatch_ref: 'ESC-DXB-02',
        agencies_notified: ['RTA_EC3'],
        summary: '[RTA] Preempted 10 signals.',
        dispatched_at: '2026-12-17T12:00:00Z',
      },
    });

    expect(dubaiClearanceHtml).toContain('Signals Preempted: 10');
    expect(dubaiClearanceHtml).toContain('Highway Signs: 4');
    expect(dubaiClearanceHtml).toContain('10 Signal Preemption(s)');
    expect(dubaiClearanceHtml).toContain('Simulated Telemetry &amp; Agency Broadcasts');
  });
});
