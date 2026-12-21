import { describe, expect, it } from 'vitest';
import { dubaiScenario, floodScenario, mineScenario } from '../scenarios';
import type { LiveSessionState } from '../scenarios/types';
import {
  formatCorridorDisplayLabel,
  getLiveHudCopy,
  resolveLiveResponderState,
} from './liveBannerCopy';

function makeLiveSession(siteId: string, overrides: Partial<LiveSessionState> = {}): LiveSessionState {
  return {
    incidentId: 'inc-test-1',
    tenantId: 'tenant-1',
    siteId,
    backendStatus: 'RESOLVED',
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
    liveRouteMode: 'ground',
    liveContingencyType: 'none',
    liveResponderUnitLabel: null,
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
    toolCallsCount: 4,
    piiRedactionsCount: 0,
    replanCount: 1,
    lastDecisionNote: '',
    isReplanning: false,
    isHazardInjectMode: false,
    isCitizenPickMode: false,
    autoFeedEnabled: false,
    pendingCitizenCoord: null,
    responseTimeSeconds: 1.5,
    replanLatencySeconds: 0.4,
    auditId: 'AUD-TEST-1',
    ...overrides,
  };
}

describe('liveBannerCopy single-source-of-truth parity', () => {
  it('keeps top HUD banner, bottom bar, and STUCK exclusion consistent on mine-crisis after replanning', () => {
    const liveSession = makeLiveSession('mine-crisis', {
      livePrimaryRouteLabel: 'MINE-CRISIS PRIMARY RESCUE ROUTE',
      liveAlternateRouteLabel: 'ALTERNATE RESCUE CORRIDOR',
      liveResponderUnitLabel: 'Ambulance 1 - Backup Trauma',
      liveTelemetryReading: {
        sensorId: 'GEO-SENSOR-402',
        metricName: 'slope_displacement',
        readingValue: 12.4,
        unit: 'mm',
        thresholdValue: 10.0,
        severity: 'critical',
        sectorId: 'S4',
        exposedWorkersCount: 17,
      },
      fleetManifest: [
        {
          unit_id: 'AMB-2',
          name: 'Ambulance 2',
          category: 'medical',
          mode_capability: 'ground',
          status: 'STUCK',
          capacity: 4,
          equipment: [],
          base_location: 'Pit Head',
          added_by_commander: false,
          reason: 'Excluded',
        },
        {
          unit_id: 'MRS-ALPHA',
          name: 'Mine Rescue Squad Alpha',
          category: 'rescue',
          mode_capability: 'ground',
          status: 'STUCK',
          capacity: 8,
          equipment: [],
          base_location: 'Depot',
          added_by_commander: false,
          reason: 'Excluded',
        },
        {
          unit_id: 'AMB-1',
          name: 'Ambulance 1 - Backup Trauma',
          category: 'medical',
          mode_capability: 'ground',
          status: 'DISPATCHED',
          capacity: 4,
          equipment: [],
          base_location: 'Sector 2',
          added_by_commander: false,
          reason: 'Approved',
        },
      ],
    });

    const step4 = getLiveHudCopy({
      scenario: mineScenario,
      step: 4,
      isLive: true,
      liveSession,
    });
    expect(step4.guidedTooltip?.text).toBe(
      'Ambulance 1 - Backup Trauma cleared via alternate rescue route.'
    );
    expect(step4.bottomNavText).toBe(
      'Mission Complete: Ambulance 1 - Backup Trauma routed via alternate rescue route. All 17 crew safe.'
    );
    expect(step4.bottomNavText).not.toContain('Ambulance 2');

    const { activeResponderLabel, stuckUnits } = resolveLiveResponderState(
      mineScenario,
      liveSession
    );
    expect(activeResponderLabel).toBe('Ambulance 1 - Backup Trauma');
    expect(stuckUnits.map((u) => u.unit_id)).toEqual(['AMB-2', 'MRS-ALPHA']);

    const step3 = getLiveHudCopy({
      scenario: mineScenario,
      step: 3,
      isLive: true,
      liveSession,
    });
    expect(step3.guidedTooltip?.title).toBe('Road Blocked — Approval Needed');
    expect(step3.guidedTooltip?.text).toContain('AMB-2, MRS-ALPHA');
    expect(step3.guidedTooltip?.text).toContain('Ambulance 1 - Backup Trauma');
    expect(step3.bottomNavText).toContain('Ambulance 1 - Backup Trauma ready via alternate rescue route');
  });

  it('guarantees active unit is never included in STUCK markers even on conflicting snapshots', () => {
    const { stuckUnits } = resolveLiveResponderState(mineScenario, {
      liveResponderUnitLabel: 'Ambulance 2',
      liveProposal: {
        protocol_code: 'HITL-409',
        incident_id: 'inc-1',
        site_id: 'mine-crisis',
        replan_count: 1,
        contingency_type: 'none',
        selected_unit_id: 'AMB-2',
        selected_unit_name: 'Ambulance 2',
        proposal_summary: 'Protocol HITL-409: Ambulance 2',
        primary_vs_alternate_delta: {
          primary_status: 'BLOCKED',
          alternate_route_label: 'East Switchback Ramp',
          distance_delta_km: 1.2,
          eta_delta_seconds: 120,
          safety_notes: 'Safe',
        },
      },
      fleetManifest: [
        {
          unit_id: 'AMB-2',
          name: 'Ambulance 2',
          category: 'medical',
          mode_capability: 'ground',
          status: 'STUCK',
          capacity: 4,
          equipment: [],
          base_location: 'Pit Head',
          added_by_commander: false,
          reason: 'Stale',
        },
      ],
    });
    expect(stuckUnits).toEqual([]);
  });

  it('maintains top/bottom HUD parity across dubai-metro-blue and flood-response', () => {
    const dubaiCopy = getLiveHudCopy({
      scenario: dubaiScenario,
      step: 4,
      isLive: true,
      liveSession: makeLiveSession('dubai-metro-blue', {
        liveResponderUnitLabel: 'RTA Emergency Extraction Bus 1',
        liveAlternateRouteLabel: 'Al Wasl Bypass',
        liveTelemetryReading: {
          sensorId: 'PIEZO-DUBAI-07',
          metricName: 'hydrostatic_pressure',
          readingValue: 16.2,
          unit: 'bar',
          thresholdValue: 12,
          severity: 'critical',
          sectorId: 'S4',
          exposedWorkersCount: 14,
        },
      }),
    });
    expect(dubaiCopy.guidedTooltip?.text).toBe(
      'RTA Emergency Extraction Bus 1 cleared via Al Wasl Bypass.'
    );
    expect(dubaiCopy.bottomNavText).toBe(
      'Mission Complete: RTA Emergency Extraction Bus 1 routed via Al Wasl Bypass. All 14 crew safe.'
    );

    const floodCopy = getLiveHudCopy({
      scenario: floodScenario,
      step: 4,
      isLive: true,
      liveSession: makeLiveSession('flood-response', {
        liveResponderUnitLabel: 'NDRF Inflatable Boat & Bank Team',
        liveAlternateRouteLabel: 'NH310 North Valley Staging',
        liveRouteMode: 'ground',
        liveContingencyType: 'staging_extraction',
        liveTelemetryReading: {
          sensorId: 'RADAR-GAUGE-09',
          metricName: 'river_discharge',
          readingValue: 4820,
          unit: 'm3/s',
          thresholdValue: 3500,
          severity: 'critical',
          sectorId: 'S4',
          exposedWorkersCount: 24,
        },
      }),
    });
    expect(floodCopy.guidedTooltip?.title).toBe('Backup Staging Active');
    expect(floodCopy.guidedTooltip?.text).toBe(
      'NDRF Inflatable Boat & Bank Team cleared via NH310 North Valley Staging.'
    );
    expect(floodCopy.bottomNavText).toBe(
      'Mission Complete: NDRF Inflatable Boat & Bank Team routed via NH310 North Valley Staging. All 24 crew safe.'
    );
  });

  it('cleans raw scenario prefixes and caps corridor slugs from corridor labels', () => {
    expect(
      formatCorridorDisplayLabel('mine-crisis', 'MINE-CRISIS PRIMARY RESCUE ROUTE', false)
    ).toBe('main rescue route');
    expect(
      formatCorridorDisplayLabel('mine-crisis', 'East Switchback Emergency Ramp', true)
    ).toBe('East Switchback Emergency Ramp');
  });
});
