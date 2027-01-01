import type { LogEntry, LogLevel, StepConfig } from '../scenarios/types'
import type { ScenarioCard } from '../components/WelcomeModal'
import { backups, days, money, siteFor, spareSlots, units, type Run } from './client'

export function scenariosFor(run?: Run) {
  const e = run?.exercise
  const fire = run && siteFor(run, run.exercise.fire_site)
  const hazard=run?.hazards?.[run.incident?.hazard??'fire']?.[0]??'Disruption'
  const count = run && siteFor(run, run.exercise.count_site)
  const district = (name?: string) => name ? name + ', Dubai' : 'Dubai'
  return [
    {
      id: 'warehouse-fire', name: (fire ? fire.id + ' ' : '') + 'Closure Recovery',
      riskLevel: 'CRITICAL', location: { district: district(fire?.name) },
      summary: run ? run.sites.length + ' warehouses · ' + units(run.exercise.demand) + ' orders per day' : '',
      hazardType: (fire?.id ?? 'Site') + ' restricted · '+hazard+' · Alternative fulfilment required',
      description: 'Review backup capacity, adjust a site’s limit and approve a recovery plan while ' +
        (fire?.name ?? 'the affected warehouse') + ' remains closed.',
    },
    {
      id: 'stock-variance', name: 'Inventory Audit',
      riskLevel: 'HIGH', location: { district: district(count?.name) },
      summary: (count?.id ?? 'Inventory') + ' · Single SKU review',
      hazardType: run?.stock.gap ? 'Physical count differs from the warehouse ledger' : 'Review physical count and movement evidence',
      description: 'Match dispatches and transfers with receipts, then flag any remaining units for a recount. Use the sample ledger or import a CSV.',
    },
    {
      id: 'insurance-evidence', name: 'Reports & Evidence',
      riskLevel: 'HIGH', location: { district: district(fire?.name) },
      summary: e ? e.fire_site + ' · ' + e.products + ' products · ' + e.owners + ' clients' : '',
      hazardType: hazard+' at ' + (fire?.id ?? 'warehouse') + ' · Stock exposure under review',
      description: 'Reconstruct stock at the time of the alarm and prepare a preliminary report from the same disruption. Physical damage remains unverified.',
    },
  ] as const satisfies readonly ScenarioCard[]
}

export type Scenario = ReturnType<typeof scenariosFor>[number]
export type Panel = 'owner' | 'incident' | 'inventory' | 'import' | 'plan' | 'report' | 'network' | 'reset' | 'site'

export function guide(run: Run, scenario: Scenario): {
  step: number; title: string; text: string; button: string; panel: Panel;
  label: string; siteStatus: StepConfig['siteStatus']; detail: string;
} {
  const { incident: c, stock, reviewed, exercise: e } = run
  if (scenario.id === 'stock-variance') {
    const count = Math.abs(reviewed ? stock.remaining : stock.gap)
    return {
      step: reviewed ? 4 : 2, title: reviewed ? 'Stock reviewed' : 'Stock check',
      siteStatus: reviewed ? 'RESOLVED' : 'INCIDENT', label: reviewed ? 'Reviewed' : 'Variance',
      text: e.count_site + ' · ' + stock.sku + ' · ' + units(count) + (reviewed ? ' units unresolved' : ' units difference'),
      button: reviewed ? 'Open findings' : 'Review inventory', panel: 'inventory',
      detail: 'Compare the physical count to the ledger. Match late dispatches and transfers to independent receipts before requesting a recount.',
    }
  }
  const evidence = scenario.id === 'insurance-evidence'
  if (!c) return {
    step: 0, title: 'All Clear', label: 'All Clear', siteStatus: 'OPERATIONAL',
    text: evidence ? e.fire_site + ' · Reconstruct stock at the alarm' : 'Dubai · ' + run.sites.length + ' warehouses available',
    button: evidence ? 'Reports & Evidence' : 'Simulate Closure', panel: evidence ? 'report' : 'incident',
    detail: 'Run the ' + e.fire_site + ' exercise. Only commercial recovery is simulated. No emergency services or customers will be contacted.',
  }
  if (c.paused||c.rejected) return {label:c.paused?'Paused':'Rejected', siteStatus:'AWAITING_APPROVAL' as const, text:'No new orders authorised',step:3,title:'Review evidence',button:'Review plan',panel:'plan',detail:'Review the current restrictions.'}
  if (evidence || c.approved) return {
    step: 4, title: evidence ? 'Evidence review' : 'Plan approved',
    label: evidence ? 'Draft' : 'Approved', siteStatus: c.approved ? 'RESOLVED' : 'AWAITING_APPROVAL',
    text: evidence ? money(c.value) + ' preliminary exposure' : c.uncovered + ' orders/day uncovered · ' + e.fire_site + ' restricted',
    button: 'Reports & Evidence', panel: 'report',
    detail: 'Review stock movements, preliminary exposure, the recovery decision and outstanding evidence. The draft can be printed locally.',
  }
  return {
    step: 3, title: 'Approval needed', label: 'Approval Needed', siteStatus: 'AWAITING_APPROVAL',
    text: e.fire_site + ' restricted · ' + c.uncovered + ' orders/day uncovered',
    button: 'Review Recovery', panel: 'plan',
    detail: 'Inspect the backup allocations and reject or approve the plan. The restricted site cannot be allocated orders.',
  }
}

