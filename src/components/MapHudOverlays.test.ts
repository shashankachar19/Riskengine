import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { dubaiScenario, floodScenario, mineScenario } from '../scenarios';
import type { ScenarioConfig } from '../scenarios/types';

let mockScenario: ScenarioConfig = mineScenario;

vi.mock('../store/SimContext', () => ({
  useSimulation: () => ({
    state: {
      step: 3,
      isProcessing: false,
      processingMessage: '',
      siteStatus: 'AWAITING_APPROVAL',
      statusLabel: 'Crisis Active — Approval Needed',
      visibleLogs: [],
      resources: mockScenario.resources,
      showApprovalModal: false,
      showImpactReport: false,
    },
    activeScenario: mockScenario,
    engineMode: 'live',
    authRole: 'COMMANDER',
    missionStarted: true,
    liveSession: {
      incidentId: `inc-${mockScenario.id}`,
      tenantId: 'tenant-1',
      siteId: mockScenario.id,
      backendStatus: 'AWAITING_APPROVAL',
      livePrimaryRoute: null,
      livePrimaryRouteLabel: null,
      livePrimaryDistanceKm: null,
      livePrimaryEtaSeconds: null,
      liveAlternateRoute: null,
      liveAlternateRouteLabel: null,
      liveAlternateDistanceKm: null,
      liveAlternateEtaSeconds: null,
      liveRouteMode: 'ground',
      liveContingencyType: 'none',
      liveResponderUnitLabel: 'Ambulance 1',
      blockedEdgesCount: 2,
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
      toolCallsCount: 2,
      piiRedactionsCount: 0,
      replanCount: 0,
      lastDecisionNote: '',
      isReplanning: false,
      isHazardInjectMode: false,
      isCitizenPickMode: false,
      autoFeedEnabled: false,
      pendingCitizenCoord: null,
      responseTimeSeconds: null,
      replanLatencySeconds: null,
      auditId: null,
    },
    toggleHazardInjectMode: vi.fn(),
    toggleCitizenPickMode: vi.fn(),
    setPendingCitizenCoord: vi.fn(),
    toggleAutoFeed: vi.fn(),
    submitLiveCitizenReport: vi.fn(),
  }),
}));

import MapHudOverlays, { MapLegendCard } from './MapHudOverlays';

describe('MapHudOverlays Legend & Plain-English Map Labels', () => {
  it('renders expanded Map Legend by default with 4 clear Dune keys and toggle button', () => {
    const html = renderToStaticMarkup(
      React.createElement(MapLegendCard, { isOpen: true, onToggle: vi.fn() })
    );
    expect(html).toContain('data-testid="map-legend-toggle-btn"');
    expect(html).toContain('Legend');
    expect(html).toContain('Active Rescue Route');
    expect(html).toContain('Blocked Road or Hazard');
    expect(html).toContain('Alert / Danger Zone');
    expect(html).toContain('Assigned Rescue Unit');
  });

  it('displays human-readable location headers instead of raw lat/lng coordinates across all 3 sites', () => {
    const renderHud = (scenario: ScenarioConfig, viewMode: '2d' | '3d') => {
      mockScenario = scenario;
      return renderToStaticMarkup(
        React.createElement(MapHudOverlays, {
          isNarrowMap: false,
          activeRoutePath: scenario.map.primaryRoute.path,
          isCitizenPopoverOpen: true,
          onSetCitizenPopoverOpen: vi.fn(),
          isPlaybackPaused: false,
          onTogglePlaybackPaused: vi.fn(),
          playbackSpeed: 1,
          onSetPlaybackSpeed: vi.fn(),
          viewMode,
        })
      );
    };

    const mineHtml = renderHud(mineScenario, '3d');
    expect(mineHtml).toContain('Ballari Iron Ore Mine — 3D View');
    expect(mineHtml).not.toContain('SYS.COORD');
    expect(mineHtml).toContain(
      'Submit a field or public report — AI verifies credibility before rerouting.'
    );
    expect(mineHtml).toContain('Active Rescue Route');

    expect(renderHud(dubaiScenario, '2d')).toContain('Dubai Creek Metro Corridor');
    expect(renderHud(floodScenario, '2d')).toContain('Teesta Valley Dam Zone');
  });
});
