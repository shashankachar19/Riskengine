import { useEffect, useState } from 'react'
import { backups, simulate, schedule, type Change, type Run, type Forecast, type Caps } from './client'

type Commit = (command: Change) => void

export function Exercise({run, hazard, choose}: {run: Run; hazard: string; choose: (hazard:string)=>void}) {
  const [days, duration] = useState(3)
  const [backlog, starting] = useState(0)
  const [caps, set] = useState<Caps>(() => Object.fromEntries(backups(run).map(s => [s.id,s.capacity])))
  const [result, show] = useState<Forecast>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    let active = true
    show(undefined)
    fail(false)
    const id = window.setTimeout(() => {
      simulate(run,hazard,caps,days,backlog).then(r=>{ if(active) show(r) })
        .catch(()=>{ if(active) fail(true) })
    },180)
    return () => { active=false; window.clearTimeout(id) }
  }, [run,hazard,caps,days,backlog])
  return <section className="continuity">
    <p>Compare a disruption without changing saved records. Site procedures and emergency calls remain independent.</p>
    <div className="continuity-fields">
      <label>Disruption<select aria-label="Disruption" value={hazard} onChange={e=>choose(e.target.value)}>
        {Object.entries(run.hazards ?? {}).map(([k,v])=><option key={k} value={k}>{v[0]}</option>)}
      </select></label>
      <label>Days to test<input type="number" min="1" max="365" value={days} onChange={e=>duration(+e.target.value)}/></label>
      <label>Opening backlog<input type="number" min="0" value={backlog} onChange={e=>starting(+e.target.value)}/></label>
    </div>
    <p>{run.hazards?.[hazard]?.[1]}</p>
    <div className="continuity-fields">{backups(run).map(s=><label key={s.id}>{s.id} slots
      <input type="number" value={caps[s.id]} min="0" max={s.capacity} onChange={e=>set({...caps,[s.id]:+e.target.value})}/></label>)}</div>
    <div aria-live="polite">{result ? <>
      <h3>{result.projected_backlog} pending after {days} days · {result.urgent_short} urgent misses/day</h3>
      <p>{result.reduction} fewer pending orders than with no backup, assuming daily replenishment and renewed approvals.</p>
      {Object.entries(result.checks).map(([id,v])=><p key={id}><b>{id} · {result.allocation[id]} orders/day</b> {v.hazards.join('. ') || 'Eligible limit ' + v.limit + ' before your cap'}</p>)}
    </> : failed ? 'Check the time period and site limits, or refresh the workspace.' : 'Checking evidence…'}</div>
    <small>These limits and dates apply only to this comparison. Starting a drill uses the selected hazard and recorded site limits. No messages are sent.</small>
  </section>
}

export function Outcomes({run}:{run:Run}) {
  const c=run.incident
  const done=Object.values(run.completed??{}).reduce((a,b)=>a+b,0)
  const timing=run.timing
  return <section className="panel pad continuity">
    <h3>Business impact · {run.demo ? 'training records' : 'review only'}</h3>
    {c && <><p><b>{done} orders recovered</b> from recorded delivery receipts · {c.demand-done} still due.</p>
      <p>{c.paused ? 'Work paused. Refresh site evidence.' : c.rejected ? 'Rejected proposal. No new work authorised.' :
        (c.demand-c.uncovered-done)+' further orders '+(c.approved?'assigned':'proposed')+'. '}
        Backlog reduced by {done} against no recovery this shift.</p></>}
    {timing && run.reviewed && <p>Ledger matching and ranking took {timing.seconds}s.
      {timing.baseline ? ' '+Math.abs(timing.baseline-timing.seconds).toFixed(2)+'s '+(timing.baseline>=timing.seconds?'saved':'slower')+' vs your '+timing.baseline+'s baseline for the same step.' : ' No manual benchmark supplied.'}
      {' '}Excludes human review and physical investigation.</p>}
  </section>
}

