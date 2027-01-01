import { money, siteFor, units, type Run, type Stage } from './client'
import type { Scenario } from './scenarios'

// Illustrative parametric BIM profiles only. Capacities, stock and incident facts always come from the run.
export type FacilityFeature =
  | 'crane'
  | 'inspection'
  | 'parcel'
  | 'electronics'
  | 'freight'
  | 'partition'
  | 'crossdock'
  | 'bulk'
  | 'returns'
  | 'overflow'

export type FacilityArchitectureProfile = {
  name: string
  archetype: string
  shortZone: string
  width: number
  depth: number
  rows: number
  tiers: number
  docks: number
  office: 'left' | 'right' | 'rear'
  feature: FacilityFeature
  accent: number
  wallHeight: number
  hasYardTrailers: boolean
  hasCage: boolean
  jurisdiction: string
  storageClass: string
}

export const profiles: Record<string, FacilityArchitectureProfile> = {
  'WH-01': {
    name: 'Air cargo distribution hub',
    archetype: 'Mega Distribution Hub',
    shortZone: 'DUBAI SOUTH',
    width: 68,
    depth: 50,
    rows: 5,
    tiers: 4,
    docks: 6,
    office: 'right',
    feature: 'crane',
    accent: 0x3b6f75,
    wallHeight: 10.4,
    hasYardTrailers: true,
    hasCage: false,
    jurisdiction: 'Mainland Dubai',
    storageClass: 'Electronics / General',
  },
  'WH-02': {
    name: 'Inspection and audit hall',
    archetype: 'Regional Inspection & Audit Facility',
    shortZone: 'RAS AL KHOR',
    width: 42,
    depth: 38,
    rows: 3,
    tiers: 3,
    docks: 3,
    office: 'left',
    feature: 'inspection',
    accent: 0xcc9e4c,
    wallHeight: 9.2,
    hasYardTrailers: false,
    hasCage: true,
    jurisdiction: 'Mainland Dubai',
    storageClass: 'Electronics / General',
  },
  'WH-03': {
    name: 'Parcel sorting centre',
    archetype: 'Express Parcel Cross-Sort Hub',
    shortZone: 'UMM RAMOOL',
    width: 48,
    depth: 34,
    rows: 2,
    tiers: 2,
    docks: 5,
    office: 'rear',
    feature: 'parcel',
    accent: 0x6b848e,
    wallHeight: 8.6,
    hasYardTrailers: false,
    hasCage: false,
    jurisdiction: 'Mainland Dubai',
    storageClass: 'Electronics / General',
  },
  'WH-04': {
    name: 'Electronics logistics hall',
    archetype: 'Dense Electronics & General Logistics Hall',
    shortZone: 'AL QUOZ',
    width: 46,
    depth: 42,
    rows: 4,
    tiers: 4,
    docks: 4,
    office: 'right',
    feature: 'electronics',
    accent: 0x9b5a3c,
    wallHeight: 9.8,
    hasYardTrailers: false,
    hasCage: true,
    jurisdiction: 'Mainland Dubai',
    storageClass: 'Electronics / General',
  },
  'WH-05': {
    name: 'Port freight terminal',
    archetype: 'Mega Port Freight Terminal',
    shortZone: 'JEBEL ALI',
    width: 62,
    depth: 46,
    rows: 4,
    tiers: 4,
    docks: 5,
    office: 'left',
    feature: 'freight',
    accent: 0x4f6d82,
    wallHeight: 10.4,
    hasYardTrailers: true,
    hasCage: false,
    jurisdiction: 'Free Zone (JAFZA)',
    storageClass: 'Electronics / General',
  },
  'WH-06': {
    name: 'Insulated storage hall',
    archetype: 'Cold-Partition Insulated Depot',
    shortZone: 'AL QUSAIS',
    width: 38,
    depth: 50,
    rows: 5,
    tiers: 3,
    docks: 2,
    office: 'right',
    feature: 'partition',
    accent: 0x5c848b,
    wallHeight: 9.4,
    hasYardTrailers: false,
    hasCage: false,
    jurisdiction: 'Mainland Dubai',
    storageClass: 'Cold-Partition',
  },
  'WH-07': {
    name: 'Cross-dock depot',
    archetype: 'Cross-Dock Backup Overflow Depot',
    shortZone: 'DIP',
    width: 56,
    depth: 34,
    rows: 2,
    tiers: 2,
    docks: 4,
    office: 'right',
    feature: 'crossdock',
    accent: 0x567b66,
    wallHeight: 8.6,
    hasYardTrailers: false,
    hasCage: false,
    jurisdiction: 'Mainland Dubai',
    storageClass: 'Electronics / General',
  },
  'WH-08': {
    name: 'Industrial bulk storage',
    archetype: 'Industrial Bulk Containment Hall',
    shortZone: 'INDUSTRIAL CITY',
    width: 58,
    depth: 42,
    rows: 3,
    tiers: 2,
    docks: 3,
    office: 'rear',
    feature: 'bulk',
    accent: 0x8f7154,
    wallHeight: 9.2,
    hasYardTrailers: false,
    hasCage: false,
    jurisdiction: 'Mainland Dubai',
    storageClass: 'Bulk Containment',
  },
  'WH-09': {
    name: 'Returns and grading depot',
    archetype: 'Returns & Grading Depot',
    shortZone: 'AL WARSAN',
    width: 42,
    depth: 44,
    rows: 4,
    tiers: 2,
    docks: 2,
    office: 'left',
    feature: 'returns',
    accent: 0xa68144,
    wallHeight: 8.8,
    hasYardTrailers: false,
    hasCage: true,
    jurisdiction: 'Mainland Dubai',
    storageClass: 'Electronics / General',
  },
  'WH-10': {
    name: 'Overflow distribution shed',
    archetype: 'Wide-Apron Overflow Distribution Shed',
    shortZone: 'JEBEL ALI SOUTH',
    width: 68,
    depth: 36,
    rows: 2,
    tiers: 3,
    docks: 6,
    office: 'rear',
    feature: 'overflow',
    accent: 0x6f7b65,
    wallHeight: 9.2,
    hasYardTrailers: true,
    hasCage: false,
    jurisdiction: 'Free Zone (JAFZA)',
    storageClass: 'Electronics / General',
  },
}

