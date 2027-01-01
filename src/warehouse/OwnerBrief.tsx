import { useState } from 'react'
import { restrictedView, money, type Book, type Change, type Run, type PlanPolicy } from './client'
import { metrics } from './executive'
import type { Panel } from './scenarios'

function exportBook(book:Book) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(book,null,2)],{type:'application/json'}))
  a.download='shift-orders.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

const policies:PlanPolicy[]=['deadline','balanced']
const title={deadline:'Express first',balanced:'Balanced'}

export function Comparison({run,change}:{run:Run;change?:(action:Change)=>void}) {
  const c=run.incident, book=run.book
  if(!book || !c?.finances || c.paused || c.rejected)return null
  const plans=c.finances
  const current=plans[c.policy??'deadline']
  const delta=plans.deadline.net-plans.balanced.net
  return <section className="panel pad continuity">
    <h3>Recovery economics · {book.hours}-hour shift · estimated AED</h3>
    <div className="scroll"><table><thead><tr><th>Plan</th><th>Orders</th><th>Urgent</th><th>Revenue served</th><th>Extra cost</th><th>Net benefit</th></tr></thead>
      <tbody>{policies.map(k=><tr key={k}><td>{title[k]}{k===c.policy?' · selected':''}</td>
        <td>{plans[k].count}</td><td>{plans[k].service.urgent}</td>
        <td>{plans[k].revenue.toLocaleString()}</td><td>{plans[k].recovery.toLocaleString()}</td>
        <td><b>{plans[k].net.toLocaleString()}</b></td></tr>)}</tbody></table></div>
    <p>{delta ? title[delta>0?'deadline':'balanced']+' has '+money(Math.abs(delta))+' more estimated benefit.' : 'Both plans have the same estimated benefit.'} {current.net<0?'The selected plan costs more than the estimated benefit. Review before approval.':''}</p>
    <p>{money(current.delayed)} in delayed revenue · {money(Math.round(current.delayed/book.hours))} per hour on average. Delays may still be recovered.</p>
    <details><summary>How we calculated the estimate</summary>
      <p>Against zero recovery, assuming missed sales are lost and penalties apply once per missed order. Includes completed orders. No payments or savings have been verified.</p>
      <p>{money(current.revenue)} served − {money(current.variable)} ordinary variable cost + {money(current.avoided)} avoided penalties − {money(current.recovery)} additional transport and handling = {money(current.net)} estimated net benefit.</p>
      <p>Urgent orders first. Express first then fills express orders. Balanced alternates the other queues in proportion to demand. Each order uses the cheapest eligible site at that step. This is a local choice, without a guarantee of the lowest total cost.</p>
      {Object.entries(book.rates).map(([site,r])=><p key={site}>{site} · {money(r.transport)} per order + {money(r.handling_per_unit)} per unit</p>)}
    </details>
    {change && policies.filter(k=>k!==c.policy && JSON.stringify(plans[k])!==JSON.stringify(current)).map(k=>
      <button key={k} className="btn outline" onClick={()=>change({action:'replan',capacities:c.caps,policy:k,reason:'Requested '+title[k]+' after cost comparison'})}>
        {c.approved?'Pause and revise':'Request revision'} · {title[k]}</button>)}
  </section>
}

export function nextAction(run:Run){
  const c=run.incident,m=metrics(run)
  if(!c)return run.reviewed?'Test a disruption before making commitments.':'Check the inventory difference and test backup capacity.'
  if(!m.outstanding)return 'All deliveries recorded. Reconcile receipts and review the evidence.'
  if(c.inventory_pending)return 'Inventory changed. Work is paused while a new plan is prepared. If interrupted, request replanning.'
  if(c.paused)return c.checks?'Evidence changed or expired. Replace stale shift records and request a new plan.':'This earlier plan has no verified shift records. Start a fresh exercise or provide new evidence.'
  if(c.rejected)return 'Review the rejection reason and request a revised plan.'
  if(!m.proposed&&!m.authorised)return 'No new orders qualify. Review site holds, matching stock and transport limits.'
  if(c.approved)return 'Confirm each site batch with an independent receipt and escalate any unassigned orders.'
  return 'Compare costs, inspect exceptions and approve or revise the proposal.'
}

