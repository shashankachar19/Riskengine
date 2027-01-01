import { OwnerBrief } from './OwnerBrief'
import { Exercise, Outcomes, ClientSchedule } from './Continuity'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ClipboardCheck, Download, FileDown, Home, RotateCcw, ShieldAlert, X } from 'lucide-react'
import { RiskEngineLogo } from '../components/icons/SvgIcons'
import { inventoryTemplate, usableSlots, base, money, siteFor, units, status, type Run, type Change, type Stage } from './client'
import {
  Recovery,
  Report,
  StakeholderBrief,
  attachPassport,
  categoryBadgeClass,
  makePassportProof,
  type PassportProof,
} from './Recovery'
import { operatorName, type PreviewSource, countProofs, selectedBin, type OpenProof } from './executive'
import { buildEvidencePassport, buildEvidenceReportHtml, getWarehouseMeta } from './compliance'
import { capacityText, type Panel } from './scenarios'

type Commit = (action: Change) => void

export function downloadEvidenceReport(run: Run) {
  const html = buildEvidenceReportHtml(run)
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'riskengine-' + run.exercise.fire_site.toLowerCase().replace('-', '') + '-evidence-report.html'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Inventory({ run, change, observer, prior, proof }: { run: Run; change: Commit; observer: boolean; prior?: Run['stock']; proof?: OpenProof }) {
  const [benchmark,baseline]=useState('')
  const s = run.stock
  const records = countProofs(run)
  const refBtn = (id: string, fallbackIndex?: number) => {
    const recordProof = fallbackIndex !== undefined ? attachPassport(run, records[fallbackIndex], id) : makePassportProof(run, id)
    return recordProof && proof ? (
      <button type="button" className="ex-ref" onClick={() => proof(recordProof)}>{id}</button>
    ) : id
  }
  return <>
    {prior && run.imported && <p className="notice" role="status">
      {run.incident&&<>Audit ledger only · no backup lot changed. </>}CSV loaded · Count {units(prior.counted)} → {units(s.counted)} · Unresolved {Math.abs(prior.remaining)} → {Math.abs(s.remaining)} · On hold {prior.held ?? 0} → {s.held ?? 0}
    </p>}
    <div className="ex-decision">
      <div><small>Expected</small><strong>{units(s.expected)}</strong></div>
      <div><small>Counted</small><strong>{units(s.counted)}</strong></div>
      <div><small>After receipt matching</small><strong>{units(Math.abs(s.remaining))} unresolved</strong></div>
    </div>
    <div className="two">
      <section className="panel">
        <div className="bar"><h2>{run.exercise.count_site} · {s.sku}</h2><small>{run.imported ? 'Imported CSV' : run.exercise.count_site + ' Ledger'}</small></div>
        <div className="scroll"><table><thead><tr><th>Reference</th><th>Record type</th><th>Units</th><th>Linked to</th><th>Bin</th></tr></thead>
          <tbody>{run.records.map((r, i) => <tr key={r.reference} className={r.event === 'count' ? 'highlight' : ''}>
            <td className="mono">{refBtn(r.reference, i)}</td>
            <td>{r.event.replace(/_/g, ' ')}</td>
            <td>{units(r.units)}</td>
            <td className="mono">{r.match ? refBtn(r.match) : '—'}</td>
            <td className="mono">{r.location ? refBtn(r.location) : '—'}</td>
          </tr>)}</tbody></table></div>
        <p className="pad">Opening stock + receipts − dispatches − transfers − write-offs. Late movements adjust the balance only when a single matching receipt confirms the same quantity.</p>
      </section>
      <aside className="panel pad">
        <span className="eyebrow">Physical count review</span>
        <h2>{units(Math.abs(s.gap))} units {status(s.gap)}</h2>
        <dl><dt>Ledger balance</dt><dd>{units(s.expected)}</dd><dt>Physical count</dt><dd>{units(s.counted)}</dd></dl>
        {!run.reviewed ? <><p>Check late movement records against confirmations. A difference alone cannot establish theft.</p>
          <label className="continuity">Manual matching time in seconds (optional)
            <input type="number" min={1} max={86400} value={benchmark} onChange={e=>baseline(e.target.value)}/></label>
          <button disabled={observer} className="btn wide" onClick={() => change({ action: 'investigate',baseline_seconds:benchmark ? +benchmark : undefined })}>Investigate variance <ArrowRight/></button></> :
          <><h3>Matched evidence</h3>
          {s.evidence_request && <p>{s.evidence_request}</p>}
          {s.matches.length === 0 && <p>No corroborated late movements.</p>}
          {s.matches.map(m => <div className="finding" key={m.ref}><Check/><div><strong>{units(m.units)} · {m.event.replace('_', ' ')}</strong><p>{refBtn(m.ref)} matched to {refBtn(m.proof)}</p></div></div>)}
          {s.conflicts.length > 0 && <div className="warn">Check conflicting or missing evidence for {s.conflicts.map((cf, idx) => <span key={cf}>{idx > 0 ? ', ' : ''}{refBtn(cf)}</span>)}</div>}
          {s.holds?.map(hold => <div className="finding" key={hold.ref}><ClipboardCheck/><div><strong>{hold.units} units on quality hold</strong>
            <p>{refBtn(hold.ref)} · Failed inspection. These units are included in the physical count.</p></div></div>)}
          {s.priorities && <ul>{s.priorities.map(item => <li key={item}>{item}</li>)}</ul>}
          <dl><dt>Adjusted expectation</dt><dd>{units(s.adjusted)}</dd></dl>
          <div className="notice"><ClipboardCheck/><div><strong>{units(Math.abs(s.remaining))} units unresolved</strong>
          <p>{s.remaining ? 'Request a recount. The records alone cannot establish theft.' : s.conflicts.length ? 'The count balances, but movement evidence still needs review.' : 'Recorded movement matches the count.'}</p></div></div></>}
      </aside>
    </div>
  </>
}

type Props = {
  owner?: boolean
  approving?: boolean
  recordSource?: (source: PreviewSource) => void
  routeFrom?: string; showRoute?: () => void
  inspect?: (id: string, bin?: string) => void
  proof?: OpenProof; prior?: Run['stock']
  run: Run; mode: Panel; selected: string; observer: boolean
  close: () => void; open: (modal: Panel) => void; select: (id: string) => void
  busy: boolean; progress?: Stage[]; error: string; change: (action: Change | 'reset', book?:Run['book']) => void; home: () => void
}

export function WarehouseDialog({ owner, approving, recordSource, routeFrom, showRoute, inspect, proof, prior, run, mode, selected, observer, close, open, select, busy, progress, error, change, home }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [tab, setTab] = useState(run.incident?.approved ? 'CEO Brief' : 'Insurer Evidence')
  const [hazard,choose]=useState('fire')
  const [csv, setCSV] = useState('')
  const [fileError, setFileError] = useState('')
  const [source,setSource]=useState('')
  const [observed,setObserved]=useState('')
  const [reference,setReference]=useState('')
  const lots=Object.entries(run.proofs??{}).flatMap(([id,p])=>p.lots.map(l=>({...l,site:id})))
  const network=/^\uFEFF?"?site"?,/.test(csv)
  const target=!network&&source?lots[Number(source)]:undefined
  async function downloadInventory(example=false,sample=false){
    try{
      setFileError('')
      let csvText:string
      if(sample){
        const response=await fetch(base+'/api/warehouse/sample')
        if(!response.ok)throw new Error('Sample unavailable')
        csvText=await response.text()
      }else csvText=(await inventoryTemplate(run,example)).csv
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([csvText],{type:'text/csv;charset=utf-8'}))
      link.download=sample?count+'.csv':example?'stock-shortage.csv':'backup-inventory.csv'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),1000)
    }catch{setFileError('Refresh the workspace before downloading current inventory.')}
  }
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  const { incident: c, exercise: { fire_site: fire, count_site: count, operator } } = run
  const canSimulateShortage=run.demo&&run.book&&c&&!c.paused&&!c.rejected&&c.demand-c.uncovered>Object.keys(run.fulfilled??{}).length
  const district = siteFor(run, fire).name
  const site = siteFor(run, selected)
  const siteMeta = getWarehouseMeta(site)
  const report = mode === 'report'
  const wide = mode==='owner' || mode === 'plan' || (report && !!c) || mode === 'inventory' || mode === 'network'
  const title = {
    owner:'Business owner brief',
    incident: 'What-if planning · ' + fire,
    reset: 'Reset this workspace?',
    site: site.id + ' · ' + site.name,
    import: 'Upload inventory records',
    plan: c?.paused?'Work paused · review evidence':c?.rejected ? 'Rejected plan · request a revision' : c?.approved ? 'Approved recovery plan' : observer ? 'Recovery plan' : 'Review & Approve Plan',
    inventory: 'Inventory Audit',
    network: 'Warehouse network',
    report: 'Reports & Evidence',
  }[mode]
  const description = {
    owner: operator+' · '+run.sites.length+' warehouses · Current shift',
    incident: fire + ' · ' + district + ', Dubai',
    reset: operator + ' · Dubai',
    site: operator + ' · ' + siteMeta.jurisdiction + ' · ' + siteMeta.storageClass,
    import: 'Use synthetic records only · 250 rows maximum · 64 KB',
    plan: 'New assignments require manager approval of the latest revision.',
    inventory: count + ' · ' + siteFor(run, count).name + ', Dubai',
    network: operator + ' · ' + money(run.sites.reduce((sum, x) => sum + x.value, 0)) + ' book value',
    report: fire + ' Closure Recovery · ' + district + ', Dubai',
  }[mode]

  return <dialog ref={ref} aria-labelledby="wh-modal-title"
    data-testid={report ? 'impact-report-modal' : mode === 'plan' ? 'approval-modal' : 'warehouse-' + mode}
    className={'wh-dialog font-sans ' + (wide ? 'max-w-4xl' : 'max-w-xl')}
    onCancel={e => { e.preventDefault(); if (!busy) close() }}
    onClick={e => { if (e.target === e.currentTarget && !busy) close() }}>
    <fieldset disabled={busy} className="min-w-0 max-h-[90vh] flex flex-col">
      <div className="wh-heading">
        <div className={'p-1.5 border shrink-0 ' + (wide ? 'bg-[var(--re-dark-bg)] rounded-xl shadow-sm' : 're-pill-danger rounded-lg')}>
          {wide ? <RiskEngineLogo size={22}/> : <ShieldAlert size={16}/>}
        </div>
        <div className="flex-1 min-w-0">
          <h2 id="wh-modal-title" className={'font-black tracking-tight ' + (wide ? 'text-base sm:text-lg uppercase' : 'text-sm')}>
            {title}
            {mode === 'plan' && c && <span data-testid="hitl-replan-count" className="ml-2 px-2 py-0.5 rounded bg-[var(--re-dark-bg)] text-[var(--re-dark-fg)] text-[10px] font-bold">
              {c.version === 1 ? 'Initial Plan' : 'Updated Plan v' + c.version}
            </span>}
          </h2>
          <p className="text-[11px] text-[var(--re-ink-muted)] truncate" role="status">
            {approving ? 'Saving the approved plan and supporting records…' : busy ? progress?.length ? progress[progress.length - 1].agent + ' complete · processing…' : 'Processing warehouse records…' : description}</p>
        </div>
        {report && c && <div className="wh-heading-actions">
          <button
            type="button"
            data-testid="download-evidence-report-btn"
            aria-label="Download Preliminary Evidence Report"
            className="btn outline font-mono"
            onClick={() => downloadEvidenceReport(run)}
          >
            <FileDown size={14}/>Download report
          </button>
          <button data-testid="print-audit-pdf-btn" className="btn uppercase font-mono" onClick={() => window.print()}>
            <Download size={14}/>Print / PDF
          </button>
        </div>}
        <button onClick={close} className="textbtn" aria-label="Close"><X size={16}/></button>
      </div>
      {report && c && <div className="ex-tabs ex-report-tabs">
        {['CEO Brief', 'Operations Tasks', 'Insurer Evidence'].map(name => <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
      </div>}
      {error && <p role="alert" className="warn mx-3 mt-2">{error}</p>}
      {mode === 'plan' && c ? <Recovery incident={c} run={run} close={close} observer={observer}
        progress={progress} saving={approving} recordSource={recordSource}
        report={() => open('report')} approve={() => change({ action: 'approve' })} change={change}/> :
      <>
        <div key={tab} className="wh-body custom-scrollbar">
          {mode==='owner' && <OwnerBrief owner={owner} run={run} observer={observer} open={open} start={book=>change('reset',book)}/>}
          {report && !c && <section className="ex-empty-report">
            <h2>No active closure incident</h2>
            <p>The CEO brief, operations tasks and preliminary insurance evidence become available after a closure simulation. Run the closure simulation from the workspace bar to generate preliminary reports.</p>
          </section>}
          {report && c && tab !== 'Insurer Evidence' && <StakeholderBrief run={run} incident={c} operations={tab === 'Operations Tasks'}/>}
          {report && c && tab === 'Insurer Evidence' && (
            <Report
              run={run}
              incident={c}
              proof={proof}
              activityLog={
                <section className="panel pad">
                  <h3>Activity log · Dubai time</h3>
                  {run.timeline.filter(event => Object.keys(event.caps).length > 0).map((event, i) =>
                    <div className="border-t border-[var(--re-border-subtle)] py-1" key={i}>
                      <strong>{new Date(event.at).toLocaleString('en-GB', { timeZone: 'Asia/Dubai' })} · {event.title} · {operatorName(event.actor)}</strong>
                      <p>{event.detail} · {capacityText(event.caps)}</p>
                    </div>)}
                </section>
              }
            />
          )}
          {report && c && !observer && tab==='Insurer Evidence' && <ClientSchedule run={run}/>}
          {mode === 'inventory' && run.reviewed && <Outcomes run={run}/>}
          {mode === 'inventory' && <Inventory run={run} change={change} observer={observer} prior={prior} proof={proof}/>}
          {mode === 'site' && <div className="panel pad">
            <dl>
              <dt>Access</dt><dd>{site.id === fire && c ? 'Restricted pending clearance' : c && site.capacity && !usableSlots(run,site) ? 'No eligible capacity' : 'No recorded site closure'}</dd>
              <dt>Jurisdiction</dt><dd>{siteMeta.jurisdiction}</dd>
              <dt>Storage class</dt><dd>{siteMeta.storageClass}</dd>
              <dt>Book value</dt><dd>{money(site.value)}</dd>
              <dt>Site limit / day</dt><dd>{usableSlots(run,site)}</dd>
              {site.id === fire && c && <><dt>Preliminary exposure</dt><dd>{money(c.value)}</dd></>}
              {site.id === count && <><dt>{run.stock.sku} · counted</dt><dd>{units(run.stock.counted)}</dd></>}
            </dl>
            <p>{site.id === fire && c ? 'Commercial access awaits official clearance. No one will be sent to the restricted site.' :
              site.capacity ? 'Nominal slots only. Verify evidence in recovery planning.' : 'No backup slots are assigned to this warehouse.'}</p>
          </div>}
          {mode === 'network' && <div className="scroll panel"><table>
            <thead><tr><th>Warehouse</th><th>Jurisdiction</th><th>Storage class</th><th>Book value</th><th>Slots / day</th><th>Status</th></tr></thead>
            <tbody>{run.sites.map(s => {
              const meta = getWarehouseMeta(s)
              return <tr key={s.id}>
                <td><button className="textbtn" onClick={() => select(s.id)}>{s.id} · {s.name}</button></td>
                <td>{meta.jurisdiction}</td>
                <td>{meta.storageClass}</td>
                <td>{money(s.value)}</td><td>{usableSlots(run,s)}</td>
                <td>{s.id === fire && c ? 'Restricted' : c && s.capacity && !usableSlots(run,s) ? 'Unavailable' : s.id === count && ((run.reviewed ? run.stock.remaining : run.stock.gap) || run.stock.conflicts.length) ? 'Stock check' : 'Operational'}</td>
              </tr>
            })}</tbody>
          </table></div>}
          {mode === 'incident' && <Exercise run={run} hazard={hazard} choose={choose}/>}
          {mode === 'reset' && <p>Reset clears the current workspace across all three views. The previous run remains in sandbox storage. Download any reports you need first.</p>}
          {mode === 'import' && <div className="continuity">
            <p>Use the network file for backup warehouses.{canSimulateShortage&&' To test a shortage, download and load the example. It cuts the supply for one product at one site to half the pending need.'}</p>
            <div className="flex flex-wrap gap-3">
              {!!lots.length&&<button className="btn outline" onClick={()=>downloadInventory()}>Download network CSV</button>}
              {canSimulateShortage&&
                <button className="btn outline" onClick={()=>downloadInventory(true)}>Download shortage example</button>}
              <button className="textbtn underline" onClick={()=>downloadInventory(false,true)}>Download Sample CSV</button>
            </div>
            <input aria-label="Ledger export" type="file" disabled={busy} accept=".csv,text/csv" onChange={async e => {
              const input=e.currentTarget, f=input.files?.[0]
              setCSV(''); setFileError('')
              if (!f) return
              if (f.size > 65536) { setFileError('Maximum file size is 64 KB.'); return }
              try { const text=await f.text(); if(input.files?.[0]===f)setCSV(text) } catch { setFileError('Unable to read that file.') }
            }}/>
            {!network&&<label>Count ledger destination
              <select value={source} onChange={e=>setSource(e.target.value)}>
                <option value="">{count} · inventory audit only</option>
                {lots.map((v,i)=><option key={v.site+v.lot} value={i}>{v.site} · {v.sku} · {v.owner} · {v.lot}</option>)}
              </select>
            </label>}
            {target&&<div className="continuity-fields">
              <label>New count reference<input maxLength={80} value={reference} onChange={e=>setReference(e.target.value)}/></label>
              <label>Observed at (local time)<input type="datetime-local" step="1" value={observed} onChange={e=>setObserved(e.target.value)}/></label>
            </div>}
            {network||target?<p className="notice">{network?'Network CSV detected. Only listed lots change.':'The product must match this lot. A disputed ledger holds the site.'} {c?'Changes affecting orders pause assignments and generate a new proposal for approval.':'Changes apply to upcoming simulations.'}</p>:
              <p>Count files replace the {count} audit ledger by default. Choose a backup lot to apply a matching ledger to recovery.</p>}
            <details><summary>How to update backup stock</summary>
              <p>Use shift totals including delivered units. Keep site, product, owner and lot unchanged. Enter quantities and a fresh observation time with time zone. Download a new template for each update.</p>
              <p>Extra supply above the verified count, releasing holds or reducing reservations needs reviewed shift evidence. For a single lot ledger, include held units in the count and list them as failed inspections.</p>
            </details>
            {fileError && <p role="alert" className="warn">{fileError}</p>}
          </div>}
        </div>
        {report && !c ? <div className="wh-footer"><button className="btn outline" onClick={close}>Return to network</button></div> : report ? <div className="wh-footer" data-testid="impact-report-footer">
          <div className="flex items-center gap-3">
            <button className="btn outline" onClick={home}><Home size={14}/>Network</button>
            {!observer && <button className="textbtn" onClick={() => open('reset')}><RotateCcw size={14}/>Reset</button>}
          </div>
          {inspect && <button className="btn outline" onClick={() => inspect(fire)}>Inspect in 3D</button>}
          <button data-testid="close-impact-report-btn" className="btn dark" onClick={close}>Close Report</button>
        </div> : <div className="wh-footer">
          <button className="textbtn" onClick={close}>{['owner','inventory', 'site', 'network'].includes(mode) ? 'Inspect Map' : 'Cancel'}</button>
          {inspect && ['inventory', 'site'].includes(mode) && <button className="btn outline" onClick={() => inspect(mode === 'inventory' ? count : site.id, mode === 'inventory' ? selectedBin(run) : undefined)}>{mode === 'inventory' ? 'Inspect in 3D' : 'Open 3D Twin'}</button>}
          {mode === 'reset' && <button className="btn" onClick={() => change('reset')}>Reset workspace</button>}
          {mode === 'incident' && <button className="btn" onClick={() => change({ action: 'incident',hazard })}>Simulate {fire} Closure</button>}
          {mode === 'import' && <button className="btn" disabled={busy||!csv||!!target&&(!reference.trim()||!observed||!Number.isFinite(Date.parse(observed)))} onClick={() => change({ action: 'import', csv,
            target:target?{site:target.site,lot:target.lot,observed:new Date(observed).toISOString(),reference}:undefined })}>{busy?'Checking inventory…':'Load records'}</button>}
          {mode === 'inventory' && !observer && <button className="btn outline" onClick={() => open('import')}>Upload CSV</button>}
          {mode === 'site' && showRoute && routeFrom && routeFrom !== site.id &&
            <button className="textbtn" onClick={showRoute}>Route from {routeFrom}</button>}
          {mode === 'site' && <button className="btn" onClick={() => open(site.id === count ? 'inventory' : site.id === fire || site.capacity ? 'plan' : 'network')}>
            {site.id === count ? 'Review inventory' : site.id === fire || site.capacity ? c ? 'Review recovery' : 'Simulate closure' : 'Site list'}
          </button>}
        </div>}
      </>}
    </fieldset>
  </dialog>
}

export function ProofDialog({ proof, run, close, inspect }: { proof: PassportProof; run?: Run; close: () => void; inspect: (id: string, bin?: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { const el = dialog.current!; el.showModal(); return () => el.close() }, [])
  const passport = proof.passport ?? (run ? buildEvidencePassport(run, proof.ref) : null)

  return <dialog className={'wh-dialog ' + (passport ? 'max-w-lg' : 'max-w-md')} ref={dialog}
    aria-label={passport ? 'Inventory Evidence Passport' : 'Source record'}
    data-testid={passport ? 'evidence-passport-dialog' : 'source-record-dialog'}
    onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div className="wh-heading">
      <div className="flex-1 min-w-0">
        {passport && <span className="eyebrow">Inventory Evidence Passport</span>}
        <div className="ex-passport-title">
          <b>{proof.ref}</b>
          {passport && <span className={categoryBadgeClass(passport.statusBadge)}>{passport.statusBadge}</span>}
        </div>
        <p>{proof.site} · {passport ? passport.title : proof.title}</p>
      </div>
      <button className="textbtn" aria-label="Close source" onClick={close}><X size={16}/></button>
    </div>
    <div className="wh-body custom-scrollbar">
      {passport ? <div className="ex-passport" data-testid="evidence-passport-card">
        <dl className="ex-passport-grid">
          <dt>Purchase Invoice ID</dt><dd className="mono">{passport.purchaseInvoiceId}</dd>
          <dt>3PL Client Owner</dt><dd>{passport.clientOwner}<small>Operator (custodian): {passport.operator}</small></dd>
          <dt>Receiving Confirmation</dt><dd>{passport.receivingConfirmation}</dd>
          <dt>Transfer / Dispatch History</dt>
          <dd>{passport.transferHistory.length ? (
            <ul className="ex-passport-history">{passport.transferHistory.map((item, idx) => <li key={idx}>{item}</li>)}</ul>
          ) : 'No transfer or dispatch movements recorded'}</dd>
          <dt>Inspection Record</dt><dd>{passport.inspectionRecord}</dd>
          <dt>Latest Verified Location</dt><dd>{passport.latestVerifiedLocation}</dd>
        </dl>
        {passport.sourceRefs.length > 0 && (
          <div className="ex-passport-refs">
            <small className="eyebrow">Linked source references</small>
            <div className="ex-badge-row">
              {passport.sourceRefs.map(src => <span key={src} className="ex-ref-chip mono">{src}</span>)}
            </div>
          </div>
        )}
      </div> : <dl>{proof.fields.flatMap(([label, value]) => [<dt key={label}>{label}</dt>, <dd key={label + value}>{value}</dd>])}</dl>}
      <p>Simulation record · Original documents require separate verification.</p>
    </div>
    <div className="wh-footer"><button className="textbtn" onClick={close}>Back</button>
      {run?.twin_enabled && <button className="btn" onClick={() => inspect(proof.site, proof.bin)}>{proof.bin ? 'Locate ' + proof.bin : 'Open 3D Twin'}</button>}</div>
  </dialog>
}
