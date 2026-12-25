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

// 4 geographically distinct samples per scenario (3 credible + 1 unverified rumor)
// so Live Feed stays finite, realistic, and never stacks duplicate map pins.
const SITE_SAMPLE_FEEDS: Record<string, CitizenReportRequest[]> = {
  'dubai-metro-blue': [
    {
      coord: [55.378, 25.192],
      channel_source: 'RTA MADINATI',
      hazard_type: 'vehicle_obstruction',
      report_text:
        'Multi-vehicle tanker snag blocking Ras Al Khor E44 slip lane near Dubai Creek crossing.',
      reporter_contact: '+971505550199',
      radius_m: 135,
      source_mode: 'auto_feed',
    },
    {
      coord: [55.412, 25.214],
      channel_source: 'RTA MADINATI',
      hazard_type: 'vehicle_obstruction',
      report_text:
        'Unconfirmed rumor — maybe someone said traffic looks slow near Mirdif.',
      radius_m: 90,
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
    {
      coord: [55.366, 25.209],
      channel_source: 'DUBAI POLICE EYE',
      hazard_type: 'flooding',
      media_ref: 'eye-cam-festival-city-02',
      report_text:
        'Standing water flooding curb lane near Festival City creek exit approach.',
      radius_m: 115,
      source_mode: 'auto_feed',
    },
  ],
  'flood-response': [
    {
      coord: [88.64839, 27.60638],
      channel_source: 'ERSS DIAL-112',
      hazard_type: 'debris',
      report_text:
        'Boulder slide blocking NH310A approach below Chungthang spillway; caller +91 98450 12345.',
      reporter_contact: '9876543210',
      radius_m: 180,
      source_mode: 'auto_feed',
    },
    {
      coord: [88.634, 27.614],
      channel_source: 'ERSS DIAL-112',
      hazard_type: 'vehicle_obstruction',
      report_text:
        'Unconfirmed rumor — maybe fog is slowing vehicles near the upper crest.',
      radius_m: 100,
      source_mode: 'auto_feed',
    },
    {
      coord: [88.6462, 27.6095],
      channel_source: 'ERSS DIAL-112',
      hazard_type: 'flooding',
      media_ref: 'erss-cam-teesta-bridge-03',
      report_text:
        'Flash flood scour washing out retaining shoulder near Teesta valley bridge.',
      radius_m: 160,
      source_mode: 'auto_feed',
    },
    {
      coord: [88.654, 27.612],
      channel_source: 'ERSS DIAL-112',
      hazard_type: 'debris',
      media_ref: 'erss-cam-chungthang-ridge-01',
      report_text:
        'Landslide debris narrowing staging turnaround above north valley ridge.',
      radius_m: 140,
      source_mode: 'auto_feed',
    },
  ],
  'mine-crisis': [
    {
      coord: [76.53907, 15.07733],
      channel_source: 'PIT RADIO',
      hazard_type: 'vehicle_obstruction',
      report_text:
        'Haul-truck brake lock stalling West Spiral Haul Ramp on Bench B3.',
      reporter_contact: '9811223344',
      radius_m: 115,
      source_mode: 'auto_feed',
    },
    {
      coord: [76.557, 15.088],
      channel_source: 'PIT RADIO',
      hazard_type: 'vehicle_obstruction',
      report_text:
        'Unconfirmed rumor — maybe dust haze near the east waste dump slope.',
      radius_m: 90,
      source_mode: 'auto_feed',
    },
    {
      coord: [76.54845, 15.09341],
      channel_source: 'PIT RADIO',
      hazard_type: 'debris',
      media_ref: 'pit-cam-north-rim-07',
      report_text:
        'Rockfall berm closure across North Rim Haul Road near crusher weighbridge.',
      radius_m: 100,
      source_mode: 'auto_feed',
    },
    {
      coord: [76.554, 15.080],
      channel_source: 'PIT RADIO',
      hazard_type: 'debris',
      media_ref: 'pit-cam-east-switchback-02',
      report_text:
        'Loose overburden spill along East Switchback Bench B2 turnout shoulder.',
      radius_m: 110,
      source_mode: 'auto_feed',
    },
  ],
};

/** Stable dedup key for a simulated feed report based on site, channel, and coordinate. */
export function getCitizenFeedSampleKey(
  siteId: string,
  sample: Pick<CitizenReportRequest, 'coord' | 'channel_source'>
): string {
  const channel = (sample.channel_source ?? 'FIELD REPORT').trim().toUpperCase();
  const lng = Number(sample.coord[0]).toFixed(4);
  const lat = Number(sample.coord[1]).toFixed(4);
  return `${siteId}|${channel}|${lng},${lat}`;
}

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
  emittedKeys?: Set<string>;
  onEmit: (payload: CitizenReportRequest) => void | Promise<void>;
  onComplete?: () => void;
}

export interface CitizenFeedController {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
}

/**
 * Decoupled finite timer controller for optional field-report streaming.
 * Emits each distinct sample at most once per run, stops cleanly when exhausted,
 * and clears interval timers deterministically on stop().
 */
export function createCitizenFeedController(
  options: CitizenFeedControllerOptions
): CitizenFeedController {
  const samples = getSampleCitizenReportsForSite(options.siteId);
  const intervalMs = Math.max(2000, options.intervalMs ?? 12000);
  const emittedKeys = options.emittedKeys ?? new Set<string>();
  let timerId: ReturnType<typeof setInterval> | null = null;
  let cursor = 0;

  const stop = () => {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  const findNextPending = (): { sample: CitizenReportRequest; key: string } | null => {
    while (cursor < samples.length) {
      const candidate = samples[cursor];
      cursor += 1;
      const key = getCitizenFeedSampleKey(options.siteId, candidate);
      if (!emittedKeys.has(key)) {
        return { sample: candidate, key };
      }
    }
    return null;
  };

  const start = () => {
    stop();
    const hasPending = samples.some(
      (s) => !emittedKeys.has(getCitizenFeedSampleKey(options.siteId, s))
    );
    if (!hasPending) {
      options.onComplete?.();
      return;
    }
    timerId = setInterval(() => {
      const next = findNextPending();
      if (!next) {
        stop();
        options.onComplete?.();
        return;
      }
      emittedKeys.add(next.key);
      void options.onEmit({
        ...next.sample,
        coord: [next.sample.coord[0], next.sample.coord[1]],
      });
      const moreLeft = samples.some(
        (s) => !emittedKeys.has(getCitizenFeedSampleKey(options.siteId, s))
      );
      if (!moreLeft) {
        stop();
        options.onComplete?.();
      }
    }, intervalMs);
  };

  return {
    start,
    stop,
    isRunning: () => timerId !== null,
  };
}
