import { useState } from 'react'
import { Activity, Box, Boxes, ClipboardCheck, FileText, LockKeyhole, Upload, Warehouse } from 'lucide-react'
import { backups, money, sourceLabel, units, type Run, type Stage } from './client'
import { clock, type Panel } from './scenarios'
import { countProofs, engineSummary, fireProofs, metrics, selectedBin, type OpenProof, type Page, type Proof } from './executive'
import { attachPassport, makePassportProof } from './Recovery'

export function WarehouseRail({ run, open, page = 'network', busy, observer = false, upload }: {
  run: Run; open: (p: Page) => void; page?: Page; busy?: boolean; observer?: boolean; upload?: () => void
}) {
  const c = run.incident
  const title = !c ? 'Start Fire Drill' : c.approved ? 'Plan Approved v' + c.version : 'Review Plan'
  return <nav data-testid="resource-panel-rail" className="ex-nav" aria-label="Executive workflow">
    <button disabled={busy} aria-current={page === 'inventory' ? 'page' : undefined} onClick={() => open('inventory')}>
      <span className="ex-step">1</span><Boxes size={15}/>Discrepancy Audit</button>
    <button className="ex-primary" disabled={busy || observer && !c} onClick={() => open('plan')}>
      <span className="ex-step">2</span><ClipboardCheck size={15}/>{title}{c && !c.approved && <small>Needs Approval</small>}</button>
    <button disabled={busy} aria-current={page === 'report' ? 'page' : undefined} onClick={() => open('report')}>
      <span className="ex-step">3</span><FileText size={15}/>Insurance Evidence</button>
    <button disabled={busy || observer} title="Upload CSV" onClick={upload}><Upload size={14}/>Upload CSV</button>
  </nav>
}

