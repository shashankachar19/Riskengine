import { describe, expect, it } from 'vitest';
import { ALL_SCENARIOS, getScenarioById } from './index';

describe('Module 5B 3-scenario registry & operational parity', () => {
  it('registers strictly the 3 canonical operational scenarios and falls back cleanly', () => {
    expect(ALL_SCENARIOS.map((s) => s.id)).toEqual([
      'dubai-metro-blue',
      'mine-crisis',
      'flood-response',
    ]);
    expect(getScenarioById('metro-collapse').id).toBe('dubai-metro-blue');
  });

  it('maintains exact sector workforce parity across S1, S4, resourcePanel, and impactReport', () => {
    const expected: Record<string, { total: number; s1: number; s4: number }> = {
      'dubai-metro-blue': { total: 52, s1: 38, s4: 14 },
      'mine-crisis': { total: 42, s1: 25, s4: 17 },
      'flood-response': { total: 58, s1: 34, s4: 24 },
    };

    for (const scenario of ALL_SCENARIOS) {
      const target = expected[scenario.id];
      expect(target).toBeDefined();
      const s1 = scenario.map.sectors.find((s) => s.id === 'S1');
      const s4 = scenario.map.sectors.find((s) => s.id === 'S4');
      expect(s1?.workerCount).toBe(target.s1);
      expect(s4?.workerCount).toBe(target.s4);
      expect(scenario.impactReport.totalWorkers).toBe(target.total);
      expect(scenario.impactReport.exposedWorkers).toBe(target.s4);
      expect(s1?.tooltipItems.join(' ')).toContain(String(target.s1));

      const personnelRow = scenario.resourcePanel.find((r) => r.id === 'personnel');
      expect(personnelRow?.count).toBe(target.total);
    }
  });

  it('eliminates stale offline route figures from mineScenario telemetry logs', () => {
    const mine = getScenarioById('mine-crisis');
    const serialized = JSON.stringify(mine);
    expect(serialized).not.toContain('1.8 km');
    expect(serialized).not.toContain('3.4 min');
    expect(serialized).toContain('12.4 mm');
  });
});
