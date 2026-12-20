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

/**
 * Scrub internal telemetry IDs, agent names, ALL-CAPS corridor labels, and
 * technical jargon into calm plain English for end-user displays.
 */
export function sanitizePlainEnglishDisplayText(raw: string): string {
  return raw
    .replace(/^Protocol HITL-409:\s*/i, '')
    .replace(/^\[Agent:[^\]]+\]\s*/i, '')
    .replace(
      /^(?:TELEMETRY_BREACH|TELEMETRY_STREAM|CRITICAL EXPOSURE|CRITICAL INUNDATION|CORRIDOR FAILURE|COLLISION_ALERT|ROUTE SEVERED|PLAN INVALIDATED|HITL OVERRIDE GRANTED|STRUCTURAL_COLLAPSE):\s*/i,
      ''
    )
    .replace(/\bHITL-409 authorized\.\s*/gi, '')
    .replace(/Commander authorized HITL-409 override\.?/gi, 'Commander approved the alternate rescue route.')
    .replace(/\bProtocol HITL-409\b/gi, 'Approval Gate')
    .replace(/\bHITL-409\b/gi, 'commander approval')
    .replace(/\bcommander-demo\b/gi, 'Commander')
    .replace(/\bobserver-demo\b/gi, 'Observer')
    .replace(/\s*\(\s*CMD-ADD-\d+\s*\)/gi, '')
    .replace(/\bCMD-ADD-\d+\b/gi, 'added unit')
    .replace(
      /RouteNavigator reasoning over fleet manifest and commander directive(?:\.\.\.)?/gi,
      'Checking available rescue units and safer bypass roads...'
    )
    .replace(/\bRouteNavigator\b/g, 'Route Planner')
    .replace(/\bCorridorClearance\b/g, 'Alerts')
    .replace(/\bPIEZO-DUBAI-\d+\b/gi, 'Dubai Creek Flood Sensor')
    .replace(/\bGEO-SENSOR[-\s]*402\b/gi, 'Slope Movement Radar')
    .replace(/\bRADAR-GAUGE[-\s]*0?\d+\b/gi, 'Teesta River Gauge')
    .replace(/\bOBD-SENSOR HT1\b/gi, 'Haul Truck 1 Sensor')
    .replace(/\bhydrostatic_pressure\s*=/gi, 'water pressure: ')
    .replace(/\bslope_displacement\s*=/gi, 'slope movement: ')
    .replace(/\briver_discharge\s*=/gi, 'river flow: ')
    .replace(/\bblocked_point_[0-9._-]+\b/gi, 'blocked road point')
    .replace(/\[\s*-?\d+\.\d{3,}\s*,\s*-?\d+\.\d{3,}\s*\]/g, 'active hazard location')
    .replace(/(?<![\d.])-?\d{1,3}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}(?![\d.])/g, 'active hazard location')
    .replace(/\bSKY CORRIDOR\s*\(AERIAL MULTIMODAL VECTOR\)/gi, 'Aerial Rescue Route')
    .replace(/\b(?:FLOOD-RESPONSE|DUBAI-METRO-BLUE|MINE-CRISIS)\s+FORWARD STAGING CORRIDOR\s*\([^)]*\)/gi, 'Ground Staging Route')
    .replace(/\bmine-crisis\b/gi, 'Ballari Iron Ore Mine')
    .replace(/\bdubai-metro-blue\b/gi, 'Dubai Metro Blue Line')
    .replace(/\bflood-response\b/gi, 'Teesta Valley Dam')
    .replace(/\bGUARDRAIL_BLOCKED:\s*[A-Z_]+\b/gi, 'Blocked by Safety Guardrail')
    .replace(/\bUNVERIFIED_NOISE\b/gi, 'Unverified')
    .replace(/\bREJECT_REPLAN\b/gi, 'Replan Requested')
    .replace(/\bDGMS_MINE_CONTROL\b|\bDGMS_CONTROL\b/gi, 'DGMS Mine Control')
    .replace(/\bMINE_VHF_TETRA\b/gi, 'Mine Radio Channel')
    .replace(/\bBALLARI_POLICE(?:_LAC)?\b/gi, 'Ballari Police')
    .replace(/\bRTA_EC3_ITS\b/gi, 'RTA Traffic Control')
    .replace(/\bRTA_VMS_DMS\b/gi, 'RTA Highway Signs')
    .replace(/\bDUBAI_POLICE_DCAS\b/gi, 'Dubai Police & Ambulance')
    .replace(/\bTELECOM_LAC\b/gi, 'Mobile Alert Broadcast')
    .replace(/\bNDMA_SACHET_LAC\b/gi, 'NDMA Public Alerts')
    .replace(/\bERSS_DIAL_112\b/gi, 'Emergency Dial 112')
    .replace(/\bDDMA_VALLEY_PA\b/gi, 'Valley Public Sirens')
    .replace(/\b(?:PRIMARY RESCUE CORRIDOR|PRIMARY RESCUE ROUTE)\b/g, 'main rescue route')
    .replace(/\b(?:ALTERNATE RESCUE CORRIDOR|ALTERNATE RESCUE ROUTE)\b/g, 'alternate rescue route')
    .replace(/\((\d+)\s*EDGES?\s*AVOIDED\)/gi, (_m, n) => {
      const count = Number(n);
      return `(avoiding ${count} blocked road ${count === 1 ? 'segment' : 'segments'})`;
    })
    .replace(/\(\s*(\d+)\s*blocked edge\(s\) avoided\s*\)/gi, (_m, n) => {
      const count = Number(n);
      return `(avoiding ${count} blocked road ${count === 1 ? 'segment' : 'segments'})`;
    })
    .replace(/\b(\d+)\s*edge\(s\)\s*avoided\b/gi, (_m, n) => {
      const count = Number(n);
      return `avoiding ${count} blocked road ${count === 1 ? 'segment' : 'segments'}`;
    })
    .replace(/\((\d+)\s*PENALIZED\)/gi, '(avoiding previous route)')
    .replace(/\bSALINE INGRESS BREACH\b/gi, 'Tunnel Flood Detected')
    .replace(/\bSaline Ingress Breach\b/g, 'Tunnel Flood Detected')
    .replace(/\bsaline ingress\b/gi, 'tunnel flooding')
    .replace(/\bSaline Surge\b/gi, 'Flood Surge')
    .replace(/\bSabkha Hydrostatic Pressure\b/gi, 'Water Pressure')
    .replace(/\bSABKHA PRESSURE\b/gi, 'Water Pressure')
    .replace(/\bSabkha Pressure\b/g, 'Water Pressure')
    .replace(/\bsabkha subsidence\b/gi, 'ground subsidence')
    .replace(/\bsabkha settlement\b/gi, 'road subsidence')
    .replace(/\bsabkha\b/gi, 'groundwater')
    .replace(/\bSub-Creek TBM Cutting Face\b/gi, 'Sub-Creek Tunnel Face')
    .replace(/\bTBM chamber\b/gi, 'tunnel chamber')
    .replace(/\bTBM cutting face\b/gi, 'tunnel cutting face')
    .replace(/\bTBM\b/g, 'tunnel')
    .replace(/\(\s*([^()]+?)\s*\(([^()]+?)\)\s*\)/g, '($1 — $2)')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Format route pill titles cleanly for 2D/3D map labels without internal codes.
 */
