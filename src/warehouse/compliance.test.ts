import { describe, expect, it } from 'vitest'
import type { Entry, Incident, Run, Site } from './client'
import { profiles } from './twinData'
import {
  CLOSURE_DURATIONS,
  CUSTOMS_BADGE_LABEL,
  EVIDENCE_READINESS_DISCLAIMER,
  PRE_ALARM_SNAPSHOT_LABEL,
  WAREHOUSE_METADATA,
  buildEvidencePassport,
  buildEvidenceReportHtml,
  buildEvidenceReportMarkdown,
  buildReverseInvestigationRows,
  computeEvidenceReadiness,
  computeSurvivalProjection,
  formatPreAlarmLabel,
  getIncompatibleSites,
  getSiteRecoveryConstraint,
  getWarehouseMeta,
} from './compliance'

const baseSites: Site[] = [
  { id: 'WH-01', name: 'Dubai South', value: 935000, capacity: 90, position: [24.903, 55.186] },
  { id: 'WH-02', name: 'Ras Al Khor', value: 648000, capacity: 0, position: [25.188, 55.361] },
  { id: 'WH-03', name: 'Umm Ramool', value: 476000, capacity: 0, position: [25.235, 55.383] },
  { id: 'WH-04', name: 'Al Quoz', value: 820000, capacity: 0, position: [25.128, 55.233] },
  { id: 'WH-05', name: 'Jebel Ali', value: 1160000, capacity: 75, position: [25.011, 55.065] },
  { id: 'WH-06', name: 'Al Qusais', value: 540000, capacity: 0, position: [25.292, 55.405] },
  { id: 'WH-07', name: 'Dubai Investment Park', value: 875000, capacity: 55, position: [24.972, 55.164] },
  { id: 'WH-08', name: 'Dubai Industrial City', value: 745000, capacity: 0, position: [24.85, 55.083] },
  { id: 'WH-09', name: 'Al Warsan', value: 430000, capacity: 0, position: [25.16, 55.457] },
  { id: 'WH-10', name: 'Jebel Ali South', value: 695000, capacity: 0, position: [24.923, 55.043] },
]

const baseRecords: Entry[] = [
  { reference: 'BAL-20', sku: 'HDP-11', event: 'opening', units: 1000, match: '' },
  { reference: 'GRN-12', sku: 'HDP-11', event: 'receipt', units: 500, match: '' },
  { reference: 'SHP-17', sku: 'HDP-11', event: 'dispatch', units: 300, match: '' },
  { reference: 'TR-402', sku: 'HDP-11', event: 'transfer', units: 100, match: '' },
  { reference: 'DM-002', sku: 'HDP-11', event: 'writeoff', units: 20, match: '' },
  { reference: 'CNT-22', sku: 'HDP-11', event: 'count', units: 1050, match: '', location: 'C-03-04' },
  { reference: 'SHP-41', sku: 'HDP-11', event: 'late_dispatch', units: 15, match: '' },
  { reference: 'POD-41', sku: 'HDP-11', event: 'delivery_receipt', units: 15, match: 'SHP-41' },
  { reference: 'TR-499', sku: 'HDP-11', event: 'late_transfer', units: 10, match: '' },
  { reference: 'GRN-99', sku: 'HDP-11', event: 'transfer_receipt', units: 10, match: 'TR-499' },
  { reference: 'QC-BT17', sku: 'HDP-11', event: 'inspection_fail', units: 8, match: '', location: 'QC-01-02' },
]

