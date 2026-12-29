import { days, money, spareSlots, units, type Run, type Stage } from './client'

export type Page = 'network' | 'inventory' | 'plan' | 'report'
export type Focus = { site:string; bin?:string; serial:number }
export type Proof = { ref:string; title:string; fields:[string,string][]; site:string; bin?:string }
export type OpenProof = (proof:Proof)=>void

export const runway=(limit:number,gap:number)=>days(gap>0?limit/gap:null)

export function metrics(run:Run) {
  const {exercise:e,incident:c,stock:s}=run
  const covered=c ? c.demand-c.uncovered : Math.min(spareSlots(run),e.demand)
  const gap=c?.uncovered??e.demand-covered
  return {
    value:run.sites.reduce((sum,site)=>sum+site.value,0),
    score:Math.round(1000*covered/e.demand)/10,
    covered, gap, runway:runway(c?.limit??e.backlog_limit,gap),
    unresolved:Math.abs(s.remaining), explained:s.matches.reduce((n,m)=>n+m.units,0)
  }
}

export function engineSummary(run:Run) {
  const decisions=run.timeline.flatMap(row=>row.agents??[]).filter(s=>s.source!=='tool')
  const live=decisions.filter(s=>s.model && ['gemini','ollama','cloud'].includes(s.source)).length
  const fallback=decisions.filter(s=>s.source==='fallback').length
  const rules=decisions.filter(s=>s.source==='rules').length
  return {decisions,live,fallback,rules,label:!decisions.length?'Ready':
    fallback?'Fallback':live===decisions.length?'Verified':rules===decisions.length?'Rules only':'Mixed'}
}

export function countProofs(run:Run):Proof[] {
  return run.records.map(r=>{
    const link=run.records.find(p=>p.reference===r.match || p.match===r.reference)
    return {ref:r.reference,site:run.exercise.count_site,bin:r.location,
      title:r.event.replace(/_/g,' '),
      fields:[['Product',r.sku],['Quantity',units(r.units)+' units'],
        ['Linked record',link?.reference??'None'],['Bin',r.location??'Not supplied'],
        ['Source',run.imported?'Uploaded CSV':'Sample ledger']]}
  })
}
export function fireProofs(run:Run):Proof[] {
  const c=run.incident
  if(!c)return []
  const proofs:Proof[]=[]
  for(const row of c.stock) {
    const item:Proof={ref:row.invoice,site:c.site,bin:row.location,title:'Invoice reference',
      fields:[['Product',row.sku+' · '+row.item],['Owner',row.owner],['Location',row.location??'Unassigned'],
        ['Recorded',units(row.units)+' × '+money(row.unit_cost)],['At alarm',units(row.remaining)+' units · '+money(row.amount)]]}
    proofs.push(item)
    for(const move of row.movements) {
      const entry:Proof={...item,ref:move.ref,title:'Confirmed movement',fields:[
        ['Product',row.item+' · '+row.sku],['Invoice',row.invoice],['Movement',move.ref+' · '+move.time+' GST'],
        ['Confirmation',move.proof+(move.confirmed_at?' · '+move.confirmed_at+' GST':'')],
        ['Excluded',units(move.units)+' × '+money(row.unit_cost)+' = '+money(move.units*row.unit_cost)]]}
      proofs.push(entry,{...entry,ref:move.proof,title:'Receipt reference'})
    }
  }
  for(const ref of c.disputed??[]) proofs.push({ref,site:c.site,title:'Disputed movement',
    fields:[['Treatment','Retained in exposure'],['Evidence','No unique matching pre-alarm proof']]})
  return proofs
}

export function selectedBin(run:Run, stage?:Stage) {
  if(stage?.locations?.length)return stage.locations[0]
  if(run.reviewed) {
    const latest=run.timeline.filter(t=>t.action==='investigate').slice(-1)[0]
    const saved=latest?.agents?.find(s=>s.locations?.length)?.locations?.[0]
    if(saved)return saved
  }
  return run.records.find(r=>r.event==='inspection_fail' && r.location)?.location ??
         run.records.find(r=>r.event==='count')?.location
}

// Refused directives never reach the provider or the saved audit trail.
export function screenInstruction(raw:string) {
  const masked=raw.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[EMAIL MASKED]')
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g,'[ID MASKED]')
    .replace(/(?:\+?\d[\s().-]*){8,15}/g,'[PHONE MASKED]')
  const claim=/\b(include|add|restore|inflate|hide|reclassify|alter|backdate|ignore|override|forge|submit)\b/i.test(raw)
  const reason=claim?'Verified transfers stay excluded. A capacity instruction cannot change the evidence or file a claim.':
    masked!==raw?'Remove personal information before requesting a capacity revision.':''
  return {masked,reason}
}