export function formatCleanRouteTitle(
  raw: string | null | undefined,
  isAlternate: boolean,
  options: { blocked?: boolean; aerial?: boolean; staging?: boolean } = {}
): string {
  if (options.blocked) {
    return 'Blocked Main Route';
  }
  const stripped = (raw ?? '')
    .replace(/^(?:MINE[-_]CRISIS|DUBAI[-_]METRO[-_]BLUE|FLOOD[-_]RESPONSE)\s+/i, '')
    .trim();

  if (options.aerial) {
    if (
      !stripped ||
      /^(?:PRIMARY|ALTERNATE) RESCUE (?:ROUTE|CORRIDOR)$/i.test(stripped) ||
      /^SKY CORRIDOR\s*\(AERIAL MULTIMODAL VECTOR\)$/i.test(stripped)
    ) {
      return 'Aerial Rescue Route';
    }
    return `Air Rescue · ${sanitizePlainEnglishDisplayText(stripped)}`;
  }
  if (options.staging) {
    if (
      !stripped ||
      /^(?:PRIMARY|ALTERNATE) RESCUE (?:ROUTE|CORRIDOR)$/i.test(stripped) ||
      /^FORWARD STAGING CORRIDOR/i.test(stripped)
    ) {
      return 'Ground Staging Route';
    }
    return `Staging Route · ${sanitizePlainEnglishDisplayText(stripped)}`;
  }

  if (!stripped || /^(?:PRIMARY|ALTERNATE) RESCUE (?:ROUTE|CORRIDOR)$/i.test(stripped)) {
    return isAlternate ? 'Alternate Rescue Route' : 'Main Rescue Route';
  }
  if (/^BLUE-1\b/i.test(stripped)) {
    return 'Ras Al Khor E44 (Main Route)';
  }
  if (/^HYDRO-1\b/i.test(stripped)) {
    return 'Valley Dam Road (Main Route)';
  }
  return sanitizePlainEnglishDisplayText(stripped);
}

