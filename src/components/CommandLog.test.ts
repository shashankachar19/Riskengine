import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../store/SimContext', () => ({
  useSimulation: () => ({
    visibleLogs: [
      {
        id: 'log-tool',
        timestamp: '12:00:01',
        level: 'routing',
        source: 'RouteNavigator // TOOL_CALL',
        message: 'compute_route: distance_km=18.14',
        step: 3,
        kind: 'tool_call',
        agentName: 'RouteNavigator',
        toolCall: {
          toolName: 'compute_route',
          argsSummary: 'site_id=dubai-metro-blue',
          resultSummary: 'distance_km=18.14, eta_s=675.8, blocked_edges=4',
          latencyMs: 14.2,
        },
      },
      {
        id: 'log-plan',
        timestamp: '12:00:02',
        level: 'command',
        source: 'PROTOCOL // HITL-409',
        message: 'Protocol HITL-409: DCD Tunnel Rescue Unit 2 — Bypass via Festival City.',
        step: 3,
        agentName: 'AuditSafety',
        kind: 'decision',
      },
    ],
    state: { isProcessing: false, processingMessage: '' },
    engineMode: 'live',
    liveSession: {
      toolCallsCount: 1,
      piiRedactionsCount: 1,
      operationalTimeline: [],
    },
  }),
}));

import CommandLog from './CommandLog';

describe('CommandLog plain-English activity feed', () => {
  it('omits technical details toggle and tool_call payloads, rendering calm single-label plain-English rows', () => {
    const html = renderToStaticMarkup(React.createElement(CommandLog));
    expect(html).not.toContain('Show technical details');
    expect(html).not.toContain('toggle-technical-details-btn');
    expect(html).not.toContain('Plain-English step timeline');
    expect(html).toContain('Safety Check');
    expect(html).toContain('DCD Tunnel Rescue Unit 2 — Bypass via Festival City.');
    expect(html).toContain('Privacy Safe (1)');

    // Raw tool_call payload card is never rendered in UI
    expect(html).not.toContain('data-testid="tool-call-card"');
    expect(html).not.toContain('ARGS:');
    expect(html).not.toContain('Protocol HITL-409:');
  });
});