export type FloorPlan = ReturnType<typeof floorPlan>

export function floorPlan(p: FacilityArchitectureProfile) {
  const { width: w, depth: d, rows, docks, office } = p
  const back = 20 - d
  const center = 20 - d / 2
  const sign = office === 'left' ? -1 : 1
  const serviceWidth = 10.6
  const service = sign * (w / 2 - serviceWidth / 2 - 0.85)
  const rackMinX = office === 'left' ? service + serviceWidth / 2 + 1.4 : -w / 2 + 2.2
  const rackMaxX = office === 'right' ? service - serviceWidth / 2 - 1.4 : office === 'rear' ? service - serviceWidth / 2 - 1.4 : w / 2 - 2.2
  const rackSpan = Math.max(10, rackMaxX - rackMinX)
  const count = Math.max(1, Math.floor((rackSpan + 0.8) / 10.0))
  const pitch = count > 1 ? Math.min(10.6, rackSpan / count) : rackSpan
  const rackCenter = (rackMinX + rackMaxX) / 2
  const cols = Array.from({ length: count }, (_, i) => rackCenter + (i - (count - 1) / 2) * pitch)

  // Keep front rows well clear of the loading apron and back rows clear of the rear mezzanine.
  const rowPitch = 6.8
  const front = p.tiers === 2 && d <= 36 ? 4.2 : 7.0
  const grid = Array.from({ length: rows }, (_, i) =>
    cols.map((x) => ({ x, z: front - (rows - i - 1) * rowPitch, row: i }))
  ).flat()
  const spacing = (w - 4) / docks
  const doors = Array.from({ length: docks }, (_, i) => (i - (docks - 1) / 2) * spacing)
  const officeX = office === 'rear' ? 0 : service
  const officeZ = back + 4.35
  const cageZ = 1.45
  const aisleMarginX = office === 'left' ? w / 2 - 2.8 : -w / 2 + 2.8
  return {
    w,
    d,
    rows,
    grid,
    cols,
    doors,
    spacing,
    service,
    serviceWidth,
    sign,
    back,
    center,
    front,
    rowPitch,
    officeX,
    officeZ,
    cageX: service,
    cageZ,
    aisleMarginX,
  }
}

export type Bay = {
  key: string
  location?: string
  title: string
  detail: string
  reference: string
  count: number
  // Relative to the recorded reference balance, never an inferred physical storage capacity.
  referenceCount: number
  status: 'alarm' | 'hold' | 'variance' | 'stock' | 'proposed' | 'approved' | 'capacity' | 'empty'
}

export type InboundTransfer = {
  ref: string
  sku: string
  item: string
  units: number
  time: string
  proof: string
  confirmed_at?: string
}