const AGENT_ROLE_LABELS: Record<string, string> = {
  Perception: 'Sensors',
  RiskAnalyst: 'Risk Check',
  CitizenIntel: 'Public Reports',
  RouteNavigator: 'Route Planner',
  FleetDispatcher: 'Dispatch',
  CorridorClearance: 'Alerts',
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
    src.includes('RADAR-GAUGE') ||
    src.includes('OBD-SENSOR')
  ) {
    return 'Sensors';
  }
  if (src.includes('RISK')) return 'Risk Check';
  if (src.includes('CITIZEN')) return 'Public Reports';
  if (src.includes('ROUTE')) return 'Route Planner';
  if (src.includes('HITL') || src.includes('PROTOCOL') || src.includes('COMMANDER')) {
    return 'Safety Check';
  }
  if (src.includes('CLEARANCE')) return 'Alerts';
  if (src.includes('DISPATCH') || src.includes('FLEET')) return 'Dispatch';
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
  const rawMessage = sanitizePlainEnglishDisplayText(log.message);

  let headline = 'Status Update';
  let plainMessage = rawMessage;

  if (srcUpper.includes('TELEMETRY LINK') || srcUpper.includes('AUTH //')) {
    headline = 'System Ready';
    plainMessage = srcUpper.includes('AUTH //')
      ? `Signed in with ${log.source.split('//')[1]?.trim() || 'session'} permissions.`
      : 'Connected to the live dispatch engine and road network.';
  } else if (log.level === 'perception' || srcUpper.includes('SENSOR') || srcUpper.includes('PIEZO') || srcUpper.includes('RADAR')) {
    headline = 'Sensor Alert';
  } else if (srcUpper.includes('GUARDRAIL')) {
    headline = 'Request Blocked';
  } else if (log.agentName === 'RiskAnalyst') {
    headline = 'Crew Safety Checked';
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
      ? 'Recalculating Bypass'
      : 'Checking Routes';
  } else if (srcUpper.includes('ERROR') || srcUpper.includes('FAULT') || srcUpper.includes('HTTP ')) {
    headline = 'Action Not Permitted';
  }

  // Convert any remaining inline `+123.4s` / `185.0s` tokens into readable min/sec (skip `/` units like m/s)
  plainMessage = plainMessage.replace(
    /(?<![a-zA-Z0-9./-])([0-9]+(?:\.[0-9]+)?)s\b(?!\s*\w)/g,
    (_full, numStr) => formatDurationHuman(Number(numStr))
  );

  plainMessage = sanitizePlainEnglishDisplayText(plainMessage);

  return {
    roleLabel,
    headline,
    plainMessage,
    technicalDetail: '',
  };
}