export function Metrics({ run }: { run: Run }) {
  const m = metrics(run)
  const rows = [
    ['Inventory Value', money(m.value), run.sites.length + ' sites · book value'],
    ['Backup Coverage', m.covered + ' / ' + run.exercise.demand, m.score + '% of daily orders covered'],
    ['Unresolved', units(m.unresolved) + ' units', m.explained + ' matched · ' + (run.stock.held ?? 0) + ' held'],
    ['Backlog Runway', m.runway, 'From zero to ' + run.exercise.backlog_limit + ' orders at +' + m.gap + '/day'],
  ]
  return <div className="ex-metrics">{rows.map(([label, value, detail]) =>
    <div className="ex-measure" title={detail} key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
}

type LogProps = { run: Run; page: Page; progress: Stage[]; busy: boolean; inspect: (id: string, location?: string) => void; proof: OpenProof; open: (p: Panel) => void }
export function WarehouseLog({ run, page, progress, busy, inspect, proof, open }: LogProps) {
  const [audit, setAudit] = useState(false)
  const [tech, showTech] = useState(false)
  const { incident: c, stock: s, exercise: e } = run
  const summary = engineSummary(run), m = metrics(run)
  const isFreshLanding = !c && !run.reviewed && !run.imported && run.timeline.length === 0
  const event = (type: string) => run.timeline.filter(t => t.action === type).slice(-1)[0]
  const investigation = run.reviewed ? event('investigate') : undefined
  const imported = event('import'), alarm = event('incident'), approval = event('approve'), plan = event('replan') ?? alarm
  const stage = (type: ReturnType<typeof event> | undefined, name: string) => type?.agents?.find(a => a.agent === name)
  const count = countProofs(run), fire = fireProofs(run)
  const ref = (p?: Proof, lookup?: string) => p && (
    <button key={(lookup ?? p.ref) + '-ref'} onClick={() => proof(attachPassport(run, p, lookup))}>{lookup ?? p.ref}</button>
  )
  const passportRef = (id?: string, label?: string) => {
    if (!id) return null
    const p = makePassportProof(run, id)
    return p && <button key={'pp-' + id} title={label ? `Open ${id} Evidence Passport` : undefined}
      aria-label={label ? `Open ${id} Evidence Passport` : undefined} onClick={() => proof(p)}>{label ?? id}</button>
  }
  const pin = (site: string, location?: string) => <button key={site + location} onClick={() => inspect(site, location)}><Box size={12}/>{location || site}</button>
  const card = (name: string, when: string | undefined, text: React.ReactNode, links: React.ReactNode, alert = false) =>
    <article className="ex-card">
      <header><i className={alert ? 'warn' : ''}/><strong>{name}</strong>{when && <time>{clock(when)}</time>}</header>
      <p>{text}</p><div className="ex-links">{links}</div>
    </article>
  const variance = <>
    {card('Inventory Intelligence', stage(investigation, 'Inventory Intelligence')?.at ?? imported?.at,
      <><b>{units(s.expected)} expected · {units(s.counted)} counted.</b> {s.priorities?.[0] ?? (m.unresolved ? 'Review the remaining ' + m.unresolved + ' units.' : 'Count matches after receipts.')}</>,
      <>{pin(e.count_site, selectedBin(run))}{passportRef(selectedBin(run), 'Passport')}{ref(count.find(p => p.ref === s.holds?.[0]?.ref))}<button onClick={() => open('inventory')}>Ledger</button></>, !!m.unresolved)}
    {card('Evidence Verification', stage(investigation, 'Evidence Verification')?.at,
      <><b>{units(m.explained)} matched</b> against a {units(Math.abs(s.gap))}-unit difference. {s.evidence_request ?? (s.conflicts.length ? 'Check disputed movements.' : 'Review supporting receipts.')}</>,
      <>
        {s.matches.slice(0, 4).map(match => ref(count.find(p => p.ref === match.ref)))}
        {s.matches.slice(0, 4).map(match => passportRef(match.proof))}
      </>)}
  </>
  const recovery = c ? <>
    {approval && card('Coordination', stage(approval, 'Coordination')?.at,
      <><b>Plan v{c.version} approved.</b> {stage(approval, 'Coordination')?.message}</>,
      <button onClick={() => open('plan')}>Review tasks</button>)}
    {card('Risk & Recovery', stage(plan, 'Risk & Recovery')?.at,
      <><b>{m.covered} of {e.demand} orders covered.</b> {c.rationale}</>,
      backups(run).map(x => pin(x.id)), !!m.gap)}
    {card('Evidence Verification', stage(alarm, 'Evidence Verification')?.at,
      <><b>{money(c.original)} → {money(c.value)}.</b> {c.evidence_request}</>,
      c.stock.flatMap(r => r.movements).slice(0, 4).map(mv => ref(fire.find(p => p.ref === mv.ref))))}
    {card('Audit & Insurance', stage(approval ?? alarm, 'Audit & Insurance')?.at,
      <><b>Physical damage pending.</b> {run.checklist?.[0] ?? 'Reconcile original invoices and ownership agreements.'}</>,
      <><button onClick={() => open('report')}>Evidence package</button>{pin(e.fire_site, stage(approval, 'Audit & Insurance')?.locations?.[0])}</>)}
    {card('Data & Incident', alarm?.at, <>The reported alarm at <b>{e.alarm} GST</b> excludes {e.fire_site} from recovery.</>,
      pin(e.fire_site), true)}
  </> : card('Risk & Recovery', undefined, <><b>{backups(run).length} backup facilities</b> can take {m.covered} orders daily. Test a closure at {e.fire_site}.</>,
    <>{pin(e.fire_site)}<button disabled={busy} onClick={() => open('incident')}>Simulate fire</button></>)
  return <aside className="ex-feed">
    <div className="ex-engine">
      <button aria-expanded={tech} onClick={() => showTech(!tech)} title="Inspect provider and decision latency">
        <Activity size={15}/>7-Agent Pipeline · {busy ? 'Processing' : summary.label}</button>
      <small>GST</small>
    </div>
    {tech && <div className="ex-technical">
      <strong>{summary.live} live · {summary.fallback} fallback · {summary.rules} rules only</strong>
      {!summary.decisions.length && <p>No model decisions in this run yet.</p>}
      {summary.decisions.slice().reverse().map((s, i) => <p key={i}>{s.agent} · {sourceLabel(s.source, s.model, s.reason)} · {s.ms} ms</p>)}
    </div>}
    <div className="ex-tabs"><button aria-pressed={!audit} onClick={() => setAudit(false)}>Agent Feed</button>
      <button aria-pressed={audit} onClick={() => setAudit(true)}>Audit Timeline</button></div>
    <div className="ex-events custom-scrollbar" key={String(audit) + page + run.revision}>
      {busy && <p role="status">{progress.length ? progress[progress.length - 1].agent + ' finished. Saving decisions…' : 'Processing records…'}</p>}
      {audit ? <>
        {!run.timeline.length && <p>Saved decisions will appear here after your first action.</p>}
        {run.timeline.slice().reverse().map((t, i) => <article className="ex-card" key={i}>
          <header><strong>{t.title}</strong><time>{clock(t.at)}</time></header>
          <p>{t.detail} · {t.actor}</p>
          {Object.keys(t.caps).length > 0 && <p>{Object.entries(t.caps).map(([id, n]) => id + ' ' + n).join(' / ')}</p>}
          <details><summary>Decision trace</summary>
            {t.agents?.map(a => <p key={a.agent}><b>{a.agent}</b> · {sourceLabel(a.source, a.model, a.reason)} · {a.ms} ms
              {a.action && ' · ' + a.action.replace(/_/g, ' ')}{a.evidence && ' · ' + a.evidence.replace(/_/g, ' ')} {a.locations?.join(', ')}</p>)}
          </details>
        </article>)}
      </> : isFreshLanding ? (
        <article className="ex-card ex-guided-card" data-testid="guided-demo-ready-card">
          <header><i/><strong>Guided Demo Ready</strong></header>
          <p>{run.sites.length} simulated Dubai sites · {money(m.value)} book value. Use steps 1–3 on the bottom dock to run the demo.</p>
          <ol className="ex-guided-steps">
            <li><b>1.</b> Audit {e.count_site} Discrepancy</li>
            <li><b>2.</b> Run {e.fire_site} Fire Recovery</li>
            <li><b>3.</b> Generate Insurance Evidence</li>
          </ol>
        </article>
      ) : <>
        {page === 'network' && !c && card('Network overview', undefined, <><b>{run.sites.length} simulated sites</b> across Dubai. {e.operator} has {money(m.value)} in book inventory.</>,
          <button onClick={() => open('network')}><Warehouse size={13}/>Site directory</button>)}
        {page === 'inventory' || page === 'network' && !c ? <>{variance}{recovery}</> : <>{recovery}{variance}</>}
      </>}
    </div>
    <div className="ex-foot"><LockKeyhole size={13}/>Simulation · No external messages</div>
  </aside>
}
