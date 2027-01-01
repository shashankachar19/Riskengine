import { useState } from 'react'
import { Activity, Check, ChevronDown, LockKeyhole, Upload, Warehouse } from 'lucide-react'
import { backups, money, sourceLabel, units, type Run, type Stage } from './client'
import { clock, type Panel } from './scenarios'
import { auditBaseline, operatorName, type AuditBaseline, type PreviewSource, countProofs, engineSummary, fireProofs, metrics, selectedBin, type OpenProof, type Page, type Proof } from './executive'
import { attachPassport, makePassportProof } from './Recovery'

export function WarehouseRail({ run, open, page = 'network', busy, observer = false, upload }: {
  run: Run; open: (p: Page) => void; page?: Page; busy?: boolean; observer?: boolean; upload?: () => void
}) {
  const c = run.incident
  const title = !c ? 'What-if planning' : c.paused?'Work paused':c.approved ? 'Manage plan v' + c.version : 'Review Recovery'
  const current = page === 'network' ? 'inventory' : page
  const primary = c?.approved ? 'report' : !c && !run.reviewed && current !== 'plan' ? 'inventory' : 'plan'
  const command = (id: Page, label: string, done = false) =>
    <button disabled={busy || observer && id === 'plan' && !c}
      title={id === 'plan' && !c ? 'Simulate ' + run.exercise.fire_site + ' Closure' :
        id === 'report' && !c ? 'Run ' + run.exercise.fire_site + ' Closure Simulation to generate preliminary reports' : undefined}
      className={primary === id ? 'ex-primary' : done ? 'is-done' : undefined}
      aria-current={current === id ? 'page' : undefined} onClick={() => open(id)}>
      {done && <Check size={13} strokeWidth={3} aria-label="Completed"/>}{label}
      {id === 'plan' && c && !c.approved && <small>{c.paused?'Review evidence':c.rejected?'Rejected':c.uncovered===c.demand?'No capacity':'Needs Approval'}</small>}
    </button>
  return <nav data-testid="resource-panel-rail" className="ex-nav" aria-label="Executive workflow">
    {command('inventory', 'Inventory Audit', run.reviewed)}
    {command('plan', title, c?.approved)}
    {command('report', 'Reports & Evidence')}
    <button disabled={busy || observer} title="Upload CSV" onClick={upload}><Upload size={14}/>Upload CSV</button>
  </nav>
}

export function Metrics({ run, baseline }: { run: Run; baseline?: AuditBaseline }) {
  const m = metrics(run)
  const initial = Math.abs(auditBaseline(run, baseline).gap)
  const active = !!run.incident
  const rows = [
    ['Inventory', money(m.value), run.sites.length + ' sites · book value'],
    [active ? run.incident?.approved?'Authorised':run.incident?.paused||run.incident?.rejected?'Authorised':'Proposed' : 'Backup Capacity',
      (active?m.authorised+m.proposed:m.covered) + ' / ' + (active?m.outstanding:run.exercise.demand),
      active ? 'Backup Coverage · outstanding orders only · '+m.delivered+' delivered' : 'Nominal slots before verification'],
    ['Unresolved', units(m.unresolved) + ' of ' + units(initial),
      'Original count difference · ' + units(initial) + ' units. Current difference · ' + units(Math.abs(run.stock.gap)) +
      ' units. ' + m.explained + ' matched · ' + (run.stock.held ?? 0) + ' held'],
    ['Runway', m.runway, active ? 'Time to ' + run.exercise.backlog_limit + ' pending orders from zero' : 'No active closure'],
  ]
  return <div className="ex-metrics">{rows.map(([label, value, detail]) =>
    <div className="ex-measure" title={detail} key={label}>
      <small>{label}</small><strong>{value}</strong>{label === 'Backup Capacity' && <span>Standby</span>}
    </div>)}</div>
}

