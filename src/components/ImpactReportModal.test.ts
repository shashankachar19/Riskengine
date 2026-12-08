import { describe, expect, it } from 'vitest';
import { buildAuditReportPrintHtml } from './ImpactReportModal';
import { getRiskEngineLogoSvgHtml } from './icons/SvgIcons';

const LEGACY_DUNE_HEXES = ['#cc9e4c', '#442c1b', '#6b2717', '#8b9ea5'];

describe('ImpactReportModal print PDF & SVG Stone palette output', () => {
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

  it('generates Stone palette audit PDF HTML and SVG emblem with zero legacy Dune browns', () => {
    const html = buildAuditReportPrintHtml(baseInput);
    const lowered = html.toLowerCase();

    for (const hex of LEGACY_DUNE_HEXES) {
      expect(lowered).not.toContain(hex);
    }
    expect(lowered).toContain('#10b981');
    expect(lowered).toContain('#ecfdf5');
    expect(lowered).toContain('#047857');
    expect(html).toContain('Ambulance 1 - Backup Trauma');

    const logoSvg = getRiskEngineLogoSvgHtml(38).toLowerCase();
    for (const hex of LEGACY_DUNE_HEXES) {
      expect(logoSvg).not.toContain(hex);
    }
    expect(logoSvg).toContain('#10b981');
    expect(logoSvg).toContain('#34d399');
  });

  it('uses production audit heading in drill breakdown mode', () => {
    const html = buildAuditReportPrintHtml({
      ...baseInput,
      isLive: false,
    });
    expect(html).toContain('Operational Telemetry &amp; Performance Audit');
    expect(html).not.toContain('Simulation Parameters');
  });
});
