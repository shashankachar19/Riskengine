import type {
  AuthRole,
  CitizenReportRequest,
  IncidentStatus,
} from '../types/protocol';

export const DEFAULT_AUTO_FEED_ENABLED = false;

export interface AutoFeedGuardState {
  enabled: boolean;
  engineMode: 'live' | 'offline';
  authRole: AuthRole;
  missionStarted: boolean;
  backendStatus: IncidentStatus | null;
  step: number;
}

const SITE_DEFAULT_CHANNELS: Record<string, string> = {
  'dubai-metro-blue': 'RTA MADINATI',
  'flood-response': 'ERSS DIAL-112',
  'mine-crisis': 'PIT RADIO',
};

const SITE_SAMPLE_FEEDS: Record<string, CitizenReportRequest[]> = {
  'dubai-metro-blue': [
    {
      coord: [55.378, 25.192],
      channel_source: 'RTA MADINATI',
      report_text:
        'Multi-vehicle tanker snag blocking Ras Al Khor E44 slip lane near Dubai Creek crossing.',
      reporter_contact: '+971505550199',
      radius_m: 135,
      source_mode: 'auto_feed',
    },
    {
      coord: [55.394, 25.184],
      channel_source: 'DUBAI POLICE EYE',
      hazard_type: 'debris',
      media_ref: 'eye-cam-nad-al-hamar-04',
      report_text:
        'Construction barrier debris spilled across Nad Al Hamar roundabout westbound.',
      radius_m: 110,
      source_mode: 'auto_feed',
    },
  ],
  'flood-response': [
    {
      coord: [88.64839, 27.60638],
      channel_source: 'ERSS DIAL-112',
      report_text:
        'Boulder slide blocking NH310A approach below Chungthang spillway; caller +91 98450 12345.',
      reporter_contact: '9876543210',
      radius_m: 180,
      source_mode: 'auto_feed',
    },
    {
      coord: [88.6462, 27.6095],
      channel_source: 'ERSS DIAL-112',
      report_text:
        'Flash flood scour washing out retaining shoulder near Teesta valley bridge.',
      radius_m: 160,
      source_mode: 'auto_feed',
    },
  ],
  'mine-crisis': [
    {
      coord: [76.54026, 15.08676],
      channel_source: 'PIT RADIO',
      report_text:
        'Haul-truck brake lock stalling West Spiral Haul Ramp on Bench B2.',
      reporter_contact: '9811223344',
      radius_m: 115,
      source_mode: 'auto_feed',
    },
    {
      coord: [76.54845, 15.09341],
      channel_source: 'PIT RADIO',
      report_text:
        'Rockfall berm closure across North Rim Haul Road near crusher weighbridge.',
      radius_m: 100,
      source_mode: 'auto_feed',
    },
  ],
};

export function getDefaultChannelForSite(siteId: string): string {
  return SITE_DEFAULT_CHANNELS[siteId] ?? 'FIELD REPORT';
}

export function getSampleCitizenReportsForSite(
  siteId: string
): CitizenReportRequest[] {
  return (
    SITE_SAMPLE_FEEDS[siteId] ?? SITE_SAMPLE_FEEDS['dubai-metro-blue']
  ).map((entry) => ({
    ...entry,
    coord: [entry.coord[0], entry.coord[1]],
  }));
}

export function shouldAutoFeedFire(guard: AutoFeedGuardState): boolean {
  if (!guard.enabled) {
    return false;
  }
  if (guard.engineMode !== 'live') {
    return false;
  }
  if (guard.authRole !== 'COMMANDER') {
    return false;
  }
  if (!guard.missionStarted) {
    return false;
  }
  if (
    guard.backendStatus === 'RESOLVED' ||
    guard.backendStatus === 'FAILED' ||
    guard.step >= 4
  ) {
    return false;
  }
  return true;
}

export interface CitizenFeedControllerOptions {
  siteId: string;
  intervalMs?: number;
  onEmit: (payload: CitizenReportRequest) => void | Promise<void>;
}

export interface CitizenFeedController {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
}

/**
 * Decoupled timer controller for optional field-report streaming.
 * Always cleans up interval timers deterministically on stop().
 */
export function createCitizenFeedController(
  options: CitizenFeedControllerOptions
): CitizenFeedController {
  const samples = getSampleCitizenReportsForSite(options.siteId);
  const intervalMs = Math.max(2000, options.intervalMs ?? 12000);
  let timerId: ReturnType<typeof setInterval> | null = null;
  let cursor = 0;

  const stop = () => {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  const start = () => {
    stop();
    if (samples.length === 0) {
      return;
    }
    timerId = setInterval(() => {
      const next = samples[cursor % samples.length];
      cursor += 1;
      void options.onEmit({
        ...next,
        coord: [next.coord[0], next.coord[1]],
      });
    }, intervalMs);
  };

  return {
    start,
    stop,
    isRunning: () => timerId !== null,
  };
}
