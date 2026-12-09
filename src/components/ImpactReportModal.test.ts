import { describe, expect, it } from 'vitest';
import { buildAuditReportPrintHtml } from './ImpactReportModal';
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
  'green-',
  'teal-',
];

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
  });
});
