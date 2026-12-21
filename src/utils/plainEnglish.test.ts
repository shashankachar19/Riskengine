import { describe, expect, it } from 'vitest';
import {
  formatClearStatusPill,
  formatCleanRouteTitle,
  formatDurationHuman,
  formatPublicAlertZoneLabel,
  getLocationHeaderLabel,
  getPlainAgentRole,
  humanizeActivityLog,
  sanitizePlainEnglishDisplayText,
} from './plainEnglish';

describe('plainEnglish formatting & activity readability helpers', () => {
  it('converts raw seconds cleanly into min and sec strings', () => {
    expect(formatDurationHuman(675.8, { signed: true })).toBe('+11.3 min');
    expect(formatDurationHuman(319.6, { signed: true })).toBe('+5.3 min');
    expect(formatDurationHuman(-180, { signed: true })).toBe('-3.0 min');
    expect(formatDurationHuman(45)).toBe('45 sec');
    expect(formatDurationHuman(45, { signed: true })).toBe('+45 sec');
    expect(formatDurationHuman(12.4)).toBe('12.4 sec');
    expect(formatDurationHuman(0)).toBe('0 sec');
  });

  it('maps location headers, public alert zones, and clear top status labels', () => {
    expect(getLocationHeaderLabel('mine-crisis', '3d')).toBe(
      'Ballari Iron Ore Mine — 3D View'
    );
    expect(getLocationHeaderLabel('dubai-metro-blue')).toBe(
      'Dubai Creek Metro Corridor'
    );
    expect(getLocationHeaderLabel('flood-response')).toBe(
      'Teesta Valley Dam Zone'
    );
    expect(formatPublicAlertZoneLabel(0)).toBe('Public Alert Zone 1');
    expect(formatPublicAlertZoneLabel(2)).toBe('Public Alert Zone 3');

    expect(formatClearStatusPill(0, 'OPERATIONAL')).toBe('All Clear');
    expect(formatClearStatusPill(1, 'INCIDENT')).toBe('Crisis Active');
    expect(formatClearStatusPill(2, 'INCIDENT')).toBe('Rescue Dispatched');
    expect(formatClearStatusPill(3, 'AWAITING_APPROVAL')).toBe(
      'Crisis Active — Approval Needed'
    );
    expect(formatClearStatusPill(4, 'RESOLVED')).toBe('Mission Complete');
  });

  it('translates technical agent names, raw sensor IDs, and log lines into concise plain English', () => {
    expect(getPlainAgentRole('Perception')).toBe('Sensors');
    expect(getPlainAgentRole('RiskAnalyst')).toBe('Risk Check');
    expect(getPlainAgentRole('CitizenIntel')).toBe('Public Reports');
    expect(getPlainAgentRole('RouteNavigator')).toBe('Route Planner');
    expect(getPlainAgentRole('CorridorClearance')).toBe('Alerts');
    expect(getPlainAgentRole('AuditSafety')).toBe('Safety Check');

    expect(
      sanitizePlainEnglishDisplayText(
        'PIEZO-DUBAI-07 detected SALINE INGRESS BREACH and SABKHA PRESSURE spike; RouteNavigator reasoning over fleet manifest and commander directive...'
      )
    ).toBe(
      'Dubai Creek Flood Sensor detected Tunnel Flood Detected and Water Pressure spike; Checking available rescue units and safer bypass roads...'
    );
    expect(
      sanitizePlainEnglishDisplayText(
        'Commander authorized HITL-409 override. Dispatched via ALTERNATE RESCUE CORRIDOR.'
      )
    ).toBe('Commander approved the alternate rescue route. Dispatched via alternate rescue route.');
    expect(
      formatCleanRouteTitle('PRIMARY RESCUE CORRIDOR', false)
    ).toBe('Main Rescue Route');

    const routeLog = humanizeActivityLog({
      id: '1',
      timestamp: '12:01:00',
      level: 'routing',
      source: 'ROUTE_COMPUTED // GROUND',
      message: 'East Switchback Ramp: 4.25 km, ETA 675.8s (2 blocked edge(s) avoided).',
      step: 3,
      agentName: 'RouteNavigator',
    });
    expect(routeLog.roleLabel).toBe('Route Planner');
    expect(routeLog.headline).toBe('Rescue Route Planned');
    expect(routeLog.plainMessage).toContain('11.3 min estimated travel');
    expect(routeLog.plainMessage).not.toContain('675.8s');

    const scrubbed = sanitizePlainEnglishDisplayText(
      'GEO-SENSOR-402 and RADAR-GAUGE-09 flagged hydrostatic_pressure=16.2bar near blocked_point_76.536105_15.078102 for Rescue Boat 1 (CMD-ADD-1) on SKY CORRIDOR (AERIAL MULTIMODAL VECTOR) in mine-crisis — GUARDRAIL_BLOCKED: PROMPT_INJECTION UNVERIFIED_NOISE REJECT_REPLAN DGMS_CONTROL MINE_VHF_TETRA BALLARI_POLICE (route (avoiding 3 segments))'
    );
    expect(scrubbed).toContain('Slope Movement Radar');
    expect(scrubbed).toContain('Teesta River Gauge');
    expect(scrubbed).toContain('water pressure: 16.2bar');
    expect(scrubbed).toContain('blocked road point');
    expect(scrubbed).toContain('Aerial Rescue Route');
    expect(scrubbed).toContain('Ballari Iron Ore Mine');
    expect(scrubbed).toContain('Blocked by Safety Guardrail');
    expect(scrubbed).toContain('Unverified');
    expect(scrubbed).toContain('Replan Requested');
    expect(scrubbed).toContain('DGMS Mine Control');
    expect(scrubbed).toContain('Mine Radio Channel');
    expect(scrubbed).toContain('Ballari Police');
    expect(scrubbed).not.toContain('CMD-ADD-1');
    expect(scrubbed).not.toContain('mine-crisis');
    expect(scrubbed).not.toContain('(( ');
    expect(scrubbed).not.toContain('))');
  });
});
