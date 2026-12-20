import type { MarkerIconType } from '../components/icons/SvgIcons';

/** Canonical 8 emergency transport and service archetypes supported across all 3 scenarios. */
export type UnitArchetype =
  | 'ambulance'
  | 'fire_truck'
  | 'extraction_bus'
  | 'helicopter'
  | 'drone'
  | 'heavy_recovery'
  | 'utility_pump'
  | 'rescue_boat';

export const ALL_UNIT_ARCHETYPES: readonly UnitArchetype[] = [
  'ambulance',
  'fire_truck',
  'extraction_bus',
  'helicopter',
  'drone',
  'heavy_recovery',
  'utility_pump',
  'rescue_boat',
] as const;

export interface UnitArchetypeMeta {
  archetype: UnitArchetype;
  label: string;
  markerIcon: MarkerIconType;
  isAerial: boolean;
  isWatercraft: boolean;
  defaultBodyHex: string;
  defaultAccentHex: string;
}

const ARCHETYPE_META: Record<UnitArchetype, UnitArchetypeMeta> = {
  ambulance: {
    archetype: 'ambulance',
    label: 'Medical Ambulance',
    markerIcon: 'ambulance',
    isAerial: false,
    isWatercraft: false,
    defaultBodyHex: '#F6EFE2',
    defaultAccentHex: '#CC9E4C',
  },
  fire_truck: {
    archetype: 'fire_truck',
    label: 'Fire & Rescue Engine',
    markerIcon: 'fire_truck',
    isAerial: false,
    isWatercraft: false,
    defaultBodyHex: '#6B2717',
    defaultAccentHex: '#CC9E4C',
  },
  extraction_bus: {
    archetype: 'extraction_bus',
    label: 'Crew Extraction Bus',
    markerIcon: 'bus',
    isAerial: false,
    isWatercraft: false,
    defaultBodyHex: '#E0D0B6',
    defaultAccentHex: '#CC9E4C',
  },
  helicopter: {
    archetype: 'helicopter',
    label: 'Rescue Helicopter',
    markerIcon: 'helicopter',
    isAerial: true,
    isWatercraft: false,
    defaultBodyHex: '#8B9EA5',
    defaultAccentHex: '#CC9E4C',
  },
  drone: {
    archetype: 'drone',
    label: 'Recon / Supply Drone',
    markerIcon: 'drone',
    isAerial: true,
    isWatercraft: false,
    defaultBodyHex: '#442C1B',
    defaultAccentHex: '#CC9E4C',
  },
  heavy_recovery: {
    archetype: 'heavy_recovery',
    label: 'Heavy Recovery Rig',
    markerIcon: 'excavator',
    isAerial: false,
    isWatercraft: false,
    defaultBodyHex: '#CC9E4C',
    defaultAccentHex: '#442C1B',
  },
  utility_pump: {
    archetype: 'utility_pump',
    label: 'Utility / Dewatering Unit',
    markerIcon: 'pump',
    isAerial: false,
    isWatercraft: false,
    defaultBodyHex: '#8B9EA5',
    defaultAccentHex: '#CC9E4C',
  },
  rescue_boat: {
    archetype: 'rescue_boat',
    label: 'Rescue Boat / Craft',
    markerIcon: 'boat',
    isAerial: false,
    isWatercraft: true,
    defaultBodyHex: '#EFE4D0',
    defaultAccentHex: '#6B2717',
  },
};

/**
 * Return metadata (2D icon, aerial/water flags, Dune colors, label) for a unit archetype.
 */
export function getArchetypeMeta(archetype: UnitArchetype): UnitArchetypeMeta {
  return ARCHETYPE_META[archetype];
}

/**
 * Classify any fleet unit, commander-requested asset, or scenario icon hint into
 * one of the 8 canonical transport/service archetypes cleanly across all 3 scenarios.
 */
export function resolveUnitArchetype(
  unitName?: string | null,
  unitType?: string | null,
  unitId?: string | null
): UnitArchetype {
  const combined = `${unitName ?? ''} ${unitType ?? ''} ${unitId ?? ''}`
    .trim()
    .toLowerCase();

  if (!combined) return 'ambulance';

  // Priority order avoids misclassifying specific rigs (e.g., "air ambulance" -> helicopter,
  // "supply drone" -> drone, "hazmat rescue truck" -> fire_truck, "dewatering pump" -> utility_pump).
  if (/\b(drone|uav|quadcopter|octocopter|recon[- ]?uav|supply[- ]?drone|lidar[- ]?crawler)\b/i.test(combined)) {
    return 'drone';
  }
  if (/\b(helicopter|heli|chopper|rotorcraft|air\s*ambulance|medevac|airlift|winch|air-\d+|sky-\d+|aerial)\b/i.test(combined)) {
    return 'helicopter';
  }
  if (/\b(boat|zodiac|inflatable|rib|watercraft|amphibious|swift[- ]?water|marine|skiff|vessel|raft|craft)\b/i.test(combined)) {
    return 'rescue_boat';
  }
  if (
    /\b(fire\s*(?:engine|truck|tender|appliance|unit|brigade)?|pumper|ladder\s*truck|firefighter|foam\s*tender|civil\s*defence\s*truck|dcd\s*(?:fire|rescue\s*truck|hazmat)|hazmat\s*(?:truck|unit|squad|rig)?)\b/i.test(
      combined
    )
  ) {
    return 'fire_truck';
  }
  if (
    /\b(bus|coach|shuttle|minibus|personnel\s*carrier|crew\s*carrier|troop\s*carrier|extraction\s*bus|evac(?:uation)?\s*bus|rta\s*bus)\b/i.test(
      combined
    )
  ) {
    return 'extraction_bus';
  }
  if (
    /\b(crane|excavator|bulldozer|dozer|tow\s*(?:truck|rig)?|wrecker|recovery\s*(?:rig|truck|vehicle|unit)|loader|grader|haul\s*truck|heavy\s*(?:rig|equipment|recovery|crane)|shoring|backhoe)\b/i.test(
      combined
    )
  ) {
    return 'heavy_recovery';
  }
  if (
    /\b(pump|dewater(?:ing)?|tanker|bowser|water\s*truck|slurry|brine|engineering\s*(?:truck|van|unit)|support\s*(?:van|truck|unit)|utility\s*(?:van|truck|unit)|generator|lighting\s*tower|compressor|telecom\s*van)\b/i.test(
      combined
    )
  ) {
    return 'utility_pump';
  }
  if (
    /\b(ambulance|amb[- ]?\d+|medic|medical|trauma|paramedic|ems|triage|first\s*aid|dcd\s*(?:rescue\s*unit|tunnel\s*rescue)|ground\s*medical)\b/i.test(
      combined
    )
  ) {
    return 'ambulance';
  }

  // Fallback on coarse FleetCategory / MarkerIconType hints
  const hint = (unitType ?? '').trim().toLowerCase();
  if (hint === 'aerial') return 'helicopter';
  if (hint === 'heavy') return 'heavy_recovery';
  if (hint === 'boat') return 'rescue_boat';
  if (hint === 'bus') return 'extraction_bus';
  if (hint === 'fire_truck') return 'fire_truck';
  if (hint === 'pump') return 'utility_pump';
  if (hint === 'drone') return 'drone';
  if (hint === 'rescue' || hint === 'rescue_team') return 'fire_truck';

  return 'ambulance';
}