type LogProps = { run: Run; previewSource?: PreviewSource; page: Page; progress: Stage[]; busy: boolean; inspect: (id: string, location?: string) => void; proof: OpenProof; open: (p: Panel) => void }
export function WarehouseLog({ run, previewSource, page, progress, busy, inspect, proof, open }: LogProps) {
  const [audit, setAudit] = useState(false)
  const [tech, showTech] = useState(false)
  const { incident: c, stock: s, exercise: e } = run
  const summary = engineSummary(run), m = metrics(run)
  const isFreshLanding = !c && !run.reviewed && !run.imported && run.timeline.length === 0
  const event = (type: string) => run.timeline.filter(t => t.action === type).slice(-1)[0]
  const investigation = run.reviewed ? event('investigate') : undefined
  const imported = event('import'), alarm = event('incident'), approval = c?.approved ? event('approve') : undefined, plan = run.timeline.slice().reverse().find(t=>['incident','replan','hold'].includes(t.action??''))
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
  const pin = (site: string, location?: string) => <button key={site + location} onClick={() => inspect(site, location)}>{location || site}</button>
  const card = (name: string, when: string | undefined, text: React.ReactNode, links: React.ReactNode, alert = false, detail?: string) =>
    <article className="ex-card">
      <header><i className={alert ? 'warn' : ''}/><strong>{name}</strong>{when && <time>{clock(when)} GST</time>}</header>
      <p title={detail}><strong>{text}</strong></p><div className="ex-links">{links}</div>
    </article>
  const variance = <>
    {card('Business Impact', stage(investigation, 'Business Impact')?.at ?? imported?.at,
      <>{units(s.expected)} expected · {units(s.counted)} counted</>,
      <>{pin(e.count_site, selectedBin(run))}{passportRef(selectedBin(run), 'Passport')}<button onClick={() => open('inventory')}>Ledger</button></>, !!m.unresolved, s.priorities?.[0])}
    {card('Incident Update & Verification', stage(investigation, 'Incident Update & Verification')?.at,
      <>{units(m.explained)} matched · {units(m.unresolved)} unresolved</>,
      <>
        {s.matches.slice(0, 2).map(match => ref(count.find(p => p.ref === match.ref)))}
        {passportRef((s.matches.find(match => match.event === 'late_transfer') ?? s.matches[s.matches.length - 1])?.proof)}
      </>, !!s.conflicts.length, s.evidence_request)}
  </>
  const recovery = c ? <>
    {approval && card('Coordination', stage(approval, 'Coordination')?.at,
      <>Plan v{c.version} approved · {run.tasks.length} tasks</>,
      <button onClick={() => open('plan')}>Review tasks</button>, false, stage(approval, 'Coordination')?.message)}
    {card('Risk & Recovery', stage(plan, 'Risk & Recovery')?.at,
      <>{m.delivered} delivered · {m.authorised} authorised · {m.proposed} proposed · {m.gap} unassigned</>,
      backups(run).slice(0, 3).map(x => pin(x.id)), !!m.gap, c.rationale)}
    {card('Incident Update & Verification', stage(alarm, 'Incident Update & Verification')?.at,
      <>{money(c.original)} → {money(c.value)}</>,
      c.stock.flatMap(r => r.movements).slice(0, 3).map(mv => ref(fire.find(p => p.ref === mv.ref))), false, c.evidence_request)}
    {card('Audit & Insurance', stage(approval ?? alarm, 'Audit & Insurance')?.at,
      'Physical assessment pending',
      <><button onClick={() => open('report')}>Evidence package</button>{pin(e.fire_site, stage(approval, 'Audit & Insurance')?.locations?.[0])}</>, false, run.checklist?.[0])}
    {card('Incident Detection', alarm?.at, <>{e.alarm} GST · {e.fire_site} restricted</>,
      pin(e.fire_site), true)}
  </> : card('Risk & Recovery', undefined, <>{backups(run).length} backup sites · {m.covered} orders/day</>,
    <>{pin(e.fire_site)}<button disabled={busy} onClick={() => open('incident')}>Simulate {e.fire_site} Closure</button></>)
  return <aside className="ex-feed">
    <div className="ex-engine">
      <button aria-expanded={tech} onClick={() => showTech(!tech)} title="Inspect provider and decision latency">
        <Activity size={15}/>Pipeline · {busy ? 'Processing' : summary.label==='Verified'?'Live AI':summary.label}<ChevronDown size={14}/></button>
    </div>
    {tech && <div className="ex-technical">
      <strong>{summary.live} live · {summary.fallback} fallback · {summary.rules} rules only</strong>
      {previewSource && <p>Last instruction · {sourceLabel(previewSource.provider, previewSource.model, previewSource.reason)}</p>}
      {!summary.decisions.length && <p>No model decisions in this run yet.</p>}
      {summary.decisions.slice().reverse().map((s, i) => <p key={i}>{s.agent} · {s.action} ({s.evidence}) · {sourceLabel(s.source, s.model, s.reason)} · {s.model_ms ?? s.ms} ms</p>)}
    </div>}
    <div className="ex-tabs"><button aria-pressed={!audit} onClick={() => setAudit(false)}>Agent Feed</button>
      <button aria-pressed={audit} onClick={() => setAudit(true)}>Audit Timeline</button></div>
    <div className="ex-events custom-scrollbar" key={String(audit) + page + run.revision}>
      {busy && <p role="status">{progress.length ? progress[progress.length - 1].agent + ' finished. Saving decisions…' : 'Processing records…'}</p>}
      {audit ? <>
        {!run.timeline.length && <p>Saved decisions will appear here after your first action.</p>}
        {run.timeline.slice().reverse().map((t, i) => <article className="ex-card" key={i}>
          <header><strong>{t.title}</strong><time>{clock(t.at)} GST</time></header>
          <p>{t.detail} · {operatorName(t.actor)}</p>
          {Object.keys(t.caps).length > 0 && <p>{Object.entries(t.caps).map(([id, n]) => id + ' ' + n).join(' / ')}</p>}
          <details><summary>Decision trace</summary>
            {t.agents?.map(a => <p key={a.agent}><b>{a.agent}</b> · {a.message}
              {a.action && ' · ' + a.action.replace(/_/g, ' ')}{a.evidence && ' · ' + a.evidence.replace(/_/g, ' ')} {a.locations?.join(', ')}</p>)}
          </details>
        </article>)}
      </> : isFreshLanding ? (
        <article className="ex-brief" data-testid="operations-brief">
          <h2>Operations Brief</h2>
          <p>{run.sites.length} Dubai facilities operational · {money(m.value)} in inventory</p>
          <dl>
            <dt>Inventory Audit</dt>
            <dd>{e.count_site} · {units(Math.abs(s.gap))} units differ from the ledger. {units(m.unresolved)} unresolved after matching receipts.</dd>
            <dt>Closure Recovery</dt>
            <dd>{backups(run).length} backup sites have nominal slots for {m.covered} of {e.demand} daily orders if {e.fire_site} closes.</dd>
            <dt>Reports &amp; Evidence</dt>
            <dd>CEO brief, operations tasks and insurance records become available during a closure.</dd>
          </dl>
        </article>
      ) : <>
        {page === 'network' && !c && card('Network overview', undefined, <>{run.sites.length} sites · {money(m.value)}</>,
          <button onClick={() => open('network')}><Warehouse size={13}/>Site directory</button>)}
        {page === 'inventory' || page === 'network' && !c ? <>{variance}{recovery}</> : <>{recovery}{variance}</>}
      </>}
    </div>
    <div className="ex-foot"><LockKeyhole size={13}/>{run.demo?'Training data':'Internal review'} · No external dispatch</div>
  </aside>
}