const baseIncident: Incident = {
  site: 'WH-04',
  version: 1,
  approved: false,
  original: 820000,
  value: 750000,
  caps: { 'WH-01': 90, 'WH-05': 75, 'WH-07': 55 },
  allocation: { 'WH-01': 90, 'WH-05': 75, 'WH-07': 55 },
  demand: 300,
  uncovered: 80,
  limit: 240,
  days: 3,
  disputed: [],
  stock: [
    {
      sku: 'LP-01',
      item: 'Laptops',
      units: 100,
      remaining: 80,
      unit_cost: 3000,
      amount: 240000,
      invoice: 'INV-011',
      owner: 'Client A',
      location: 'A-01-01',
      movements: [{ units: 20, time: '09:42', ref: 'TR-721', proof: 'WH-07 receipt GRN-412', confirmed_at: '10:02' }],
    },
    {
      sku: 'PH-07',
      item: 'Smartphones',
      units: 200,
      remaining: 200,
      unit_cost: 1500,
      amount: 300000,
      invoice: 'INV-012',
      owner: 'Client A',
      location: 'A-02-01',
      movements: [],
    },
    {
      sku: 'HP-08',
      item: 'Headphones',
      units: 500,
      remaining: 450,
      unit_cost: 200,
      amount: 90000,
      invoice: 'INV-013',
      owner: 'Client B',
      location: 'B-01-02',
      movements: [{ units: 50, time: '10:08', ref: 'SHP-88', proof: 'Carrier pickup POD-88', confirmed_at: '10:09' }],
    },
    {
      sku: 'MN-22',
      item: 'Monitors',
      units: 150,
      remaining: 150,
      unit_cost: 800,
      amount: 120000,
      invoice: 'INV-014',
      owner: 'Client B',
      location: 'B-02-01',
      movements: [],
    },
  ],
}

const makeRun = (overrides: Partial<Run> = {}): Run => ({
  id: 'run-v21-0001',
  revision: 2,
  sites: baseSites,
  records: baseRecords,
  imported: false,
  reviewed: true,
  tasks: [],
  timeline: [],
  exercise: {
    operator: 'GulfLink Logistics',
    fire_site: 'WH-04',
    count_site: 'WH-02',
    alarm: '10:30',
    alarm_zone: 'B',
    orders: { urgent: 120, express: 100, standard: 80 },
    demand: 300,
    backlog_limit: 240,
    max_replans: 5,
    products: 4,
    owners: 2,
    opening_stock: baseIncident.stock.map(({ sku, item, units, unit_cost, invoice, owner, location }) => ({
      sku,
      item,
      units,
      unit_cost,
      invoice,
      owner,
      location,
    })),
  },
  stock: {
    sku: 'HDP-11',
    expected: 1080,
    counted: 1050,
    adjusted: 1055,
    gap: 30,
    remaining: 5,
    held: 8,
    outside_hold: 1042,
    holds: [{ ref: 'QC-BT17', units: 8 }],
    matches: [
      { ref: 'SHP-41', proof: 'POD-41', units: 15, event: 'late_dispatch' },
      { ref: 'TR-499', proof: 'GRN-99', units: 10, event: 'late_transfer' },
    ],
    conflicts: [],
  },
  incident: baseIncident,
  ...overrides,
})

