import type { LogEntry } from '../scenarios/types';

/**
 * Format raw seconds into concise plain-English units (`11.3 min` or `45 sec`).
 */
export function formatDurationHuman(
  seconds: number,
  options: { signed?: boolean } = {}
): string {
  const { signed = false } = options;
  if (!Number.isFinite(seconds)) return '0 sec';

  const abs = Math.abs(seconds);
  const signPrefix =
    seconds < -1e-6 ? '-' : signed && seconds > 1e-6 ? '+' : '';

  if (abs < 60) {
    if (abs < 0.05) return '0 sec';
    const rounded = Math.round(abs);
    if (Math.abs(abs - rounded) < 0.05) {
      return `${signPrefix}${rounded} sec`;
    }
    return `${signPrefix}${abs.toFixed(1)} sec`;
  }

  return `${signPrefix}${(abs / 60).toFixed(1)} min`;
}

/** Map canonical site IDs to clear location titles for map overlays (no raw lat/lng). */
export function getLocationHeaderLabel(
  siteId: string,
  viewMode: '2d' | '3d' = '2d'
): string {
  switch (siteId) {
    case 'mine-crisis':
      return viewMode === '3d'
        ? 'Ballari Iron Ore Mine — 3D View'
        : 'Ballari Iron Ore Mine — 2D Map';
    case 'dubai-metro-blue':
      return 'Dubai Creek Metro Corridor';
    case 'flood-response':
      return 'Teesta Valley Dam Zone';
    default:
      return 'Emergency Operations Map';
  }
}

/** Convert internal telecom LAC codes (e.g., LAC-4045-01) into plain-English map labels. */
export function formatPublicAlertZoneLabel(index: number): string {
  return `Public Alert Zone ${index + 1}`;
}

/** Map simulation workflow step & backend state into clear top-bar status text. */
export function formatClearStatusPill(
  step: number,
  siteStatus?: string
): string {
  if (step >= 4 || siteStatus === 'RESOLVED') {
    return 'Mission Complete';
  }
  if (step === 3 || siteStatus === 'AWAITING_APPROVAL') {
    return 'Crisis Active — Approval Needed';
  }
  if (step === 2) {
    return 'Rescue Dispatched';
  }
  if (
    step === 1 ||
    siteStatus === 'INCIDENT' ||
    siteStatus === 'SECONDARY_INCIDENT'
  ) {
    return 'Crisis Active';
  }
  return 'All Clear';
}

const AGENT_ROLE_LABELS: Record<string, string> = {
  Perception: 'Sensors & Alerts',
  RiskAnalyst: 'Risk Assessment',
  CitizenIntel: 'Public Reports',
  RouteNavigator: 'Route Planner',
  FleetDispatcher: 'Unit Dispatch',
  CorridorClearance: 'Traffic & Public Alerts',
  AuditSafety: 'Safety Check',
};

/** Resolve internal agent or event source tags into plain-English role names. */
export function getPlainAgentRole(
  agentName?: string,
  source?: string
): string {
  if (agentName && AGENT_ROLE_LABELS[agentName]) {
    return AGENT_ROLE_LABELS[agentName];
  }
  const src = (source ?? '').toUpperCase();
  if (
    src.includes('PERCEPTION') ||
    src.includes('GEO-SENSOR') ||
    src.includes('PIEZO') ||
    src.includes('RADAR-GAUGE')
  ) {
    return 'Sensors & Alerts';
  }
  if (src.includes('RISK')) return 'Risk Assessment';
  if (src.includes('CITIZEN')) return 'Public Reports';
  if (src.includes('ROUTE')) return 'Route Planner';
  if (src.includes('HITL') || src.includes('PROTOCOL') || src.includes('COMMANDER')) {
    return 'Commander Approval';
  }
  if (src.includes('CLEARANCE')) return 'Traffic & Public Alerts';
  if (src.includes('DISPATCH') || src.includes('FLEET')) return 'Unit Dispatch';
  if (src.includes('AUDIT') || src.includes('RESOLVED')) return 'Safety Check';
  return 'System Update';
}

export interface HumanizedActivityLog {
  roleLabel: string;
  headline: string;
  plainMessage: string;
  technicalDetail: string;
}

/**
 * Strip bracket prefixes, internal tokens, and raw seconds into crisp
 * 1–2 sentence executive entries for the right-hand Activity Log.
 */
