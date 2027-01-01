import { Comparison, InventoryImpact, nextAction } from './OwnerBrief'
import { previewShift } from './client'
import { Outcomes, ResponseControls } from './Continuity'
import { operatorName, operationError, servicePreview, type PreviewSource, runway, countProofs, fireProofs, screenInstruction, type OpenProof, type Proof } from './executive'
import { useState, useEffect } from 'react'
import { ArrowRight, CheckCheck, LockKeyhole, ShieldAlert, Sparkles, RefreshCw } from 'lucide-react'
import { backups, interpret, money, siteFor, units, type Stage, type Change, type Incident, type Run } from './client'
import {
  CLOSURE_DURATIONS,
  EVIDENCE_READINESS_DISCLAIMER,
  buildEvidencePassport,
  buildReverseInvestigationRows,
  computeEvidenceReadiness,
  computeSurvivalProjection,
  formatPreAlarmLabel,
  getIncompatibleSites,
  getSiteRecoveryConstraint,
  getWarehouseMeta,
  type AuditCategory,
  type ClosureDurationDays,
  type EvidencePassport,
} from './compliance'

export type PassportProof = Proof & { passport?: EvidencePassport | null }

export function attachPassport(run: Run, base: Proof, lookupRef?: string): PassportProof {
  const passport =
    buildEvidencePassport(run, lookupRef ?? base.ref) ??
    (base.bin ? buildEvidencePassport(run, base.bin) : null)
  return passport ? { ...base, passport } : base
}

export function makePassportProof(run: Run, refOrLocation: string, sku?: string): PassportProof | null {
  const trimmed = refOrLocation.trim()
  if (!trimmed) return null
  const fire = fireProofs(run).find(
    (p) => p.ref === trimmed && (!sku || p.fields.some(([, v]) => v.startsWith(sku + ' ·')))
  )
  const count = countProofs(run).find((p) => p.ref === trimmed || p.bin === trimmed)
  const base = fire ?? count
  const passport = buildEvidencePassport(run, trimmed)
  if (base) return passport ? { ...base, passport } : base
  if (!passport) return null
  return {
    ref: trimmed,
    title: passport.title,
    site: passport.site,
    bin: passport.location && !/^(unassigned|not supplied)$/i.test(passport.location) ? passport.location : undefined,
    fields: [
      ['Purchase Invoice ID', passport.purchaseInvoiceId],
      ['3PL Client Owner', passport.clientOwner],
      ['Receiving Confirmation', passport.receivingConfirmation],
      ['Inspection Record', passport.inspectionRecord],
      ['Latest Verified Location', passport.latestVerifiedLocation],
    ],
    passport,
  }
}

export function categoryBadgeClass(category: AuditCategory | EvidencePassport['statusBadge']) {
  if (category === 'Verified') return 'ex-badge ex-badge-verified'
  if (category === 'Excluded / In Transit') return 'ex-badge ex-badge-transit'
  if (category === 'Previously Missing' || category === 'Quality Hold') return 'ex-badge ex-badge-missing'
  if (category === 'Potentially Affected' || category === 'Disputed') return 'ex-badge ex-badge-affected'
  return 'ex-badge ex-badge-transit'
}

function uniqueClientOwners(run: Run, incident?: Incident | null): string[] {
  const rows = incident?.stock ?? run.exercise.opening_stock ?? []
  return Array.from(new Set(rows.map((r) => r.owner?.trim()).filter(Boolean)))
}

type Props = { run: Run; incident: Incident; proof?: OpenProof }

export function zoneTotals(incident: Incident) {
  const totals = new Map<string, number>()
  for (const line of incident.stock) {
    const zone = line.location?.split('-')[0] ?? ''
    totals.set(zone, (totals.get(zone) ?? 0) + line.amount)
  }
  return Array.from(totals)
}

