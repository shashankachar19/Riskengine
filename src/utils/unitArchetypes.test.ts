import { describe, expect, it } from 'vitest';
import {
  ALL_UNIT_ARCHETYPES,
  getArchetypeMeta,
  resolveUnitArchetype,
} from './unitArchetypes';

describe('unitArchetypes classification across all 3 scenarios', () => {
  it('maps every canonical transport/service archetype cleanly including compound phrases', () => {
    expect(resolveUnitArchetype('Ambulance 2', 'medical', 'AMB-2')).toBe('ambulance');
    expect(resolveUnitArchetype('DCD HazMat Squad', 'rescue', 'DCD-HAZ-1')).toBe('fire_truck');
    expect(resolveUnitArchetype('Fire Engine 4', undefined, 'FE-4')).toBe('fire_truck');
    expect(resolveUnitArchetype('RTA Extraction Bus', 'ground', 'RTA-BUS-1')).toBe('extraction_bus');
    expect(resolveUnitArchetype('Crew Carrier Shuttle', undefined, 'BUS-2')).toBe('extraction_bus');
    expect(resolveUnitArchetype('Air Ambulance 1', 'medical', 'AIR-1')).toBe('helicopter');
    expect(resolveUnitArchetype('Teesta Rescue Chopper', 'aerial', 'HELI-2')).toBe('helicopter');
    expect(resolveUnitArchetype('Supply Drone Alpha', 'aerial', 'UAV-1')).toBe('drone');
    expect(resolveUnitArchetype('Recon Quadcopter', undefined, 'DRN-9')).toBe('drone');
    expect(resolveUnitArchetype('Heavy Crane Unit', 'heavy', 'CRN-1')).toBe('heavy_recovery');
    expect(resolveUnitArchetype('CAT Recovery Excavator', undefined, 'EXC-2')).toBe('heavy_recovery');
    expect(resolveUnitArchetype('Mobile Dewatering Pump', 'utility', 'PMP-1')).toBe('utility_pump');
    expect(resolveUnitArchetype('Water Tanker Truck', undefined, 'TNK-3')).toBe('utility_pump');
    expect(resolveUnitArchetype('Inflatable Rescue Boat', 'water', 'RIB-1')).toBe('rescue_boat');
    expect(resolveUnitArchetype('Amphibious Raft Craft', undefined, 'BOAT-2')).toBe('rescue_boat');
  });

  it('provides distinct metadata flags and marker icons for all 8 archetypes', () => {
    const markerIcons = new Set<string>();
    for (const archetype of ALL_UNIT_ARCHETYPES) {
      const meta = getArchetypeMeta(archetype);
      expect(meta.archetype).toBe(archetype);
      expect(meta.label.length).toBeGreaterThan(3);
      markerIcons.add(meta.markerIcon);
    }
    expect(markerIcons.size).toBe(8);
    expect(getArchetypeMeta('helicopter').isAerial).toBe(true);
    expect(getArchetypeMeta('drone').isAerial).toBe(true);
    expect(getArchetypeMeta('rescue_boat').isWatercraft).toBe(true);
    expect(getArchetypeMeta('ambulance').isAerial).toBe(false);
  });

  it('falls back safely on coarse category hints and empty inputs', () => {
    expect(resolveUnitArchetype(undefined, undefined, undefined)).toBe('ambulance');
    expect(resolveUnitArchetype('Support Alpha', 'heavy', 'SUP-1')).toBe('heavy_recovery');
    expect(resolveUnitArchetype('Team Bravo', 'aerial', 'TM-2')).toBe('helicopter');
  });
});
