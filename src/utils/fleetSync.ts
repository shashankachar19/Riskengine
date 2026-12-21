import type { ResourcePanelItem } from '../scenarios/types';
import type { FleetUnitState } from '../types/protocol';

export interface ResourceCategorySyncState {
  displayCount: number;
  newlyDeployedUnits: FleetUnitState[];
  stuckUnits: FleetUnitState[];
  dispatchedUnits: FleetUnitState[];
  availableUnits: FleetUnitState[];
  badgeColorClass: string;
  hasAddedBadge: boolean;
  dynamicNote: string;
}

export function formatOffsetClock(offsetSeconds: number): string {
  const safeSeconds = Math.max(0, Math.round(offsetSeconds));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `T+${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeResourceCategoryState(
  item: ResourcePanelItem,
  fleetManifest: FleetUnitState[],
  isLive: boolean,
  step: number
): ResourceCategorySyncState {
  if (
    isLive &&
    fleetManifest.length > 0 &&
    item.category &&
    item.category !== 'personnel'
  ) {
    const categoryUnits = fleetManifest.filter(
      (unit) => unit.category === item.category
    );
    const newlyDeployedUnits = categoryUnits.filter(
      (unit) => unit.added_by_commander && unit.status !== 'STUCK'
    );
    const stuckUnits = categoryUnits.filter((unit) => unit.status === 'STUCK');
    const dispatchedUnits = categoryUnits.filter(
      (unit) => unit.status === 'DISPATCHED' && !unit.added_by_commander
    );
    const availableUnits = categoryUnits.filter(
      (unit) => unit.status === 'AVAILABLE'
    );
    const baseStuckCount = stuckUnits.filter(
      (unit) => !unit.added_by_commander
    ).length;

    const displayCount = Math.max(
      0,
      item.count + newlyDeployedUnits.length - baseStuckCount
    );

    let badgeColorClass = item.badgeColor;
    if (newlyDeployedUnits.length > 0) {
      badgeColorClass = 're-btn-accent';
    } else if (stuckUnits.length > 0) {
      badgeColorClass = 're-btn-danger';
    } else if (dispatchedUnits.length > 0) {
      badgeColorClass = 're-btn-warn';
    } else if (item.role === 'primary_responder' && step === 3) {
      badgeColorClass = 're-btn-danger';
    } else if (item.role === 'primary_responder' && step >= 2) {
      badgeColorClass = 're-btn-warn';
    }

    const parts: string[] = [];
    if (newlyDeployedUnits.length > 0) {
      parts.push(
        `+${newlyDeployedUnits.length} deployed (${newlyDeployedUnits.map((u) => u.name).join(', ')})`
      );
    }
    if (stuckUnits.length > 0) {
      parts.push(`${stuckUnits.length} stuck (${stuckUnits.map((u) => u.unit_id).join(', ')})`);
    }
    if (dispatchedUnits.length > 0) {
      parts.push(`${dispatchedUnits.map((u) => u.name).join(', ')} active on corridor`);
    }

    return {
      displayCount,
      newlyDeployedUnits,
      stuckUnits,
      dispatchedUnits,
      availableUnits,
      badgeColorClass,
      hasAddedBadge: newlyDeployedUnits.length > 0,
      dynamicNote: parts.length > 0 ? parts.join(' · ') : item.tooltipDescription,
    };
  }

  let displayCount = item.count;
  let badgeColorClass = item.badgeColor;
  let dynamicNote = item.tooltipDescription;

  if (item.role === 'primary_responder') {
    displayCount = step >= 4 ? 0 : step >= 2 ? 1 : item.count;
    badgeColorClass =
      step === 3 ? 're-btn-danger' : step >= 2 ? 're-btn-warn' : item.badgeColor;
    if (step === 0) {
      dynamicNote = `${item.count} units available for dispatch`;
    } else if (step === 1) {
      dynamicNote = `${item.count} units on standby — awaiting orders`;
    } else if (step === 2) {
      dynamicNote = 'Primary unit en route; backup on standby';
    } else if (step === 3) {
      dynamicNote =
        'Primary unit BLOCKED by secondary incident; backup awaiting replan';
    } else if (step >= 4) {
      dynamicNote = 'Backup unit reached hazard zone — rescue active';
    }
  } else if (item.role === 'rescue_team') {
    displayCount = step >= 2 ? item.count - 1 : item.count;
    if (step >= 2) {
      dynamicNote = 'Team deployed to incident zone via primary route';
    }
  }

  return {
    displayCount,
    newlyDeployedUnits: [],
    stuckUnits: [],
    dispatchedUnits: [],
    availableUnits: [],
    badgeColorClass,
    hasAddedBadge: false,
    dynamicNote,
  };
}
