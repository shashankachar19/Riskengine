import { useSimulation } from '../store/SimContext';
import type {
  CitizenReportRecord,
  CorridorClearanceRecord,
  OperationalTimelineEntry,
} from '../types/protocol';
import { formatOffsetClock } from '../utils/fleetSync';
import {
  Download,
  Home,
  RotateCcw,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { RiskEngineLogo, getRiskEngineLogoSvgHtml } from './icons/SvgIcons';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Format raw seconds into concise executive duration text (e.g. '21m 11s' or '12.40s'). */
export function formatExecutiveDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0s';
  if (seconds < 60) {
    return `${seconds.toFixed(2)}s`;
  }
  const rounded = Math.round(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

/** Translate technical tool traces into crisp plain-English executive action summaries. */
export function summarizeToolTracePlainEnglish(trace: {
  tool_name: string;
  args_summary: string;
  result_summary: string;
}): string {
  const args = trace.args_summary || '';
  const res = trace.result_summary || '';
  switch (trace.tool_name) {
    case 'query_exposed_personnel': {
      const zone = args.match(/hazard_zone=([^\s,]+)/)?.[1] ?? 'S4';
      const exp = res.match(/exposed=(\d+)/)?.[1];
      const tot = res.match(/total_site_crew=(\d+)/)?.[1];
      return exp && tot
        ? `Checked exposed staff in Sector ${zone}: ${exp} of ${tot} crew inside hazard zone`
        : `Checked exposed personnel roster in Sector ${zone}`;
    }
    case 'query_available_fleet': {
      const avail = res.match(/available=(\d+\/\d+)/)?.[1];
      const assets = res.split('asset(s):')[1]?.trim();
      return avail
        ? `Checked emergency vehicle readiness: ${avail} available (${assets || 'site fleet'})`
        : 'Checked emergency vehicle availability across site depots';
    }
    case 'invalidate_edges_near': {
      const inv = res.match(/invalidated=(\d+)/)?.[1] ?? '0';
      const rad = args.match(/radius_m=([0-9.]+)/)?.[1];
      return `Blocked ${inv} road segment(s) inside ${rad ? `${Math.round(Number(rad))}m` : 'active'} hazard zone`;
    }
    case 'compute_route': {
      const dist = res.match(/distance_km=([0-9.]+)/)?.[1];
      const eta = res.match(/eta_s=([0-9.]+)/)?.[1];
      const blocked = res.match(/blocked_edges=(\d+)/)?.[1];
      const mode = res.match(/mode=([^\s,]+)/)?.[1] ?? 'ground';
      const etaTxt = eta ? formatExecutiveDuration(Number(eta)) : 'calculated ETA';
      return dist
        ? `Calculated ${Number(dist).toFixed(2)} km ${mode} rescue route avoiding ${blocked ?? '0'} blocked segment(s) (${etaTxt} drive)`
        : 'Calculated safest rescue route across live road network';
    }
    case 'update_fleet_manifest': {
      const active = res.match(/active=([^\s,]+)/)?.[1] ?? 'selected unit';
      const stuck = res.match(/stuck=(\d+)/)?.[1] ?? '0';
      return `Updated rescue fleet dispatch: assigned ${active} (${stuck} unavailable)`;
    }
    case 'ingest_citizen_report': {
      const ch = args.match(/channel=([^,]+)/)?.[1]?.trim() ?? 'public feed';
      const red = res.match(/pii_redacted=(\d+)/)?.[1] ?? '0';
      return `Logged road obstruction report from ${ch} (${red} personal detail(s) masked)`;
    }
    case 'validate_corridor_impact': {
      const status = res.match(/status=([^,]+)/)?.[1]?.trim() ?? 'CHECKED';
      const conf = res.match(/confidence=([0-9.]+)/)?.[1];
      const edges = res.match(/invalidated_edges=(\d+)/)?.[1] ?? '0';
      const pct = conf ? `${Math.round(Number(conf) * 100)}% confidence` : 'verified';
      return `Checked citizen report impact (${pct}, ${status}); ${edges} road segment(s) closed`;
    }
    case 'compute_route_lac_sectors': {
      const secs = res.match(/sectors=(\d+)/)?.[1] ?? 'multiple';
      return `Mapped ${secs} mobile driver alert zone(s) along approved rescue corridor`;
    }
    case 'dispatch_corridor_clearance': {
      const sigs = res.match(/signals=(\d+)/)?.[1] ?? '0';
      const dms = res.match(/dms=(\d+)/)?.[1] ?? '0';
      const saved = res.match(/saved_s=([0-9.]+)/)?.[1];
      const savedTxt = saved ? `~${formatExecutiveDuration(Number(saved))} saved` : 'priority active';
      if (/\bsite_id=mine-crisis\b/.test(args)) {
        return `Cleared ${sigs} haulage ramp checkpoint(s) and ${dms} pit dispatch signboard(s) (${savedTxt})`;
      }
      return `Cleared ${sigs} traffic signal(s) and ${dms} highway sign(s) (${savedTxt})`;
    }
    default:
      return `${trace.tool_name}: ${res || args}`;
  }
}

export interface AuditPrintHtmlInput {
  siteId?: string;
  scenarioName: string;
  locationName: string;
  lat: number;
  lng: number;
  auditId: string;
  authority: string;
  dateStr: string;
  timeStr: string;
  piiRedactionsCount: number;
  totalWorkers: number;
  replanCount: number;
  displayCoordTime: string;
  displayReplanTime: string;
  isLive: boolean;
  responderLabel: string;
  routeLabel: string;
  distanceKm: number | null;
  etaSeconds: number | null;
  blockedEdgesCount: number;
  toolTraces: Array<{
    agent_name: string;
    tool_name: string;
    args_summary: string;
    result_summary: string;
    latency_ms: number;
  }>;
  hitlDecisions: Array<{
    commander_id: string;
    decision: string;
    commander_note: string;
  }>;
  operationalTimeline?: OperationalTimelineEntry[];
  citizenReports?: CitizenReportRecord[];
  corridorClearance?: CorridorClearanceRecord | null;
  metrics: Array<{ label: string; simType: string; result: string }>;
}

export function buildAuditReportPrintHtml(input: AuditPrintHtmlInput): string {
  const {
    siteId,
    scenarioName,
    locationName,
    lat,
    lng,
    auditId,
    authority,
    dateStr,
    timeStr,
    piiRedactionsCount,
    totalWorkers,
    replanCount,
    displayCoordTime,
    displayReplanTime,
    isLive,
    responderLabel,
    routeLabel,
    distanceKm,
    etaSeconds,
    blockedEdgesCount,
    toolTraces,
    hitlDecisions,
    operationalTimeline = [],
    citizenReports = [],
    corridorClearance = null,
    metrics,
  } = input;

  const c = {
    bodyBg: '#F6EFE2',
    bodyFg: '#442C1B',
    headerBorder: '#CC9E4C',
    logoSpan: '#6B2717',
    metaFg: '#465B63',
    bannerBg: '#EFE4D0',
    bannerBorder: '#CC9E4C',
    bannerTitle: '#442C1B',
    bannerSub: '#6B2717',
    stampBg: '#442C1B',
    stampFg: '#F6EFE2',
    statBorder: '#8B9EA5',
    statBg: '#EFE4D0',
    statLabel: '#442C1B',
    statAccent: '#7A5412',
    statSecondary: '#465B63',
    statDark: '#442C1B',
    secTitle: '#442C1B',
    secBar: '#CC9E4C',
    tableBorder: '#8B9EA5',
    thFg: '#442C1B',
    thBg: '#E0D0B6',
    thBorder: '#8B9EA5',
    tdBorder: '#E0D0B6',
    strongFg: '#442C1B',
    manualFg: '#5C422E',
    aiFg: '#6B2717',
    pillApproveBg: '#CC9E4C',
    pillApproveFg: '#442C1B',
    pillApproveBorder: '#B88A3B',
    pillRejectBg: '#6B2717',
    pillRejectFg: '#F6EFE2',
    pillRejectBorder: '#551E11',
  };

  const logoSvg = getRiskEngineLogoSvgHtml(38);

  const toolTracesHtml =
    toolTraces.length > 0
      ? `
        <div class="sec-title">Verified AI Action Log</div>
        <table class="audit-table">
          <colgroup>
            <col style="width: 18%" />
            <col style="width: 68%" />
            <col style="width: 14%" />
          </colgroup>
          <thead>
            <tr>
              <th>AI Role</th>
              <th>Plain-English Action &amp; Technical Trace</th>
              <th>Compute Time</th>
            </tr>
          </thead>
          <tbody>
            ${toolTraces
              .map(
                (tr) => `
              <tr>
                <td class="cell-strong">${escapeHtml(tr.agent_name)}</td>
                <td class="manual">
                  <div><strong>${escapeHtml(summarizeToolTracePlainEnglish(tr))}</strong></div>
                  <div style="margin-top:2px;font-size:10px;color:#5C422E;opacity:0.85;">${escapeHtml(tr.tool_name)} · ${escapeHtml(tr.args_summary)} -&gt; ${escapeHtml(tr.result_summary)}</div>
                </td>
                <td class="ai">${tr.latency_ms.toFixed(2)} ms</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `
      : '';

  const hitlDecisionsHtml =
    hitlDecisions.length > 0
      ? `
        <div class="sec-title">HITL-409 Commander Authorization Audit Trail</div>
        <table class="audit-table hitl-table">
          <colgroup>
            <col style="width: 22%" />
            <col style="width: 18%" />
            <col style="width: 60%" />
          </colgroup>
          <thead>
            <tr>
              <th>Commander ID</th>
              <th>Decision</th>
              <th>PII-Sanitized Directive Note</th>
            </tr>
          </thead>
          <tbody>
            ${hitlDecisions
              .map(
                (dec) => `
              <tr>
                <td class="cell-strong">${escapeHtml(dec.commander_id)}</td>
                <td><span class="decision-pill ${dec.decision === 'approve' ? 'pill-approve' : 'pill-reject'}">${escapeHtml(dec.decision.toUpperCase())}</span></td>
                <td class="manual">${escapeHtml(dec.commander_note)}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `
      : '';

  const timelineHtml =
    operationalTimeline.length > 0
      ? `
        <div class="sec-title">Operational Dual-Clock Timeline</div>
        <table class="audit-table">
          <colgroup>
            <col style="width: 24%" />
            <col style="width: 15%" />
            <col style="width: 16%" />
            <col style="width: 45%" />
          </colgroup>
          <thead>
            <tr>
              <th>Phase / Milestone</th>
              <th>Clock / Time</th>
              <th>Clock Type</th>
              <th>Operational Detail</th>
            </tr>
          </thead>
          <tbody>
            ${operationalTimeline
              .map((entry) => {
                const isAi = entry.source === 'AI_COMPUTE';
                const clockVal = isAi
                  ? `${(entry.measured_ai_ms ?? 0).toFixed(1)} ms`
                  : formatOffsetClock(entry.offset_seconds);
                const clockBadge = isAi
                  ? '<span class="decision-pill pill-approve">AI COMPUTE</span>'
                  : '<span class="decision-pill" style="background:#442C1B;color:#CC9E4C;border:1px solid #8B9EA5;">FIELD OPS</span>';
                return `
              <tr>
                <td class="cell-strong">${escapeHtml(entry.label)}</td>
                <td class="ai">${escapeHtml(clockVal)}</td>
                <td>${clockBadge}</td>
                <td class="manual">${escapeHtml(entry.detail)}</td>
              </tr>
            `;
              })
              .join('')}
          </tbody>
        </table>
      `
      : '';

  const citizenReportsHtml =
    citizenReports.length > 0
      ? `
        <div class="sec-title">Citizen Reports &amp; Operator Obstruction Feed</div>
        <table class="audit-table">
          <colgroup>
            <col style="width: 14%" />
            <col style="width: 19%" />
            <col style="width: 24%" />
            <col style="width: 43%" />
          </colgroup>
          <thead>
            <tr>
              <th>Report ID</th>
              <th>Channel / Hazard</th>
              <th>Verification &amp; Status</th>
              <th>PII-Sanitized Summary &amp; Signals</th>
            </tr>
          </thead>
          <tbody>
            ${citizenReports
              .map((rep) => {
                const isVerified = rep.verified ?? rep.status_label !== 'UNVERIFIED_NOISE';
                const confPct = Math.round((rep.confidence_score ?? 0.85) * 100);
                const verifyTag = isVerified
                  ? `VERIFIED · ${confPct}%`
                  : `UNVERIFIED NOISE · ${confPct}%`;
                const verifyPill = isVerified
                  ? `<span class="decision-pill pill-approve">${verifyTag}</span>`
                  : `<span class="decision-pill" style="background:#8B9EA5;color:#442C1B;border:1px solid #442C1B;">${verifyTag}</span>`;
                const hazardLabel = (rep.hazard_type ?? 'vehicle_obstruction').replace(/_/g, ' ').toUpperCase();
                const sigList =
                  rep.corroborating_signals && rep.corroborating_signals.length > 0
                    ? `<div style="margin-top:3px;font-size:10px;color:#465B63;">Signals: ${escapeHtml(rep.corroborating_signals.join(' · '))}</div>`
                    : '';
                return `
              <tr>
                <td class="cell-strong">${escapeHtml(rep.report_id)}</td>
                <td class="manual">${escapeHtml(rep.channel_source)}<br/>${escapeHtml(hazardLabel)}</td>
                <td>${verifyPill}<div style="margin-top:4px;"><span class="decision-pill ${rep.corridor_impacted ? 'pill-reject' : 'pill-approve'}">${escapeHtml(rep.status_label)}</span></div></td>
                <td class="manual">${escapeHtml(rep.sanitized_report)}${sigList}</td>
              </tr>
            `;
              })
              .join('')}
          </tbody>
        </table>
      `
      : '';

  const isMineSite = (siteId ?? corridorClearance?.site_id) === 'mine-crisis';
  const preemptionMetricLabel = isMineSite
    ? 'Haulage Checkpoints'
    : 'Signals Preempted';
  const signboardMetricLabel = isMineSite ? 'Pit Signboards' : 'Highway Signs';
  const preemptionCountNoun = isMineSite
    ? 'Haulage Checkpoint(s)'
    : 'Signal Preemption(s)';

  const clearanceHtml =
    corridorClearance !== null
      ? `
        <div class="sec-title">Corridor Clearance Broadcasts &amp; Telecom LAC Sectors</div>
        <table class="audit-table">
          <colgroup>
            <col style="width: 24%" />
            <col style="width: 20%" />
            <col style="width: 26%" />
            <col style="width: 30%" />
          </colgroup>
          <thead>
            <tr>
              <th>Agency / Channel</th>
              <th>Protocol</th>
              <th>LAC Sectors / Scope</th>
              <th>Dispatch Broadcast &amp; Status</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="cell-strong">Quantified Clearance KPIs</td>
              <td class="ai">${preemptionMetricLabel}: ${corridorClearance.signals_preempted ?? corridorClearance.signal_preemptions_count}<br/>${signboardMetricLabel}: ${corridorClearance.dms_gantries_updated ?? 0}</td>
              <td class="manual">Est. Time Saved: ~${formatExecutiveDuration(corridorClearance.estimated_time_saved_s ?? 0)} (~${Math.round(corridorClearance.estimated_time_saved_s ?? 0)}s)<br/>V2X Buffer: ${corridorClearance.v2x_buffer_radius_m ?? 500}m · Escort: ${escapeHtml(corridorClearance.escort_dispatch_ref || 'N/A')}</td>
              <td class="manual">Agencies Notified: ${escapeHtml((corridorClearance.agencies_notified ?? []).join(', ') || corridorClearance.authority)}</td>
            </tr>
            ${corridorClearance.clearance_channels
              .map(
                (ch) => `
              <tr>
                <td class="cell-strong">${escapeHtml(ch.agency)}</td>
                <td class="ai">${escapeHtml(ch.protocol)}</td>
                <td class="manual">${escapeHtml(ch.target_scope)}</td>
                <td class="manual">${escapeHtml(ch.message)} (${escapeHtml(ch.status)})</td>
              </tr>
            `
              )
              .join('')}
            ${
              corridorClearance.lac_sectors.length > 0
                ? `
              <tr>
                <td class="cell-strong">Telecom LAC Coverage</td>
                <td class="ai">${corridorClearance.signals_preempted ?? corridorClearance.signal_preemptions_count} ${preemptionCountNoun}</td>
                <td class="manual">${corridorClearance.lac_sectors.map((s) => escapeHtml(s.lac_code)).join(', ')}</td>
                <td class="manual">${escapeHtml(corridorClearance.summary)}</td>
              </tr>
            `
                : ''
            }
          </tbody>
        </table>
      `
      : '';

  return `
      <!DOCTYPE html>
      <html>
      <head>
        <title>RiskEngine Incident Impact Report — ${escapeHtml(scenarioName)}</title>
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body { font-family: 'Outfit', 'Segoe UI', system-ui, -apple-system, sans-serif; background: ${c.bodyBg}; color: ${c.bodyFg}; padding: 36px; line-height: 1.5; }
          .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 3px solid ${c.headerBorder}; padding-bottom: 20px; margin-bottom: 22px; }
          .brand { display: flex; align-items: center; gap: 14px; }
          .logo-text { font-size: 24px; font-weight: 900; letter-spacing: -0.5px; }
          .logo-text span { color: ${c.logoSpan}; }
          .tagline { font-size: 10px; font-family: 'JetBrains Mono', 'Consolas', monospace; font-weight: 700; color: ${c.metaFg}; letter-spacing: 1.8px; text-transform: uppercase; margin-top: 2px; }
          .meta { font-size: 11px; color: ${c.metaFg}; font-family: 'JetBrains Mono', 'Consolas', monospace; text-align: right; line-height: 1.55; }
          .banner { background: ${c.bannerBg}; border: 2px solid ${c.bannerBorder}; border-radius: 12px; padding: 16px 20px; margin-bottom: 22px; display: flex; align-items: center; justify-content: space-between; }
          .banner h2 { color: ${c.bannerTitle}; font-size: 17px; font-weight: 900; }
          .banner p { color: ${c.bannerSub}; font-size: 12px; font-weight: 600; margin-top: 3px; }
          .stamp { font-family: 'JetBrains Mono', 'Consolas', monospace; font-size: 10px; font-weight: 700; background: ${c.stampBg}; color: ${c.stampFg}; border: 1px solid ${c.bannerBorder}; padding: 6px 12px; border-radius: 8px; letter-spacing: 1.5px; white-space: nowrap; }
          .stats { display: flex; gap: 14px; margin-bottom: 24px; }
          .stat { flex: 1; text-align: center; padding: 14px 10px; border-radius: 12px; border: 2px solid ${c.statBorder}; background: ${c.statBg}; }
          .stat .num { font-size: 24px; font-weight: 900; font-family: 'JetBrains Mono', 'Consolas', monospace; }
          .stat .label { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.2px; color: ${c.statLabel}; margin-top: 4px; }
          .stat.accent .num { color: ${c.statAccent}; }
          .stat.secondary .num { color: ${c.statSecondary}; }
          .stat.dark .num { color: ${c.statDark}; }
          .sec-title { font-size: 12px; font-weight: 900; text-transform: uppercase; letter-spacing: 1.8px; color: ${c.secTitle}; margin: 18px 0 10px 0; display: flex; align-items: center; gap: 8px; break-after: avoid; page-break-after: avoid; }
          .sec-title::before { content: ""; display: inline-block; width: 4px; height: 14px; background: ${c.secBar}; border-radius: 2px; }
          table.audit-table { display: table; width: 100%; table-layout: fixed; border-collapse: collapse; margin-bottom: 22px; border: 1px solid ${c.tableBorder}; }
          table.audit-table thead { display: table-header-group; }
          table.audit-table tbody { display: table-row-group; }
          table.audit-table tr { display: table-row; break-inside: avoid; page-break-inside: avoid; }
          table.audit-table th { display: table-cell; text-align: left; vertical-align: middle; padding: 9px 12px; font-size: 10px; font-weight: 900; text-transform: uppercase; letter-spacing: 1.2px; color: ${c.thFg}; background: ${c.thBg}; border-bottom: 2px solid ${c.thBorder}; }
          table.audit-table td { display: table-cell; vertical-align: top; padding: 10px 12px; font-size: 12px; line-height: 1.45; border-bottom: 1px solid ${c.tdBorder}; white-space: normal; overflow-wrap: anywhere; word-break: break-word; }
          .cell-strong { font-weight: 800; color: ${c.strongFg}; }
          .manual { color: ${c.manualFg}; font-family: 'JetBrains Mono', 'Consolas', monospace; font-size: 11px; }
          .ai { color: ${c.aiFg}; font-weight: 700; font-family: 'JetBrains Mono', 'Consolas', monospace; font-size: 11px; }
          .decision-pill { display: inline-block; padding: 3px 8px; border-radius: 5px; font-family: 'JetBrains Mono', 'Consolas', monospace; font-size: 10px; font-weight: 800; letter-spacing: 0.8px; text-transform: uppercase; white-space: nowrap; }
          .pill-approve { background: ${c.pillApproveBg}; color: ${c.pillApproveFg}; border: 1px solid ${c.pillApproveBorder}; }
          .pill-reject { background: ${c.pillRejectBg}; color: ${c.pillRejectFg}; border: 1px solid ${c.pillRejectBorder}; }
          .footer { border-top: 2px solid ${c.tableBorder}; padding-top: 14px; margin-top: 8px; font-size: 11px; color: ${c.metaFg}; display: flex; justify-content: space-between; align-items: center; font-family: 'JetBrains Mono', 'Consolas', monospace; }
          @media print {
            @page { size: A4; margin: 14mm; }
            body { padding: 0; }
            .header, .banner, .stats, table.audit-table tr, .footer { break-inside: avoid; page-break-inside: avoid; }
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="brand">
            ${logoSvg}
            <div>
              <div class="logo-text">RISK<span>ENGINE.</span></div>
              <div class="tagline">Autonomous Crisis Command &amp; Response Platform</div>
            </div>
          </div>
          <div class="meta">
            AUDIT ID: ${escapeHtml(auditId)} // ${escapeHtml(authority)}<br/>
            Scenario: ${escapeHtml(scenarioName)}<br/>
            Location: ${escapeHtml(locationName)} (${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E)<br/>
            Timestamp: ${escapeHtml(dateStr)} — ${escapeHtml(timeStr)} · PII Redactions: ${piiRedactionsCount}
          </div>
        </div>

        <div class="banner">
          <div>
            <h2>MISSION ACCOMPLISHED // ZERO CASUALTIES</h2>
            <p>${totalWorkers} of ${totalWorkers} site personnel successfully extracted via autonomous multi-agent dynamic bypass (${replanCount} replan cycles).</p>
          </div>
          <div class="stamp">VERIFIED: PASS</div>
        </div>

        <div class="stats">
          <div class="stat accent"><div class="num">${escapeHtml(displayCoordTime)}</div><div class="label">Coordination Cycle</div></div>
          <div class="stat secondary"><div class="num">${escapeHtml(displayReplanTime)}</div><div class="label">Dynamic Replanning</div></div>
          <div class="stat dark"><div class="num">${totalWorkers}/${totalWorkers}</div><div class="label">Personnel Secured</div></div>
          <div class="stat accent"><div class="num">0</div><div class="label">Casualties / Injuries</div></div>
        </div>

        ${toolTracesHtml}
        ${hitlDecisionsHtml}
        ${timelineHtml}
        ${citizenReportsHtml}
        ${clearanceHtml}

        ${
          !isLive
            ? `
        <div class="sec-title">Operational Telemetry &amp; Performance Audit</div>
        <table class="audit-table">
          <colgroup>
            <col style="width: 34%" />
            <col style="width: 36%" />
            <col style="width: 30%" />
          </colgroup>
          <thead>
            <tr>
              <th>Evaluation Parameter</th>
              <th>System Module</th>
              <th>Observed Result</th>
            </tr>
          </thead>
          <tbody>
            ${metrics
              .map(
                (m) => `
              <tr>
                <td class="cell-strong">${escapeHtml(m.label)}</td>
                <td class="manual">${escapeHtml(m.simType)}</td>
                <td class="ai">${escapeHtml(m.result)}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
        `
            : `
        <div class="sec-title">Verified Dispatch &amp; Route Summary</div>
        <table class="audit-table">
          <colgroup>
            <col style="width: 34%" />
            <col style="width: 66%" />
          </colgroup>
          <thead>
            <tr>
              <th>Telemetry Dimension</th>
              <th>Verified Live Value</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="cell-strong">Assigned Emergency Responder</td>
              <td class="ai">${escapeHtml(responderLabel)}</td>
            </tr>
            <tr>
              <td class="cell-strong">Active Bypass Route</td>
              <td class="manual">${escapeHtml(routeLabel)}</td>
            </tr>
            <tr>
              <td class="cell-strong">Route Distance / ETA / Blocked Segments</td>
              <td class="ai">${distanceKm !== null ? `${distanceKm.toFixed(2)} km` : 'Verified'} · ${etaSeconds !== null ? formatExecutiveDuration(etaSeconds) : 'Active'} · ${blockedEdgesCount} blocked segment(s) avoided</td>
            </tr>
            <tr>
              <td class="cell-strong">Compliance Governance Authority</td>
              <td class="manual">${escapeHtml(authority)}</td>
            </tr>
          </tbody>
        </table>
        `
        }

        <div class="footer">
          <div>RiskEngine Autonomous Command Platform — Verified Incident Audit Record · Simulated Telemetry &amp; Agency Broadcasts</div>
          <div>${escapeHtml(authority)} Compliant · Tool Invocations: ${toolTraces.length}</div>
        </div>
      </body>
      </html>
    `;
}

export default function ImpactReportModal() {
  const {
    state,
    activeScenario,
    closeImpactReport,
    resetSimulation,
    returnToHome,
    engineMode,
    liveSession,
  } = useSimulation();

  if (state.step < 4 || !state.showImpactReport) return null;

  const isLive = engineMode === 'live';
  const auditReport = isLive ? liveSession.liveAuditReport : null;

  const {
    totalWorkers,
    coordCycleTime: staticCoordTime,
    replanningTime: staticReplanTime,
    metrics,
  } = activeScenario.impactReport;

  const measuredResponseS =
    auditReport?.incident.response_time_s ?? liveSession.responseTimeSeconds;
  const measuredReplanS =
    auditReport?.incident.replan_latency_s ?? liveSession.replanLatencySeconds;

  const displayCoordTime =
    isLive && measuredResponseS !== null
      ? formatExecutiveDuration(measuredResponseS)
      : staticCoordTime;
  const displayReplanTime =
    isLive && measuredReplanS !== null
      ? formatExecutiveDuration(measuredReplanS)
      : staticReplanTime;

  const auditId =
    auditReport?.incident.audit_id ?? liveSession.auditId ?? 'HITL-409-LOCAL';
  const authority = auditReport?.compliance_authority ?? 'ISO 22320';
  const badgeAuthority =
    authority === 'RTA / Dubai Civil Defence (DCD)' ? 'RTA / DCD' : authority;
  const toolTraces = auditReport?.agent_tool_traces ?? [];
  const hitlDecisions = auditReport?.hitl_decisions ?? [];
  const operationalTimeline =
    auditReport?.operational_timeline &&
    auditReport.operational_timeline.length > 0
      ? auditReport.operational_timeline
      : liveSession.operationalTimeline;
  const citizenReports =
    auditReport?.citizen_reports && auditReport.citizen_reports.length > 0
      ? auditReport.citizen_reports
      : liveSession.citizenReports;
  const corridorClearance =
    auditReport?.corridor_clearance ?? liveSession.corridorClearance;
  const toolCallsCount =
    auditReport !== null ? toolTraces.length : liveSession.toolCallsCount;
  const piiRedactionsCount =
    auditReport?.pii_redactions_count ?? liveSession.piiRedactionsCount;
  const replanCount =
    auditReport?.incident.replan_count ?? liveSession.replanCount;

  const handleDownloadPDF = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const now = new Date();
    const dateStr = now.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const timeStr = now.toLocaleTimeString('en-GB', { hour12: false });

    const printHtml = buildAuditReportPrintHtml({
      siteId: activeScenario.id,
      scenarioName: activeScenario.name,
      locationName: activeScenario.location.name,
      lat: activeScenario.location.lat,
      lng: activeScenario.location.lng,
      auditId,
      authority,
      dateStr,
      timeStr,
      piiRedactionsCount,
      totalWorkers,
      replanCount,
      displayCoordTime,
      displayReplanTime,
      isLive,
      responderLabel:
        liveSession.liveResponderUnitLabel || activeScenario.map.backupResponder.label,
      routeLabel:
        liveSession.liveAlternateRouteLabel || activeScenario.map.alternateRoute.label,
      distanceKm: liveSession.liveAlternateDistanceKm,
      etaSeconds: liveSession.liveAlternateEtaSeconds,
      blockedEdgesCount: liveSession.blockedEdgesCount,
      toolTraces,
      hitlDecisions,
      operationalTimeline,
      citizenReports,
      corridorClearance,
      metrics,
    });

    printWindow.document.write(printHtml);
    printWindow.document.close();
    setTimeout(() => {
      printWindow.print();
    }, 400);
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-2 sm:p-3 font-sans select-none">
      <div
        className="absolute inset-0 bg-[var(--re-backdrop)] backdrop-blur-sm"
        onClick={closeImpactReport}
      />

      <div
        data-testid="impact-report-modal"
        className="relative z-10 w-full max-w-4xl max-h-[90vh] bg-[var(--re-surface-card)] border border-[var(--re-border)] rounded-2xl shadow-[0_30px_80px_rgba(44,26,14,0.32)] animate-in zoom-in-95 fade-in duration-200 overflow-hidden flex flex-col"
      >
        {/* Compact Sticky Header */}
        <div className="px-5 py-2.5 bg-[var(--re-surface-alt)] border-b border-[var(--re-border)] flex items-center justify-between shrink-0 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 bg-[var(--re-dark-bg)] rounded-xl border border-[var(--re-dark-border)] shadow-sm flex items-center justify-center shrink-0">
              <RiskEngineLogo size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-black tracking-tight text-[var(--re-ink)] uppercase">
                  Incident Impact Report
                </h2>
                <span className="text-[10px] font-mono font-bold re-pill-accent border px-2 py-0.5 rounded-full uppercase">
                  {activeScenario.badge}
                </span>
                {isLive && (
                  <span
                    data-testid="live-audit-id-badge"
                    className="text-[10px] font-mono font-black bg-[var(--re-dark-bg)] text-[var(--re-dark-accent)] px-2.5 py-0.5 rounded-full uppercase whitespace-nowrap shrink-0"
                  >
                    {auditId} · {badgeAuthority}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--re-ink-subtle)] font-mono tracking-wide truncate">
                RiskEngine // {activeScenario.name} ({activeScenario.location.district})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="print-audit-pdf-btn"
              onClick={handleDownloadPDF}
              className="px-3 py-1.5 re-btn-accent text-[11px] font-mono font-black tracking-wider uppercase whitespace-nowrap flex items-center gap-1.5 rounded-xl transition-colors shadow-sm cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Print Audit PDF</span>
            </button>

            <button
              type="button"
              onClick={closeImpactReport}
              className="p-1.5 text-[var(--re-ink-subtle)] hover:text-[var(--re-ink)] rounded-xl transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 px-5 py-3 overflow-y-auto custom-scrollbar space-y-3 bg-[var(--re-surface-card)]">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="re-pill-accent border p-2.5 rounded-xl text-center">
              <span className="text-[10px] font-mono font-bold text-[var(--re-accent-text)] uppercase tracking-wider block">
                Coordination Cycle
              </span>
              <div className="text-2xl font-mono font-black text-[var(--re-ink)]">
                {displayCoordTime}
              </div>
              <span className="text-[10px] text-[var(--re-accent-text)] font-bold block truncate">
                {isLive ? 'Server-measured wall time' : 'Autonomous multi-agent eval'}
              </span>
            </div>

            <div className="re-pill-info border p-2.5 rounded-xl text-center">
              <span className="text-[10px] font-mono font-bold text-[var(--re-info-text)] uppercase tracking-wider block">
                Dynamic Replanning
              </span>
              <div className="text-2xl font-mono font-black text-[var(--re-info-text)]">
                {displayReplanTime}
              </div>
              <span className="text-[10px] text-[var(--re-info-text)] font-bold block truncate">
                {isLive
                  ? `${replanCount} HITL replan cycle(s)`
                  : 'Alternate route calculated'}
              </span>
            </div>

            <div className="bg-[var(--re-surface-alt)] border border-[var(--re-border)] p-2.5 rounded-xl text-center">
              <span className="text-[10px] font-mono font-bold text-[var(--re-ink-muted)] uppercase tracking-wider block">
                Personnel Accountability
              </span>
              <div className="text-2xl font-mono font-black text-[var(--re-ink)]">
                {totalWorkers}/{totalWorkers}
              </div>
              <span className="text-[10px] text-[var(--re-accent-text)] font-bold block">
                100% Safe (0 Casualties)
              </span>
            </div>
          </div>

          {isLive && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-[var(--re-dark-bg)] text-[var(--re-dark-fg)] font-mono text-xs">
              <span className="flex items-center gap-2">
                <Wrench className="w-3.5 h-3.5 text-[var(--re-dark-accent)]" />
                Tool Calls Logged: <strong className="text-[var(--re-dark-accent)]">{toolCallsCount}</strong>
              </span>
              <span className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--re-dark-accent)]" />
                PII Redactions: <strong className="text-[var(--re-dark-accent)]">{piiRedactionsCount}</strong>
              </span>
              <span>
                Authority: <strong className="text-[var(--re-dark-accent)]">{authority}</strong>
              </span>
            </div>
          )}

          {/* Live DB Verified AI Action Log */}
          {isLive && toolTraces.length > 0 && (
            <div className="border border-[var(--re-border)] rounded-2xl overflow-hidden bg-[var(--re-surface-card)]">
              <div className="bg-[var(--re-surface-alt)] px-5 py-2.5 border-b border-[var(--re-border)] text-xs font-mono font-black text-[var(--re-ink-muted)] uppercase tracking-wider flex items-center justify-between">
                <span>Verified AI Action Log</span>
                <span>{toolTraces.length} ACTIONS</span>
              </div>
              <div className="divide-y divide-[var(--re-border-subtle)] max-h-48 overflow-y-auto custom-scrollbar">
                {toolTraces.map((tr) => (
                  <div
                    key={tr.id}
                    className="px-5 py-2 flex items-start justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-sans font-bold text-[var(--re-ink)] leading-snug">
                        <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#EFE4D0] border border-[#8B9EA5]/60 text-[#442C1B] mr-1.5">
                          {tr.agent_name}
                        </span>
                        {summarizeToolTracePlainEnglish(tr)}
                      </div>
                      <div className="text-[10px] font-mono text-[var(--re-ink-subtle)] truncate">
                        {tr.tool_name} · {tr.args_summary} → {tr.result_summary}
                      </div>
                    </div>
                    <span className="font-mono text-[var(--re-info-text)] font-black shrink-0">
                      {tr.latency_ms.toFixed(1)} ms
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* HITL-409 Commander Decision Audit Trail */}
          {isLive && hitlDecisions.length > 0 && (
            <div className="border border-[var(--re-border)] rounded-2xl overflow-hidden bg-[var(--re-surface-card)]">
              <div className="bg-[var(--re-surface-alt)] px-5 py-2.5 border-b border-[var(--re-border)] text-xs font-mono font-black text-[var(--re-ink-muted)] uppercase tracking-wider">
                HITL-409 Commander Decision Audit Trail
              </div>
              <div className="divide-y divide-[var(--re-border-subtle)]">
                {hitlDecisions.map((dec) => (
                  <div
                    key={dec.id}
                    className="px-5 py-2 flex items-center justify-between gap-4 text-xs font-mono"
                  >
                    <div className="min-w-0">
                      <span className="font-black text-[var(--re-ink)]">
                        {dec.commander_id}
                      </span>{' '}
                      <span
                        className={`px-2 py-0.5 rounded border font-black uppercase ${
                          dec.decision === 'approve'
                            ? 're-pill-accent'
                            : 're-pill-warn'
                        }`}
                      >
                        {dec.decision}
                      </span>{' '}
                      <span className="text-[var(--re-ink-muted)]">
                        {dec.commander_note}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {isLive && (
            <div className="border border-[var(--re-border)] rounded-2xl overflow-hidden bg-[var(--re-surface-card)]">
              <div className="bg-[var(--re-surface-alt)] px-5 py-2.5 border-b border-[var(--re-border)] text-xs font-mono font-black text-[var(--re-ink-muted)] uppercase tracking-wider flex items-center justify-between">
                <span>Verified Live Dispatch &amp; Route Telemetry</span>
                <span>{authority}</span>
              </div>
              <div className="divide-y divide-[var(--re-border-subtle)] text-xs font-mono">
                <div className="px-5 py-2.5 flex items-center justify-between gap-4">
                  <span className="font-bold text-[var(--re-ink-muted)]">Assigned Responder</span>
                  <span className="font-black text-[var(--re-ink)]">
                    {liveSession.liveResponderUnitLabel ||
                      activeScenario.map.backupResponder.label}
                  </span>
                </div>
                <div className="px-5 py-2.5 flex items-center justify-between gap-4">
                  <span className="font-bold text-[var(--re-ink-muted)]">Dispatched Corridor</span>
                  <span className="font-black text-[var(--re-accent-text)]">
                    {liveSession.liveAlternateRouteLabel ||
                      activeScenario.map.alternateRoute.label}
                    {liveSession.liveContingencyType === 'staging_extraction'
                      ? ' (NON-AERIAL STAGING)'
                      : liveSession.liveRouteMode === 'aerial'
                        ? ' (AERIAL HOIST)'
                        : ''}
                  </span>
                </div>
                <div className="px-5 py-2.5 flex items-center justify-between gap-4">
                  <span className="font-bold text-[var(--re-ink-muted)]">
                    Route Delta / Edges Avoided
                  </span>
                  <span className="font-black text-[var(--re-info-text)]">
                    {liveSession.liveAlternateDistanceKm !== null
                      ? `${liveSession.liveAlternateDistanceKm.toFixed(2)} km`
                      : 'Verified'}{' '}
                    ·{' '}
                    {liveSession.liveAlternateEtaSeconds !== null
                      ? `${formatExecutiveDuration(liveSession.liveAlternateEtaSeconds)} ETA`
                      : 'Active'}{' '}
                    · {liveSession.blockedEdgesCount} edge(s) avoided
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Operational Dual-Clock Timeline */}
          {isLive && operationalTimeline.length > 0 && (
            <div
              data-testid="audit-dual-clock-section"
              className="border border-[var(--re-border)] rounded-2xl overflow-hidden bg-[var(--re-surface-card)]"
            >
              <div className="bg-[var(--re-surface-alt)] px-5 py-2.5 border-b border-[var(--re-border)] text-xs font-mono font-black text-[var(--re-ink-muted)] uppercase tracking-wider flex items-center justify-between">
                <span>Operational Dual-Clock Timeline</span>
                <span>AI COMPUTE VS FIELD OPS</span>
              </div>
              <div className="divide-y divide-[var(--re-border-subtle)] max-h-48 overflow-y-auto custom-scrollbar text-xs font-mono">
                {operationalTimeline.map((entry, idx) => {
                  const isAi = entry.source === 'AI_COMPUTE';
                  return (
                    <div
                      key={`${entry.phase}-${idx}`}
                      className="px-5 py-2 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${
                              isAi
                                ? 're-pill-accent'
                                : 'bg-[#442C1B] text-[#CC9E4C] border-[#8B9EA5]/40'
                            }`}
                          >
                            {isAi ? 'AI COMPUTE' : 'FIELD OPS'}
                          </span>
                          <span className="font-black text-[var(--re-ink)] font-sans">
                            {entry.label}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--re-ink-muted)] mt-0.5">
                          {entry.detail}
                        </div>
                      </div>
                      <span className="font-black text-[var(--re-info-text)] shrink-0">
                        {isAi
                          ? `${(entry.measured_ai_ms ?? 0).toFixed(1)} ms`
                          : formatOffsetClock(entry.offset_seconds)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Citizen Reports & Corridor Clearance Broadcasts */}
          {isLive && (citizenReports.length > 0 || corridorClearance !== null) && (
            <div
              data-testid="audit-citizen-clearance-section"
              className="border border-[var(--re-border)] rounded-2xl overflow-hidden bg-[var(--re-surface-card)]"
            >
              <div className="bg-[var(--re-surface-alt)] px-5 py-2.5 border-b border-[var(--re-border)] text-xs font-mono font-black text-[var(--re-ink-muted)] uppercase tracking-wider flex items-center justify-between">
                <span>Citizen Reports &amp; Corridor Clearance Broadcasts</span>
                <span>
                  {citizenReports.length} REPORTS ·{' '}
                  {corridorClearance?.lac_sectors.length ?? 0} LAC SECTORS
                </span>
              </div>
              <div className="divide-y divide-[var(--re-border-subtle)] text-xs font-mono">
                {citizenReports.map((rep) => {
                  const isVerified = rep.verified ?? rep.status_label !== 'UNVERIFIED_NOISE';
                  const confPct = Math.round((rep.confidence_score ?? 0.85) * 100);
                  const hazardLabel = (rep.hazard_type ?? 'vehicle_obstruction').replace(/_/g, ' ').toUpperCase();
                  return (
                    <div
                      key={rep.report_id}
                      className="px-5 py-2.5 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-[#6B2717] text-[#F6EFE2] text-[9px] font-black uppercase">
                            {rep.channel_source}
                          </span>
                          <span className="font-black text-[var(--re-ink)]">
                            {rep.report_id}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-black uppercase ${
                              isVerified
                                ? 'bg-[#CC9E4C] text-[#442C1B] border-[#B88A3B]'
                                : 'bg-[#8B9EA5]/25 text-[#442C1B] border-[#8B9EA5]'
                            }`}
                          >
                            {isVerified
                              ? `VERIFIED · ${confPct}%`
                              : `UNVERIFIED NOISE · ${confPct}%`}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-[#EFE4D0] border border-[#8B9EA5]/60 text-[#442C1B] text-[9px] font-black">
                            {hazardLabel}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-black uppercase ${
                              rep.corridor_impacted ? 're-pill-danger' : 're-pill-info'
                            }`}
                          >
                            {rep.status_label}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--re-ink-muted)] mt-0.5">
                          {rep.sanitized_report}
                        </div>
                        {rep.corroborating_signals && rep.corroborating_signals.length > 0 && (
                          <div className="text-[10px] text-[#465B63]">
                            Signals: {rep.corroborating_signals.join(' · ')}
                          </div>
                        )}
                      </div>
                      <span className="text-[10px] font-black text-[var(--re-ink-subtle)] shrink-0">
                        {rep.source_mode.toUpperCase()}
                      </span>
                    </div>
                  );
                })}

                {corridorClearance && (
                  <div className="px-5 py-2.5 space-y-2 bg-[var(--re-surface-alt)]/50">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-black text-[var(--re-ink)]">
                        {corridorClearance.summary}
                      </span>
                      <span className="px-2 py-0.5 rounded re-pill-accent border text-[9px] font-black uppercase">
                        {corridorClearance.signals_preempted ??
                          corridorClearance.signal_preemptions_count}{' '}
                        {activeScenario.id === 'mine-crisis'
                          ? 'HAULAGE CHECKPOINTS'
                          : 'SIGNALS PREEMPTED'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-mono font-bold text-[#442C1B]">
                      <span className="px-2 py-0.5 rounded bg-[#EFE4D0] border border-[#8B9EA5]">
                        {activeScenario.id === 'mine-crisis'
                          ? 'Pit Signboards'
                          : 'Highway Signs'}
                        : {corridorClearance.dms_gantries_updated ?? 0}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#CC9E4C]/30 border border-[#CC9E4C]">
                        Est. Time Saved: ~{formatExecutiveDuration(corridorClearance.estimated_time_saved_s ?? 0)}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#EFE4D0] border border-[#8B9EA5]">
                        V2X Buffer: {corridorClearance.v2x_buffer_radius_m ?? 500}m
                      </span>
                      {corridorClearance.escort_dispatch_ref && (
                        <span className="px-2 py-0.5 rounded bg-[#442C1B] text-[#F6EFE2]">
                          Escort Ref: {corridorClearance.escort_dispatch_ref}
                        </span>
                      )}
                      {corridorClearance.agencies_notified &&
                        corridorClearance.agencies_notified.length > 0 && (
                          <span className="px-2 py-0.5 rounded bg-[#EFE4D0] border border-[#8B9EA5]">
                            Agencies Notified: {corridorClearance.agencies_notified.join(', ')}
                          </span>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {corridorClearance.lac_sectors.map((sec) => (
                        <span
                          key={sec.sector_id}
                          className="px-1.5 py-0.5 rounded bg-[#442C1B] text-[#F6EFE2] border border-[#8B9EA5] text-[9px] font-black"
                        >
                          {sec.lac_code} · {sec.sector_name}
                        </span>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                      {corridorClearance.clearance_channels.map((ch) => (
                        <div
                          key={ch.channel_id}
                          className="p-2 rounded-lg bg-[var(--re-surface-card)] border border-[var(--re-border)]"
                        >
                          <div className="font-black text-[10px] text-[var(--re-ink)] uppercase">
                            {ch.agency} · {ch.status}
                          </div>
                          <div className="text-[10px] text-[var(--re-ink-muted)]">
                            {ch.protocol} ({ch.target_scope})
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Static Offline Simulation Parameter Table (strictly excluded in Live Mode) */}
          {!isLive && (
            <div className="border border-[var(--re-border)] rounded-2xl overflow-hidden bg-[var(--re-surface-card)]">
              <div className="bg-[var(--re-surface-alt)] px-5 py-2.5 border-b border-[var(--re-border)] text-xs font-mono font-black text-[var(--re-ink-muted)] uppercase tracking-wider flex items-center justify-between">
                <span>Metric Analysis</span>
                <span>Observed Result</span>
              </div>
              <div className="divide-y divide-[var(--re-border-subtle)]">
                {metrics.map((m, idx) => (
                  <div
                    key={idx}
                    className="px-5 py-2.5 flex items-center justify-between hover:bg-[var(--re-surface-hover)]/60 transition-colors"
                  >
                    <div>
                      <div className="text-sm font-bold text-[var(--re-ink)]">
                        {m.label}
                      </div>
                      <div className="text-xs text-[var(--re-ink-subtle)] font-mono mt-0.5">
                        {m.simType}
                      </div>
                    </div>
                    <div className={`text-sm font-mono font-black ${m.resultColor}`}>
                      {m.result}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="text-[11px] text-[var(--re-ink-subtle)] text-center font-mono py-1 border-t border-[var(--re-border-subtle)]">
            RiskEngine Autonomous Command Platform — {authority} Compliant Audit · Simulated Telemetry &amp; Agency Broadcasts (Live Graph Routing &amp; HITL-409)
          </div>
        </div>

        {/* Pinned Single-Row Footer */}
        <div
          data-testid="impact-report-footer"
          className="px-5 py-2.5 bg-[var(--re-surface-alt)] border-t border-[var(--re-border)] flex items-center justify-between gap-2 shrink-0"
        >
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                closeImpactReport();
                returnToHome();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl re-pill-accent hover:bg-[var(--re-accent-soft-strong)] text-[11px] font-mono font-bold tracking-wider uppercase whitespace-nowrap transition-colors border cursor-pointer"
            >
              <Home className="w-3.5 h-3.5 text-[var(--re-accent-text)]" />
              <span>Return to Home</span>
            </button>

            <button
              type="button"
              onClick={() => {
                closeImpactReport();
                resetSimulation();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[var(--re-ink-muted)] hover:text-[var(--re-ink)] text-[11px] font-mono font-bold tracking-wider uppercase whitespace-nowrap transition-colors hover:bg-[var(--re-surface-hover)] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>New Session</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="close-impact-report-btn"
            onClick={closeImpactReport}
            className="px-4 py-1.5 bg-[var(--re-dark-bg)] hover:opacity-90 text-[var(--re-dark-fg)] text-[11px] font-mono font-bold tracking-widest uppercase whitespace-nowrap rounded-xl transition-all shadow-sm cursor-pointer shrink-0"
          >
            Close Report
          </button>
        </div>
      </div>
    </div>
  );
}