// Only a receiving confirmation naming this site supports a displayed transfer.
export function inbound(run: Run, site: string): InboundTransfer[] {
  if (site === run.exercise.fire_site) return []
  return (run.incident?.stock ?? []).flatMap((row) =>
    row.movements
      .filter(
        (m) =>
          m.proof.toUpperCase().match(/\bWH-\d{2}\b/g)?.includes(site) &&
          /\breceipt\b|\breceived\b/i.test(m.proof) &&
          !/\b(no|unconfirmed|pending|not)\b/i.test(m.proof)
      )
      .map((m) => ({ ...m, sku: row.sku, item: row.item }))
  )
}

export function twinData(run: Run, id: string, scenario: Scenario['id'], opening = false) {
  const { exercise: e, incident: c, stock: s } = run
  const site = siteFor(run, id)
  const profile = profiles[site.id] ?? profiles['WH-04']
  const layout = floorPlan(profile)
  const fire = id === e.fire_site
  const count = id === e.count_site
  const restricted = fire && !!c
  const before = fire && (opening || !c)
  const insurance = scenario === 'insurance-evidence'
  const isAuditView = scenario === 'stock-variance' && count
  const outbound = isAuditView ? s.matches : []
  const receipts = outbound.filter((m) => m.event === 'late_transfer')
  const bays: Bay[] = []
  const latest = (actions: string[], agent: string): Stage | undefined => {
    const last = run.timeline.filter((t) => t.action && actions.includes(t.action)).slice(-1)[0]
    return last?.agents?.find((a) => (a.agent === agent || (agent === 'Evidence Verification' && a.agent === 'Incident Update & Verification') || (agent === 'Inventory Intelligence' && a.agent === 'Business Impact')) && a.action)
  }
  const review = run.reviewed && count
  const evidence = latest(['incident'], 'Evidence Verification')
  const auditStage = c?.approved ? latest(['approve'], 'Audit & Insurance') : undefined
  const plan = latest(['incident', 'replan', 'hold'], 'Risk & Recovery')
  const work = c?.approved ? latest(['approve'], 'Coordination') : undefined
  const stages = (
    count
      ? review
        ? [latest(['investigate'], 'Inventory Intelligence'), latest(['investigate'], 'Evidence Verification')]
        : []
      : fire
        ? insurance
          ? [auditStage, evidence]
          : [work, plan, evidence]
        : site.capacity
          ? [work, plan]
          : []
  ).filter((x): x is Stage => !!x)

  let headline = money(site.value) + ' book value'
  let context = 'No bin-level inventory supplied'
  if (fire) {
    const rows = e.opening_stock ?? c?.stock ?? []
    const matched = new Map(c?.stock.map((r) => [r.sku, r]))
    for (const row of rows) {
      const saved = before ? undefined : matched.get(row.sku)
      const location = row.location
      const inZone = !!location && location.split('-')[0] === e.alarm_zone
      const quantity = saved?.remaining ?? row.units
      const moved = saved?.movements.map((m) => m.ref + ' −' + units(m.units) + ' · ' + m.proof).join(' / ')
      bays.push({
        key: row.sku,
        location,
        title: row.item,
        count: quantity,
        referenceCount: row.units,
        status: !before && inZone ? 'alarm' : 'stock',
        detail: row.sku + ' · ' + units(quantity) + ' units · ' + money(quantity * row.unit_cost),
        reference: [row.owner, row.invoice, moved].filter(Boolean).join(' · '),
      })
    }
    headline = before ? money(site.value) + ' opening ledger' : money(c!.value) + ' exposure'
    if (restricted) {
      const zone = e.alarm_zone && !before ? ' · Alarm in ' + e.alarm_zone : ''
      context = 'Restricted' + zone + ' · Damage unverified'
      if (!insurance) {
        context +=
          ' · ' +
          (c.paused||c.rejected?'Delivered ':c.approved ? 'Approved incl. deliveries ' : 'Proposed incl. deliveries ') +
          (c.demand - c.uncovered) +
          '/' +
          c.demand +
          ' orders/day'
      }
    } else {
      context = 'Opening stock · ' + rows.length + ' products'
    }
  } else if (count) {
    const physical = run.records.find((r) => r.event === 'count')
    const gap = review ? s.remaining : s.gap
    const held = s.held ?? 0
    const available = s.counted - held
    bays.push({
      key: 'count',
      title: s.sku,
      location: physical?.location,
      count: available,
      referenceCount: Math.max(available, s.adjusted - held),
      detail: units(available) + ' units outside hold · ' + units(s.counted) + ' counted',
      reference: [physical?.reference, review && s.matches.map((m) => m.ref + ' / ' + m.proof).join(' · ')]
        .filter(Boolean)
        .join(' · '),
      status: s.remaining || s.conflicts.length ? 'variance' : 'stock',
    })
    for (const row of run.records.filter((r) => r.event === 'inspection_fail')) {
      bays.push({
        key: 'hold-' + row.reference,
        title: 'Quality hold',
        location: row.location,
        count: row.units,
        referenceCount: row.units,
        detail: s.sku + ' · ' + units(row.units) + ' held within count',
        reference: row.reference + ' · Failed inspection',
        status: 'hold',
      })
    }
    headline = units(Math.abs(gap)) + (review ? ' unresolved' : ' difference') + ' · ' + units(held) + ' held'
    context = units(review ? s.adjusted : s.expected) + ' expected · ' + units(s.counted) + ' counted'
  } else if (site.capacity) {
    const cap = Math.min(c?.checks?.[id]?.limit ?? site.capacity, c?.caps[id] ?? site.capacity)
    const assigned = c?.paused||c?.rejected?0:Math.max(0,(c?.allocation[id]??0)-(run.completed?.[id]??0))
    const bayStatus = !c ? 'capacity' : c.approved ? 'approved' : 'proposed'
    headline = units(cap) + ' compatible slots/day'
    context = !c ? 'Nominal capacity' : c.paused||c.rejected?'No new assignments': (c.approved ? 'Approved' : 'Proposed') + ' · Plan v' + c.version
    bays.push({
      key: id,
      title: 'Recovery capacity',
      count: assigned,
      referenceCount: site.capacity,
      status: bayStatus,
      detail: units(assigned) + ' / ' + units(cap) + ' orders per day',
      reference: c ? c.checks?.[id]?.hazards.join(' · ') || c.rationale || context : 'No plan yet',
    })
  }
  if (!bays.length) {
    bays.push({
      key: id,
      title: site.name,
      count: 0,
      referenceCount: 0,
      detail: 'No bin records',
      reference: 'Warehouse layout is illustrative',
      status: 'empty',
    })
  }
  const zoneIndex = bays.findIndex((b) => b.status === 'alarm')
  const focus = (stage?: Stage) => {
    for (const loc of stage?.locations ?? []) {
      const index = bays.findIndex((b) => b.location === loc)
      if (index >= 0) return index
    }
    if (zoneIndex >= 0) return zoneIndex
    if (insurance && fire && !before) {
      const moved = bays.findIndex((b) => b.count < b.referenceCount)
      if (moved >= 0) return moved
    }
    return 0
  }

  // Exact zone breakdown for the insurance evidence overlay (never hardcoded).
  const zoneExposure: { zone: string; amount: number; count: number; alarm: boolean }[] = []
  if (fire && c && !before) {
    const map = new Map<string, { amount: number; count: number }>()
    for (const row of c.stock) {
      const zone = row.location?.split('-')[0] || 'UNASSIGNED'
      const cur = map.get(zone) ?? { amount: 0, count: 0 }
      cur.amount += row.amount
      cur.count += row.remaining
      map.set(zone, cur)
    }
    for (const [zone, v] of map.entries()) {
      zoneExposure.push({ zone, amount: v.amount, count: v.count, alarm: zone === e.alarm_zone })
    }
  }

  // Pre-alarm verified departures for forensic tags in Insurance Evidence mode.
  const departures = new Map<string, { ref: string; proof: string; units: number; time: string }[]>()
  if (fire && c && !before) {
    for (const row of c.stock) {
      if (row.movements.length) {
        departures.set(
          row.sku,
          row.movements.map((mv) => ({ ref: mv.ref, proof: mv.proof, units: mv.units, time: mv.time }))
        )
      }
    }
  }

  return {
    site,
    scenario,
    profile,
    layout,
    audit: isAuditView,
    insurance,
    outbound,
    receipts,
    bays,
    headline,
    context,
    fire,
    count,
    restricted,
    before,
    stages,
    focus,
    zoneExposure,
    departures,
    incoming: inbound(run, id),
    slots: restricted ? 0 : (Math.min(c?.checks?.[id]?.limit ?? site.capacity, c?.caps[id] ?? site.capacity)),
    planned: c?.paused||c?.rejected?0:Math.max(0,(c?.allocation[id]??0)-(run.completed?.[id]??0)),
    approved: !!c?.approved,
    zone: e.alarm_zone,
    hold: s.held ?? 0,
    variance: Math.abs(s.remaining),
  }
}

export type TwinData = ReturnType<typeof twinData>