export function InventoryImpact({run}:{run:Run}){
  const c=run.incident
  const update=c?.inventory_change??run.inventory_update
  if(!update)return null
  const revised=c&&c.inventory_change&&!c.inventory_pending&&!c.paused&&!c.rejected
  return <section className="panel pad continuity">
    <h3>{revised?'Automatic inventory replan':'Inventory update'} · {update.sites.join(', ')}</h3>
    {update.disputed&&<p className="warn">Site held for independent review · {update.unresolved} unexplained units · {update.conflicts} conflicting references.</p>}
    {revised&&<p>Plan v{update.previous_version} → v{c.version} · unassigned orders {update.previous_gap} → {c.uncovered}. {c.approved?'Approved.':'Review the revised allocations before approval.'}</p>}
    {revised&&<p>{Object.entries(c.allocation).map(([site,n])=>site+' '+(update.previous_allocation[site]??0)+' → '+n).join(' · ')} orders including deliveries.</p>}
    <details><summary>View {update.changes.length} inventory {update.changes.length===1?'record':'records'}</summary>
      {update.changes.map(r=><p key={r.site+r.lot}>{r.site} · {r.sku} · {r.lot} · {r.before} → {r.after} available for the shift · {r.held} held · {r.reserved} reserved · {r.reference}</p>)}
    </details>
  </section>
}