describe('warehouse metadata & Dubai recovery constraints', () => {
  it('assigns exact jurisdiction and storageClass across all 10 sites and twinData profiles', () => {
    const ids = ['WH-01', 'WH-02', 'WH-03', 'WH-04', 'WH-05', 'WH-06', 'WH-07', 'WH-08', 'WH-09', 'WH-10']
    expect(Object.keys(WAREHOUSE_METADATA).sort()).toEqual(ids)

    for (const id of ids) {
      const expectedJurisdiction = id === 'WH-05' || id === 'WH-10' ? 'Free Zone (JAFZA)' : 'Mainland Dubai'
      const expectedStorage =
        id === 'WH-06' ? 'Cold-Partition' : id === 'WH-08' ? 'Bulk Containment' : 'Electronics / General'

      expect(getWarehouseMeta({ id })).toEqual({
        jurisdiction: expectedJurisdiction,
        storageClass: expectedStorage,
      })
      expect(profiles[id].jurisdiction).toBe(expectedJurisdiction)
      expect(profiles[id].storageClass).toBe(expectedStorage)
    }
  })

  it('prefers backend Site jurisdiction and storage_class before falling back to WAREHOUSE_METADATA', () => {
    expect(
      getWarehouseMeta({ id: 'WH-01', jurisdiction: 'Free Zone (JAFZA)', storage_class: 'Cold-Partition' })
    ).toEqual({
      jurisdiction: 'Free Zone (JAFZA)',
      storageClass: 'Cold-Partition',
    })
    expect(getWarehouseMeta({ id: 'WH-05', jurisdiction: '  ', storage_class: '' })).toEqual({
      jurisdiction: 'Free Zone (JAFZA)',
      storageClass: 'Electronics / General',
    })
  })

  it('flags customs clearance between Mainland Dubai and Free Zone (JAFZA) in both directions', () => {
    const wh04 = baseSites.find((s) => s.id === 'WH-04')!
    const wh01 = baseSites.find((s) => s.id === 'WH-01')!
    const wh05 = baseSites.find((s) => s.id === 'WH-05')!
    const wh10 = baseSites.find((s) => s.id === 'WH-10')!

    expect(getSiteRecoveryConstraint(wh04, wh01)).toMatchObject({
      customsRequired: false,
      incompatible: false,
      badge: null,
      jurisdiction: 'Mainland Dubai',
      storageClass: 'Electronics / General',
    })

    for (const target of [wh05, wh10]) {
      expect(getSiteRecoveryConstraint(wh04, target)).toMatchObject({
        customsRequired: true,
        incompatible: false,
        badge: CUSTOMS_BADGE_LABEL,
        jurisdiction: 'Free Zone (JAFZA)',
        storageClass: 'Electronics / General',
      })
    }

    // Reverse direction (Free Zone -> Mainland) also triggers customs requirement.
    expect(getSiteRecoveryConstraint(wh05, wh04)).toMatchObject({
      customsRequired: true,
      incompatible: false,
      badge: 'Customs clearance required (JAFZA → Mainland)',
    })
  })

  it('excludes incompatible storage classes (WH-06 Cold-Partition, WH-08 Bulk Containment)', () => {
    const wh04 = baseSites.find((s) => s.id === 'WH-04')!
    const wh06 = baseSites.find((s) => s.id === 'WH-06')!
    const wh08 = baseSites.find((s) => s.id === 'WH-08')!

    expect(getSiteRecoveryConstraint(wh04, wh06)).toMatchObject({
      customsRequired: false,
      incompatible: true,
      badge: 'Excluded · Incompatible storage (Cold-Partition)',
      storageClass: 'Cold-Partition',
    })
    expect(getSiteRecoveryConstraint(wh04, wh08)).toMatchObject({
      customsRequired: false,
      incompatible: true,
      badge: 'Excluded · Incompatible storage (Bulk Containment)',
      storageClass: 'Bulk Containment',
    })

    const excluded = getIncompatibleSites(wh04, baseSites)
    expect(excluded.map((e) => e.site.id)).toEqual(['WH-06', 'WH-08'])
  })
})

describe('business survival simulator', () => {
  it('exposes exact duration options [1, 3, 7, 15] and computes deterministic backlog math at 80/day', () => {
    expect(CLOSURE_DURATIONS).toEqual([1, 3, 7, 15])
    expect(computeSurvivalProjection(240, 80, 1)).toEqual({
      durationDays: 1,
      dailyShortfall: 80,
      accumulatedBacklog: 80,
      backlogLimit: 240,
      breachesThreshold: false,
      headroomOrExcess: 160,
      statusLabel: 'Within threshold',
    })
    expect(computeSurvivalProjection(240, 80, 3)).toEqual({
      durationDays: 3,
      dailyShortfall: 80,
      accumulatedBacklog: 240,
      backlogLimit: 240,
      breachesThreshold: false,
      headroomOrExcess: 0,
      statusLabel: 'At threshold',
    })
    expect(computeSurvivalProjection(240, 80, 7)).toEqual({
      durationDays: 7,
      dailyShortfall: 80,
      accumulatedBacklog: 560,
      backlogLimit: 240,
      breachesThreshold: true,
      headroomOrExcess: -320,
      statusLabel: 'Breaches threshold',
    })
    expect(computeSurvivalProjection(240, 80, 15)).toEqual({
      durationDays: 15,
      dailyShortfall: 80,
      accumulatedBacklog: 1200,
      backlogLimit: 240,
      breachesThreshold: true,
      headroomOrExcess: -960,
      statusLabel: 'Breaches threshold',
    })
  })

  it('computes live replan scenario at 125/day shortfall and zero shortfall cleanly', () => {
    expect(CLOSURE_DURATIONS.map((d) => computeSurvivalProjection(240, 125, d).accumulatedBacklog)).toEqual([
      125, 375, 875, 1875,
    ])
    expect(computeSurvivalProjection(240, 125, 3)).toMatchObject({
      breachesThreshold: true,
      headroomOrExcess: -135,
      statusLabel: 'Breaches threshold',
    })
    expect(computeSurvivalProjection(240, 0, 15)).toMatchObject({
      accumulatedBacklog: 0,
      breachesThreshold: false,
      headroomOrExcess: 240,
      statusLabel: 'No backlog growth',
    })
  })
})

