import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { X, Box, Map as MapIcon, List } from 'lucide-react'
import { CommandCanvas, ExecutiveWorkspace } from '../components/CommandWorkspace'
import { WarehouseHeader } from '../components/Header'
import { auditBaseline, operationError, type AuditBaseline, type PreviewSource, type Page, type Proof, type Focus } from './executive'
import { loadRun, refresh, signIn, start, submit, type Change, type Run, type Role, type Stage } from './client'
import { scenariosFor, type Scenario, type Panel } from './scenarios'
import { WarehouseLog, WarehouseRail, Metrics } from './SidePanels'
import { WarehouseDialog, ProofDialog } from './WarehouseDialog'
import './logistics.css'

const WarehouseTwin = lazy(() => import('./WarehouseTwin'))
const NetworkMap = lazy(() => import('./NetworkMap').then(module => ({default: module.NetworkMap})))

const baselineKey = 'riskengine-v2-audit-baseline'

function readBaseline(): AuditBaseline | undefined {
  try { return JSON.parse(localStorage.getItem(baselineKey) ?? 'null') ?? undefined }
  catch { return undefined }
}

export default function Logistics() {
  const [run, setRun] = useState<Run>()
  const scenarios = useMemo(() => scenariosFor(run), [run])
  const [page,setPage]=useState<Page>('inventory')
  const [fire, audit, evidence] = scenarios
  const active = page === 'inventory' ? audit : page === 'report' ? evidence : fire
  const [proof,showProof]=useState<Proof>()
  const [focus,setFocus]=useState<Focus>()
  const [prior,setPrior]=useState<Run['stock']>()
  const [baseline, setBaseline] = useState<AuditBaseline | undefined>(readBaseline)
  const [previewSource, setPreviewSource] = useState<PreviewSource>()
  const [approving, setApproving] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  useEffect(() => {
    if (!confirmation) return
    const timer = window.setTimeout(() => setConfirmation(''), 5500)
    return () => window.clearTimeout(timer)
  }, [confirmation])

  const [role, setRole] = useState<Role>('COMMANDER')
  const [twin, showTwin] = useState(false)
  const [selected, setSelected] = useState<string>()
  const selectedSite = selected ?? (active.id === 'stock-variance' ? run?.exercise.count_site : run?.exercise.fire_site)
  const [progress, setProgress] = useState<Stage[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<Panel>()
  const observer = role === 'OBSERVER'

  function accept(session: Run) {
    setRun(session)
    const nextBaseline = auditBaseline(session, baseline)
    setBaseline(nextBaseline)
    try { localStorage.setItem(baselineKey, JSON.stringify(nextBaseline)) }
    catch { /* In-memory comparison still works when storage is unavailable. */ }
  }
  function restore(session: Run) {
    accept(session)
    setPage(session.incident?.approved ? 'report' : session.incident ? 'plan' :
      session.reviewed ? 'plan' : 'inventory')
    setSelected(undefined)
    setFocus(undefined)
  }
  async function connect() {
    setBusy(true)
    setError('')
    try { restore(await loadRun()) }
    catch { setError('Could not connect to the warehouse service. Check your connection and sign in again.') }
    finally { setBusy(false) }
  }
  useEffect(() => {void connect()}, [])
  function choose(scenario: Scenario) {
    if (busy) return
    setPage(scenario.id==='stock-variance'?'inventory':scenario.id==='insurance-evidence'?'report':'plan')
    setSelected(undefined)
    setModal(undefined)
    setFocus(undefined)
    setError('')
  }
  function home() {
    if (busy) return
    setModal(undefined)
    setError('')
    setSelected(undefined)
    setFocus(undefined)
    setPage(run?.incident?.approved ? 'report' : run?.incident || run?.reviewed ? 'plan' : 'inventory')
    showTwin(false)
  }
  function navigate(next:Page) {
    if (next==='network') return home()
    open(next)
  }
  function open(panel?: Panel) {
    if (busy || !run) return
    if (panel === 'inventory' || panel === 'import') choose(audit)
    if (panel === 'report') choose(evidence)
    if (panel === 'plan' || panel === 'incident') choose(fire)
    if (panel === 'plan' && !run.incident) panel = 'incident'
    if (observer && panel && ['import','incident','reset'].includes(panel)) {
      setModal(undefined)
      setError('Viewer access is read-only. Switch to Operations Manager to make changes.')
      return
    }
    setError('')
    setModal(panel)
  }
  function select(id: string) {
    setSelected(id)
    open('site')
  }
  function inspectTwin(id: string, bin?: string) {
    if (busy) return
    if(!run?.twin_enabled){ select(id); return }
    if(id===run?.exercise.count_site && active.id!=='stock-variance')choose(audit)
    if((id===run?.exercise.fire_site||run?.sites.some(s=>s.id===id&&s.capacity))&&active.id==='stock-variance')choose(fire)
    setSelected(id)
    setModal(undefined)
    setError('')
    setFocus(prev=>({site:id,bin,serial:(prev?.serial??0)+1}))
    showProof(undefined)
    showTwin(true)
  }
  useEffect(()=>{
    if(!run || busy || !run.incident) return
    let active=true
    const id=window.setInterval(async()=>{
      try{
        const current=await refresh(run.id)
        if(!active || (current.revision===run.revision && current.incident?.paused===run.incident?.paused)) return
        setRun(current)
        setModal(undefined)
        showProof(undefined)
        setConfirmation('')
        setError(current.incident?.paused?'Work paused. Check expired or missing evidence.':'Records changed. Review the latest plan.')
      }catch{
        if(active) setError('Unable to verify updates. Check connectivity before proceeding.')
      }
    },15000)
    return ()=>{active=false;window.clearInterval(id)}
  },[run,busy])
  async function switchRole(next: Role) {
    if (busy || !run) return
    setBusy(true)
    setError('')
    try {
      await signIn(next)
      setRole(next)
      accept(await refresh(run.id))
    } catch { setError('Unable to refresh role or session. Check the backend and try again.') }
    finally { setBusy(false) }
  }
  async function change(action: Change | 'reset', book?:Run['book']) {
    if (busy || !run || observer) return
    setProgress([])
    setConfirmation('')
    setApproving(action !== 'reset' && action.action === 'approve')
    setBusy(true)
    setError('')
    try {
      const next = action === 'reset' ? await start(book) : await submit(run, action, stage => setProgress(items => [...items, stage]))
      accept(next)
      setFocus(undefined)
      if (action === 'reset') {
        setSelected(undefined)
        setModal(undefined)
        setPrior(undefined)
        setPreviewSource(undefined)
        setPage('inventory')
        showTwin(false)
      } else if (action.action==='import' && (next.timeline[next.timeline.length-1]?.action==='inventory'||next.timeline[next.timeline.length-2]?.action==='inventory'&&next.timeline[next.timeline.length-1]?.action==='replan')) {
        setPrior(undefined)
        setSelected(undefined)
        setPage('plan')
        setModal(next.incident?'plan':'owner')
        setConfirmation(next.inventory_update?.replan?'Inventory updated · revised plan requires approval':'Inventory saved · no active order allocation affected')
      } else if (action.action === 'import' || action.action === 'investigate') {
        if(action.action==='import')setPrior(run.stock)
        setPage('inventory')
        setSelected(undefined)
        setModal('inventory')
      } else {
        if (action.action === 'approve' && next.incident?.approved) {
          setConfirmation('Plan v' + next.incident.version + ' approved · ' + next.tasks.length + ' tasks & evidence package saved')
        }
        setPage(next.incident?.approved ? 'report' : 'plan')
        if (next.incident?.approved || !twin || !selected || next.incident?.caps[selected] == null) setSelected(undefined)
        setModal(action.action === 'approve' ? undefined : 'plan')
      }
    } catch (e) {
      if(action!=='reset'&&action.action==='import'){
        try{
          const current=await refresh(run.id)
          if(current.revision!==run.revision){
            restore(current)
            setModal(current.incident?'plan':undefined)
            setError(current.incident?.inventory_pending?'Inventory saved. Work remains paused. Request replanning to retry.':'Workspace changed. Check the timeline before retrying.')
            return
          }
        }catch{setError('Connection lost. Refresh and verify the saved revision before retrying.');return}
      }
      if ((e as {status: number}).status === 409) {
        setModal(undefined)
        try { restore(await refresh(run.id)) }
        catch { setError('The plan has changed. Reload to retrieve the current version.'); return }
      }
      setError(operationError(e, 'Could not save the operation. Please retry.'))
    } finally { setBusy(false); setApproving(false); setProgress([]) }
  }

  if (!run || !selectedSite) return <CommandCanvas>
    <div className="ex-loading" role="status">{error || 'Loading Dubai warehouse network…'}
      {!busy && <button onClick={connect}>Reconnect</button>}</div>
  </CommandCanvas>
  const c=run.incident, e=run.exercise
  const status=c ? e.fire_site+(c.paused?' · Work paused · ':' · ')+(run.hazards?.[c.hazard??'fire']?.[0]??'Incident')+' · Access restricted' :
    'Network operational'
  const toolbar=<div className="ex-tool">
    <div className="ex-switch" role="group" aria-label="Stage view">
      <button aria-pressed={!twin} onClick={()=>showTwin(false)}><MapIcon size={15}/>2D Network</button>
      {run.twin_enabled && <button aria-pressed={twin} onClick={()=>{if(!twin)inspectTwin(selectedSite)}}><Box size={16}/>3D Twin</button>}
    </div>
    {twin&&<select aria-label="Twin warehouse" value={selectedSite} onChange={event=>inspectTwin(event.target.value)}>
      {run.sites.map(s=><option key={s.id} value={s.id}>{s.id} · {s.name}</option>)}
    </select>}
    <button className="ex-sites" onClick={()=>open('owner')}>Owner brief</button>
    <button className="ex-sites" onClick={()=>open('network')}><List size={15}/>Sites</button>
  </div>
  return <CommandCanvas full>
    <div className="wh-workspace contents">
      <ExecutiveWorkspace
        header={<WarehouseHeader scenarios={[audit, fire, evidence]} scenario={active}
          choose={view => view.id === 'insurance-evidence' ? open('report') : choose(view)} status={status}
          restricted={!!c} role={role} switchRole={switchRole} reset={()=>open('reset')} busy={busy}/>}
        navigation={<WarehouseRail page={page} run={run} open={navigate} busy={busy} upload={()=>open('import')} observer={observer}/>}
        banners={confirmation ? <div className="ex-saved" role="status">{confirmation}</div> : error&&!modal&&<div className="ex-alert" role="alert">{error}<button aria-label="Dismiss" onClick={()=>setError('')}><X size={15}/></button></div>}
        metrics={<Metrics run={run} baseline={baseline}/>}
        controls={toolbar}
        feed={<WarehouseLog key={run.id} run={run} page={page} previewSource={previewSource} progress={progress} busy={busy} inspect={inspectTwin} open={open} proof={showProof}/>}>
        <Suspense fallback={<div className="ex-loading">Loading view…</div>}>
          {run.twin_enabled && twin ? <WarehouseTwin key={run.id} run={run} scenario={active} selected={selectedSite}
            focus={focus} select={inspectTwin} map={()=>showTwin(false)} open={open}/> :
            <NetworkMap key={run.id} run={run} scenario={active} select={inspectTwin} selected={selectedSite}/>}
        </Suspense>
      </ExecutiveWorkspace>
      {modal && <WarehouseDialog key={run.id+'-'+run.revision+modal} mode={modal} run={run} selected={selectedSite}
        inspect={run.twin_enabled?inspectTwin:undefined} prior={prior} proof={showProof} open={open} select={select} home={home}
        close={()=>{
          if (modal === 'inventory' && run.reviewed && !c && !twin) choose(fire)
          else open()
        }}
        routeFrom={active.id === 'stock-variance' ? e.count_site : e.fire_site}
        showRoute={()=>{setModal(undefined);showTwin(false)}}
        approving={approving} recordSource={setPreviewSource}
        owner={role==='OWNER'} observer={observer} busy={busy} progress={progress} error={error} change={change}/>}
      {proof && <ProofDialog run={run} proof={proof} close={()=>showProof(undefined)} inspect={inspectTwin}/>}
    </div>
  </CommandCanvas>
}
