import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { X, Box, Map as MapIcon, List } from 'lucide-react'
import { CommandCanvas, ExecutiveWorkspace } from '../components/CommandWorkspace'
import { WarehouseHeader } from '../components/Header'
import { type Page, type Proof, type Focus } from './executive'
import { loadRun, refresh, signIn, start, submit, type Change, type Run, type Role, type Stage } from './client'
import { scenariosFor, type Scenario, type Panel } from './scenarios'
import { WarehouseLog, WarehouseRail, Metrics } from './SidePanels'
import { WarehouseDialog, ProofDialog } from './WarehouseDialog'
import './logistics.css'

const WarehouseTwin = lazy(() => import('./WarehouseTwin'))
const NetworkMap = lazy(() => import('./NetworkMap').then(module => ({default: module.NetworkMap})))

export default function Logistics() {
  const [run, setRun] = useState<Run>()
  const scenarios = useMemo(() => scenariosFor(run), [run])
  const [activeId, setActiveId] = useState<Scenario['id']>(scenarios[0].id)
  const active = scenarios.find(item => item.id === activeId)!
  const [page,setPage]=useState<Page>('network')
  const [proof,showProof]=useState<Proof>()
  const [focus,setFocus]=useState<Focus>()
  const [prior,setPrior]=useState<Run['stock']>()
  const [role, setRole] = useState<Role>('COMMANDER')
  const [twin, showTwin] = useState(false)
  const [selected, setSelected] = useState<string>()
  const selectedSite = selected ?? (active.id === 'stock-variance' ? run?.exercise.count_site : run?.exercise.fire_site)
  const [progress, setProgress] = useState<Stage[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<Panel>()
  const observer = role === 'OBSERVER'

  async function connect() {
    setBusy(true)
    setError('')
    try { setRun(await loadRun()) }
    catch { setError('Could not connect to the warehouse service. Check FastAPI and demo sign-in.') }
    finally { setBusy(false) }
  }
  useEffect(() => {void connect()}, [])
  function choose(scenario: Scenario) {
    if (busy) return
    setActiveId(scenario.id)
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
    setActiveId('warehouse-fire')
    setPage('network')
    showTwin(false)
  }
  function navigate(next:Page) {
    if (next==='network') return home()
    choose(scenarios[next==='inventory'?1:next==='report'?2:0])
    if (next==='inventory' || run?.incident || !observer) open(next)
  }
  function open(panel?: Panel) {
    if (busy || !run) return
    if(panel==='inventory'&&active.id!=='stock-variance')choose(scenarios[1])
    if(panel==='report'&&active.id!=='insurance-evidence')choose(scenarios[2])
    if((panel==='plan'||panel==='incident')&&active.id!=='warehouse-fire')choose(scenarios[0])
    if ((panel === 'report' || panel === 'plan') && !run.incident) panel = 'incident'
    if (observer && panel && ['import','incident','reset'].includes(panel)) {
      setModal(undefined)
      setError('Observer access is read-only. Switch to Commander to make changes.')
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
    if(id===run?.exercise.count_site && active.id!=='stock-variance')choose(scenarios[1])
    if((id===run?.exercise.fire_site||run?.sites.some(s=>s.id===id&&s.capacity))&&active.id==='stock-variance')choose(scenarios[0])
    setSelected(id)
    setModal(undefined)
    setError('')
    setFocus(prev=>({site:id,bin,serial:(prev?.serial??0)+1}))
    showProof(undefined)
    showTwin(true)
  }
  async function switchRole(next: Role) {
    if (busy || !run) return
    setBusy(true)
    setError('')
    try {
      await signIn(next)
      setRole(next)
      setRun(await refresh(run.id))
    } catch { setError('Unable to refresh role or session. Check the backend and try again.') }
    finally { setBusy(false) }
  }
  async function change(action: Change | 'reset') {
    if (busy || !run || observer) return
    setProgress([])
    setBusy(true)
    setError('')
    try {
      const next = action === 'reset' ? await start() : await submit(run, action, stage => setProgress(items => [...items, stage]))
      setRun(next)
      setFocus(undefined)
      if (action === 'reset') {
        setSelected(undefined)
        setModal(undefined)
        setPrior(undefined)
        setActiveId('warehouse-fire')
        setPage('network')
        showTwin(false)
      } else if (action.action === 'import' || action.action === 'investigate') {
        if(action.action==='import')setPrior(run.stock)
        setPage('inventory')
        setActiveId('stock-variance')
        setSelected(undefined)
        setModal('inventory')
      } else {
        const evidence = active.id === 'insurance-evidence' && action.action === 'incident'
        setPage(evidence?'report':'plan')
        setActiveId(evidence ? 'insurance-evidence' : 'warehouse-fire')
        if (!twin || !selected || next.incident?.caps[selected] == null) setSelected(undefined)
        setModal(action.action === 'replan' ? 'plan' : evidence ? 'report' : undefined)
      }
    } catch (e) {
      if ((e as {status: number}).status === 409) {
        setModal(undefined)
        try { setRun(await refresh(run.id)) }
        catch { setError('The plan has changed. Reload to retrieve the current version.'); return }
      }
      setError(e instanceof Error ? e.message : 'Operation failed. Please retry.')
    } finally { setBusy(false); setProgress([]) }
  }

  if (!run || !selectedSite) return <CommandCanvas>
    <div className="ex-loading" role="status">{error || 'Loading Dubai warehouse network…'}
      {!busy && <button onClick={connect}>Reconnect</button>}</div>
  </CommandCanvas>
  const c=run.incident, e=run.exercise
  const status=c ? e.fire_site+' · ACCESS RESTRICTED · CIVIL DEFENCE CLEARANCE REQUIRED' :
    page==='inventory' ? run.reviewed?'Count reviewed':'Audit pending':'Network operational'
  const toolbar=<div className="ex-tool">
    <div className="ex-switch" role="group" aria-label="Stage view">
      <button aria-pressed={!twin} onClick={()=>showTwin(false)}><MapIcon size={15}/>2D Dubai Network</button>
      <button aria-pressed={twin} onClick={()=>{if(!twin)inspectTwin(selectedSite)}}><Box size={16}/>3D Facility Twin</button>
    </div>
    {twin&&<select aria-label="Twin warehouse" value={selectedSite} onChange={event=>inspectTwin(event.target.value)}>
      {run.sites.map(s=><option key={s.id} value={s.id}>{s.id} · {s.name}</option>)}
    </select>}
    <button className="ex-sites" onClick={()=>open('network')}><List size={15}/>Sites</button>
  </div>
  return <CommandCanvas full>
    <div className="wh-workspace contents">
      <ExecutiveWorkspace
        header={<WarehouseHeader scenarios={scenarios} scenario={active} choose={choose} status={status}
          restricted={!!c} role={role} switchRole={switchRole} reset={()=>open('reset')} busy={busy}/>}
        navigation={<WarehouseRail page={page} run={run} open={navigate} busy={busy} upload={()=>open('import')} observer={observer}/>}
        banners={error&&!modal&&<div className="ex-alert" role="alert">{error}<button aria-label="Dismiss" onClick={()=>setError('')}><X size={15}/></button></div>}
        metrics={<Metrics run={run}/>}
        controls={toolbar}
        feed={<WarehouseLog key={run.id} run={run} page={page} progress={progress} busy={busy} inspect={inspectTwin} open={open} proof={showProof}/>}>
        <Suspense fallback={<div className="ex-loading">Loading view…</div>}>
          {twin ? <WarehouseTwin key={run.id} run={run} scenario={active} selected={selectedSite}
            focus={focus} select={inspectTwin} map={()=>showTwin(false)} open={open}/> :
            <NetworkMap key={run.id} run={run} scenario={active} select={inspectTwin} selected={selectedSite}/>}
        </Suspense>
      </ExecutiveWorkspace>
      {modal && <WarehouseDialog key={run.id+'-'+run.revision+modal} mode={modal} run={run} selected={selectedSite}
        inspect={inspectTwin} prior={prior} proof={showProof} close={()=>open()} open={open} select={select} home={home}
        observer={observer} busy={busy} progress={progress} error={error} change={change}/>}
      {proof && <ProofDialog proof={proof} close={()=>showProof(undefined)} inspect={inspectTwin}/>}
    </div>
  </CommandCanvas>
}
