import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { ScenarioLauncher } from '../components/WelcomeModal'
import { CommandCanvas, CommandWorkspace } from '../components/CommandWorkspace'
import { activity, guide, scenariosFor, type Scenario } from './scenarios'
import { roadLinks } from './roadNetwork'
import { Metrics, WarehouseLog, WarehouseRail } from './SidePanels'
import { ProofDialog, WarehouseDialog } from './WarehouseDialog'
import { days, money, readProgress, sourceLabel, status } from './client'
import { auditBaseline, operationError, servicePreview, countProofs, engineSummary, fireProofs, metrics, screenInstruction, selectedBin } from './executive'
import { inbound, profiles, floorPlan, twinData } from './twinData'
import { arrangement } from './twinHall'
import WarehouseTwin from './WarehouseTwin'
import { ApprovalProgress, StakeholderBrief, Exposure, Recovery, Report, makePassportProof, zoneTotals } from './Recovery'
import {
  CUSTOMS_BADGE_LABEL,
  EVIDENCE_READINESS_DISCLAIMER,
  PRE_ALARM_SNAPSHOT_LABEL,
  computeSurvivalProjection,
} from './compliance'
import type { Incident, Run } from './client'

const sites = Array.from({length:10},(_,i)=>({id:'WH-'+String(i+1).padStart(2,'0'),name:'Warehouse '+i,value:0,capacity:i===0?90:0,position:[25,55] as [number,number]}))
const run: Run = {
  exercise:{operator:'Demo',fire_site:'WH-04',count_site:'WH-02',demand:300,backlog_limit:240,max_replans:5,
    orders:{urgent:120,express:100,standard:80},alarm:'10:30',products:4,owners:2},
  id:'demo-abc', revision:1, sites, tasks:[], incident:null, reviewed:false, imported:false, records:[], timeline:[],
  stock:{sku:'TEST',expected:1080,counted:1050,gap:30,adjusted:1055,remaining:5,matches:[],conflicts:[]},
}
const scenarios = scenariosFor(run)
const incident:Incident = {
  original:820000,value:750000,stock:[],site:'WH-04',version:1,approved:false,
  allocation:{'WH-01':90}, caps:{'WH-01':90}, demand:300,uncovered:210,limit:240,days:240/210,
}
describe('warehouse demo',()=>{
  it('uses the original three-card launcher with logistics scenarios only', () => {
    const html = renderToStaticMarkup(createElement(ScenarioLauncher<Scenario>, {
      scenarios, activeScenario:scenarios[0], logistics:true, startMission:()=>{}, selectScenario:()=>{},
      missionStarted:false, engineMode:'live', isCheckingBackend:false, retryBackendConnection:()=>{},
    }))
    expect(html.match(/data-testid="scenario-card-/g)).toHaveLength(3)
    expect(html).toContain('Launch Command Center')
    expect(html).toContain('md:col-span-2')
    expect(html).not.toContain('Tunnel Depth')
  })
  it('uses the original command workspace and rail with a collapsible log', () => {
    const html = renderToStaticMarkup(createElement(CommandCanvas, {children:
      createElement(CommandWorkspace, {
        resources:createElement(WarehouseRail, {run, open:()=>{}}), header:'header', sidebar:'log',
        children:'map', strip:'alert', isLogsCollapsed:true,
      })
    }))
    expect(html).toContain('grid-cols-[56px_minmax(0,1fr)_44px]')
    expect(html).toContain('resource-panel-rail')
    expect(html).toContain('Upload CSV')
    expect(html).not.toContain('Import CSV')
    expect(html).toContain('Inventory Audit')
    expect(html).toContain('What-if planning')
    expect(html).toContain('Reports &amp; Evidence')
    expect(html).not.toContain('ex-step')
    expect(html.match(/class="ex-primary"/g)).toHaveLength(1)
  })
  it('keeps ten sites accessible from the site list', () => {
    const html = renderToStaticMarkup(createElement(WarehouseDialog, {
      mode:'network', run, selected:'WH-02', observer:false, close:()=>{}, open:()=>{}, select:()=>{},
      busy:false, error:'', change:()=>{}, home:()=>{},
    }))
    for (const site of sites) expect(html).toContain(site.id+' · '+site.name)
  })
  it('uses the same incident for the recovery and evidence scenarios', () => {
    expect(guide(run, scenarios[0]).panel).toBe('incident')
    expect(guide({...run,incident}, scenarios[0]).panel).toBe('plan')
    expect(guide({...run,incident}, scenarios[2]).panel).toBe('report')
    expect(guide({...run,incident:{...incident,approved:true}},scenarios[0]).panel).toBe('report')
    expect(guide(run,scenarios[1]).panel).toBe('inventory')
    expect(activity(run,scenarios[1]).some(e => e.message.includes('30 units'))).toBe(true)
  })
  it('hides approval and capacity edits for an observer', () => {
    const html = renderToStaticMarkup(createElement(Recovery, {run, incident, observer:true, approve:()=>{}, change:()=>{}}))
    expect(html).toContain('read-only')
    expect(html).not.toContain('Approve recovery')
    expect(html).not.toContain('Capacity instruction')
  })
  it('shows an insurance draft without claiming a settlement',()=>{
    const html=renderToStaticMarkup(createElement(Report,{run,incident}))
    expect(html).toContain('AED 750,000')
    expect(html).toContain('Pending assessment')
    expect(html).toContain('Unverified')
  })
  it('shows tasks only after human approval',()=>{
    const view=(approved:boolean)=>renderToStaticMarkup(createElement(Recovery,{incident:{...incident,approved},run,approve:()=>{},change:()=>{}}))
    expect(view(false)).toContain('Approve recovery')
    expect(view(false)).not.toContain('Recovery assignments')
    expect(view(true)).toContain('Recovery assignments')
    expect(view(true)).not.toContain('Approve recovery')
  })
  it('distinguishes short, over and balanced balances and unbounded runway',()=>{
    expect([5,-1,0].map(status)).toEqual(['short','over','balanced'])
    expect(days(null)).toBe('No growth')
    expect(days(3)).toBe('3 days')
    expect(money(70000)).toBe('AED 70,000')
  })
})

describe('live agent progress', () => {
  function stream(body: string) {
    const bytes = new TextEncoder().encode(body)
    return new Response(new ReadableStream({
      start(controller) {
        for (const b of bytes) controller.enqueue(Uint8Array.of(b))
        controller.close()
      },
    }), {headers:{'content-type':'application/x-ndjson'}})
  }

  it('decodes split UTF-8 frames and waits for the committed result', async () => {
    const messages: string[] = []
    const result = await readProgress(stream(
      '{"type":"stage","stage":{"message":"WH-04 · restricted"}}\n{"type":"result","run":{"revision":3}}'
    ), stage => messages.push(stage.message))
    expect(messages).toEqual(['WH-04 · restricted'])
    expect(result.revision).toBe(3)
  })

  it('does not treat a conflict or interrupted stream as an approval', async () => {
    await expect(readProgress(stream('{"type":"error","status":409,"message":"Review changes"}\n'),
      () => {})).rejects.toMatchObject({status:409})
    await expect(readProgress(stream('{"type":"stage","stage":{}}\n'),
      () => {})).rejects.toThrow('Stream interrupted')
  })
})

describe('exercise inputs and model attribution', () => {
  it('does not infer live AI from a server connection or saved records', () => {
    expect(sourceLabel('gemini','test-model')).toBe('Live · gemini · test-model')
    expect(sourceLabel('rules')).toBe('Rules only')
    expect(sourceLabel('fallback','','timeout')).toBe('Fallback · timeout')
    expect(sourceLabel('tool')).toBe('Tool')
    expect(sourceLabel('records')).toBe('Saved records')
    expect(sourceLabel('gemini')).not.toContain('Live')
  })

  it('uses the current run for launcher, activity, plan and report data', () => {
    const alternate: Run = {...run,
      exercise:{...run.exercise, operator:'New operator', fire_site:'WH-03', count_site:'WH-01',
        demand:187, orders:{urgent:110, express:50, standard:27}, alarm:'09:31', products:6, owners:3},
      sites:sites.slice(0,3).map(s=>({...s,capacity:s.id==='WH-02'?148:0,value:452000})),
    }
    const cards = scenariosFor(alternate)
    expect(cards[0].summary).toBe('3 warehouses · 187 orders per day')
    expect(cards[2].summary).toBe('WH-03 · 6 products · 3 clients')
    const logs = activity(alternate,cards[0]).map(row => row.message).join(' ')
    expect(logs).toContain('148 compatible')
    expect(logs).toContain('452,000')
    const altCase = {...incident,site:'WH-03',demand:187,uncovered:39,caps:{'WH-02':148},
      allocation:{'WH-02':148},service:{urgent:110,express:38,standard:0}}
    const report=renderToStaticMarkup(createElement(Report,{run:alternate,incident:altCase}))
    expect(report).toContain('09:31 GST')
    expect(report).toContain('New operator')
    expect(report).not.toContain('WH-04')
    const review=renderToStaticMarkup(createElement(Recovery,{run:alternate,incident:altCase,approve:()=>{},change:()=>{}}))
    expect(review).toContain('38/50 express')
    expect(review).toContain('WH-03 · Warehouse 2')
  })
})

describe('digital twin linked to the run',()=>{
  const row={sku:'J7',item:'Survey tools',units:71,unit_cost:120,invoice:'I-5',owner:'Test client',location:'WEST-12-F'}
  const other={...row,sku:'K8',location:'NORTH-14-D',units:14}
  const fire:Run={...run,exercise:{...run.exercise,opening_stock:[row,other],alarm_zone:'NORTH'},
    incident:{...incident,value:9600,original:10200,stock:[
      {...row,amount:7920,remaining:66,movements:[{units:5,time:'08:00',ref:'T-4',proof:'P-3'}]},
      {...other,amount:1680,remaining:14,movements:[]},
    ]}}
  const review:Run={...run, reviewed:true,
    records:[{event:'count',sku:'TEST',reference:'CT',units:1050,match:'',location:'HZ-A-3'},
      {event:'inspection_fail',sku:'TEST',reference:'QC',units:7,match:'',location:'HOLD-X-1'}],
    stock:{...run.stock,held:7,outside_hold:1043},
    timeline:[{action:'investigate',at:'',actor:'X',title:'Review',detail:'',caps:{},agents:[
      {agent:'Inventory Intelligence',action:'quality',locations:['HOLD-X-1'],source:'gemini',model:'trial',at:'',ms:25,message:'Check hold'},
      {agent:'Evidence Verification',action:'count_sheet',locations:['HZ-A-3'],source:'fallback',reason:'timeout',at:'',ms:50,message:'Recount'},
    ]}]}
  it('uses the same opening and alarm records as the insurance report',()=>{
    const before=twinData(fire,fire.exercise.fire_site,'insurance-evidence',true)
    const after=twinData(fire,fire.exercise.fire_site,'insurance-evidence')
    expect(before.bays[0].count).toBe(71)
    expect(before.bays[0].reference).not.toContain('P-3')
    expect(after.bays[0].count).toBe(66)
    expect(after.bays[0].reference).toContain('P-3')
    expect(after.bays[after.focus()].location).toBe('NORTH-14-D')
    expect(after.bays[1].status).toBe('alarm')
    expect(zoneTotals(fire.incident!)).toEqual([['WEST',7920],['NORTH',1680]])
    expect(after.headline).toContain('9,600')
  })
  it('keeps held units distinct and follows each saved decision to a real bin',()=>{
    const model=twinData(review,review.exercise.count_site,'stock-variance')
    expect(model.bays.reduce((sum,r)=>sum+r.count,0)).toBe(review.stock.counted)
    expect(model.focus(model.stages[0])).toBe(1)
    expect(model.focus(model.stages[1])).toBe(0)
    const view=renderToStaticMarkup(createElement(WarehouseTwin,{
      run:review,scenario:scenarios[1],selected:review.exercise.count_site,select:()=>{},map:()=>{},open:()=>{},
    }))
    expect(view).toContain('HOLD-X-1')
    expect(view).not.toContain('Live · gemini · trial')
    expect(view).toContain('Check hold')
    expect(view).toContain('7 held within count')
  })
  it('hides stale recommendations after import and invents no location on old exports',()=>{
    const old=twinData({...review,reviewed:false,records:[]},run.exercise.count_site,'stock-variance')
    expect(old.stages).toHaveLength(0)
    expect(old.bays[0].location).toBeUndefined()
    expect(old.headline).toContain('30 difference')
  })
  it('distinguishes proposed and approved workload from physical inventory',()=>{
    const site=run.sites[0]
    const revised={...incident,version:2,caps:{[site.id]:48},allocation:{[site.id]:39}}
    const before=twinData({...run,incident:revised},site.id,'warehouse-fire')
    const after=twinData({...run,incident:{...revised,approved:true}},site.id,'warehouse-fire')
    expect(before.bays[0]).toMatchObject({status:'proposed',count:39,referenceCount:site.capacity})
    expect(after.bays[0].status).toBe('approved')
    expect(after.headline).toContain('48 compatible')
    expect(twinData(run,run.sites[2].id,'warehouse-fire').bays[0].status).toBe('empty')
  })
  it('links a confirmed transfer only to the named receiving facility',()=>{
    const item=fire.incident!.stock[0]
    const confirmed={...item.movements[0],proof:'WH-01 receipt GRN-28'}
    const shipment={...item,movements:[confirmed,{...confirmed,proof:'WH-03 receipt pending'}]}
    const received={...fire,incident:{...fire.incident!,stock:[shipment]}}
    expect(inbound(received,'WH-01')).toEqual([{...confirmed,sku:'J7',item:row.item}])
    expect(inbound(received,'WH-03')).toEqual([])
    expect(twinData(received,'WH-04','insurance-evidence')).toMatchObject({restricted:true,slots:0,incoming:[]})
    const proof=fireProofs(received).find(p=>p.ref===confirmed.proof)
    expect(proof).toMatchObject({bin:row.location,site:'WH-04'})
    expect(proof?.fields).toContainEqual(['Excluded','5 × AED 120 = AED 600'])
  })
  it('opens the actual imported ledger match and follows the agent location',()=>{
    const data={...review,imported:true,records:[...review.records,
      {reference:'PA',event:'late_transfer',match:'',units:8,sku:'TEST'},
      {reference:'PB',event:'transfer_receipt',match:'PA',units:8,sku:'TEST'}]}
    const proof=countProofs(data).find(p=>p.ref==='PA')!
    expect(proof.fields).toContainEqual(['Linked record','PB'])
    expect(proof.fields).toContainEqual(['Source','Uploaded CSV'])
    expect(selectedBin(data)).toBe('HOLD-X-1')
    expect(selectedBin(data,review.timeline[0].agents![1])).toBe('HZ-A-3')
  })
  it('reports fallback even alongside a saved live model, and never verifies tool-only runs',()=>{
    expect(engineSummary(review)).toMatchObject({live:1,fallback:1,label:'Fallback'})
    const live=review.timeline[0].agents![0]
    const tool={...live,source:'tool',model:undefined}
    const summary=(agents:typeof review.timeline[0]['agents'])=>engineSummary({...review,timeline:[{...review.timeline[0],agents}]})
    expect(summary([tool]).label).toBe('Ready')
    expect(summary([tool,live]).label).toBe('Verified')
    expect(summary([{...live,model:undefined}]).label).not.toBe('Verified')
  })
  it('uses a saved shortfall for the KPIs and the approved allocation, not maximum capacity',()=>{
    const saved={...incident,checks:{'WH-01':{limit:37,stock:37,expires:'2099-01-01T00:00:00Z',hazards:[]}},approved:true,allocation:{'WH-01':37},uncovered:263}
    const data={...run,incident:saved}
    expect(metrics(data)).toMatchObject({score:12.3,covered:37,gap:263,runway:'0.91 days'})
    const html=renderToStaticMarkup(createElement(Recovery,{run:data,incident:saved,approve:()=>{},change:()=>{}}))
    expect(html).toContain('37 / 300 orders')
    expect(html).toContain('<b>37</b>')
  })
  it('keeps personal contacts and claim changes out of the capacity request',()=>{
    expect(screenInstruction('Limit WH-01 to 45')).toEqual({masked:'Limit WH-01 to 45',reason:''})
    const input='Include transferred laptops in fire claim'
    const result=screenInstruction(input+' · demo@example.invalid')
    expect(result.masked).toBe(input+' · [EMAIL MASKED]')
    expect(result.reason).toContain('Verified transfers stay excluded')
    expect(screenInstruction('Call +971 50 000 1234').masked).toBe('Call [PHONE MASKED]')
    expect(screenInstruction('784-2000-1234567-1').masked).toBe('[ID MASKED]')
  })
  it('provides separate, reachable shelf positions in each displayed section',()=>{
    for(let n=1;n<=6;n++){
      const {w,d,positions}=arrangement(n)
      expect(new Set(positions.map(p=>p.x+','+p.z)).size).toBe(n)
      expect(positions.every(p=>Math.abs(p.x)+3.2<w/2 && Math.abs(p.z)+1.2<d/2)).toBe(true)
    }
  })
  it('defines distinct architectural profiles for all 10 Dubai warehouses inside envelope bounds',()=>{
    const ids = Object.keys(profiles).sort()
    expect(ids).toEqual(['WH-01','WH-02','WH-03','WH-04','WH-05','WH-06','WH-07','WH-08','WH-09','WH-10'])
    const signatures = new Set(ids.map(id => {
      const p = profiles[id]
      return `${p.width}x${p.depth}:${p.rows}x${p.tiers}:${p.docks}:${p.office}:${p.feature}`
    }))
    expect(signatures.size).toBe(10)
    for(const id of ids){
      const p = profiles[id]
      const fp = floorPlan(p)
      expect(fp.doors.length).toBe(p.docks)
      expect(fp.grid.length).toBeGreaterThanOrEqual(p.rows)
      for(const cell of fp.grid){
        expect(Math.abs(cell.x) + 4.3).toBeLessThanOrEqual(fp.w / 2 + 0.01)
        expect(cell.z).toBeGreaterThanOrEqual(fp.back + 2.0)
        expect(cell.z).toBeLessThanOrEqual(18.0)
      }
      expect(Math.abs(fp.aisleMarginX)).toBeLessThan(fp.w / 2)
    }
  })
  it('renders Backup Coverage KPI (never Readiness Score) and scenario-specific 3D twin controls',()=>{
    const kpiHtml = renderToStaticMarkup(createElement(Metrics, {run:{...run,incident}}))
    expect(kpiHtml).toContain('Backup Coverage')
    expect(kpiHtml).not.toMatch(/Readiness Score/i)

    const wh04Html = renderToStaticMarkup(createElement(WarehouseTwin, {
      run:fire, scenario:scenarios[2], selected:'WH-04', select:()=>{}, map:()=>{}, open:()=>{},
    }))
    expect(wh04Html).toContain('Focus Issue')
    expect(wh04Html).toContain('WH-04 · AL QUOZ')
    expect(wh04Html).toContain('DOCK 04')
    expect(wh04Html).not.toContain('DOCK 05')
    expect(wh04Html).not.toContain('tw-site')

    const wh06Html = renderToStaticMarkup(createElement(WarehouseTwin, {
      run:fire, scenario:scenarios[0], selected:'WH-06', select:()=>{}, map:()=>{}, open:()=>{},
    }))
    expect(wh06Html).toContain('WH-06 · AL QUSAIS')
    expect(wh06Html).toContain('DOCK 02')
    expect(wh06Html).not.toContain('DOCK 03')
  })
  it('computes zone exposure and pre-alarm departure overlays for insurance evidence',()=>{
    const model = twinData(fire, 'WH-04', 'insurance-evidence', false)
    expect(model.zoneExposure).toEqual([
      {zone:'WEST', amount:7920, count:66, alarm:false},
      {zone:'NORTH', amount:1680, count:14, alarm:true},
    ])
    expect(model.departures.get('J7')).toEqual([{ref:'T-4', proof:'P-3', units:5, time:'08:00'}])
    const openingModel = twinData(fire, 'WH-04', 'insurance-evidence', true)
    expect(openingModel.zoneExposure).toHaveLength(0)
    expect(openingModel.departures.size).toBe(0)
  })
})

describe('V2.1 Dubai compliance & evidence UI', () => {
  const dubaiSites = [
    { id: 'WH-01', name: 'Dubai South', value: 935000, capacity: 90, position: [24.903, 55.186] as [number, number], jurisdiction: 'Mainland Dubai', storage_class: 'Electronics / General' },
    { id: 'WH-02', name: 'Ras Al Khor', value: 648000, capacity: 0, position: [25.188, 55.361] as [number, number], jurisdiction: 'Mainland Dubai', storage_class: 'Electronics / General' },
    { id: 'WH-03', name: 'Umm Ramool', value: 476000, capacity: 0, position: [25.235, 55.383] as [number, number], jurisdiction: 'Mainland Dubai', storage_class: 'Electronics / General' },
    { id: 'WH-04', name: 'Al Quoz', value: 750000, capacity: 0, position: [25.128, 55.233] as [number, number], jurisdiction: 'Mainland Dubai', storage_class: 'Electronics / General' },
    { id: 'WH-05', name: 'Jebel Ali', value: 1160000, capacity: 75, position: [25.011, 55.065] as [number, number], jurisdiction: 'Free Zone (JAFZA)', storage_class: 'Electronics / General' },
    { id: 'WH-06', name: 'Al Qusais', value: 540000, capacity: 0, position: [25.292, 55.405] as [number, number], jurisdiction: 'Mainland Dubai', storage_class: 'Cold-Partition' },
    { id: 'WH-07', name: 'Dubai Investment Park', value: 875000, capacity: 55, position: [24.972, 55.164] as [number, number], jurisdiction: 'Mainland Dubai', storage_class: 'Electronics / General' },
    { id: 'WH-08', name: 'Dubai Industrial City', value: 745000, capacity: 0, position: [24.85, 55.083] as [number, number], jurisdiction: 'Mainland Dubai', storage_class: 'Bulk Containment' },
    { id: 'WH-09', name: 'Al Warsan', value: 430000, capacity: 0, position: [25.16, 55.457] as [number, number], jurisdiction: 'Mainland Dubai', storage_class: 'Electronics / General' },
    { id: 'WH-10', name: 'Jebel Ali South', value: 695000, capacity: 0, position: [24.923, 55.043] as [number, number], jurisdiction: 'Free Zone (JAFZA)', storage_class: 'Electronics / General' },
  ]
  const v2Incident: Incident = {
    checks:Object.fromEntries(Object.entries({'WH-01':90,'WH-05':75,'WH-07':55}).map(([id,limit])=>[id,{limit,stock:limit,expires:'2099-01-01T00:00:00Z',hazards:[]}])) ,
    original: 820000,
    value: 750000,
    site: 'WH-04',
    version: 1,
    approved: false,
    caps: { 'WH-01': 90, 'WH-05': 75, 'WH-07': 55 },
    allocation: { 'WH-01': 90, 'WH-05': 75, 'WH-07': 55 },
    demand: 300,
    uncovered: 80,
    limit: 240,
    days: 3,
    stock: [
      {
        sku: 'LP-01', item: 'Laptops', units: 100, remaining: 80, unit_cost: 3000, amount: 240000,
        invoice: 'INV-011', owner: 'Client A', location: 'A-01-01',
        movements: [{ units: 20, time: '09:42', ref: 'TR-721', proof: 'WH-07 receipt GRN-412', confirmed_at: '10:02' }],
      },
      {
        sku: 'HP-08', item: 'Headphones', units: 500, remaining: 450, unit_cost: 200, amount: 90000,
        invoice: 'INV-013', owner: 'Client B', location: 'B-01-02',
        movements: [{ units: 50, time: '10:08', ref: 'SHP-88', proof: 'Carrier pickup POD-88', confirmed_at: '10:09' }],
      },
    ],
  }
  const v2Run: Run = {
    id: 'v2-run-0001',
    revision: 2,
    sites: dubaiSites,
    tasks: [],
    imported: false,
    reviewed: true,
    timeline: [],
    exercise: {
      operator: 'GulfLink Logistics',
      fire_site: 'WH-04',
      count_site: 'WH-02',
      alarm: '10:30',
      alarm_zone: 'B',
      backlog_limit: 240,
      max_replans: 5,
      orders: { urgent: 120, express: 100, standard: 80 },
      demand: 300,
      products: 4,
      owners: 2,
    },
    records: [
      { reference: 'CNT-22', sku: 'HDP-11', event: 'count', units: 1050, match: '', location: 'C-03-04' },
      { reference: 'TR-499', sku: 'HDP-11', event: 'late_transfer', units: 10, match: '', location: '' },
      { reference: 'GRN-99', sku: 'HDP-11', event: 'transfer_receipt', units: 10, match: 'TR-499', location: '' },
      { reference: 'QC-BT17', sku: 'HDP-11', event: 'inspection_fail', units: 8, match: '', location: 'QC-01-02' },
    ],
    stock: {
      sku: 'HDP-11',
      expected: 1080,
      counted: 1050,
      gap: 30,
      adjusted: 1055,
      remaining: 5,
      held: 8,
      matches: [{ ref: 'TR-499', proof: 'GRN-99', units: 10, event: 'late_transfer' }],
      conflicts: [],
      holds: [{ ref: 'QC-BT17', units: 8 }],
    },
    incident: v2Incident,
  }

  it('shows named receipts, actual allocations and explicitly requested previews only', () => {
    const roads = roadLinks(v2Run, false)
    expect(roads.find(p => p.site.id === 'WH-07')).toMatchObject({ kind: 'transfer', detail: expect.stringContaining('TR-721') })
    expect(roads.find(p => p.site.id === 'WH-05')?.detail).toContain('JAFZA Customs')
    expect(roadLinks(v2Run, true)).toEqual([])
    expect(roadLinks(v2Run, true, 'WH-03')[0]).toMatchObject({ kind: 'preview', detail: 'Preview only' })
    const approved = { ...v2Incident, approved: true, allocation: { 'WH-01': 45 } }
    const revised = roadLinks({ ...v2Run, incident: approved }, false)
    expect(revised.find(p => p.site.id === 'WH-01')?.detail).toContain('45 orders/day approved')
    expect(revised.some(p => p.site.id === 'WH-05')).toBe(false)
  })

  it('renders Dubai jurisdiction, storage classes, JAFZA customs badges on WH-05/WH-10, and incompatible site exclusions', () => {
    const html = renderToStaticMarkup(createElement(Recovery, {
      run: v2Run, incident: v2Incident, approve: () => {}, change: () => {},
    }))
    expect(html).toContain('Mainland Dubai')
    expect(html).toContain('Free Zone (JAFZA)')
    expect(html).toContain('Electronics / General')
    expect(html).toContain(`data-testid="constraint-badge-WH-05"`)
    expect(html).toContain(`data-testid="constraint-badge-WH-10"`)
    expect(html).toContain(CUSTOMS_BADGE_LABEL)
    expect(html).toContain('Excluded · Incompatible storage (Cold-Partition)')
    expect(html).toContain('Excluded · Incompatible storage (Bulk Containment)')
    expect(html).toContain('WH-06 · Al Qusais')
    expect(html).toContain('WH-08 · Dubai Industrial City')
    expect(html).not.toMatch(/Autonomous/i)
  })

  it('renders interactive Closure Duration simulator (1d/3d/7d/15d) with deterministic backlog projections', () => {
    const html = renderToStaticMarkup(createElement(Recovery, {
      run: v2Run, incident: v2Incident, approve: () => {}, change: () => {},
    }))
    expect(html).toContain('data-testid="survival-simulator"')
    for (const d of [1, 3, 7, 15] as const) {
      expect(html).toContain(`data-testid="duration-${d}d"`)
    }
    expect(html).toContain('240 / 240 orders')
    expect(html).toContain('At threshold')

    expect([1, 3, 7, 15].map(d => computeSurvivalProjection(240, 80, d as 1 | 3 | 7 | 15).accumulatedBacklog)).toEqual([80, 240, 560, 1200])
    expect([1, 3, 7, 15].map(d => computeSurvivalProjection(240, 125, d as 1 | 3 | 7 | 15).accumulatedBacklog)).toEqual([125, 375, 875, 1875])

    const replannedHtml = renderToStaticMarkup(createElement(Recovery, {
      run: v2Run,
      incident: { ...v2Incident, version: 2, caps: { 'WH-01': 45, 'WH-05': 75, 'WH-07': 55 }, allocation: { 'WH-01': 45, 'WH-05': 75, 'WH-07': 55 }, uncovered: 125 },
      approve: () => {}, change: () => {},
    }))
    expect(replannedHtml).toContain('375 / 240 orders')
    expect(replannedHtml).toContain('Breaches threshold')
    expect(replannedHtml).toContain('+135 over')
  })

  it('renders Evidence Readiness breakdown, exact disclaimer, 3PL ownership split, and download report button', () => {
    const reportHtml = renderToStaticMarkup(createElement(Report, { run: v2Run, incident: v2Incident, proof: () => {} }))
    expect(reportHtml).toContain('data-testid="evidence-readiness-panel"')
    expect(reportHtml).toContain('Invoice references')
    expect(reportHtml).toContain('Owner labels')
    expect(reportHtml).toContain('Transfer reconciliation')
    expect(reportHtml).toContain('Physical count verification')
    expect(reportHtml).toContain('Network Record Readiness')
    expect(reportHtml).toContain('WH-04 physical survey pending')
    expect(reportHtml.match(/class="ex-readiness-row"/g)).toHaveLength(4)
    expect(reportHtml).toContain(EVIDENCE_READINESS_DISCLAIMER)
    expect(reportHtml).toContain('GulfLink Logistics')
    expect(reportHtml).toContain('Client A')
    expect(reportHtml).toContain('Client B')

    const dialogHtml = renderToStaticMarkup(createElement(WarehouseDialog, {
      mode: 'report', run: v2Run, selected: 'WH-04', observer: false,
      close: () => {}, open: () => {}, select: () => {}, busy: false, error: '', change: () => {}, home: () => {},
      proof: () => {},
    }))
    expect(dialogHtml).toContain('data-testid="download-evidence-report-btn"')
    expect(dialogHtml).toContain('Download Preliminary Evidence Report')
    expect(dialogHtml).toContain('Print / PDF')
    expect(dialogHtml).not.toMatch(/Autonomous/i)
  })

  it('renders WH-04 10:29 AM snapshot badge and all 4 Reverse Investigation category tags with clickable refs', () => {
    const html = renderToStaticMarkup(createElement(Exposure, { run: v2Run, incident: v2Incident, proof: () => {} }))
    expect(html).toContain(PRE_ALARM_SNAPSHOT_LABEL)
    expect(html).toContain('Verified')
    expect(html).toContain('Excluded / In Transit')
    expect(html).toContain('Previously Missing')
    expect(html).toContain('Potentially Affected')
    expect(html).toContain('class="ex-ref">TR-721</button>')
    expect(html).toContain('class="ex-ref">SHP-88</button>')
    expect(html).toContain('Zone B · Reported alarm')
    expect(html.match(/aria-label="Passport for /g)).toHaveLength(v2Incident.stock.length)
    expect(html.match(/<tbody>/g)).toHaveLength(1)
    expect(html).toContain('80 · Verified')
    expect(html).toContain('20 · Excluded / In Transit')
    expect(html).toContain('450 · Potentially Affected')
    expect(html).toContain('−AED 70,000 verified exits')
  })

  it('renders full Inventory Evidence Passport for TR-721, SHP-88, GRN-99, C-03-04, and QC-01-02 and makes refs clickable across panels', () => {
    for (const ref of ['TR-721', 'SHP-88', 'GRN-99', 'C-03-04', 'QC-01-02']) {
      const p = makePassportProof(v2Run, ref)!
      expect(p).not.toBeNull()
      const html = renderToStaticMarkup(createElement(ProofDialog, {
        proof: p, close: () => {}, inspect: () => {},
      }))
      expect(html).toContain('data-testid="evidence-passport-card"')
      expect(html).toContain('Purchase Invoice ID')
      expect(html).toContain('3PL Client Owner')
      expect(html).toContain('Receiving Confirmation')
      expect(html).toContain('Transfer / Dispatch History')
      expect(html).toContain('Inspection Record')
      expect(html).toContain('Latest Verified Location')
    }

    const invHtml = renderToStaticMarkup(createElement(WarehouseDialog, {
      mode: 'inventory', run: v2Run, selected: 'WH-02', observer: false,
      close: () => {}, open: () => {}, select: () => {}, busy: false, error: '', change: () => {}, home: () => {},
      proof: () => {},
    }))
    expect(invHtml).toContain('class="ex-ref">GRN-99</button>')
    expect(invHtml).toContain('class="ex-ref">C-03-04</button>')
    expect(invHtml).toContain('class="ex-ref">QC-01-02</button>')

    const feedHtml = renderToStaticMarkup(createElement(WarehouseLog, {
      run: v2Run, page: 'report', progress: [], busy: false, inspect: () => {}, proof: () => {}, open: () => {},
    }))
    for (const card of feedHtml.split('<article class="ex-card">').slice(1)) {
      const body = card.split('</article>')[0]
      expect(body.match(/<button/g)?.length ?? 0).toBeLessThanOrEqual(3)
      expect(body).toMatch(/<p[^>]*><strong>/)
    }
    expect(feedHtml).toContain('>TR-721</button>')
    expect(feedHtml).toContain('>SHP-88</button>')
    expect(feedHtml).toContain('>GRN-99</button>')
    expect(feedHtml).toContain('aria-label="Open QC-01-02 Evidence Passport"')
    expect(feedHtml).toContain('title="Open QC-01-02 Evidence Passport"')
    expect(feedHtml).toContain('>Passport</button>')
    expect(feedHtml).not.toMatch(/Autonomous/i)
  })

  it('splits Insurer Evidence into 3 compact sub-tabs while keeping all panes in DOM for print', () => {
    const html = renderToStaticMarkup(createElement(Report, {
      run: v2Run, incident: v2Incident, proof: () => {},
      activityLog: createElement('section', { className: 'panel pad' }, 'Activity log marker'),
    }))
    expect(html).toContain('data-testid="evidence-subtabs"')
    expect(html).toContain('Summary &amp; Readiness')
    expect(html).toContain('10:29 Snapshot')
    expect(html).toContain('Checklist &amp; Sources')
    expect(html).toContain('data-subtab="summary" aria-hidden="false" class="ex-subtab-pane"')
    expect(html).toContain('data-subtab="snapshot" aria-hidden="true" class="ex-subtab-pane is-inactive"')
    expect(html).toContain('data-subtab="checklist" aria-hidden="true" class="ex-subtab-pane is-inactive"')
    expect(html).toContain('Activity log marker')
    expect(html).toContain('Supporting source IDs')
  })

  it('collapses Excluded & Jurisdiction Constraints by default and places Commander instruction directly after allocation', () => {
    const html = renderToStaticMarkup(createElement(Recovery, {
      run: v2Run, incident: v2Incident, approve: () => {}, change: () => {},
    }))
    expect(html).toContain('<details class="ex-excluded-details" data-testid="excluded-sites-section">')
    expect(html).not.toContain('<details class="ex-excluded-details" data-testid="excluded-sites-section" open')
    expect(html).toContain('Excluded &amp; Jurisdiction Constraints (3 sites: WH-06 Cold, WH-08 Bulk, WH-10 JAFZA)')
    expect(html).toContain('data-testid="constraint-badge-WH-05"')
    const excludedIdx = html.indexOf('data-testid="excluded-sites-section"')
    const formIdx = html.indexOf('data-testid="commander-instruction-form"')
    expect(excludedIdx).toBeGreaterThan(-1)
    expect(formIdx).toBeGreaterThan(excludedIdx)
  })

  it('distinguishes standby capacity from active recovery and retains the starting variance on recount', () => {
    const baseline = auditBaseline(run)
    const fresh = renderToStaticMarkup(createElement(Metrics, {run, baseline}))
    expect(fresh).toContain('Backup Capacity')
    expect(fresh).toContain('Standby')
    expect(fresh).toContain('5 of 30')
    expect(fresh).toContain('>—</strong>')
    const imported = {...run, imported:true, stock:{...run.stock, counted:1053, gap:27, remaining:2}}
    expect(renderToStaticMarkup(createElement(Metrics, {run:imported, baseline}))).toContain('2 of 30')
    expect(auditBaseline({...imported,id:'another'}, baseline).gap).toBe(27)
    expect(auditBaseline({...imported, stock:{...imported.stock,sku:'OTHER'}},baseline).gap).toBe(27)
    expect(metrics(v2Run).runway).toBe('3 days')
  })

  it('opens an empty report before closure without offering an incident or a download', () => {
    const html = renderToStaticMarkup(createElement(WarehouseDialog, {
      mode:'report', run, selected:'WH-04', observer:false, busy:false, error:'',
      home:()=>{}, close:()=>{}, open:()=>{}, select:()=>{}, change:()=>{},
    }))
    const rail = renderToStaticMarkup(createElement(WarehouseRail, { run, page: 'inventory', open: () => {} }))
    expect(rail).toContain('Run WH-04 Closure Simulation to generate preliminary reports')
    expect(html).toContain('No active closure incident')
    expect(html).not.toMatch(/Simulate WH-04 Closure|download-evidence-report-btn/)
    expect(guide(run,scenarios[2]).panel).toBe('report')
  })

  it('shows the saved service mix and a display name without changing the actor', () => {
    const mixes = servicePreview(175, v2Run.exercise.orders)
    expect(mixes.deadline).toEqual({urgent:120, express:55, standard:0})
    expect(mixes.balanced).toEqual({urgent:120, express:31, standard:24})
    expect(servicePreview(1, {urgent:0,express:1,standard:1}).balanced.express).toBe(0)
    for(const service of Object.values(mixes)) {
      const plan = {...v2Incident,approved:true,approved_by:'demo-commander', service,uncovered:125}
      const html = renderToStaticMarkup(createElement(StakeholderBrief, {
        incident:plan, run:{...v2Run,incident:plan},operations:false,
      }))
      expect(html).toContain('Approved service mix')
      expect(html).toContain('120 urgent · '+service.express+' express · '+service.standard+' standard')
      expect(html).toContain('Operations Manager')
      expect(html).not.toContain('demo-commander')
      expect(plan.approved_by).toBe('demo-commander')
    }
  })

  it('marks only acknowledged approval events as saved and excludes provider details', () => {
    const stage = {agent:'Coordination',message:'OK',source:'gemini',model:'model-id',ms:520,at:'now'}
    const html = renderToStaticMarkup(createElement(ApprovalProgress, {progress:[stage]}))
    expect(html).toContain('Coordination tasks saved')
    expect(html).toContain('Audit &amp; Insurance assembling evidence package')
    expect(html).toContain('2/2')
    expect(html).not.toMatch(/gemini|model-id|520 ms/)
    expect(operationError(new Error('Live · gemini · model-id'), 'Retry')).toBe('Retry')
  })

  it('shows an operations brief and one primary action per workflow state', () => {
    const freshHtml = renderToStaticMarkup(createElement(WarehouseLog, {
      run, page: 'network', progress: [], busy: false, inspect: () => {}, proof: () => {}, open: () => {},
    }))
    expect(freshHtml).toContain('Operations Brief')
    expect(freshHtml).toContain('Inventory Audit')
    expect(freshHtml).toContain('Closure Recovery')
    expect(freshHtml).toContain('Reports &amp; Evidence')
    expect(freshHtml).toContain('No external dispatch')
    expect(freshHtml).not.toMatch(/Guided Demo|7-Agent|bottom dock/i)
    expect(freshHtml).not.toContain('Network overview')
    expect(freshHtml).not.toContain('Site directory')
    expect(freshHtml).not.toContain('Simulate fire')

    for (const page of ['inventory', 'plan'] as const) {
      const rail = renderToStaticMarkup(createElement(WarehouseRail, { run, page, open: () => {} }))
      expect(rail.match(/class="ex-primary"/g)).toHaveLength(1)
      expect(rail.split('class="ex-primary"')[1].split('</button>')[0]).toContain(
        page === 'inventory' ? 'Inventory Audit' : 'What-if planning')
    }
    const railActive = renderToStaticMarkup(createElement(WarehouseRail, { run: v2Run, open: () => {} }))
    expect(railActive).toContain('Review Recovery')
    expect(railActive).toContain('Needs Approval')
    expect(railActive).not.toContain('HITL-409')

    const railApproved = renderToStaticMarkup(createElement(WarehouseRail, {
      run: { ...v2Run, incident: { ...v2Incident, version: 2, approved: true } },
      open: () => {},
    }))
    expect(railApproved).toContain('Manage plan v2')
    for (const [markup, primary] of [[railActive, 'Review Recovery'], [railApproved, 'Reports &amp; Evidence']]) {
      expect(markup.match(/class="ex-primary"/g)).toHaveLength(1)
      expect(markup.split('class="ex-primary"')[1].split('</button>')[0]).toContain(primary)
    }
    expect(railApproved.match(/aria-label="Completed"/g)).toHaveLength(2)
    expect(railApproved).not.toContain('Needs Approval')

    const invDialog = renderToStaticMarkup(createElement(WarehouseDialog, {
      mode: 'inventory', run: v2Run, selected: 'WH-02', observer: false,
      close: () => {}, open: () => {}, select: () => {}, busy: false, error: '', change: () => {}, home: () => {},
    }))
    expect(invDialog).toContain('Upload CSV')
    expect(invDialog).not.toContain('Import CSV')
  })
})