export const clock = (time: string) => new Date(time).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' })
export const capacityText = (caps: Record<string, number>) =>
  Object.entries(caps).map(([id, n]) => id + ' · ' + n).join(' / ')

export function activity(run: Run, scenario: Scenario) {
  const logs: LogEntry[] = []
  const add = (level: LogLevel, source: string, message: string, timestamp = 'DEMO') => {
    logs.push({ id: String(logs.length), step: 0, level, source, message, timestamp })
  }
  const { incident: c, stock, exercise: e } = run
  const fire = siteFor(run, e.fire_site)
  add('system', e.operator, 'Dubai · ' + run.sites.length + ' simulated warehouses. Only synthetic records are used.')
  if (scenario.id === 'stock-variance') {
    add('perception', 'Inventory', e.count_site + ' · ' + stock.sku + ' · ' + units(stock.expected) + ' expected, ' + units(stock.counted) + ' counted.')
    add('risk', 'Stock variance', units(Math.abs(stock.gap)) + ' units difference before review.')
    if (!run.reviewed) {
      add('command', 'Review requested', 'Open inventory to inspect records or import a sample CSV.')
    } else {
      const entry = run.timeline.filter(e => e.action === 'investigate').slice(-1)[0]
      const time = entry && clock(entry.at)
      for (const proof of stock.matches) {
        add('perception', 'Matched evidence', proof.ref + ' matched to ' + proof.proof + ' · ' + proof.units + ' units.', time)
      }
      if (stock.conflicts.length) add('risk', 'Unmatched records', stock.conflicts.join(', '), time)
      add('command', 'Inventory review', units(Math.abs(stock.remaining)) + ' units unresolved. ' +
        (stock.remaining ? 'Request a recount. The records alone cannot establish theft.' : 'Review any outstanding evidence.'), time)
    }
    return logs
  }
  add('resource', 'Network capacity', backups(run).length + ' backup sites · ' + spareSlots(run) + ' compatible order slots per day before edits.')
  if (!c) {
    add('system', 'Exercise ready', fire.id + ' · ' + fire.name + ' normally handles ' + units(e.demand) + ' orders daily. Its ledger records ' + money(fire.value) + ' in inventory.')
    add('command', 'Operations Manager', 'Simulate the ' + fire.id + ' disruption to test business recovery. Emergency response runs independently.')
    return logs
  }
  const first = run.timeline.find(e => e.action === 'incident')
  const time = first && clock(first.at)
  add('risk', 'Site restricted', fire.id + ' · Access awaits official clearance. There is no scheduled reopening.', time)
  for (const item of c.stock) {
    for (const m of item.movements) add('perception', 'Evidence · ' + m.time + ' GST',
      m.ref + ' · ' + m.proof + ' confirms ' + m.units + ' ' + item.item.toLowerCase() + ' left before the alarm.', time)
  }
  add('risk', 'Inventory exposure', money(c.original) + ' less ' + money(c.original - c.value) + ' in movements leaves ' +
    money(c.value) + ' exposed. Damage remains unverified.', time)
  for (const event of run.timeline.filter(e => Object.keys(e.caps).length > 0)) {
    add('routing', event.title, event.detail + '. ' + capacityText(event.caps), clock(event.at))
  }
  add('resource', 'Backlog projection', c.days === null ? 'No backlog growth at steady demand.' : days(c.days) + ' to a ' + c.limit + '-order backlog at steady demand, starting from zero.')
  if (c.approved) {
    for (const task of run.tasks) add('command', 'Simulated assignment', task)
  } else {
    add('command', 'Approval pending', 'Plan v' + c.version + ' awaits manager review. No assignments have been made.')
  }
  return logs
}