export function Exposure({ incident: c, run, proof }: Props) {
  const rows = buildReverseInvestigationRows(run)
  const variance = rows.find(row => row.category === 'Previously Missing' && row.units > 0)
  const exits = c.stock.flatMap(line => line.movements.map(move => ({ ...move, sku: line.sku })))
  const refButton = (id: string, sku?: string) => {
    const target = makePassportProof(run, id, sku)
    return target && proof ? (
      <button type="button" className="ex-ref" onClick={() => proof(target)}>{id}</button>
    ) : id
  }

  return <section className="panel ex-snapshot" data-testid="reverse-investigation-section">
    <div className="bar bar-wrap">
      <span className="ex-badge ex-badge-snapshot" data-testid="pre-alarm-snapshot-badge">
        {formatPreAlarmLabel(c.site, run.exercise.alarm)}
      </span>
      <span>Custodian · <b>{run.exercise.operator}</b></span>
    </div>
    <div className="scroll"><table aria-label="Stock and reverse investigation">
      <thead><tr><th>Item / owner</th><th>Invoice / bin</th><th>Ledger → remaining</th>
        <th>AED / unit</th><th>Exposure</th><th>Reverse investigation</th><th>Evidence</th></tr></thead>
      <tbody>{c.stock.map(r => {
        const passport = makePassportProof(run, r.invoice, r.sku)
        return <tr key={r.sku}>
          <td><strong>{r.item}</strong><small>{r.sku} · {r.owner}</small></td>
          <td>{refButton(r.invoice, r.sku)}{r.location && <small>{refButton(r.location, r.sku)}</small>}</td>
          <td>{units(r.units)} → <b>{units(r.remaining)}</b></td>
          <td>{units(r.unit_cost)}</td>
          <td><b>{money(r.amount)}</b></td>
          <td><div className="ex-stock-status">{rows.filter(row => row.site === c.site && row.sku === r.sku)
            .map(row => <span key={row.id} className={categoryBadgeClass(row.category)} title={row.reason}>
              {units(row.units)} · {row.category}
            </span>)}</div></td>
          <td>{passport && proof && <button type="button" className="ex-passport-link"
            aria-label={'Passport for ' + r.sku} onClick={() => proof(passport)}>Passport</button>}</td>
        </tr>
      })}</tbody>
    </table></div>
    <div className="ex-reconcile">
      <div>Opening <b>{money(c.original)}</b> → −{money(c.original - c.value)} verified exits
        {exits.length > 0 && <> ({exits.map((m, i) =>
          <span key={m.ref} title={m.time + ' GST · ' + m.proof + (m.confirmed_at ? ' · ' + m.confirmed_at + ' GST' : '')}>
            {i > 0 && ', '}{refButton(m.ref, m.sku)}
          </span>)})</>} → <strong>Reconciled {money(c.value)}</strong>
      </div>
      <div className="ex-zones">{zoneTotals(c).map(([zone, amount]) => <span key={zone}>
        {zone ? 'Zone ' + zone : 'Unassigned'}{zone && zone === run.exercise.alarm_zone ? ' · Reported alarm' : ''} · {money(amount)}
      </span>)}<span>Physical damage unverified</span></div>
    </div>
    {rows.filter(row => row.sku === 'UNCONFIRMED').map(row => <p key={row.id}>
      {refButton(row.supportingRef)} · {row.reason}</p>)}
    <p><b>{run.exercise.count_site} Previously Missing</b> · {variance
      ? <>{units(variance.units)} units {run.reviewed ? 'unresolved' : 'difference awaiting review'} · {refButton(variance.supportingRef)} · </>
      : 'Count balanced · '}
      {run.stock.conflicts.map(id => <span key={id}>Disputed {refButton(id)} · </span>)}
      Separate from {c.site} exposure</p>
  </section>
}

// The final three NDJSON events are withheld until the transaction commits.
// Show both operations throughout the save and only check a row on receipt.
export function ApprovalProgress({ progress }: { progress: Stage[] }) {
  const steps = [
    ['Coordination', 'Coordination Agent generating recovery tasks…', 'Coordination tasks saved'],
    ['Audit & Insurance', 'Audit & Insurance assembling evidence package…', 'Evidence package saved'],
  ]
  return <div className="ex-saving" role="status" aria-live="polite" aria-label="Saving approval">
    {steps.map(([agent, pending, complete], index) => {
      const done = progress.some(s => s.agent === agent)
      return <div key={agent} data-complete={done}>
        <span>{done ? <CheckCheck size={14}/> : (index + 1) + '/2'}</span>
        {done ? complete : pending}
      </div>
    })}
  </div>
}

type ReviewProps = Props & {
  saving?: boolean
  progress?: Stage[]
  recordSource?: (source: PreviewSource) => void
  approve: () => void
  change: (body: Change) => void
  observer?: boolean
  close?: () => void
  report?: () => void
}

