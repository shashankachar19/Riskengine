import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { dubaiScenario } from '../scenarios';

vi.mock('../store/SimContext', () => ({
  useSimulation: () => ({
    startMission: vi.fn(),
    missionStarted: false,
    selectScenario: vi.fn(),
    activeScenario: dubaiScenario,
    engineMode: 'live',
    isCheckingBackend: false,
    retryBackendConnection: vi.fn(),
  }),
}));

import WelcomeModal from './WelcomeModal';

describe('WelcomeModal executive plain-English onboarding copy', () => {
  it('renders plain-English scenario headlines, crew counts, simulated-data disclosure, and CTA without jargon', () => {
    const html = renderToStaticMarkup(React.createElement(WelcomeModal));

    expect(html).toContain(
      'AI emergency dispatch and live rerouting with human approval. Choose a crisis scenario to test.'
    );
    expect(html).toContain('Simulated demo data &amp; agency alerts');

    // Scenario headlines & descriptions
    expect(html).toContain('Dubai Metro Blue Line');
    expect(html).toContain('Underground Tunnel Flood &amp; Highway Closure');
    expect(html).toContain('52 Crew on Site');
    expect(html).toContain('Tunnel Depth: 32m');

    expect(html).toContain('Open-Cast Iron Ore Mine');
    expect(html).toContain('Mine Wall Rockslide &amp; Blocked Rescue Ramp');
    expect(html).toContain('42 Workers on Site');

    expect(html).toContain('Teesta Valley Hydro Dam');
    expect(html).toContain('Glacial Flood Wave &amp; Bridge Washout');
    expect(html).toContain('58 Staff on Site');

    expect(html).toContain('Human Approval Required Before Every Dispatch');
    expect(html).toContain('Launch Command Center');

    // Ensure cryptic engineering jargon and raw coords stay out of welcome screen
    for (const forbidden of [
      'Sabkha',
      'sabkha',
      'Piezometer',
      'GLOF',
      'TBM',
      'RUN-OF-RIVER',
      'CRISIS OS v2.4',
      'SAFETY GATE HITL-409 READY',
      '25.19°N',
    ]) {
      expect(html).not.toContain(forbidden);
    }
  });
});
