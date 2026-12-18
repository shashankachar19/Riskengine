import type { LiveSessionState, ScenarioConfig } from '../scenarios/types';
import type { FleetUnitState } from '../types/protocol';

const DEFAULT_EXPOSED_CREW: Record<string, number> = {
  'dubai-metro-blue': 14,
  'mine-crisis': 17,
  'flood-response': 24,
};

/**
 * Normalize corridor display labels consistently across 2D/3D maps and HUD banners,
 * stripping internal scenario slug prefixes and normalizing Mine corridor wording.
 */
export function formatCorridorDisplayLabel(
  siteId: string,
  rawLabel: string | null | undefined,
  isAlternate: boolean
): string {
  const cleaned = (rawLabel ?? '')
    .replace(/^(?:MINE[-_]CRISIS|DUBAI[-_]METRO[-_]BLUE|FLOOD[-_]RESPONSE)\s+/i, '')
    .replace(/\bPRIMARY RESCUE ROUTE\b/i, 'PRIMARY RESCUE CORRIDOR')
    .replace(/\bALTERNATE RESCUE ROUTE\b/i, 'ALTERNATE RESCUE CORRIDOR')
    .trim();

  if (cleaned) return cleaned;
  if (siteId === 'mine-crisis') {
    return isAlternate ? 'ALTERNATE RESCUE CORRIDOR' : 'PRIMARY RESCUE CORRIDOR';
  }
  return isAlternate ? 'ALTERNATE RESCUE CORRIDOR' : 'PRIMARY RESCUE CORRIDOR';
}

export interface ResolvedLiveResponderState {
  activeUnitId: string | null;
  activeResponderLabel: string;
  stuckUnits: FleetUnitState[];
  newlyDeployedUnits: FleetUnitState[];
}

/**
 * Derive one canonical active responder and non-contradictory STUCK list from live backend state.
 * Guarantees the active approved/proposed unit never renders as STUCK on HUD or map markers.
 */
export function resolveLiveResponderState(
  scenario: ScenarioConfig,
  liveSession: Pick<
    LiveSessionState,
    'liveResponderUnitLabel' | 'liveProposal' | 'fleetManifest'
  >
): ResolvedLiveResponderState {
  const dispatchedUnit = liveSession.fleetManifest.find(
    (u) => u.status === 'DISPATCHED'
  );
  const activeUnitId =
    liveSession.liveProposal?.selected_unit_id ??
    dispatchedUnit?.unit_id ??
    null;

  const activeResponderLabel =
    liveSession.liveResponderUnitLabel ||
    liveSession.liveProposal?.selected_unit_name ||
    liveSession.liveProposal?.responder_unit_label ||
    dispatchedUnit?.name ||
    scenario.map.backupResponder.label;

  const activeIdNorm = (activeUnitId ?? '').trim().toLowerCase();
  const activeNameNorm = activeResponderLabel.trim().toLowerCase();

  const stuckUnits = liveSession.fleetManifest.filter(
    (u) =>
      u.status === 'STUCK' &&
      u.unit_id.trim().toLowerCase() !== activeIdNorm &&
      u.name.trim().toLowerCase() !== activeNameNorm
  );

  const newlyDeployedUnits = liveSession.fleetManifest.filter(
    (u) => u.added_by_commander && u.status !== 'STUCK'
  );

  return {
    activeUnitId,
    activeResponderLabel,
    stuckUnits,
    newlyDeployedUnits,
  };
}

export interface LiveHudCopyResult {
  bottomNavText: string;
  guidedTooltip: ScenarioConfig['map']['guidedTooltips'][number] | undefined;
}

/**
 * Single source of truth driving top MapHudOverlays banner & HoverBottomNav status bar
 * from live backend state so responder names and corridors never contradict each other.
 */
export function getLiveHudCopy(params: {
  scenario: ScenarioConfig;
  step: number;
  isLive: boolean;
  liveSession: LiveSessionState;
}): LiveHudCopyResult {
  const { scenario, step, isLive, liveSession } = params;
  const stepConfig = scenario.steps[step] || scenario.steps[0];
  const baseTooltip = scenario.map.guidedTooltips[step];

  if (!isLive) {
    return {
      bottomNavText: stepConfig.navText,
      guidedTooltip: baseTooltip,
    };
  }

  const telemetry = liveSession.liveTelemetryReading;
  const { activeResponderLabel, stuckUnits } = resolveLiveResponderState(
    scenario,
    liveSession
  );
  const primaryCorridor = formatCorridorDisplayLabel(
    scenario.id,
    liveSession.livePrimaryRouteLabel || scenario.map.primaryRoute.label,
    false
  );
  const alternateCorridor = formatCorridorDisplayLabel(
    scenario.id,
    liveSession.liveAlternateRouteLabel || scenario.map.alternateRoute.label,
    true
  );

  if (step === 1 && telemetry) {
    const exposed = telemetry.exposedWorkersCount;
    return {
      bottomNavText: `CRITICAL ALERT: ${telemetry.sensorId} at ${telemetry.readingValue} ${telemetry.unit}. ${exposed} personnel exposed in ${telemetry.sectorId}.`,
      guidedTooltip: baseTooltip
        ? {
            ...baseTooltip,
            text: `${telemetry.sensorId} breached at ${telemetry.readingValue} ${telemetry.unit} in ${telemetry.sectorId}. ${exposed} workers at risk.`,
          }
        : undefined,
    };
  }

  if (step === 2) {
    return {
      bottomNavText: `EVACUATION IN PROGRESS. ${scenario.map.primaryResponder.label} deployed via ${primaryCorridor}.`,
      guidedTooltip: baseTooltip,
    };
  }

  if (step === 3) {
    const stuckSuffix =
      stuckUnits.length > 0
        ? ` · Unavailable: ${stuckUnits.map((u) => u.unit_id).join(', ')}`
        : '';
    return {
      bottomNavText: liveSession.liveProposal?.proposal_summary || stepConfig.navText,
      guidedTooltip: baseTooltip
        ? {
            ...baseTooltip,
            text: `${primaryCorridor} obstructed${stuckSuffix}. Proposed: ${activeResponderLabel} via ${alternateCorridor}.`,
          }
        : undefined,
    };
  }

  if (step >= 4) {
    const workersCount =
      telemetry?.exposedWorkersCount ?? DEFAULT_EXPOSED_CREW[scenario.id] ?? 17;
    const isAerial =
      liveSession.liveRouteMode === 'aerial' ||
      liveSession.liveContingencyType === 'aerial_fallback';
    const isStaging = liveSession.liveContingencyType === 'staging_extraction';
    const resolvedTitle = isAerial
      ? 'Aerial Hoist Active'
      : isStaging
        ? 'Surface Staging Active'
        : baseTooltip?.title || 'Replan Executed';

    return {
      bottomNavText: `REPLAN SUCCESSFUL. ${activeResponderLabel} routed via ${alternateCorridor}. ${workersCount} crew extracted.`,
      guidedTooltip: baseTooltip
        ? {
            ...baseTooltip,
            title: resolvedTitle,
            text: `${activeResponderLabel} cleared via ${alternateCorridor}.`,
          }
        : undefined,
    };
  }

  return {
    bottomNavText: stepConfig.navText,
    guidedTooltip: baseTooltip,
  };
}