describe('evidence readiness & pre-alarm label', () => {
  it('computes deterministic readiness percentages before and after WH-02 review', () => {
    const reviewed = computeEvidenceReadiness(makeRun({ reviewed: true }))
    expect(reviewed.invoiceMatchingPct).toBe(100)
    expect(reviewed.ownershipVerificationPct).toBe(100)
    expect(reviewed.transferReconciliationPct).toBe(100)
    expect(reviewed.physicalCountVerificationPct).toBe(83)
    expect(reviewed.overallPct).toBe(96)
    expect(reviewed.metrics.map(m => m.label)).toEqual([
      'Invoice matching · WH-04', 'Ownership verification · WH-04',
      'Transfer reconciliation · WH-04 & WH-02', 'Physical count verification · WH-02',
    ])
    expect(reviewed.disclaimer).toBe(EVIDENCE_READINESS_DISCLAIMER)
    expect(reviewed.metrics.map((m) => m.key)).toEqual(['invoice', 'ownership', 'transfer', 'physical'])

    const unreviewed = computeEvidenceReadiness(makeRun({ reviewed: false }))
    expect(unreviewed.physicalCountVerificationPct).toBe(0)
    expect(unreviewed.overallPct).toBe(75)
  })

  it('lowers scores deterministically when invoices, owners, or movement proofs are missing/disputed', () => {
    const degraded = makeRun({
      incident: {
        ...baseIncident,
        disputed: ['TR-999'],
        stock: baseIncident.stock.map((row, idx) =>
          idx === 0 ? { ...row, invoice: '', owner: 'unknown' } : row
        ),
      },
    })
    const result = computeEvidenceReadiness(degraded)
    expect(result.invoiceMatchingPct).toBe(75)
    expect(result.ownershipVerificationPct).toBe(75)
    expect(result.transferReconciliationPct).toBe(80) // 4 confirmed / (4 + 1 disputed)
    expect(result.overallPct).toBe(Math.round((75 + 75 + 80 + 83) / 4))
  })

  it('exports the exact WH-04 pre-alarm label and formats alternate sites', () => {
    expect(PRE_ALARM_SNAPSHOT_LABEL).toBe('WH-04 Snapshot · 10:29 AM (1 min pre-alarm)')
    expect(formatPreAlarmLabel('WH-04')).toBe(PRE_ALARM_SNAPSHOT_LABEL)
    expect(formatPreAlarmLabel('WH-04', '10:30')).toBe(PRE_ALARM_SNAPSHOT_LABEL)
    expect(formatPreAlarmLabel('WH-03', '09:31')).toBe('WH-03 Snapshot · 09:30 AM (1 min pre-alarm)')
  })
})

