// Crisp SVG paths for Leaflet markers and UI components
export type MarkerIconType =
  | 'hospital'
  | 'ambulance'
  | 'fire_truck'
  | 'bus'
  | 'helicopter'
  | 'truck'
  | 'excavator'
  | 'crane'
  | 'boat'
  | 'hazard'
  | 'crash'
  | 'flood'
  | 'sinkhole'
  | 'drill'
  | 'personnel'
  | 'drone'
  | 'pump'
  | 'shield';

export interface MarkerSvgOptions {
  /** When true, renders vehicle/craft icons in top-down plan view oriented North (0 deg) for bearing rotation. */
  directional?: boolean;
}

// ── Official Tactical Autonomous Command Logo: Kinetic Crisis Reticle ──
export function RiskEngineLogo({
  size = 28,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <div className={`inline-flex items-center justify-center shrink-0 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="transition-transform duration-300 hover:scale-105"
      >
        <defs>
          <linearGradient id="re-chassis-dark" x1="18" y1="2" x2="18" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: 'var(--re-logo-bg-1)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--re-logo-bg-2)' }} />
          </linearGradient>
          <linearGradient id="re-neon-vector" x1="9" y1="9" x2="28" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: 'var(--re-brand-stop-1)' }} />
            <stop offset="50%" style={{ stopColor: 'var(--re-brand-stop-2)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--re-brand-stop-3)' }} />
          </linearGradient>
          <filter id="re-glow-core" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="1" stdDeviation="2" style={{ floodColor: 'var(--re-brand-glow)' }} floodOpacity="0.6" />
          </filter>
        </defs>

        {/* Tactical Octagonal Chassis Plate */}
        <polygon
          points="18,2 32,8 32,24 18,34 4,24 4,8"
          fill="url(#re-chassis-dark)"
          style={{ stroke: 'var(--re-logo-stroke)' }}
          strokeWidth="1.5"
        />

        {/* Perimeter Telemetry Grid Alignment Marks */}
        <polygon
          points="18,5 29,10 29,22 18,31 7,22 7,10"
          fill="none"
          style={{ stroke: 'var(--re-brand-ring)' }}
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Kinetic Stylized 'R' Crisis Command Vector */}
        <rect x="9.5" y="9.5" width="4.5" height="17" rx="1.5" fill="url(#re-neon-vector)" />
        <rect x="10.8" y="12" width="1.8" height="5" rx="0.9" fill="white" opacity="0.8" />

        <path
          d="M13.5 9.5 H21.5 C25 9.5 27 11.5 27 14.5 C27 17.5 25 19.5 21.5 19.5 H13.5 V9.5 Z"
          fill="none"
          stroke="url(#re-neon-vector)"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />

        <path
          d="M17 18 L25.5 26.5 H20.5 L13.5 19.5"
          fill="url(#re-neon-vector)"
          stroke="url(#re-neon-vector)"
          strokeWidth="1.2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Core Telemetry Crisis Pulse Beacon */}
        <circle cx="19" cy="14.5" r="2.8" style={{ fill: 'var(--re-brand-glow)' }} filter="url(#re-glow-core)" />
        <circle cx="19" cy="14.5" r="1.2" fill="white" />

        {/* Horizon Reticle Ticks */}
        <line x1="5" y1="16" x2="7.5" y2="16" style={{ stroke: 'var(--re-brand-tick)' }} strokeWidth="1.2" strokeLinecap="round" />
        <line x1="28.5" y1="16" x2="31" y2="16" style={{ stroke: 'var(--re-brand-tick)' }} strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    </div>
  );
}

// Generates standalone SVG string for HTML document export (Audit PDF)
export function getRiskEngineLogoSvgHtml(size = 36): string {
  const palette = {
    bgTop: '#442C1B',
    bgBottom: '#2C1A0E',
    border: '#8B9EA5',
    ring: '#6E5947',
    primary: '#CC9E4C',
    bright: '#E5BC6E',
  };
  return `
    <svg width="${size}" height="${size}" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:inline-block;vertical-align:middle">
      <defs>
        <linearGradient id="re-pdf-plate" x1="18" y1="2" x2="18" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="${palette.bgTop}" />
          <stop offset="100%" stop-color="${palette.bgBottom}" />
        </linearGradient>
      </defs>
      <polygon points="18,2 32,8 32,24 18,34 4,24 4,8" fill="url(#re-pdf-plate)" stroke="${palette.border}" stroke-width="1.5" />
      <polygon points="18,5 29,10 29,22 18,31 7,22 7,10" fill="none" stroke="${palette.ring}" stroke-width="1" stroke-dasharray="3 3" />
      <rect x="9.5" y="9.5" width="4.5" height="17" rx="1.5" fill="${palette.primary}" />
      <rect x="10.8" y="12" width="1.8" height="5" rx="0.9" fill="#ffffff" opacity="0.8" />
      <path d="M13.5 9.5 H21.5 C25 9.5 27 11.5 27 14.5 C27 17.5 25 19.5 21.5 19.5 H13.5 V9.5 Z" fill="none" stroke="${palette.primary}" stroke-width="3.2" stroke-linejoin="round" />
      <path d="M17 18 L25.5 26.5 H20.5 L13.5 19.5" fill="${palette.primary}" stroke="${palette.primary}" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round" />
      <circle cx="19" cy="14.5" r="2.8" fill="${palette.bright}" />
      <circle cx="19" cy="14.5" r="1.2" fill="#ffffff" />
      <line x1="5" y1="16" x2="7.5" y2="16" stroke="${palette.bright}" stroke-width="1.2" stroke-linecap="round" />
      <line x1="28.5" y1="16" x2="31" y2="16" stroke="${palette.bright}" stroke-width="1.2" stroke-linecap="round" />
    </svg>
  `;
}

function sanitizeSvgColor(color: string, fallback = 'var(--re-accent)'): string {
  const trimmed = color.trim();
  return /^#[0-9a-fA-F]{3,8}$|^rgba?\([\d\s,.%]+\)$|^var\(--[\w-]+\)$|^[a-zA-Z]+$/.test(trimmed)
    ? trimmed
    : fallback;
}

function buildDirectionalVehicleSvg(
  type: 'ambulance' | 'fire_truck' | 'bus' | 'helicopter' | 'drone' | 'excavator' | 'pump' | 'boat' | 'truck',
  color: string,
  size: number
): string {
  switch (type) {
    case 'fire_truck':
      // Top-down civil defence fire engine facing North (0 deg)
      return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <path d="M13 3.4 L16 1 L19 3.4" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
          <rect x="9.5" y="4.5" width="13" height="23.5" rx="2.2" fill="#6B2717" stroke="${color}" stroke-width="2" />
          <path d="M11 6.5 H21 L20.5 9.5 H11.5 Z" fill="#8B9EA5" fill-opacity="0.85" />
          <rect x="11.2" y="10.2" width="4.4" height="2.1" rx="0.8" fill="#CC9E4C" style="animation:siren-blue 0.5s ease-in-out infinite" />
          <rect x="16.4" y="10.2" width="4.4" height="2.1" rx="0.8" fill="#F6EFE2" style="animation:siren-red 0.5s ease-in-out infinite" />
          <line x1="13.2" y1="13.5" x2="13.2" y2="25.5" stroke="#F6EFE2" stroke-width="1.5" />
          <line x1="18.8" y1="13.5" x2="18.8" y2="25.5" stroke="#F6EFE2" stroke-width="1.5" />
          <path d="M13.2 16 H18.8 M13.2 19 H18.8 M13.2 22 H18.8 M13.2 25 H18.8" stroke="#CC9E4C" stroke-width="1.3" />
        </svg>
      `;

    case 'bus':
      // Top-down extraction / crew coach bus facing North (0 deg)
      return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <path d="M13 3.2 L16 1 L19 3.2" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
          <rect x="9.6" y="4" width="12.8" height="25" rx="2.8" fill="#E0D0B6" stroke="${color}" stroke-width="2" />
          <rect x="11.2" y="5.5" width="9.6" height="3" rx="0.8" fill="#8B9EA5" fill-opacity="0.85" />
          <rect x="12.2" y="11" width="7.6" height="4.5" rx="1" fill="#442C1B" fill-opacity="0.85" />
          <rect x="12.2" y="18.5" width="7.6" height="4.5" rx="1" fill="#442C1B" fill-opacity="0.85" />
          <line x1="9.6" y1="9.8" x2="22.4" y2="9.8" stroke="#6B2717" stroke-width="1.6" />
          <circle cx="16" cy="25.8" r="1.3" fill="#CC9E4C" />
        </svg>
      `;

    case 'drone':
      // Top-down quadcopter UAV facing North (0 deg)
      return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <line x1="12" y1="12" x2="6.5" y2="6.5" stroke="#442C1B" stroke-width="2.1" stroke-linecap="round" />
          <line x1="20" y1="12" x2="25.5" y2="6.5" stroke="#442C1B" stroke-width="2.1" stroke-linecap="round" />
          <line x1="12" y1="20" x2="6.5" y2="25.5" stroke="#442C1B" stroke-width="2.1" stroke-linecap="round" />
          <line x1="20" y1="20" x2="25.5" y2="25.5" stroke="#442C1B" stroke-width="2.1" stroke-linecap="round" />
          <circle cx="6.5" cy="6.5" r="4.6" fill="#8B9EA5" fill-opacity="0.28" stroke="${color}" stroke-width="1.2" />
          <circle cx="25.5" cy="6.5" r="4.6" fill="#8B9EA5" fill-opacity="0.28" stroke="${color}" stroke-width="1.2" />
          <circle cx="6.5" cy="25.5" r="4.6" fill="#8B9EA5" fill-opacity="0.28" stroke="${color}" stroke-width="1.2" />
          <circle cx="25.5" cy="25.5" r="4.6" fill="#8B9EA5" fill-opacity="0.28" stroke="${color}" stroke-width="1.2" />
          <rect x="11.5" y="11" width="9" height="10" rx="2.5" fill="#442C1B" stroke="${color}" stroke-width="1.8" />
          <circle cx="16" cy="14" r="1.5" fill="#CC9E4C" style="animation:beacon-flash 0.8s ease-in-out infinite" />
        </svg>
      `;

    case 'excavator':
      // Top-down heavy recovery crane/excavator facing North (0 deg)
      return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <rect x="7.5" y="10" width="4" height="17" rx="1.6" fill="#442C1B" />
          <rect x="20.5" y="10" width="4" height="17" rx="1.6" fill="#442C1B" />
          <rect x="10.5" y="12" width="11" height="12" rx="1.8" fill="#CC9E4C" stroke="#442C1B" stroke-width="1.8" />
          <line x1="16" y1="14" x2="16" y2="3.2" stroke="#442C1B" stroke-width="3" stroke-linecap="round" />
          <rect x="12.8" y="1.8" width="6.4" height="3.2" rx="0.8" fill="#6B2717" />
          <circle cx="16" cy="17.5" r="2" fill="#F6EFE2" stroke="#442C1B" stroke-width="1" />
        </svg>
      `;

    case 'pump':
      // Top-down mobile dewatering pump / utility tanker facing North (0 deg)
      return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <path d="M13 3.5 L16 1.2 L19 3.5" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
          <rect x="10" y="5" width="12" height="6.8" rx="1.8" fill="#8B9EA5" stroke="#442C1B" stroke-width="1.8" />
          <rect x="9.5" y="12.5" width="13" height="13.5" rx="4.5" fill="#F6EFE2" stroke="${color}" stroke-width="2" />
          <line x1="9.8" y1="17" x2="22.2" y2="17" stroke="#6B2717" stroke-width="1.6" />
          <line x1="9.8" y1="21.5" x2="22.2" y2="21.5" stroke="#6B2717" stroke-width="1.6" />
          <rect x="12" y="26.2" width="8" height="3" rx="0.8" fill="#CC9E4C" stroke="#442C1B" stroke-width="1" />
        </svg>
      `;

    case 'helicopter':
      // Top-down rotorcraft facing North (0 deg) so heading rotation never flips upside-down
      return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <!-- Forward nose vector chevron -->
          <path d="M13 3.8 L16 1.2 L19 3.8" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
          <!-- Twin landing skids -->
          <line x1="8.5" y1="8.5" x2="8.5" y2="21.5" stroke="#442C1B" stroke-width="1.7" stroke-linecap="round" />
          <line x1="23.5" y1="8.5" x2="23.5" y2="21.5" stroke="#442C1B" stroke-width="1.7" stroke-linecap="round" />
          <line x1="8.5" y1="12" x2="12" y2="13" stroke="#8B9EA5" stroke-width="1.3" />
          <line x1="23.5" y1="12" x2="20" y2="13" stroke="#8B9EA5" stroke-width="1.3" />
          <line x1="8.5" y1="18.5" x2="12" y2="18" stroke="#8B9EA5" stroke-width="1.3" />
          <line x1="23.5" y1="18.5" x2="20" y2="18" stroke="#8B9EA5" stroke-width="1.3" />
          <!-- Tail boom & horizontal stabilizers -->
          <path d="M14.7 21 L15.2 29.2 H16.8 L17.3 21 Z" fill="#F6EFE2" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" />
          <line x1="11.5" y1="26.8" x2="20.5" y2="26.8" stroke="${color}" stroke-width="1.8" stroke-linecap="round" />
          <!-- Fuselage cabin -->
          <path d="M16 5.5 C19.5 5.5 21.5 8.8 21.5 13.8 C21.5 18.2 19.3 21.4 16 21.4 C12.7 21.4 10.5 18.2 10.5 13.8 C10.5 8.8 12.5 5.5 16 5.5 Z" fill="#F6EFE2" stroke="${color}" stroke-width="2" />
          <!-- Forward cockpit canopy -->
          <path d="M12.4 10.5 C12.9 7.8 14.3 6.8 16 6.8 C17.7 6.8 19.1 7.8 19.6 10.5 H12.4 Z" fill="#8B9EA5" fill-opacity="0.85" />
          <!-- Dorsal medical cross -->
          <path d="M16 14.5 V19.5 M13.5 17 H18.5" stroke="#6B2717" stroke-width="2" stroke-linecap="round" />
          <!-- Translucent rotor wash & spinning 4-blade main rotor -->
          <circle cx="16" cy="14" r="12.5" fill="${color}" fill-opacity="0.1" stroke="${color}" stroke-width="0.9" stroke-dasharray="4 3" />
          <g style="transform-origin:16px 14px;animation:rotor-spin 0.22s linear infinite">
            <line x1="4" y1="14" x2="28" y2="14" stroke="${color}" stroke-width="1.8" stroke-linecap="round" opacity="0.85" />
            <line x1="16" y1="2" x2="16" y2="26" stroke="${color}" stroke-width="1.8" stroke-linecap="round" opacity="0.85" />
          </g>
          <!-- Rotor mast strobe -->
          <circle cx="16" cy="14" r="2" fill="#6B2717" style="animation:beacon-flash 0.8s ease-in-out infinite" />
        </svg>
      `;

    case 'boat':
      // Top-down rescue RIB facing North (0 deg)
      return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <!-- Bow wake chevron -->
          <path d="M13 3.8 L16 1.2 L19 3.8" stroke="#8B9EA5" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
          <!-- Inflatable V-hull collar -->
          <path d="M16 4.2 C20.5 7.5 22.8 12.5 22.4 24.5 H9.6 C9.2 12.5 11.5 7.5 16 4.2 Z" fill="#F6EFE2" stroke="${color}" stroke-width="2" stroke-linejoin="round" />
          <!-- Interior deck & cabin -->
          <rect x="12.2" y="11" width="7.6" height="8" rx="1.6" fill="#EFE4D0" stroke="${color}" stroke-width="1.4" />
          <path d="M13.2 11.5 H18.8 L18.2 14 H13.8 Z" fill="#8B9EA5" fill-opacity="0.75" />
          <!-- Flashing marine beacon -->
          <circle cx="16" cy="16.2" r="1.8" fill="#CC9E4C" style="animation:beacon-flash 0.8s ease-in-out infinite" />
          <!-- Twin outboard thrusters & stern wake -->
          <rect x="12" y="24.5" width="2.5" height="3" rx="0.6" fill="#442C1B" />
          <rect x="17.5" y="24.5" width="2.5" height="3" rx="0.6" fill="#442C1B" />
          <path d="M10.5 28.5 L16 30.5 L21.5 28.5" stroke="#8B9EA5" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.85" />
        </svg>
      `;

    case 'truck':
      // Top-down heavy haul truck facing North (0 deg)
      return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <path d="M13 3.8 L16 1.5 L19 3.8" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
          <rect x="10.2" y="5" width="11.6" height="6.8" rx="2" fill="#F6EFE2" stroke="${color}" stroke-width="1.9" />
          <rect x="11.8" y="6.2" width="8.4" height="2.6" rx="0.8" fill="#8B9EA5" fill-opacity="0.8" />
          <rect x="9.2" y="12.5" width="13.6" height="15" rx="1.5" fill="#F6EFE2" stroke="${color}" stroke-width="2" />
          <line x1="12.5" y1="13" x2="12.5" y2="27" stroke="${color}" stroke-width="1.2" opacity="0.55" />
          <line x1="19.5" y1="13" x2="19.5" y2="27" stroke="${color}" stroke-width="1.2" opacity="0.55" />
          <circle cx="16" cy="10.5" r="1.4" fill="#CC9E4C" />
        </svg>
      `;

    case 'ambulance':
    default:
      // Top-down tactical rescue ambulance facing North (0 deg)
      return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <!-- Forward headlight beams & directional nose chevron -->
          <path d="M10.5 5.8 L9.2 2.2 M21.5 5.8 L22.8 2.2" stroke="#CC9E4C" stroke-width="1.4" stroke-linecap="round" opacity="0.85" />
          <path d="M13 4.2 L16 1.5 L19 4.2" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
          <!-- Chassis body -->
          <rect x="9.5" y="5.5" width="13" height="22.5" rx="3" fill="#F6EFE2" stroke="${color}" stroke-width="2" />
          <!-- Front windshield -->
          <path d="M11 8.2 C11.5 7 12.6 6.8 16 6.8 C19.4 6.8 20.5 7 21 8.2 L20.4 10.8 H11.6 Z" fill="#8B9EA5" fill-opacity="0.85" />
          <!-- Flashing Seal brown / Gold roof siren lightbar -->
          <rect x="11.2" y="11.8" width="4.4" height="2.4" rx="0.9" fill="#6B2717" style="animation:siren-red 0.5s ease-in-out infinite" />
          <rect x="16.4" y="11.8" width="4.4" height="2.4" rx="0.9" fill="#CC9E4C" style="animation:siren-blue 0.5s ease-in-out infinite" />
          <!-- Roof medical cross -->
          <path d="M16 16.8 V23.2 M12.8 20 H19.2" stroke="#6B2717" stroke-width="2.4" stroke-linecap="round" />
          <!-- Rear step bumper -->
          <line x1="11.5" y1="26.5" x2="20.5" y2="26.5" stroke="#8B9EA5" stroke-width="1.5" stroke-linecap="round" />
        </svg>
      `;
  }
}

// ── Master HTML String Generator for Leaflet GIS Markers & React Tactical Icons ──
export function getMarkerSvgHtml(
  type: MarkerIconType,
  color = 'var(--re-accent)',
  size = 26,
  options?: MarkerSvgOptions
): string {
  const safeColor = sanitizeSvgColor(color);
  const safeSize = Number.isFinite(size) && size > 0 ? size : 26;

  if (
    options?.directional &&
    (type === 'ambulance' ||
      type === 'fire_truck' ||
      type === 'bus' ||
      type === 'helicopter' ||
      type === 'drone' ||
      type === 'excavator' ||
      type === 'pump' ||
      type === 'boat' ||
      type === 'truck')
  ) {
    return buildDirectionalVehicleSvg(type, safeColor, safeSize);
  }

  switch (type) {
    case 'fire_truck':
      return `
        <div style="display:inline-flex;align-items:center;justify-content:center">
          <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
            <rect x="9.5" y="6" width="4" height="3" rx="1" fill="#CC9E4C" style="animation:siren-blue 0.5s ease-in-out infinite" />
            <path d="M3.5 11 H19.5 V13 H26.5 L28.5 18 V23 H3.5 V11 Z" fill="#6B2717" stroke="${safeColor}" stroke-width="2" stroke-linejoin="round" />
            <path d="M20.8 14 H24.8 L26.3 17.5 H20.8 Z" fill="#8B9EA5" fill-opacity="0.85" />
            <line x1="4" y1="8.8" x2="21.5" y2="8.8" stroke="#F6EFE2" stroke-width="1.8" stroke-linecap="round" />
            <path d="M6.5 8.8 V11 M11.5 8.8 V11 M16.5 8.8 V11" stroke="#CC9E4C" stroke-width="1.3" />
            <circle cx="9.2" cy="23.2" r="3.1" fill="#442C1B" stroke="#E0D0B6" stroke-width="1.4" />
            <circle cx="22.8" cy="23.2" r="3.1" fill="#442C1B" stroke="#E0D0B6" stroke-width="1.4" />
          </svg>
        </div>
      `;

    case 'bus':
      return `
        <div style="display:inline-flex;align-items:center;justify-content:center">
          <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
            <rect x="2.8" y="9.5" width="26.4" height="13.5" rx="2.4" fill="#E0D0B6" stroke="${safeColor}" stroke-width="2" />
            <rect x="5" y="12" width="4.4" height="4.2" rx="0.6" fill="#8B9EA5" fill-opacity="0.85" />
            <rect x="10.8" y="12" width="4.4" height="4.2" rx="0.6" fill="#8B9EA5" fill-opacity="0.85" />
            <rect x="16.6" y="12" width="4.4" height="4.2" rx="0.6" fill="#8B9EA5" fill-opacity="0.85" />
            <rect x="22.4" y="12" width="4.8" height="4.2" rx="0.6" fill="#8B9EA5" fill-opacity="0.85" />
            <line x1="3" y1="18.6" x2="29" y2="18.6" stroke="#6B2717" stroke-width="1.8" />
            <circle cx="8.8" cy="23.6" r="3" fill="#442C1B" stroke="#E0D0B6" stroke-width="1.4" />
            <circle cx="23.2" cy="23.6" r="3" fill="#442C1B" stroke="#E0D0B6" stroke-width="1.4" />
          </svg>
        </div>
      `;

    case 'helicopter':
      return `
        <div style="display:inline-flex;align-items:center;justify-content:center;animation:heli-hover 2.4s ease-in-out infinite">
          <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
            <g style="transform-origin:16px 7px;animation:rotor-spin 0.16s linear infinite">
              <ellipse cx="16" cy="7" rx="14" ry="2.2" fill="${safeColor}" fill-opacity="0.22" stroke="${safeColor}" stroke-width="1.2" stroke-dasharray="6 4" />
              <line x1="2" y1="7" x2="30" y2="7" stroke="${safeColor}" stroke-width="2" stroke-linecap="round" />
            </g>
            <line x1="16" y1="7" x2="16" y2="12" stroke="#442C1B" stroke-width="2" stroke-linecap="round" />
            <circle cx="16" cy="6" r="1.8" fill="#6B2717" style="animation:beacon-flash 0.8s ease-in-out infinite" />
            <path d="M10 13 H21 C24.5 13 26.2 15.4 26.2 18.4 C26.2 21 24 23 20 23 H11 C8.5 23 7 21 7 18 C7 15 8.5 13 10 13 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" stroke-linejoin="round" />
            <path d="M21 14.4 C23.5 14.4 25 16 25 18.2 H19.8 V14.4 H21 Z" fill="#8B9EA5" fill-opacity="0.85" />
            <path d="M13.5 17.5 H16.5 M15 16 V19" stroke="#6B2717" stroke-width="2" stroke-linecap="round" />
            <path d="M7 16.5 L1.5 15.5 V11" stroke="${safeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            <g style="transform-origin:1.5px 11px;animation:tail-spin 0.12s linear infinite">
              <line x1="1.5" y1="8" x2="1.5" y2="14" stroke="${safeColor}" stroke-width="1.8" stroke-linecap="round" />
            </g>
            <line x1="7" y1="27" x2="25" y2="27" stroke="#442C1B" stroke-width="2" stroke-linecap="round" />
            <line x1="11" y1="23" x2="10" y2="27" stroke="#8B9EA5" stroke-width="1.8" stroke-linecap="round" />
            <line x1="19" y1="23" x2="18" y2="27" stroke="#8B9EA5" stroke-width="1.8" stroke-linecap="round" />
          </svg>
        </div>
      `;

    case 'ambulance':
      return `
        <div style="display:inline-flex;align-items:center;justify-content:center">
          <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
            <rect x="10.5" y="6" width="3.8" height="3" rx="1" fill="#6B2717" style="animation:siren-red 0.5s ease-in-out infinite" />
            <rect x="14.8" y="6" width="3.8" height="3" rx="1" fill="#CC9E4C" style="animation:siren-blue 0.5s ease-in-out infinite" />
            <path d="M3.5 11 H19.8 V14.5 H26.8 L28.5 19.5 V23 H3.5 V11 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" stroke-linejoin="round" />
            <path d="M21 12.8 H25 L26.5 17.5 H21 V12.8 Z" fill="#8B9EA5" fill-opacity="0.8" />
            <!-- Forward directional nose chevron -->
            <path d="M27.8 18.8 L30.2 20.4 L27.8 22" stroke="${safeColor}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M8.5 16.5 H13.5 M11 14 V19" stroke="#6B2717" stroke-width="2.2" stroke-linecap="round" />
            <g style="transform-origin:9px 23px;animation:rotor-spin 1s linear infinite">
              <circle cx="9" cy="23" r="3.2" fill="#442C1B" stroke="#E0D0B6" stroke-width="1.5" />
              <circle cx="9" cy="23" r="1.2" fill="#F6EFE2" />
            </g>
            <g style="transform-origin:22.5px 23px;animation:rotor-spin 1s linear infinite">
              <circle cx="22.5" cy="23" r="3.2" fill="#442C1B" stroke="#E0D0B6" stroke-width="1.5" />
              <circle cx="22.5" cy="23" r="1.2" fill="#F6EFE2" />
            </g>
          </svg>
        </div>
      `;

    case 'boat':
      return `
        <div style="display:inline-flex;align-items:center;justify-content:center;animation:boat-rock 2s ease-in-out infinite">
          <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
            <path d="M11 9.5 H19.5 L21 15.5 H11 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="1.8" stroke-linejoin="round" />
            <rect x="16" y="11" width="3" height="2.5" rx="0.5" fill="#8B9EA5" fill-opacity="0.85" />
            <circle cx="15" cy="6.2" r="1.8" fill="#CC9E4C" style="animation:beacon-flash 0.8s infinite" />
            <path d="M3.5 16.5 H28.8 L25.2 23.5 H6.8 L3.5 16.5 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" stroke-linejoin="round" />
            <path d="M2 26.5 Q8.5 24.2 16 26.5 T30 26.5" stroke="#8B9EA5" stroke-width="2" stroke-linecap="round" style="animation:water-ripple 1.5s ease-in-out infinite" />
          </svg>
        </div>
      `;

    case 'excavator':
      // Open-pit tiered mine bench + articulated hydraulic excavator
      return `
        <div style="display:inline-flex;align-items:center;justify-content:center">
          <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
            <!-- Open-pit tiered bench lines -->
            <path d="M2 27.5 H30 M3 24.2 H13.5 L15.5 27.5 M21.5 25.5 H29" stroke="#8B9EA5" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
            <circle cx="9.5" cy="8.6" r="1.6" fill="#CC9E4C" style="animation:beacon-flash 0.9s infinite" />
            <path d="M6 19.2 V12.4 C6 11.3 6.9 10.5 8 10.5 H13.5 L15.5 14.5 V19.2 H6 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="1.9" stroke-linejoin="round" />
            <path d="M10.5 12 H13.2 L14.4 15 H10.5 Z" fill="#8B9EA5" fill-opacity="0.85" />
            <rect x="4" y="19.5" width="14" height="4.2" rx="2.1" fill="#442C1B" stroke="#8B9EA5" stroke-width="1.4" />
            <circle cx="6.8" cy="21.6" r="0.9" fill="#E0D0B6" />
            <circle cx="11" cy="21.6" r="0.9" fill="#E0D0B6" />
            <circle cx="15.2" cy="21.6" r="0.9" fill="#E0D0B6" />
            <g style="transform-origin:15px 16px;animation:excavator-arm 2.5s ease-in-out infinite">
              <path d="M15 16 L20.8 8.5 L25.8 13.5 L24.2 17.5" fill="none" stroke="${safeColor}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" />
              <path d="M22.2 17 L27.6 16.5 L26.5 21.5 L21.8 19.8 Z" fill="${safeColor}" />
            </g>
          </svg>
        </div>
      `;

    case 'drill':
      // TBM tunnel portal arch + segmented ring + rotary cutterhead
      return `
        <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <path d="M4 27 V14 C4 6.8 9.4 3.2 16 3.2 C22.6 3.2 28 6.8 28 14 V27" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2.1" stroke-linejoin="round" />
          <line x1="2.2" y1="27" x2="29.8" y2="27" stroke="${safeColor}" stroke-width="2.3" stroke-linecap="round" />
          <path d="M7.5 26.2 V14.5 C7.5 9.6 11.2 6.8 16 6.8 C20.8 6.8 24.5 9.6 24.5 14.5 V26.2" fill="${safeColor}" fill-opacity="0.1" stroke="${safeColor}" stroke-width="1.3" stroke-dasharray="2.5 2" />
          <circle cx="16" cy="17.5" r="6.6" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" />
          <path d="M16 11.2 V23.8 M10.6 14.4 L21.4 20.6 M21.4 14.4 L10.6 20.6" stroke="${safeColor}" stroke-width="1.6" stroke-linecap="round" />
          <circle cx="16" cy="17.5" r="2.3" fill="${safeColor}" />
          <circle cx="16" cy="17.5" r="0.9" fill="#F6EFE2" />
          <circle cx="16" cy="4.9" r="1.2" fill="#CC9E4C" />
        </svg>
      `;

    case 'pump':
      // Hydroelectric dam spillway gate + centrifugal dewatering impeller & jet
      return `
        <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <path d="M3 26.5 V9.5 H9.5 L13.5 26.5 H3 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" stroke-linejoin="round" />
          <line x1="5" y1="14" x2="10.2" y2="14" stroke="${safeColor}" stroke-width="1.3" stroke-linecap="round" />
          <line x1="5" y1="18.5" x2="11.2" y2="18.5" stroke="${safeColor}" stroke-width="1.3" stroke-linecap="round" />
          <circle cx="17.8" cy="18.8" r="5.6" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" />
          <g style="transform-origin:17.8px 18.8px;animation:rotor-spin 2.2s linear infinite">
            <path d="M17.8 14.8 V22.8 M13.8 18.8 H21.8" stroke="${safeColor}" stroke-width="1.6" stroke-linecap="round" />
          </g>
          <circle cx="17.8" cy="18.8" r="1.6" fill="${safeColor}" />
          <path d="M12.5 11.5 C16.5 10 20.5 11.2 25.5 14" stroke="#8B9EA5" stroke-width="2" stroke-linecap="round" />
          <path d="M23.5 18.8 H29 M26.5 16.5 L29.5 18.8 L26.5 21.1" stroke="#442C1B" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
          <line x1="2" y1="26.5" x2="30" y2="26.5" stroke="${safeColor}" stroke-width="1.9" stroke-linecap="round" />
        </svg>
      `;

    case 'flood':
      // Hydroelectric dam crest + surging glacial flash flood waves
      return `
        <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <path d="M4.5 16.5 V9.5 H10.5 V13 H14.5 V9.5 H17.5 V13 H21.5 V9.5 H27.5 V16.5" fill="#F6EFE2" fill-opacity="0.9" stroke="${safeColor}" stroke-width="1.9" stroke-linejoin="round" />
          <circle cx="16" cy="5.2" r="2" fill="#6B2717" style="animation:beacon-flash 0.8s infinite" />
          <path d="M2.5 18.5 C6 15.5 9.5 15.5 13 18.5 C16.5 21.5 20 21.5 23.5 18.5 C26 16.5 28 16.5 29.5 18" stroke="#8B9EA5" stroke-width="2.4" stroke-linecap="round" />
          <path d="M2.5 23.2 C6 20.2 9.5 20.2 13 23.2 C16.5 26.2 20 26.2 23.5 23.2 C26 21.2 28 21.2 29.5 22.8" stroke="${safeColor}" stroke-width="2.3" stroke-linecap="round" />
          <path d="M5 27.6 C8.5 25.4 12 25.4 16 27.6 C20 29.8 23.5 29.8 27 27.6" stroke="#8B9EA5" stroke-width="2" stroke-linecap="round" />
        </svg>
      `;

    case 'hospital':
      // Emergency dispatch depot HQ + active telemetry antenna + Seal brown medical crest
      return `
        <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <line x1="16" y1="3.2" x2="16" y2="7" stroke="${safeColor}" stroke-width="1.8" stroke-linecap="round" />
          <circle cx="16" cy="3.2" r="1.8" fill="var(--re-accent)" style="animation:beacon-pulse 1.3s ease-in-out infinite" />
          <path d="M4 27 V14 H9 V9.8 L16 6.5 L23 9.8 V14 H28 V27 H4 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" stroke-linejoin="round" />
          <line x1="2.5" y1="27" x2="29.5" y2="27" stroke="${safeColor}" stroke-width="2.2" stroke-linecap="round" />
          <path d="M16 12.2 V20.8 M11.7 16.5 H20.3" stroke="#6B2717" stroke-width="2.8" stroke-linecap="round" />
          <line x1="6.5" y1="18" x2="6.5" y2="23" stroke="${safeColor}" stroke-width="1.5" stroke-linecap="round" />
          <line x1="25.5" y1="18" x2="25.5" y2="23" stroke="${safeColor}" stroke-width="1.5" stroke-linecap="round" />
        </svg>
      `;

    case 'truck':
      // Heavy haulage / segment transporter
      return `
        <svg width="${safeSize}" height="${size}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <rect x="3.5" y="9" width="16.5" height="12" rx="1.6" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" />
          <line x1="8" y1="11.5" x2="8" y2="18.5" stroke="${safeColor}" stroke-width="1.4" stroke-linecap="round" opacity="0.6" />
          <line x1="12" y1="11.5" x2="12" y2="18.5" stroke="${safeColor}" stroke-width="1.4" stroke-linecap="round" opacity="0.6" />
          <line x1="16" y1="11.5" x2="16" y2="18.5" stroke="${safeColor}" stroke-width="1.4" stroke-linecap="round" opacity="0.6" />
          <path d="M20 12 H25.2 L28.5 16.5 V21 H20 V12 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" stroke-linejoin="round" />
          <path d="M21.5 13.5 H24.8 L27 16.8 H21.5 Z" fill="#8B9EA5" fill-opacity="0.85" />
          <circle cx="22.5" cy="9.2" r="1.4" fill="#CC9E4C" />
          <circle cx="9.2" cy="22.2" r="3.2" fill="#442C1B" stroke="#E0D0B6" stroke-width="1.4" />
          <circle cx="9.2" cy="22.2" r="1.1" fill="#F6EFE2" />
          <circle cx="23.2" cy="22.2" r="3.2" fill="#442C1B" stroke="#E0D0B6" stroke-width="1.4" />
          <circle cx="23.2" cy="22.2" r="1.1" fill="#F6EFE2" />
        </svg>
      `;

    case 'crane':
      // Lattice tower crane with jib, counterweight & suspended hook
      return `
        <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <line x1="4" y1="28" x2="16" y2="28" stroke="${safeColor}" stroke-width="2.4" stroke-linecap="round" />
          <path d="M8 28 V6.5 L12 6.5 V28" fill="none" stroke="${safeColor}" stroke-width="2" stroke-linejoin="round" />
          <path d="M8 12 L12 16 M12 12 L8 16 M8 19 L12 23 M12 19 L8 23" stroke="${safeColor}" stroke-width="1.3" />
          <path d="M3 8.5 H28.5 L12 3.8 L8 6.5" fill="none" stroke="${safeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          <rect x="3" y="8.5" width="4" height="3.8" rx="0.8" fill="${safeColor}" />
          <line x1="23.5" y1="8.5" x2="23.5" y2="17.5" stroke="#8B9EA5" stroke-width="1.8" stroke-linecap="round" />
          <path d="M21.8 17.5 H25.2 L24.5 21.2 C24.2 22.3 22.6 22.3 22.4 21" stroke="${safeColor}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      `;

    case 'hazard':
      // Tactical warning beacon shield with strobe alert
      return `
        <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <circle cx="16" cy="4.2" r="2.2" fill="#6B2717" style="animation:beacon-flash 0.8s ease-in-out infinite" />
          <path d="M16 5.2 L29 27.5 H3 L16 5.2 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2.4" stroke-linejoin="round" />
          <line x1="16" y1="13" x2="16" y2="20" stroke="${safeColor}" stroke-width="2.6" stroke-linecap="round" />
          <circle cx="16" cy="23.8" r="1.6" fill="${safeColor}" />
        </svg>
      `;

    case 'crash':
      // Route collision / rollover impact starburst
      return `
        <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <path d="M16 3 L19.2 9.5 L26.5 7 L23 13.5 L29 17.5 L22.2 20.5 L24 27.5 L16.8 24 L11 28.5 L11.5 21.2 L4.5 19.5 L9.8 14 L6.5 7.5 L13.5 9.8 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" stroke-linejoin="round" />
          <path d="M11 19 L21 15 M13 13 L19 21" stroke="#CC9E4C" stroke-width="2" stroke-linecap="round" />
          <circle cx="16" cy="16.5" r="2.5" fill="${safeColor}" />
        </svg>
      `;

    case 'sinkhole':
      // Fractured pavement cavity collapse & depth fault lines
      return `
        <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <path d="M4.5 15.5 L8.5 8 L16 5.5 L23.5 8.5 L27.5 15 L25 23 L16.5 26.8 L8 23.5 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2.1" stroke-linejoin="round" />
          <ellipse cx="16" cy="16.2" rx="6.2" ry="5.2" fill="#442C1B" stroke="${safeColor}" stroke-width="1.6" />
          <path d="M12.5 14.5 L16 17.5 L19.5 14.5 M13.5 18.2 L16 20.8 L18.5 18.2" stroke="#CC9E4C" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M3 9 L7.5 11.5 M29 10 L24.5 12.2 M6.5 26.5 L10 22.8 M25.5 26.5 L22.2 23" stroke="${safeColor}" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      `;

    case 'personnel':
      // Field engineering & extraction squad with safety helmets
      return `
        <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <!-- Secondary crew member -->
          <circle cx="22.2" cy="10.5" r="3" fill="#F6EFE2" stroke="${safeColor}" stroke-width="1.7" />
          <path d="M18.8 10.2 H25.6" stroke="#CC9E4C" stroke-width="1.8" stroke-linecap="round" />
          <path d="M18 25.5 V21.5 C18 19.2 19.8 17.6 22.2 17.6 C24.6 17.6 26.4 19.2 26.4 21.5 V25.5" fill="#F6EFE2" stroke="${safeColor}" stroke-width="1.7" stroke-linecap="round" />
          <!-- Primary hard-hat responder -->
          <circle cx="11.5" cy="10.2" r="3.8" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" />
          <path d="M7.2 9.4 C7.5 6.8 9.2 5.4 11.5 5.4 C13.8 5.4 15.5 6.8 15.8 9.4 Z" fill="#CC9E4C" stroke="${safeColor}" stroke-width="1.4" />
          <line x1="6.4" y1="9.6" x2="16.6" y2="9.6" stroke="${safeColor}" stroke-width="1.7" stroke-linecap="round" />
          <path d="M4.5 26.5 V21.8 C4.5 18.6 7.4 16.5 11.5 16.5 C15.6 16.5 18.5 18.6 18.5 21.8 V26.5" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M9 17.5 L11.5 22 L14 17.5" stroke="#CC9E4C" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      `;

    case 'drone':
      return `
        <div style="display:inline-flex;align-items:center;justify-content:center;animation:drone-hover-smooth 2.8s ease-in-out infinite;transform:translateZ(0);will-change:transform">
          <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
            <line x1="12" y1="12" x2="7" y2="7" stroke="#442C1B" stroke-width="2.2" stroke-linecap="round" />
            <line x1="20" y1="12" x2="25" y2="7" stroke="#442C1B" stroke-width="2.2" stroke-linecap="round" />
            <line x1="12" y1="20" x2="7" y2="25" stroke="#442C1B" stroke-width="2.2" stroke-linecap="round" />
            <line x1="20" y1="20" x2="25" y2="25" stroke="#442C1B" stroke-width="2.2" stroke-linecap="round" />
            <circle cx="7" cy="7" r="4.8" fill="#8B9EA5" fill-opacity="0.28" stroke="${safeColor}" stroke-width="1.1" style="animation:rotor-disc-pulse 1.2s ease-in-out infinite" />
            <circle cx="25" cy="7" r="4.8" fill="#8B9EA5" fill-opacity="0.28" stroke="${safeColor}" stroke-width="1.1" style="animation:rotor-disc-pulse 1.2s ease-in-out infinite" />
            <circle cx="7" cy="25" r="4.8" fill="#8B9EA5" fill-opacity="0.28" stroke="${safeColor}" stroke-width="1.1" style="animation:rotor-disc-pulse 1.2s ease-in-out infinite" />
            <circle cx="25" cy="25" r="4.8" fill="#8B9EA5" fill-opacity="0.28" stroke="${safeColor}" stroke-width="1.1" style="animation:rotor-disc-pulse 1.2s ease-in-out infinite" />
            <circle cx="7" cy="7" r="1.7" fill="#442C1B" />
            <circle cx="25" cy="7" r="1.7" fill="#442C1B" />
            <circle cx="7" cy="25" r="1.7" fill="#442C1B" />
            <circle cx="25" cy="25" r="1.7" fill="#442C1B" />
            <rect x="11" y="11" width="10" height="10" rx="2.5" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2" stroke-linejoin="round" />
            <circle cx="16" cy="16" r="2.2" fill="#442C1B" />
            <circle cx="16" cy="13.5" r="1.2" fill="var(--re-accent)" style="animation:beacon-pulse 1.2s ease-in-out infinite" />
          </svg>
        </div>
      `;

    case 'shield':
    default:
      // Tactical command safety shield with perimeter radar check
      return `
        <svg width="${safeSize}" height="${safeSize}" viewBox="0 0 32 32" fill="none" style="overflow:visible">
          <path d="M16 3 L27 7.4 V15.4 C27 22.3 22 27.2 16 29.5 C10 27.2 5 22.3 5 15.4 V7.4 L16 3 Z" fill="#F6EFE2" stroke="${safeColor}" stroke-width="2.1" stroke-linejoin="round" />
          <path d="M16 6.2 L23.8 9.4 V15.3 C23.8 20.3 20.4 24.1 16 26 C11.6 24.1 8.2 20.3 8.2 15.3 V9.4 L16 6.2 Z" fill="${safeColor}" fill-opacity="0.12" stroke="${safeColor}" stroke-width="1.2" />
          <path d="M12.2 16.2 L15 19 L20.5 13" stroke="${safeColor}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      `;
  }
}

export function TacticalMarkerIcon({
  type,
  size = 26,
  color,
  className = '',
  directional = false,
}: {
  type: MarkerIconType;
  size?: number;
  color?: string;
  className?: string;
  directional?: boolean;
}) {
  const defaultColor: Record<MarkerIconType, string> = {
    helicopter: 'var(--re-accent-text)',
    ambulance: 'var(--re-accent-text)',
    fire_truck: 'var(--re-danger-text)',
    bus: 'var(--re-accent-text)',
    boat: 'var(--re-info-text)',
    excavator: 'var(--re-warn-text)',
    drone: 'var(--re-ink-strong)',
    shield: 'var(--re-info-text)',
    personnel: 'var(--re-ink-strong)',
    pump: 'var(--re-info-text)',
    hospital: 'var(--re-danger-text)',
    drill: 'var(--re-accent-text)',
    crane: 'var(--re-warn-text)',
    hazard: 'var(--re-danger-text)',
    crash: 'var(--re-danger-text)',
    flood: 'var(--re-info-text)',
    sinkhole: 'var(--re-danger-text)',
    truck: 'var(--re-ink-strong)',
  };
  const resolvedColor = color ?? defaultColor[type] ?? 'var(--re-accent-text)';

  return (
    <div
      className={`inline-flex items-center justify-center shrink-0 select-none ${className}`}
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{
        __html: getMarkerSvgHtml(type, resolvedColor, size, { directional }),
      }}
    />
  );
}

