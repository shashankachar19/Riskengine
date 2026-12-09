import { describe, expect, it } from 'vitest';
import { dubaiScenario } from '../scenarios/dubaiScenario';
import type { FleetUnitState } from '../types/protocol';
import { computeResourceCategoryState, formatOffsetClock } from './fleetSync';

describe('live fleet synchronization & Dual-Clock time formatting', () => {
  it('formats operational timeline field offsets as T+MM:SS consistently', () => {
    expect(formatOffsetClock(0)).toBe('T+00:00');
    expect(formatOffsetClock(45.4)).toBe('T+00:45');
    expect(formatOffsetClock(665.2)).toBe('T+11:05');
  });

  it('adjusts ResourcePanel category counts and status lists on NEWLY_DEPLOYED and STUCK mutations', () => {
    const manifest: FleetUnitState[] = [
      {
        unit_id: 'DCD-2',
        name: 'DCD Tunnel Rescue Unit 2',
        category: 'medical',
        mode_capability: 'ground',
        status: 'STUCK',
        capacity: 6,
        equipment: ['Hyperbaric Triage Kit'],
        base_location: 'Al Ras Khor DCD Station',
        added_by_commander: false,
        reason: 'Marked stuck by commander',
      },
      {
        unit_id: 'DCD-4',
        name: 'DCD Rapid Response Unit 4',
        category: 'rescue',
        mode_capability: 'ground',
        status: 'DISPATCHED',
        capacity: 5,
        equipment: ['Confined Space Gear'],
        base_location: 'Festival City Fire Point',
        added_by_commander: false,
        reason: 'Assigned to bypass',
      },
      {
        unit_id: 'CMD-ADD-1',
        name: 'DCD Rescue Van 1',
        category: 'rescue',
        mode_capability: 'ground',
        status: 'NEWLY_DEPLOYED',
        capacity: 6,
        equipment: ['Mutual-Aid Kit'],
        base_location: 'Forward Mutual-Aid Staging',
        added_by_commander: true,
        reason: 'Requested by commander',
      },
      {
        unit_id: 'CMD-ADD-2',
        name: 'DCD Rescue Van 2',
        category: 'rescue',
        mode_capability: 'ground',
        status: 'NEWLY_DEPLOYED',
        capacity: 6,
        equipment: ['Mutual-Aid Kit'],
        base_location: 'Forward Mutual-Aid Staging',
        added_by_commander: true,
        reason: 'Requested by commander',
      },
    ];

    const medItem = dubaiScenario.resourcePanel.find((r) => r.id === 'ambulances')!;
    const rescueItem = dubaiScenario.resourcePanel.find((r) => r.id === 'dcd-confined')!;
    const personnelItem = dubaiScenario.resourcePanel.find((r) => r.id === 'personnel')!;

    const medSync = computeResourceCategoryState(medItem, manifest, true, 3);
    expect(medSync.displayCount).toBe(1); // 2 baseline - 1 STUCK (DCD-2)
    expect(medSync.stuckUnits.map((u) => u.unit_id)).toEqual(['DCD-2']);
    expect(medSync.newlyDeployedUnits).toEqual([]);

    const rescueSync = computeResourceCategoryState(rescueItem, manifest, true, 3);
    expect(rescueSync.displayCount).toBe(4); // 2 baseline + 2 NEWLY_DEPLOYED vans
    expect(rescueSync.newlyDeployedUnits).toHaveLength(2);

    const personnelSync = computeResourceCategoryState(personnelItem, manifest, true, 3);
    expect(personnelSync.displayCount).toBe(52);
  });
});
