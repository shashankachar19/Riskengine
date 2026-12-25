import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_AUTO_FEED_ENABLED,
  createCitizenFeedController,
  getCitizenFeedSampleKey,
  getDefaultChannelForSite,
  getSampleCitizenReportsForSite,
  shouldAutoFeedFire,
} from './citizenFeedAdapter';

afterEach(() => {
  vi.useRealTimers();
});

describe('citizenFeedAdapter decoupled field-report module', () => {
  it('defaults auto-feed strictly OFF and maps all 3 canonical intake channels', () => {
    expect(DEFAULT_AUTO_FEED_ENABLED).toBe(false);
    expect(getDefaultChannelForSite('dubai-metro-blue')).toBe('RTA MADINATI');
    expect(getDefaultChannelForSite('flood-response')).toBe('ERSS DIAL-112');
    expect(getDefaultChannelForSite('mine-crisis')).toBe('PIT RADIO');

    const allowedChannelsBySite: Record<string, string[]> = {
      'dubai-metro-blue': ['RTA MADINATI', 'DUBAI POLICE EYE'],
      'flood-response': ['ERSS DIAL-112'],
      'mine-crisis': ['PIT RADIO'],
    };

    for (const siteId of ['dubai-metro-blue', 'flood-response', 'mine-crisis']) {
      const samples = getSampleCitizenReportsForSite(siteId);
      expect(samples.length).toBeGreaterThanOrEqual(3);
      expect(samples.length).toBeLessThanOrEqual(5);
      const uniqueKeys = new Set(samples.map((s) => getCitizenFeedSampleKey(siteId, s)));
      expect(uniqueKeys.size).toBe(samples.length);
      expect(
        samples.some((s) => /\b(?:rumor|unconfirmed|maybe)\b/i.test(s.report_text))
      ).toBe(true);
      const credibleCount = samples.filter(
        (s) => !/\b(?:rumor|unconfirmed|maybe)\b/i.test(s.report_text)
      ).length;
      expect(credibleCount).toBeGreaterThanOrEqual(2);
      for (const sample of samples) {
        expect(allowedChannelsBySite[siteId]).toContain(sample.channel_source);
        expect(sample.source_mode).toBe('auto_feed');
        expect(sample.coord).toHaveLength(2);
      }
    }
    expect(
      getSampleCitizenReportsForSite('dubai-metro-blue').map((s) => s.channel_source)
    ).toContain('DUBAI POLICE EYE');
  });

  it('prevents auto-feed firing under OBSERVER, OFFLINE DRILL, disabled, or RESOLVED states', () => {
    expect(
      shouldAutoFeedFire({
        enabled: true,
        engineMode: 'live',
        authRole: 'COMMANDER',
        missionStarted: true,
        backendStatus: 'AWAITING_APPROVAL',
        step: 3,
      })
    ).toBe(true);

    expect(
      shouldAutoFeedFire({
        enabled: false,
        engineMode: 'live',
        authRole: 'COMMANDER',
        missionStarted: true,
        backendStatus: 'AWAITING_APPROVAL',
        step: 3,
      })
    ).toBe(false);

    expect(
      shouldAutoFeedFire({
        enabled: true,
        engineMode: 'offline',
        authRole: 'COMMANDER',
        missionStarted: true,
        backendStatus: null,
        step: 1,
      })
    ).toBe(false);

    expect(
      shouldAutoFeedFire({
        enabled: true,
        engineMode: 'live',
        authRole: 'OBSERVER',
        missionStarted: true,
        backendStatus: 'AWAITING_APPROVAL',
        step: 3,
      })
    ).toBe(false);

    expect(
      shouldAutoFeedFire({
        enabled: true,
        engineMode: 'live',
        authRole: 'COMMANDER',
        missionStarted: true,
        backendStatus: 'RESOLVED',
        step: 4,
      })
    ).toBe(false);
  });

  it('clears scheduled timers cleanly when stopped or torn down', () => {
    vi.useFakeTimers();
    const emitted: string[] = [];
    const ctrl = createCitizenFeedController({
      siteId: 'dubai-metro-blue',
      intervalMs: 4000,
      onEmit: (sample) => {
        emitted.push(sample.report_text);
      },
    });
    ctrl.start();
    vi.advanceTimersByTime(4500);
    expect(emitted).toHaveLength(1);

    ctrl.stop();
    vi.advanceTimersByTime(20000);
    expect(emitted).toHaveLength(1);
  });

  it('emits each distinct sample at most once, stops automatically when exhausted, and respects shared dedup set', () => {
    vi.useFakeTimers();
    const emittedKeys = new Set<string>();
    const emitted: string[] = [];
    const onComplete = vi.fn();
    const samples = getSampleCitizenReportsForSite('dubai-metro-blue');

    const ctrl = createCitizenFeedController({
      siteId: 'dubai-metro-blue',
      intervalMs: 2000,
      emittedKeys,
      onEmit: (sample) => {
        emitted.push(sample.report_text);
      },
      onComplete,
    });
    ctrl.start();
    vi.advanceTimersByTime(60000);

    expect(emitted).toHaveLength(samples.length);
    expect(new Set(emitted).size).toBe(samples.length);
    expect(ctrl.isRunning()).toBe(false);
    expect(onComplete).toHaveBeenCalledTimes(1);

    // Restarting with the same emittedKeys must not re-emit duplicates
    const onCompleteAgain = vi.fn();
    const ctrlRestart = createCitizenFeedController({
      siteId: 'dubai-metro-blue',
      intervalMs: 2000,
      emittedKeys,
      onEmit: (sample) => {
        emitted.push(sample.report_text);
      },
      onComplete: onCompleteAgain,
    });
    ctrlRestart.start();
    vi.advanceTimersByTime(10000);
    expect(emitted).toHaveLength(samples.length);
    expect(onCompleteAgain).toHaveBeenCalledTimes(1);
  });
});
