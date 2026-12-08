import { describe, expect, it } from 'vitest';
import { buildAuditReportPrintHtml } from './ImpactReportModal';
import { getRiskEngineLogoSvgHtml } from './icons/SvgIcons';

const FORBIDDEN_DUNE_GREENS = [
  '#10b981',
  '#059669',
  '#047857',
  '#065f46',
  '#ecfdf5',
  '#a7f3d0',
  '#34d399',
  '#6ee7b7',
  '#dcfce7',
  '#166534',
  '#064e3b',
];

describe('ImpactReportModal print PDF & SVG theme outputs', () => {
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
    responderLabel: 'Ambulance 1 (Backup Trauma)',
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

  it('generates Dune audit PDF HTML and logo SVG using strictly the 5-color Dune palette with zero emerald greens', () => {
    const html = buildAuditReportPrintHtml({
      ...baseInput,
      theme: 'dune',
    });
    const lowered = html.toLowerCase();

    for (const hex of FORBIDDEN_DUNE_GREENS) {
      expect(lowered).not.toContain(hex);
    }
    expect(lowered).toContain('#cc9e4c');
    expect(lowered).toContain('#442c1b');
    expect(lowered).toContain('#6b2717');
    expect(lowered).toContain('#8b9ea5');
    expect(html).toContain('Ambulance 1 (Backup Trauma)');

    const logoSvg = getRiskEngineLogoSvgHtml(38, 'dune').toLowerCase();
    for (const hex of FORBIDDEN_DUNE_GREENS) {
      expect(logoSvg).not.toContain(hex);
    }
  });

  it('preserves Stone palette emerald styling when Stone theme is active', () => {
    const html = buildAuditReportPrintHtml({
      ...baseInput,
      theme: 'stone',
    });
    expect(html.toLowerCase()).toContain('#10b981');
    expect(html.toLowerCase()).toContain('#ecfdf5');
  });
});
