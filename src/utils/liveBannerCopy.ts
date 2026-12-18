import type { LiveSessionState, ScenarioConfig } from '../scenarios/types';
import type { FleetUnitState } from '../types/protocol';
import {
  formatDurationHuman,
  sanitizePlainEnglishDisplayText,
} from './plainEnglish';

const DEFAULT_EXPOSED_CREW: Record<string, number> = {
  'dubai-metro-blue': 14,
  'mine-crisis': 17,
  'flood-response': 24,
};

/**
 * Normalize corridor display labels consistently across HUD sentences and banners,
 * stripping internal scenario slug prefixes and turning generic route slugs into
 * clean natural-language phrases ('main rescue route' / 'alternate rescue route').
 */
export function formatCorridorDisplayLabel(
  _siteId: string,
  rawLabel: string | null | undefined,
  isAlternate: boolean
): string {
  const cleaned = (rawLabel ?? '')
    .replace(/^(?:MINE[-_]CRISIS|DUBAI[-_]METRO[-_]BLUE|FLOOD[-_]RESPONSE)\s+/i, '')
    .trim();

  if (!cleaned) {
    return isAlternate ? 'alternate rescue route' : 'main rescue route';
  }
  if (/^(?:PRIMARY RESCUE ROUTE|PRIMARY RESCUE CORRIDOR)$/i.test(cleaned)) {
    return 'main rescue route';
  }
  if (/^(?:ALTERNATE RESCUE ROUTE|ALTERNATE RESCUE CORRIDOR)$/i.test(cleaned)) {
    return 'alternate rescue route';
  }
  return sanitizePlainEnglishDisplayText(cleaned);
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
      bottomNavText: `Crisis active: ${exposed} personnel in ${telemetry.sectorId} need rescue.`,
      guidedTooltip: baseTooltip
        ? {
            ...baseTooltip,
            title: baseTooltip.title,
            text: `Alert reading: ${telemetry.readingValue} ${telemetry.unit}. ${exposed} crew members need evacuation.`,
          }
        : undefined,
    };
  }

  if (step === 2) {
    return {
      bottomNavText: `${scenario.map.primaryResponder.label} dispatched via ${primaryCorridor}.`,
      guidedTooltip: baseTooltip,
    };
  }

  if (step === 3) {
    const stuckSuffix =
      stuckUnits.length > 0
        ? ` (Unavailable: ${stuckUnits.map((u) => u.unit_id).join(', ')})`
        : '';
    const altEta =
      liveSession.liveAlternateEtaSeconds !== null
        ? ` (${formatDurationHuman(liveSession.liveAlternateEtaSeconds)} drive)`
        : '';
    return {
      bottomNavText: `${activeResponderLabel} ready via ${alternateCorridor}${altEta} — waiting for your approval.`,
      guidedTooltip: baseTooltip
        ? {
            ...baseTooltip,
            title: 'Road Blocked — Approval Needed',
            text: `${primaryCorridor} blocked${stuckSuffix}. AI proposes ${activeResponderLabel} via ${alternateCorridor}.`,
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
      ? 'Air Rescue Active'
      : isStaging
        ? 'Backup Staging Active'
        : baseTooltip?.title || 'Rescue Dispatched';

    return {
      bottomNavText: `Mission Complete: ${activeResponderLabel} routed via ${alternateCorridor}. All ${workersCount} crew safe.`,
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