export function humanizeActivityLog(log: LogEntry): HumanizedActivityLog {
  const roleLabel = getPlainAgentRole(log.agentName, log.source);
  const srcUpper = (log.source ?? '').toUpperCase();
  const rawMessage = log.message
    .replace(/^Protocol HITL-409:\s*/i, '')
    .replace(/^\[Agent:[^\]]+\]\s*/i, '')
    .trim();

  let headline = 'Status Update';
  let plainMessage = rawMessage;

  if (srcUpper.includes('TELEMETRY LINK') || srcUpper.includes('AUTH //')) {
    headline = 'System Ready';
    plainMessage = srcUpper.includes('AUTH //')
      ? `Signed in with ${log.source.split('//')[1]?.trim() || 'session'} permissions.`
      : 'Connected to the live dispatch engine and offline road network.';
  } else if (log.level === 'perception' || srcUpper.includes('SENSOR') || srcUpper.includes('PIEZO') || srcUpper.includes('RADAR')) {
    headline = 'Sensor Threshold Breached';
  } else if (srcUpper.includes('GUARDRAIL')) {
    headline = 'Unsafe Request Blocked';
  } else if (log.agentName === 'RiskAnalyst') {
    headline = 'Exposed Crew Count Checked';
  } else if (srcUpper.includes('ROUTE_COMPUTED')) {
    headline = 'Rescue Route Planned';
    const kmMatch = rawMessage.match(/([0-9.]+)\s*km/i);
    const etaMatch = rawMessage.match(/ETA\s*([0-9.]+)s/i);
    const routeName = rawMessage.split(':')[0]?.trim() || 'Bypass route';
    const distPart = kmMatch ? `${kmMatch[1]} km` : '';
    const etaPart = etaMatch
      ? formatDurationHuman(Number(etaMatch[1]))
      : '';
    const stats = [distPart, etaPart ? `${etaPart} estimated travel` : '']
      .filter(Boolean)
      .join(', ');
    plainMessage = stats
      ? `Selected ${routeName} (${stats}), steering clear of blocked road segments.`
      : rawMessage.replace(/\s*\(\d+\s*blocked edge\(s\) avoided\)\.?/i, '.');
  } else if (srcUpper.includes('FLEET_SYNC')) {
    headline = 'Rescue Units Updated';
    plainMessage = rawMessage
      .replace(/Marked STUCK:/gi, 'Unavailable:')
      .replace(/\s*\|\s*/g, '. ');
  } else if (srcUpper.includes('PROTOCOL // HITL')) {
    headline = 'Plan Ready for Approval';
    plainMessage = rawMessage
      .replace(/\s*\[[^\]]+edge\(s\) avoided\]\s*$/i, '')
      .trim();
  } else if (srcUpper.includes('HITL DECISION // APPROVE')) {
    headline = 'Commander Approved Plan';
  } else if (srcUpper.includes('HITL DECISION // REJECT')) {
    headline = 'New Route Requested';
  } else if (srcUpper.includes('DISPATCH CONFIRMED') || srcUpper.includes('FLEET DISPATCH')) {
    headline = 'Rescue Unit Dispatched';
    plainMessage = rawMessage
      .replace(/\s*\(COMMANDER\)/i, '')
      .replace(/onto route \S+/i, 'along the approved rescue route');
  } else if (srcUpper.includes('RESOLVED //')) {
    headline = 'All Personnel Accounted For';
    plainMessage = rawMessage.replace(
      /\(([0-9.]+)s cycle\)/i,
      (_m, s) => `(completed in ${formatDurationHuman(Number(s))})`
    );
  } else if (srcUpper.includes('CITIZEN') && !log.citizenReport) {
    headline = 'Public Report Received';
  } else if (log.agentName === 'RouteNavigator') {
    headline = srcUpper.includes('REPLAN')
      ? 'Recalculating Safe Bypass'
      : 'Evaluating Road Options';
  } else if (srcUpper.includes('ERROR') || srcUpper.includes('FAULT') || srcUpper.includes('HTTP ')) {
    headline = 'Action Not Permitted';
  }

  // Convert any remaining inline `+123.4s` / `185.0s` tokens outside ms into readable min/sec
  plainMessage = plainMessage.replace(
    /(?<![a-zA-Z0-9.])([0-9]+(?:\.[0-9]+)?)s\b(?!\s*\w)/g,
    (_full, numStr) => formatDurationHuman(Number(numStr))
  );

  const technicalParts: string[] = [log.source];
  if (log.agentName) technicalParts.push(`Agent: ${log.agentName}`);
  if (log.toolCall) {
    technicalParts.push(
      `Tool: ${log.toolCall.toolName} (${log.toolCall.latencyMs.toFixed(1)} ms)`,
      `Args: ${log.toolCall.argsSummary}`,
      `Result: ${log.toolCall.resultSummary}`
    );
  }

  return {
    roleLabel,
    headline,
    plainMessage,
    technicalDetail: technicalParts.join(' · '),
  };
}