describe('reverse investigation categories & inventory evidence passport', () => {
  it('reconciles all 4 reverse investigation categories to exact AED totals', () => {
    const rows = buildReverseInvestigationRows(makeRun())
    const categories = new Set(rows.map((r) => r.category))
    expect(categories).toEqual(
      new Set(['Verified', 'Excluded / In Transit', 'Previously Missing', 'Potentially Affected'])
    )

    const sumFor = (cat: string) =>
      rows.filter((r) => r.category === cat).reduce((sum, r) => sum + r.amountAed, 0)

    expect(sumFor('Verified')).toBe(540000)
    expect(sumFor('Potentially Affected')).toBe(210000)
    expect(sumFor('Excluded / In Transit')).toBe(70000)
    expect(sumFor('Verified') + sumFor('Potentially Affected')).toBe(750000)
    expect(sumFor('Previously Missing')).toBe(0)
    expect(rows.find((r) => r.supportingRef === 'TR-721')?.amountAed).toBe(60000)
    expect(rows.find((r) => r.supportingRef === 'SHP-88')?.amountAed).toBe(10000)
  })

  it('resolves complete Evidence Passports for every key fire and audit reference', () => {
    const run = makeRun()
    const keys = [
      'TR-721',
      'SHP-88',
      'GRN-412',
      'POD-88',
      'INV-011',
      'INV-012',
      'INV-013',
      'INV-014',
      'GRN-99',
      'TR-499',
      'SHP-41',
      'C-03-04',
      'QC-01-02',
      'QC-BT17',
    ]

    for (const ref of keys) {
      const passport = buildEvidencePassport(run, ref)
      expect(passport, `missing passport for ${ref}`).not.toBeNull()
      expect(passport!.purchaseInvoiceId.length).toBeGreaterThan(0)
      expect(passport!.clientOwner.length).toBeGreaterThan(0)
      expect(passport!.operator).toBe('GulfLink Logistics')
      expect(passport!.receivingConfirmation.length).toBeGreaterThan(0)
      expect(passport!.transferHistory.length).toBeGreaterThan(0)
      expect(passport!.inspectionRecord.length).toBeGreaterThan(0)
      expect(passport!.latestVerifiedLocation.length).toBeGreaterThan(0)
      expect(passport!.sourceRefs.length).toBeGreaterThan(0)
    }

    expect(buildEvidencePassport(run, 'TR-721')).toMatchObject({
      purchaseInvoiceId: 'INV-011',
      clientOwner: 'Client A',
      operator: 'GulfLink Logistics',
      statusBadge: 'Excluded / In Transit',
    })
    expect(buildEvidencePassport(run, 'QC-01-02')).toMatchObject({
      key: 'QC-BT17',
      site: 'WH-02',
      location: 'QC-01-02',
      statusBadge: 'Quality Hold',
    })
    expect(buildEvidencePassport(run, 'C-03-04')).toMatchObject({
      key: 'CNT-22',
      site: 'WH-02',
      location: 'C-03-04',
      statusBadge: 'Previously Missing',
    })
    expect(buildEvidencePassport(run, 'UNKNOWN-999')).toBeNull()
  })
})

describe('standalone HTML and Markdown evidence reports', () => {
  it('generates printable Dune-styled HTML with reconciliation, readiness, 3PL notes, and disclaimer', () => {
    const html = buildEvidenceReportHtml(makeRun())
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).toContain('WH-04 · 10:29 AM pre-alarm')
    expect(html).toContain('AED 820,000')
    expect(html).toContain('AED 750,000')
    expect(html).toContain('TR-721')
    expect(html).toContain('SHP-88')
    expect(html).toContain('GRN-412')
    expect(html).toContain('POD-88')
    expect(html).toContain('GulfLink Logistics')
    expect(html).toContain('Client A')
    expect(html).toContain('Client B')
    expect(html).toContain('Network Record Readiness')
    expect(html).toContain('WH-04 physical survey pending')
    expect(html).toContain('Transfer reconciliation · WH-04 &amp; WH-02')
    expect(html).toContain('Verified')
    expect(html).toContain('Excluded / In Transit')
    expect(html).toContain('Previously Missing')
    expect(html).toContain('Potentially Affected')
    expect(html).toContain(EVIDENCE_READINESS_DISCLAIMER)
    expect(html).toContain('#442C1B')
    expect(html).toContain('#CC9E4C')
    expect(html).toContain('#6B2717')
    expect(html).not.toMatch(/Autonomous/i)
    expect(html).not.toMatch(/emerald|cyan|neon|#[0-9a-f]{2}ff[0-9a-f]{2}/i)
  })

  it('escapes untrusted dynamic text in HTML output', () => {
    const xssRun = makeRun({
      exercise: {
        ...makeRun().exercise,
        operator: '<script>alert(1)</script> GulfLink',
      },
    })
    const html = buildEvidenceReportHtml(xssRun)
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })

  it('generates clean Markdown report with identical core sections and disclaimer', () => {
    const md = buildEvidenceReportMarkdown(makeRun())
    expect(md).toContain('WH-04 · 10:29 AM pre-alarm')
    expect(md).toContain('AED 820,000')
    expect(md).toContain('AED 750,000')
    expect(md).toContain('TR-721')
    expect(md).toContain('SHP-88')
    expect(md).toContain('GulfLink Logistics')
    expect(md).toContain('Client A, Client B')
    expect(md).toContain(EVIDENCE_READINESS_DISCLAIMER)
    expect(md).toContain('## Reverse Investigation Categories')
    expect(md).toContain('## Network Record Readiness')
  })
})