export function ResponseControls({run,change,caps,observer}: {run:Run; change:Commit; caps:Caps;observer?:boolean}) {
  const c=run.incident!
  const [site,pick]=useState(backups(run).find(s=>(c.allocation[s.id]??0)>(run.completed?.[s.id]??0))?.id??backups(run)[0]?.id??'')
  const [kind,select]=useState('access')
  const [reference,ref]=useState('')
  const [reason,explain]=useState('')
  const [hazard,choose]=useState(c.hazard??'fire')
  const [upload,load]=useState<unknown>()
  const [error,fail]=useState('')
  const open=(c.allocation[site]??0)-(run.completed?.[site]??0)
  const issue=reference.trim()
  const info=c.checks?.[site]
  const data=run.proofs?.[site]
  return <section className="panel pad continuity">
    <h3>{(run.active_hazards??[c.hazard??'fire']).map(h=>run.hazards?.[h]?.[0]??h).join(' + ')} · {c.rejected?'Rejected':'Operating constraints'}</h3>
    <p>{run.hazards?.[c.hazard??'fire']?.[1]} {run.triage!==run.hazards?.[c.hazard??'fire']?.[1] && run.triage} {run.impact} {run.followup}</p>
    {run.book?<p>{run.book.orders.length} individual orders · check the owner brief for item quantities and customers.</p>:<p>Per order · {run.exercise.basket?.map(x=>x.units+' × '+x.sku+' for '+x.owner).join(', ')||'No verified requirements'}</p>}
    {run.warnings?.map(w=><p className="warn" key={w.reference}>{w.site} held · {w.kind} · {w.reference}</p>)}
    <div className="continuity-fields">
      <label>Backup site<select aria-label="Backup site" value={site} onChange={e=>{pick(e.target.value);load(undefined);ref('')}}>
        {backups(run).map(s=><option key={s.id}>{s.id}</option>)}</select></label>
      <label>Hold reason<select value={kind} onChange={e=>select(e.target.value)}>
        {['access','stock','ownership','transport','capacity','customs','hazard'].map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Report or delivery reference<input maxLength={80} value={reference} onChange={e=>ref(e.target.value)}/></label>
    </div>
    <p>{info ? info.hazards.join(' · ') || info.stock+' orders at most from stock · limit '+info.limit+' · valid until '+new Date(info.expires!).toLocaleString('en-GB',{timeZone:'Asia/Dubai'})+' Dubai' : 'No current evidence'}</p>
    {!observer && <div className="flex gap-2 flex-wrap">
      <button className="btn outline" disabled={!issue} onClick={()=>change({action:'hold',warning:{site,kind,reference:issue}})}>Hold {site} and revise</button>
      {c.approved && open>0 && <button className="btn outline" disabled={!issue} onClick={()=>change({action:'complete',site,receipt:issue})}>Record delivery of {open} orders</button>}
    </div>}
    <small>A hold pauses outstanding assignments and produces a new proposal. Deliveries require an independent receipt for the full remaining site batch.</small>
    <details><summary>Review {site} evidence and source references</summary>
      <pre>{data ? JSON.stringify(data,null,2) : 'No shift file'}</pre>
    </details>
    {!observer && <details><summary>Compare another disruption without saving</summary><Comparison run={run}/></details>}
    {!observer && <details><summary>Reject, change disruption or submit reviewed evidence</summary>
      <div className="continuity-fields">
        <label>Add disruption<select aria-label="Add disruption" value={hazard} onChange={e=>choose(e.target.value)}>
          {Object.entries(run.hazards??{}).map(([k,v])=><option value={k} key={k}>{v[0]}</option>)}</select></label>
        <label>Decision reason<input value={reason} maxLength={200} onChange={e=>explain(e.target.value)}/></label>
      </div>
      <label>Optional replacement shift evidence for {site} (JSON)
        <input type="file" key={site} accept=".json" onChange={async e=>{
          const f=e.target.files?.[0]; load(undefined); fail('')
          if (!f) return
          try {
            if(f.size>200000)throw Error()
            const source=JSON.parse(await f.text())
            if(!source?.source)throw Error()
            load(source)
          } catch {fail('Choose a shift evidence object under 200 KB.')}
        }}/>
      </label>
      {error && <p role="alert">{error}</p>}
      <p>Use a new dated source after independently resolving all warnings at this site. Earlier hazard checks remain active. Requesting a revision pauses outstanding tasks.</p>
      <div className="flex gap-2 flex-wrap">
        {!c.approved && !c.rejected && <button disabled={!reason.trim()} className="btn outline" onClick={()=>change({action:'reject',reason})}>Reject plan</button>}
        <button disabled={!reason.trim() || !!error} className="btn" onClick={()=>change({action:'replan',reason,hazard,capacities:caps,...(upload?{site,evidence:upload}:{})})}>Request new plan</button>
      </div>
    </details>}
  </section>
}

function Comparison({run}:{run:Run}) {
  const [hazard,choose]=useState(run.incident?.hazard??'fire')
  return <Exercise run={run} hazard={hazard} choose={choose}/>
}

export function ClientSchedule({run}:{run:Run}){
  const [error,set]=useState('')
  async function download(owner:string){
    try {
      const data=await schedule(run,owner)
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
      link.download='exposure-schedule.json'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),1000)
    }catch { set('Schedule unavailable. Check access and refresh.') }
  }
  return <section className="panel pad continuity"><h3>Single-client schedules</h3>
    <p>Full reports are internal. Download a separate record for each customer.</p>
    <div className="flex gap-2 flex-wrap">{Array.from(new Set(run.incident?.stock.map(s=>s.owner))).map(owner=>
      <button className="btn outline" key={owner} onClick={()=>download(owner)}>Download {owner}</button>)}</div>
    {error&&<p role="alert">{error}</p>}</section>
}