export function OwnerBrief({run,owner,observer,open,start}:{run:Run;owner?:boolean;observer:boolean;open:(p:Panel)=>void;start:(b:Book)=>void}){
  const {incident:c,book}=run,m=metrics(run)
  const [scope,selectScope]=useState('audit')
  const [restricted,show]=useState<Awaited<ReturnType<typeof restrictedView>>>()
  const [loading,wait]=useState(false)
  const [search,filter]=useState('')
  const [upload,set]=useState<Book>()
  const [error,fail]=useState('')
  const total=book?.orders.reduce((s,o)=>s+o.revenue,0)
  const deliveredValue=book?.orders.reduce((sum,o)=>sum+(Object.prototype.hasOwnProperty.call(run.fulfilled??{},o.id)?o.revenue:0),0)
  const customers=new Map<string,{due:number;unassigned:number;value:number}>()
  const rows=book?.orders.map(o=>{
    const delivered=Object.prototype.hasOwnProperty.call(run.fulfilled??{},o.id)?run.fulfilled?.[o.id]:undefined
    const site=delivered||(Object.prototype.hasOwnProperty.call(c?.assignments??{},o.id)?c?.assignments?.[o.id]:undefined)
    const status=delivered?'Delivered':site?c?.approved?'Authorised':'Proposed':c?'Unassigned':'Scheduled'
    const group=customers.get(o.customer)??{due:0,unassigned:0,value:0}
    if(!delivered)group.due++
    if(!site&&c){group.unassigned++; group.value+=o.revenue}
    customers.set(o.customer,group)
    return {...o,site,status,lines:o.items.map(i=>i.units+' × '+i.sku+' · '+i.owner).join(', ')}
  }).filter(o=>[o.id,o.site,o.customer,o.lines,o.status,o.queue].join(' ').toLowerCase().includes(search.toLowerCase()))
  if(restricted)return <div className="stack report">
    <section className="panel pad continuity"><h3>{restricted.heading} · read-only preview</h3>
      <p>Saved revision {restricted.revision}. This preview only shows the records available to this role.</p>
      {restricted.lines.map((line,i)=><p key={i}>{line}</p>)}
      {!restricted.lines.length&&<p>No saved decisions yet.</p>}
      <button className="btn outline" onClick={()=>show(undefined)}>Back to owner brief</button>
    </section>
  </div>
  return <div className="stack report">
    <section className="panel pad continuity">
      <h3>{c?c.paused?'Work paused':c.rejected?'Plan rejected':c.approved?'Recovery approved':'Review required':'Before a disruption'}</h3>
      <p>{nextAction(run)}</p>
      <div className="ex-decision">
        <div><small>Inventory at book value</small><strong>{money(m.value)}</strong></div>
        <div><small>Shift revenue</small><strong>{total===undefined?'Unknown':money(total)}</strong></div>
        <div><small>Preliminary exposure</small><strong>{c?money(c.value):'No incident'}</strong></div>
      </div>
      {c?<><p><b>{m.outstanding} still due</b> · {m.delivered} delivered · {m.authorised} authorised · {m.proposed} proposed · {m.gap} unassigned</p>
        {deliveredValue!==undefined&&<p>{money(deliveredValue)} in orders with delivery receipts. Payment status is unknown.</p>}
        {c.historical!=null&&<p>Previous plan covered {c.historical} orders. All remaining assignments are suspended.</p>}
        <p>Backlog threshold · {m.runway} · {run.exercise.backlog_limit} pending orders from zero at projected rates</p></>:<p>{run.exercise.demand} scheduled orders · {m.covered} nominal backup slots before checks</p>}
      <div className="flex flex-wrap gap-2">
        {(c||!observer)&&<button className="btn" onClick={()=>open('plan')}>{c?'Review plan':'Test disruption'}</button>}
        <button className="btn outline" onClick={()=>open('inventory')}>Review inventory</button>
        {c&&<button className="btn outline" onClick={()=>open('report')}>Open reports</button>}
      </div>
    </section>
    <InventoryImpact run={run}/>
    <Comparison run={run}/>
    <details className="panel pad continuity"><summary>Inventory by warehouse · opening book value</summary>
      <div className="scroll"><table><thead><tr><th>Warehouse</th><th>Product · quantity × unit cost in AED</th><th>Book value</th></tr></thead>
      <tbody>{run.sites.map(s=><tr key={s.id}><td>{s.id} · {s.name}</td>
        <td>{(s.id===run.exercise.fire_site?run.exercise.opening_stock:s.inventory)?.map(item=>
          item.sku+' · '+item.units+' × '+item.unit_cost).join(' / ')||'Imported site total'}</td><td>{money(s.value)}</td></tr>)}</tbody></table></div>
      <p>Opening balances are separate from this shift’s movement records and physical checks.</p>
    </details>
    {book?<section className="panel pad continuity">
      <h3>Customer commitments</h3>
      <div className="scroll"><table><thead><tr><th>Customer</th><th>Still due</th><th>Unassigned</th><th>Delayed revenue</th></tr></thead>
        <tbody>{Array.from(customers,([name,v])=><tr key={name}><td>{name}</td><td>{v.due}</td><td>{c?v.unassigned:'—'}</td><td>{c?money(v.value):'—'}</td></tr>)}</tbody></table></div>
      <label>Find orders by customer, product, site or status<input type="search" value={search} onChange={e=>filter(e.target.value)}/></label>
      <details open={!!search}><summary>Order register · {rows?.length} matches</summary>
        <div className="scroll" style={{maxHeight:300}}><table><thead><tr><th>Order</th><th>Customer</th><th>Items and owners</th><th>Site</th><th>Status</th><th>Revenue</th></tr></thead>
        <tbody>{rows?.map(o=><tr key={o.id}><td>{o.id} · {o.queue}</td><td>{o.customer}</td><td>{o.lines}</td><td>{o.site||'—'}</td><td>{o.status}</td><td>{money(o.revenue)}</td></tr>)}</tbody></table></div>
      </details>
    </section>:<p>Individual orders and rates are unavailable for this earlier workspace. Start a fresh exercise to compare costs.</p>}
    {!observer&&run.demo&&<details className="panel pad continuity"><summary>Review staff access</summary>
      <label>Read-only role<select value={scope} onChange={e=>selectScope(e.target.value)}>
        <option value="audit">Auditor · decision history</option>
        {run.sites.map(s=><option key={s.id} value={s.id}>Warehouse Manager · {s.id}</option>)}
      </select></label>
      <button disabled={loading} className="btn outline" onClick={async()=>{
        wait(true); fail('')
        try{show(await restrictedView(run,scope))}catch{fail('Could not load role preview.')}finally{wait(false)}
      }}>Preview staff view</button>
      {error&&<p role="alert">{error}</p>}
    </details>}
    {!observer&&<details className="panel pad continuity"><summary>Order data and rates · new exercise</summary>
      <p>Use synthetic data only. Edit order IDs, products, costs and penalties in the JSON file. Values are whole AED. Starting a new exercise keeps this run in storage and loads the configured warehouse evidence.</p>
      {book&&<button className="btn outline" onClick={()=>exportBook(book)}>Download shift data</button>}
      {!owner?<p>Use the Business Owner role to replace rates and orders.</p>:<><label>Replacement shift file<input type="file" accept=".json" onChange={async e=>{
        const f=e.target.files?.[0];set(undefined);fail('')
        if(!f)return
        try{
          if(f.size>2000000)throw Error()
          const data=JSON.parse(await f.text())
          if(!data?.orders?.length||!data.rates||!data.hours)throw Error()
          set(data)
        }catch{fail('Select a valid shift file under 2 MB.')}
      }}/></label>
      {error&&<p role="alert">{error}</p>}
      <button className="btn" disabled={!upload} onClick={()=>upload&&start(upload)}>Start new exercise with file</button></>}
    </details>}
  </div>
}