// ── Backward-Compatible Animated Tactical React Components ──
export function AnimatedMedicalHelicopter({
  size = 28,
  color = 'var(--re-accent-text)',
  className = '',
}: {
  size?: number;
  color?: string;
  className?: string;
}) {
  return <TacticalMarkerIcon type="helicopter" size={size} color={color} className={className} />;
}

export function AnimatedAmbulance({
  size = 28,
  color = 'var(--re-accent-text)',
  className = '',
}: {
  size?: number;
  color?: string;
  className?: string;
}) {
  return <TacticalMarkerIcon type="ambulance" size={size} color={color} className={className} />;
}

export function AnimatedRescueBoat({
  size = 28,
  color = 'var(--re-info-text)',
  className = '',
}: {
  size?: number;
  color?: string;
  className?: string;
}) {
  return <TacticalMarkerIcon type="boat" size={size} color={color} className={className} />;
}

export function AnimatedExcavator({
  size = 28,
  color = 'var(--re-warn-text)',
  className = '',
}: {
  size?: number;
  color?: string;
  className?: string;
}) {
  return <TacticalMarkerIcon type="excavator" size={size} color={color} className={className} />;
}

export function AnimatedDrone({
  size = 28,
  color = 'var(--re-ink-strong)',
  className = '',
}: {
  size?: number;
  color?: string;
  className?: string;
}) {
  return <TacticalMarkerIcon type="drone" size={size} color={color} className={className} />;
}