export function Recovery({ run, incident: c, approve, change, observer, close, report, saving, progress = [], recordSource }: ReviewProps) {
  const due = run.exercise.orders
  const originSite = siteFor(run, c.site)
  const [example] = backups(run)
  const [caps, setCaps] = useState(c.caps)
  const [durationDays, setDurationDays] = useState<ClosureDurationDays>(3)
  const [input, setInput] = useState('')
  const [waiting, setWaiting] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [clock,time] = useState(Date.now)
  useEffect(()=>{ const id=setInterval(()=>time(Date.now()),3000); return ()=>clearInterval(id) },[])
  const expired=c.paused || !c.checks || Object.entries(c.checks).some(([id,v])=>c.allocation[id]>(run.completed?.[id]??0) && (!v.expires || Date.parse(v.expires)<=clock))
  const delivered=Object.values(run.completed??{}).reduce((sum,n)=>sum+n,0)
  const limits=Object.fromEntries(backups(run).map(({id})=>[id, Math.max(0,Math.min(caps[id],c.checks?.[id]?.limit??0)-(run.completed?.[id]??0))]))
  const changed = Object.keys(caps).some(id => caps[id] !== c.caps[id])
  const [previewResult,showResult]=useState<{caps:typeof caps; data:Awaited<ReturnType<typeof previewShift>>}>()
  useEffect(()=>{
    if(!changed||!run.book)return
    let active=true
    const id=setTimeout(()=>previewShift(run,caps).then(data=>{if(active)showResult({caps,data})})
      .catch(()=>{if(active)setFeedback('Cannot verify the preview. Refresh before replanning.')}),150)
    return ()=>{active=false;clearTimeout(id)}
  },[run,caps,changed])
  const result=changed && previewResult?.caps===caps?previewResult.data:undefined
  const suspended=expired||c.rejected
  const covered = suspended?delivered:result?c.demand-result.uncovered:changed && !run.book ? Math.min(c.demand, Object.values(limits).reduce((s, x) => s + x, delivered)) : c.demand - c.uncovered
  const deficit = c.demand - covered
  const previewMix = servicePreview(covered, due)
  const editable = !observer && !confirm
  const nextGap=result?.future_gap??(!changed || run.book ? c.future_gap??deficit : Math.max(0,c.demand-backups(run).reduce((total,s)=>total+Math.min(caps[s.id],c.checks?.[s.id]?.limit??0),0)))
  const survival = computeSurvivalProjection(c.limit, deficit, durationDays,nextGap)
  const survivalPct = survival.backlogLimit > 0
    ? Math.min(100, Math.round((survival.accumulatedBacklog / survival.backlogLimit) * 100))
    : 0
  const survivalBarTone = survival.breachesThreshold
    ? 'is-danger'
    : survival.dailyShortfall > 0 && survival.accumulatedBacklog === survival.backlogLimit
      ? 'is-warn'
      : 'is-accent'

  const incompatibleSites = getIncompatibleSites(originSite, run.sites)
  const customsStandbySites = run.sites
    .filter(s => s.id !== originSite.id && s.capacity === 0)
    .map(s => ({ site: s, constraint: getSiteRecoveryConstraint(originSite, s) }))
    .filter(entry => entry.constraint.customsRequired && !entry.constraint.incompatible)
  const constraintSummaryParts = [
    ...incompatibleSites.map(({ site, constraint }) =>
      `${site.id} ${constraint.storageClass.replace(/-Partition$/i, '').replace(/\s+Containment$/i, '')}`
    ),
    ...customsStandbySites.map(({ site }) => `${site.id} JAFZA`),
  ]
  const totalConstrained = incompatibleSites.length + customsStandbySites.length

  const [refused, setRefused] = useState(false)
  const newLimit = example ? (caps[example.id] === Math.floor(example.capacity / 2) ? example.capacity : Math.floor(example.capacity / 2)) : 0
  const excluded = c.stock.find(item => item.movements.some(m => /receipt|receiv/i.test(m.proof)))?.item.toLowerCase() ?? 'goods'
  const examples = [example && 'Limit ' + example.id + ' to ' + newLimit, 'How long until backlog?', 'Include transferred ' + excluded + ' in fire claim'].filter(Boolean) as string[]
  let available = c.demand - delivered
  const proposed = backups(run).map(site => {
    const completed=run.completed?.[site.id]??0
    const slots = suspended?completed:result?result.allocation[site.id]:changed && !run.book ? completed+Math.min(available,limits[site.id]) : c.allocation[site.id] ?? 0
    available -= slots-completed
    const meta = getWarehouseMeta(site)
    const constraint = getSiteRecoveryConstraint(originSite, site)
    return { ...site, slots, meta, constraint }
  })

  async function preview(text = input) {
    if (waiting) return
    const { reason, masked } = screenInstruction(text)
    setRefused(!!reason)
    setInput(masked)
    if (reason) {
      setFeedback('DIRECTIVE REFUSED · ' + reason + ' Local check. No records changed.')
      return
    }
    setFeedback('')
    setWaiting(true)
    try {
      const result = await interpret(text, run)
      recordSource?.({ provider: result.provider, model: 'model' in result ? result.model : undefined,
        reason: 'reason' in result ? result.reason : undefined })
      if ('answer' in result) { setFeedback(result.answer); return }
      setCaps(old => ({ ...old, [result.site]: result.slots }))
      setFeedback('Preview ready: ' + result.site + ' capped at ' + result.slots +
        ' orders/day. Review the updated allocation and service mix before replanning.')
    } catch (e) {
      setRefused(true)
      setFeedback(operationError(e, 'Unable to preview the instruction. Adjust the limits manually.'))
    } finally {
      setWaiting(false)
    }
  }

  return <>
    <div className="wh-body custom-scrollbar is-recovery">
      <div className="ex-decision">
        <div><small>Exposure after verified exits</small><strong>{money(c.original)} → {money(c.value)}</strong></div>
        <div><small>{suspended?'Delivered':changed?'Preview incl. delivered':c.approved?'Approved incl. delivered':'Proposed incl. delivered'}</small><strong>{covered} / {c.demand} orders</strong></div>
        <div><small>Backlog runway</small><strong>{suspended?'Suspended':deficit>=c.limit?runway(c.limit,deficit):nextGap?(1+(c.limit-deficit)/nextGap).toFixed(2)+' days':'No growth'}</strong></div>
      </div>
      <div className="ex-lock"><LockKeyhole size={15}/><span>{run.active_hazards?.map(h=>run.hazards?.[h]?.[0]).join(' + ')} · {c.site} · {originSite.name} excluded pending authorised release.</span>
        <strong>{deficit} orders unassigned</strong></div>

      <p className="notice">{nextAction(run)} {c.historical!=null?'Prior plan only · '+c.historical+' orders.':''}</p>
      {changed&&run.book&&!result&&<p role="status">Checking revised stock and costs. Showing saved figures.</p>}
      <InventoryImpact run={{...run,incident:c}}/>
      {expired && !c.inventory_pending && <p role="alert" className="warn">Evidence expired or missing. Prior allocations are historical. Pause work and request a new plan.</p>}
      {!confirm && <details className="panel pad continuity" open={!!(c.approved || c.paused || c.rejected || run.warnings?.length)}>
        <summary>Review evidence, report changes or reject plan</summary>
        <ResponseControls run={{...run,incident:c}} change={change} caps={caps} observer={observer}/>
      </details>}
      {!suspended && <Comparison run={result?{...run,incident:{...c,...result}}:run} change={editable&&!changed&&!waiting?change:undefined}/>}
      {!suspended && <section className="panel pad ex-simulator" data-testid="survival-simulator">
        <div className="ex-sim-head">
          <div className="ex-sim-title">
            <h3>Business Survival Simulator</h3>
            <small>{units(deficit)} short today · {units(nextGap)}/day thereafter · {units(survival.backlogLimit)}-order threshold</small>
          </div>
          <div className="ex-sim-controls">
            <div className="ex-sim-metrics">
              <strong data-testid="survival-backlog-value">
                {units(survival.accumulatedBacklog)} / {units(survival.backlogLimit)} orders
              </strong>
              <span className={survival.breachesThreshold
                ? 'ex-badge ex-badge-affected'
                : survival.dailyShortfall > 0 && survival.accumulatedBacklog === survival.backlogLimit
                  ? 'ex-badge ex-badge-missing'
                  : 'ex-badge ex-badge-verified'}
                data-testid="survival-status-badge"
              >
                {survival.statusLabel}
                {survival.dailyShortfall > 0
                  ? survival.breachesThreshold
                    ? ` · +${units(Math.abs(survival.headroomOrExcess))} over`
                    : survival.headroomOrExcess > 0
                      ? ` · ${units(survival.headroomOrExcess)} headroom`
                      : ''
                  : ''}
              </span>
            </div>
            <div className="ex-duration-group" role="group" aria-label="Closure Duration">
              {CLOSURE_DURATIONS.map(d => (
                <button
                  key={d}
                  type="button"
                  data-testid={`duration-${d}d`}
                  aria-pressed={durationDays === d}
                  onClick={() => setDurationDays(d)}
                >{d}d</button>
              ))}
            </div>
          </div>
        </div>
        <div className="ex-progress-track" aria-hidden="true">
          <div className={'ex-progress-fill ' + survivalBarTone} style={{ width: `${survivalPct}%` }}/>
        </div>
      </section>}

      <section className="panel">
        <div className="bar"><h2>{suspended?'Suspended allocation':changed ? 'What-if preview' : c.approved ? 'Approved allocation' : 'Proposed allocation'} · v{c.version}</h2>
          <span>{c.limit} pending orders at steady rates from zero</span></div>
        <div className="scroll">
          <table><thead><tr><th>Receiving site</th><th>Requested limit</th><th>Eligible / nominal</th><th>Orders/day</th></tr></thead>
            <tbody>{proposed.map(site => <tr key={site.id}>
              <td>
                <div className="ex-site-cell">
                  <div className="ex-site-line">
                    <strong>{site.id} · {site.name}</strong>
                    <span className="ex-site-meta">{site.meta.jurisdiction} · {site.meta.storageClass}</span>
                  </div>
                  {c.checks?.[site.id]?.hazards.map((h,i)=><small className="warn" key={i}>{h}</small>)}
                  {site.constraint.badge && (
                    <span className="ex-badge ex-badge-affected ex-constraint-badge" data-testid={`constraint-badge-${site.id}`}>
                      <ShieldAlert size={12}/>{c.checks?.[site.id]?.limit ? "Customs reference recorded" : site.constraint.badge}
                    </span>
                  )}
                </div>
              </td>
              <td>{editable ? <input type="range" aria-label={site.id + ' daily capacity'} min={0} max={site.capacity}
                value={caps[site.id]} disabled={waiting} onChange={e => { setCaps({ ...caps, [site.id]: Number(e.target.value) }); setFeedback(''); setRefused(false) }}/> : caps[site.id]}</td>
              <td>{c.checks?.[site.id]?.limit??0} / {site.capacity}</td><td><b>{site.slots}</b></td>
            </tr>)}</tbody>
          </table>
        </div>
        {totalConstrained > 0 && (
          <details className="ex-excluded-details" data-testid="excluded-sites-section">
            <summary className="ex-excluded-summary">
              <span>Excluded &amp; Jurisdiction Constraints ({totalConstrained} {totalConstrained === 1 ? 'site' : 'sites'}: {constraintSummaryParts.join(', ')})</span>
              <span className="ex-excluded-hint">Show details</span>
            </summary>
            <div className="ex-excluded-list">
              {incompatibleSites.map(({ site, constraint }) => (
                <div className="ex-excluded-row" key={site.id}>
                  <div>
                    <strong>{site.id} · {site.name}</strong>
                    <small>{constraint.jurisdiction} · {constraint.storageClass}</small>
                  </div>
                  <span className="ex-badge ex-badge-missing" data-testid={`excluded-badge-${site.id}`}>
                    {constraint.badge}
                  </span>
                </div>
              ))}
              {customsStandbySites.map(({ site, constraint }) => (
                <div className="ex-excluded-row" key={site.id}>
                  <div>
                    <strong>{site.id} · {site.name}</strong>
                    <small>{constraint.jurisdiction} · {constraint.storageClass} · 0 / 0 backup slots</small>
                  </div>
                  <span className="ex-badge ex-badge-affected" data-testid={`constraint-badge-${site.id}`}>
                    <ShieldAlert size={12}/>{constraint.badge}
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}
        <div className="pad ex-service-note">{changed && run.book ? <>Estimates use the current service policy. Request a revision to recalculate the final mix.</> : changed && delivered ? <>Includes {delivered} recorded deliveries. Replan for the remaining service mix.</> : changed ? <>
          <b>Preview</b> · {previewMix.deadline.urgent} urgent · Express first {previewMix.deadline.express} express / {previewMix.deadline.standard} standard
          {previewMix.deadline.express !== previewMix.balanced.express && <> · Balanced {previewMix.balanced.express} express / {previewMix.balanced.standard} standard</>}
        </> :
          c.service && <><b>Service mix</b> · {c.service.urgent}/{due.urgent} urgent, {c.service.express}/{due.express} express, {c.service.standard}/{due.standard} standard. {c.rationale}</>}</div>
      </section>
      {c.approved ? <div className="panel pad"><h3>Recovery assignments</h3>
        <p>Approved by {operatorName(c.approved_by)}. No external bookings or notifications were sent.</p>
        <ul>{run.tasks.map(t => <li key={t}>{t}</li>)}</ul>
        {run.drafts?.map(d => <p key={d.to}><strong>{d.to} · unsent draft</strong> · {d.message}</p>)}
      </div> : observer ? <p>Viewer access is read-only. An operations manager must review this plan.</p> :
      saving ? <ApprovalProgress progress={progress}/> :
      confirm ? <div className="notice"><CheckCheck size={16}/><strong>
        Create local assignments for {covered-delivered} outstanding orders{deficit ? ' and escalate ' + deficit + ' orders per day' : ''}? No bookings or messages will be sent.
      </strong></div> :
      editable ? <form className="ex-directive-form" data-testid="commander-instruction-form" onSubmit={e => { e.preventDefault(); void preview() }}>
        <label htmlFor="directive" className="font-bold">Manager instruction</label>
        <div className="flex gap-2 mt-1">
          <input id="directive" aria-label="Capacity instruction" maxLength={260} required placeholder={example ? 'Limit ' + example.id + ' to ' + Math.floor(example.capacity / 2) : 'Capacity limit'}
            value={input} disabled={waiting} onChange={e => { setInput(e.target.value); setFeedback(''); setRefused(false) }}/>
          <button className="btn outline" disabled={waiting || !input.trim()}><Sparkles size={13}/>{waiting ? 'Interpreting…' : 'Preview instruction'}</button>
        </div>
        <div className="ex-examples">{examples.map(label => <button key={label} type="button" disabled={waiting}
          onClick={() => void preview(label.startsWith('Include ') ? label + ' · demo@example.invalid' : label)}>{label}</button>)}</div>
        {feedback && <p className={refused ? 'warn' : 'notice'} role="status">{feedback}</p>}
        {refused && input.includes('MASKED') && <small>Personal contact masked locally. No data sent.</small>}
      </form> : <p>Revision limit reached. Review the latest proposal.</p>}
    </div>
    <div className="wh-footer" data-testid="approval-modal-footer">
      <button data-testid="inspect-map-btn" className="textbtn" onClick={confirm ? () => setConfirm(false) : close}>{confirm ? 'Back' : 'Inspect Map'}</button>
      {editable && (changed || refused) && <button type="button" className="textbtn"
        onClick={() => { setCaps(c.caps); setFeedback(''); setRefused(false); setInput('') }}>Discard preview</button>}
      {!c.approved && !observer && <button className="textbtn" onClick={report}>View insurer evidence</button>}
      {observer ? <button className="btn" onClick={report}>Reports &amp; Evidence</button> :
      <div className="flex gap-2 flex-wrap">
        {!confirm && <button data-testid="reject-replan-btn" className="btn outline"
          disabled={!editable || waiting || refused} onClick={() => change({ action:'replan', capacities:caps, reason:changed?'Changed site limits':'Recheck current evidence' })}>
          <RefreshCw size={14}/> Request replanning
        </button>}
        {c.approved || c.rejected ? <button className="btn" onClick={report}>View reports</button> :
        <button data-testid="authorize-replan-btn" className="btn" disabled={expired || covered<=delivered || changed || waiting || refused}
          onClick={confirm ? approve : () => setConfirm(true)}>
          {saving ? 'Saving approval…' : confirm ? 'Approve plan' : 'Approve recovery'} <ArrowRight size={14}/>
        </button>}
      </div>}
    </div>
  </>
}

type ReportSubTab = 'summary' | 'snapshot' | 'checklist'

export function Report({ run, incident: c, proof, activityLog }: Props & { activityLog?: React.ReactNode }) {
  const [subTab, setSubTab] = useState<ReportSubTab>('summary')
  const readiness = computeEvidenceReadiness(run)
  const owners = uniqueClientOwners(run, c)
  const originSite = siteFor(run, c.site)
  const incompatibleSites = getIncompatibleSites(originSite, run.sites)
  const preAlarmMatch = formatPreAlarmLabel(c.site, run.exercise.alarm).match(/(\d{1,2}:\d{2})/)
  const snapshotTabLabel = `${preAlarmMatch ? preAlarmMatch[1] : '10:29'} Snapshot`
  const sourceRefs = Array.from(new Set([
    ...c.stock.map(r => r.invoice),
    ...c.stock.flatMap(r => r.movements.flatMap(mv => {
      const code = mv.proof.match(/\b(?:GRN|POD|DN|TR|SHP)-\d+\b/i)?.[0]
      return code ? [mv.ref, code] : [mv.ref]
    })),
    ...(run.stock.holds ?? []).map(h => h.ref),
    ...run.stock.matches.flatMap(m => [m.ref, m.proof]),
  ]))

  const refChip = (id: string) => {
    const target = makePassportProof(run, id)
    return target && proof ? (
      <button key={id} type="button" className="ex-ref-chip ex-ref mono" onClick={() => proof(target)}>{id}</button>
    ) : <span key={id} className="ex-ref-chip mono">{id}</span>
  }

  return <div className="stack report">
    <div className="ex-decision">
      <div><small>Recorded Exposure</small><strong>{money(c.original)}</strong></div>
      <div><small>Reconciled Exposure</small><strong>{money(c.value)}</strong></div>
      <div><small>Physical Assessment</small><strong>Pending assessment</strong></div>
    </div>

    <div className="ex-subtabs" role="tablist" aria-label="Insurer evidence sections" data-testid="evidence-subtabs">
      {([
        ['summary', 'Summary & Readiness'],
        ['snapshot', snapshotTabLabel],
        ['checklist', 'Checklist & Sources'],
      ] as [ReportSubTab, string][]).map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          data-testid={`evidence-subtab-${id}`}
          aria-selected={subTab === id}
          aria-controls={`evidence-pane-${id}`}
          onClick={() => setSubTab(id)}
        >{label}</button>
      ))}
    </div>

    <div
      id="evidence-pane-summary"
      role="tabpanel"
      data-subtab="summary"
      aria-hidden={subTab !== 'summary'}
      className={'ex-subtab-pane' + (subTab !== 'summary' ? ' is-inactive' : '')}
    >
      <section className="panel pad">
        <div className="eyebrow">{run.exercise.operator} · Synthetic exercise · {run.id.slice(0, 8)}</div>
        <h2>Preliminary insurance evidence</h2>
        <p>{run.hazards?.[c.hazard??'fire']?.[0]??'Disruption'} · {c.site} {originSite.name} · Simulated alarm at {run.exercise.alarm} GST. Commercial access restricted until authorised clearance.</p>
        <dl>
          <dt>Reconciled inventory exposure</dt><dd>{money(c.value)}</dd>
          <dt>Confirmed physical loss</dt><dd>Pending assessment</dd>
          <dt>3PL Operator (Custodian)</dt><dd>{run.exercise.operator}</dd>
          <dt>3PL Client Owners</dt><dd>{owners.length ? owners.join(', ') : 'None listed'}</dd>
          <dt>Insurance notification</dt><dd>Unverified · check policy immediately</dd>
          <dt>Recovery plan v{c.version}</dt><dd>{c.paused?'Work paused':c.rejected?'Rejected':c.approved ? 'Approved by ' + operatorName(c.approved_by) : 'Pending manager review'}</dd>
        </dl>
        <p>Internal draft only. Use the policyholder’s established notification process independently. Coverage, liability and settlement are undetermined.</p>
      </section>

      <section className="panel pad ex-readiness" data-testid="evidence-readiness-panel">
        <div className="ex-readiness-head">
          <h2>Network Record Readiness</h2>
          <div className="ex-record-score"><strong>Separate checks</strong>
            <span>{c.site} physical survey pending</span>
          </div>
        </div>
        <div className="ex-readiness-bars">
          {readiness.metrics.map(item => (
            <div className="ex-readiness-row" key={item.key}>
              <div className="ex-readiness-label">
                <span>{item.label}</span>
                <b>{item.pct}%</b>
              </div>
              <div className="ex-progress-track" aria-hidden="true">
                <div
                  className={'ex-progress-fill ' + (item.pct < 50 ? 'is-danger' : 'is-accent')}
                  style={{ width: `${item.pct}%` }}
                />
              </div>
              <small>{item.detail}</small>
            </div>
          ))}
        </div>
        <p className="ex-disclaimer" data-testid="evidence-disclaimer">{EVIDENCE_READINESS_DISCLAIMER}</p>
      </section>
    </div>

    <div
      id="evidence-pane-snapshot"
      role="tabpanel"
      data-subtab="snapshot"
      aria-hidden={subTab !== 'snapshot'}
      className={'ex-subtab-pane' + (subTab !== 'snapshot' ? ' is-inactive' : '')}
    >
      <Exposure incident={c} run={run} proof={proof}/>
    </div>

    <div
      id="evidence-pane-checklist"
      role="tabpanel"
      data-subtab="checklist"
      aria-hidden={subTab !== 'checklist'}
      className={'ex-subtab-pane' + (subTab !== 'checklist' ? ' is-inactive' : '')}
    >
      <section className="panel pad">
        <h2>Evidence still required</h2>
        {c.evidence_request && <p>{c.evidence_request}</p>}
        {c.disputed?.length ? <p>Unconfirmed movements retained in exposure · {c.disputed.join(', ')}</p> : null}
        <ul>{(run.checklist ?? ['Official incident reference and current access restrictions', 'Original invoices and ownership agreements', 'Independent transfer and pickup confirmations', 'Authorised damage survey after clearance']).map(item => <li key={item}>{item}</li>)}</ul>
        <p>References are simulated. No original documents are attached.</p>
        <h3>Business continuity</h3>
        <p>{c.paused||c.rejected?'No new assignments authorised.':(c.approved?'Approved':'Proposed')+' coverage incl. deliveries · '+(c.demand-c.uncovered)+' of '+c.demand+' orders for this shift.'} {c.uncovered} unassigned. {nextAction(run)}</p>
        <ul>{Object.entries(c.allocation).map(([id, n]) => {
          const site = siteFor(run, id)
          const constraint = getSiteRecoveryConstraint(originSite, site)
          return <li key={id}>
            {id} · {n} compatible orders per day ({constraint.jurisdiction} · {constraint.storageClass}){constraint.customsRequired ? ' — ' + constraint.badge : ''}
          </li>
        })}</ul>
        {incompatibleSites.length > 0 && (
          <p>Excluded incompatible sites: {incompatibleSites.map(({ site, constraint }) => `${site.id} (${constraint.storageClass})`).join(', ')}.</p>
        )}
        {c.service && <p>Daily allocation · {c.service.urgent} urgent, {c.service.express} express and {c.service.standard} standard. {c.rationale}</p>}
        <p>{run.exercise.count_site} inventory variances are a separate exercise and excluded from this valuation.</p>
        {sourceRefs.length > 0 && (
          <div className="ex-source-ids">
            <h3>Supporting source IDs</h3>
            <div className="ex-badge-row">{sourceRefs.map(refChip)}</div>
          </div>
        )}
      </section>
      {activityLog}
    </div>
  </div>
}

export function StakeholderBrief({ run, incident: c, operations }: { run: Run; incident: Incident; operations: boolean }) {
  const covered = c.demand - c.uncovered
  return <div className="stack report">
    <Outcomes run={{...run,incident:c}}/>
    {!operations&&<Comparison run={run}/>}
    <section className="panel pad">
      <h2>{operations ? 'Operations tasks' : 'CEO brief'} · {run.exercise.operator}</h2>
      <p>{c.site} · {siteFor(run, c.site).name} remains excluded. Plan v{c.version} {c.paused?'paused':c.approved ? 'approved by ' + operatorName(c.approved_by) : c.rejected?'rejected':'awaits manager approval'}.</p>
      <dl><dt>{c.paused||c.rejected?'Delivered':c.approved?'Approved incl. deliveries':'Proposed incl. deliveries'}</dt><dd>{covered} of {c.demand}</dd>
        <dt>Daily shortfall</dt><dd>{c.uncovered}</dd>
        {c.service && <><dt>{c.approved ? 'Approved' : 'Proposed'} service mix</dt>
          <dd>{units(c.service.urgent)} urgent · {units(c.service.express)} express · {units(c.service.standard)} standard</dd></>}
        <dt>Time from zero to {c.limit} pending orders</dt><dd>{c.paused||c.rejected?'Suspended':c.days==null?'No growth':c.days.toFixed(2)+' days'}</dd>
        <dt>Reconciled exposure at cost</dt><dd>{money(c.value)}</dd>
      </dl>
      <p>{c.rationale} A physical assessment is pending. The backlog projection assumes constant demand and capacity.</p>
    </section>
    {operations ? <>
      <section className="panel pad"><h3>Assignment queue</h3>
        {c.approved ? <ul>{run.tasks.map(t => <li key={t}>{t}</li>)}</ul> : <p>Waiting for human approval. No assignments have been created.</p>}
      </section>
      {run.drafts?.map(d => <section key={d.to} className="panel pad"><h3>{d.to} · Unsent draft</h3><p>{d.message}</p></section>)}
    </> : <section className="panel pad"><h3>Decision required</h3>
      <p>{nextAction(run)}</p>
      <ul>{Object.entries(c.allocation).map(([id, n]) => <li key={id}>{siteFor(run, id).name} · {n} orders/day</li>)}</ul>
      <p>Recorded stock of {money(c.original)} includes {money(c.original - c.value)} in verified pre-alarm departures. Physical loss and coverage remain undetermined.</p>
    </section>}
  </div>
}
