import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { dubaiScenario, floodScenario, mineScenario } from '../scenarios';
import type { ScenarioConfig } from '../scenarios/types';

let mockEngineMode: 'live' | 'offline' = 'live';
let mockScenario: ScenarioConfig = dubaiScenario;

vi.mock('../store/SimContext', () => ({
  useSimulation: () => ({
    state: {
      step: 3,
      isProcessing: false,
      processingMessage: '',
      siteStatus: 'AWAITING_APPROVAL',
      statusLabel: 'HITL-409 REQUIRED',
      visibleLogs: [],
      resources: mockScenario.resources,
      showApprovalModal: true,
      showImpactReport: false,
    },
    activeScenario: mockScenario,
    closeApprovalModal: vi.fn(),
    engineMode: mockEngineMode,
    authRole: 'COMMANDER',
    liveSession: {
      incidentId: `inc-${mockScenario.id}`,
      tenantId: 'tenant-riskengine-live',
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
      liveResponderUnitLabel: 'Backup Unit',
      blockedEdgesCount: 3,
      injectedHazards: [],
      fleetManifest: [],
      addedResources: [],
      excludedUnits: [],
      avoidedCorridors: [],
      operationalTimeline: [],
      citizenReports: [],
      corridorClearance: null,
      liveProposal: {
        protocol_code: 'HITL-409',
        incident_id: `inc-${mockScenario.id}`,
        site_id: mockScenario.id,
        replan_count: 0,
        contingency_type: 'none',
        responder_unit_label: 'Backup Unit',
        proposal_summary: 'Bypass corridor computed pending HITL-409 authorization.',
        primary_vs_alternate_delta: {
          primary_status: 'BLOCKED',
          distance_delta_km: 0.9,
          eta_delta_seconds: 55.0,
          recommended_mode: 'ground',
          contingency_type: 'none',
          responder_unit_label: 'Backup Unit',
          safety_notes: 'Maintains standoff safety margin.',
        },
      },
      liveAuditReport: null,
      liveTelemetryReading: null,
      toolCallsCount: 4,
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
    submitLiveHitlDecision: vi.fn(),
    retryBackendConnection: vi.fn(),
    rbacBanner: null,
  }),
}));

import ApprovalModal from './ApprovalModal';

describe('ApprovalModal HITL-409 Reject & Replan visibility', () => {
  it.each([
    ['dubai-metro-blue', dubaiScenario],
    ['mine-crisis', mineScenario],
    ['flood-response', floodScenario],
  ])(
    'renders HITL-409 directive input, Reject & Replan, and Authorize buttons for %s in COMMANDER live mode',
    (_id, scenario) => {
      mockEngineMode = 'live';
      mockScenario = scenario;

      const html = renderToStaticMarkup(React.createElement(ApprovalModal));
      expect(html).toContain('SAFETY GATE HITL-409');
      expect(html).toContain('id="commander-directive-note"');
      expect(html).toContain('data-testid="reject-replan-btn"');
      expect(html).toContain('[ REJECT &amp; REPLAN ]');
      expect(html).toContain('data-testid="authorize-replan-btn"');
      expect(html).toContain('[ AUTHORIZE DYNAMIC REPLAN ]');
      expect(html).not.toContain('modal-backend-offline-alert');
    }
  );

  it('surfaces Backend Offline notice instead of hiding Reject & Replan in a silent offline demo', () => {
    mockEngineMode = 'offline';
    mockScenario = dubaiScenario;

    const html = renderToStaticMarkup(React.createElement(ApprovalModal));
    expect(html).toContain('Backend Offline — Start FastAPI on :8000');
    expect(html).toContain('id="commander-directive-note"');
    expect(html).toContain('data-testid="reject-replan-btn"');
    expect(html).toContain('data-testid="authorize-replan-btn"');
  });
});
