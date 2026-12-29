import { money, units, type Entry, type Run, type Site, type WarehouseItem } from './client'

export type WarehouseMeta = {
  jurisdiction: string
  storageClass: string
}

const DEFAULT_META: WarehouseMeta = {
  jurisdiction: 'Mainland Dubai',
  storageClass: 'Electronics / General',
}

export const WAREHOUSE_METADATA: Record<string, WarehouseMeta> = {
  'WH-01': { jurisdiction: 'Mainland Dubai', storageClass: 'Electronics / General' },
  'WH-02': { jurisdiction: 'Mainland Dubai', storageClass: 'Electronics / General' },
  'WH-03': { jurisdiction: 'Mainland Dubai', storageClass: 'Electronics / General' },
  'WH-04': { jurisdiction: 'Mainland Dubai', storageClass: 'Electronics / General' },
  'WH-05': { jurisdiction: 'Free Zone (JAFZA)', storageClass: 'Electronics / General' },
  'WH-06': { jurisdiction: 'Mainland Dubai', storageClass: 'Cold-Partition' },
  'WH-07': { jurisdiction: 'Mainland Dubai', storageClass: 'Electronics / General' },
  'WH-08': { jurisdiction: 'Mainland Dubai', storageClass: 'Bulk Containment' },
  'WH-09': { jurisdiction: 'Mainland Dubai', storageClass: 'Electronics / General' },
  'WH-10': { jurisdiction: 'Free Zone (JAFZA)', storageClass: 'Electronics / General' },
}

export function getWarehouseMeta(
  site: Pick<Site, 'id' | 'jurisdiction' | 'storage_class'>
): WarehouseMeta {
  const fallback = WAREHOUSE_METADATA[site.id] ?? DEFAULT_META
  const jurisdiction = site.jurisdiction?.trim() || fallback.jurisdiction
  const storageClass = site.storage_class?.trim() || fallback.storageClass
  return { jurisdiction, storageClass }
}

export type SiteRecoveryConstraint = {
  customsRequired: boolean
  incompatible: boolean
  badge: string | null
  reason: string
  jurisdiction: string
  storageClass: string
}

const isFreeZone = (jurisdiction: string) => /jafza|free zone/i.test(jurisdiction)
const isMainland = (jurisdiction: string) => /mainland/i.test(jurisdiction)

export const CUSTOMS_BADGE_LABEL = 'Customs clearance required (JAFZA → Mainland)'

export function getSiteRecoveryConstraint(
  originSite: Site,
  targetSite: Site
): SiteRecoveryConstraint {
  const origin = getWarehouseMeta(originSite)
  const target = getWarehouseMeta(targetSite)
  const customsRequired =
    (isMainland(origin.jurisdiction) && isFreeZone(target.jurisdiction)) ||
    (isFreeZone(origin.jurisdiction) && isMainland(target.jurisdiction))
  const incompatible = target.storageClass !== 'Electronics / General'

  if (incompatible) {
    const reason = customsRequired
      ? `${targetSite.id} uses ${target.storageClass} storage (incompatible with ${origin.storageClass}) and crosses the ${origin.jurisdiction} / ${target.jurisdiction} customs boundary.`
      : `${targetSite.id} uses ${target.storageClass} storage, which is incompatible with ${origin.storageClass} overflow from ${originSite.id}.`
    return {
      customsRequired,
      incompatible: true,
      badge: `Excluded · Incompatible storage (${target.storageClass})`,
      reason,
      jurisdiction: target.jurisdiction,
      storageClass: target.storageClass,
    }
  }

  if (customsRequired) {
    return {
      customsRequired: true,
      incompatible: false,
      badge: CUSTOMS_BADGE_LABEL,
      reason: `Routing between ${origin.jurisdiction} (${originSite.id}) and ${target.jurisdiction} (${targetSite.id}) requires JAFZA / Mainland customs clearance documentation.`,
      jurisdiction: target.jurisdiction,
      storageClass: target.storageClass,
    }
  }

  return {
    customsRequired: false,
    incompatible: false,
    badge: null,
    reason: `Same jurisdiction (${target.jurisdiction}) and compatible ${target.storageClass} storage.`,
    jurisdiction: target.jurisdiction,
    storageClass: target.storageClass,
  }
}

export function getIncompatibleSites(
  originSite: Site,
  sites: Site[]
): { site: Site; constraint: SiteRecoveryConstraint }[] {
  return sites
    .filter((site) => site.id !== originSite.id)
    .map((site) => ({ site, constraint: getSiteRecoveryConstraint(originSite, site) }))
    .filter((entry) => entry.constraint.incompatible)
}

export const CLOSURE_DURATIONS = [1, 3, 7, 15] as const
export type ClosureDurationDays = (typeof CLOSURE_DURATIONS)[number]

export type SurvivalProjection = {
  durationDays: ClosureDurationDays
  dailyShortfall: number
  accumulatedBacklog: number
  backlogLimit: number
  breachesThreshold: boolean
  /** Positive when remaining headroom under limit, zero at limit, negative when exceeding limit. */
  headroomOrExcess: number
  statusLabel: string
}

export function computeSurvivalProjection(
  backlogLimit: number,
  dailyShortfall: number,
  durationDays: ClosureDurationDays
): SurvivalProjection {
  const safeLimit = Math.max(0, backlogLimit)
  const safeShortfall = Math.max(0, dailyShortfall)
  const accumulatedBacklog = safeShortfall * durationDays
  const headroomOrExcess = safeLimit - accumulatedBacklog
  const breachesThreshold = accumulatedBacklog > safeLimit

  let statusLabel: string
  if (safeShortfall === 0) {
    statusLabel = 'No backlog growth'
  } else if (breachesThreshold) {
    statusLabel = 'Breaches threshold'
  } else if (accumulatedBacklog === safeLimit) {
    statusLabel = 'At threshold'
  } else {
    statusLabel = 'Within threshold'
  }

  return {
    durationDays,
    dailyShortfall: safeShortfall,
    accumulatedBacklog,
    backlogLimit: safeLimit,
    breachesThreshold,
    headroomOrExcess,
    statusLabel,
  }
}

export const EVIDENCE_READINESS_DISCLAIMER =
  'Organizes supporting evidence for independent adjuster assessment; does not guarantee insurance payout.'

export type EvidenceReadinessMetric = {
  key: 'invoice' | 'ownership' | 'transfer' | 'physical'
  label: string
  pct: number
  verifiedCount: number
  totalCount: number
  detail: string
}

export type EvidenceReadiness = {
  invoiceMatchingPct: number
  ownershipVerificationPct: number
  transferReconciliationPct: number
  physicalCountVerificationPct: number
  overallPct: number
  metrics: EvidenceReadinessMetric[]
  disclaimer: string
}

const pct = (verified: number, total: number) =>
  total > 0 ? Math.max(0, Math.min(100, Math.round((verified / total) * 100))) : 0

function stockLines(run: Run): WarehouseItem[] {
  return run.incident?.stock ?? run.exercise.opening_stock ?? []
}

function uniqueOwners(run: Run): string[] {
  return Array.from(
    new Set(
      stockLines(run)
        .map((row) => row.owner?.trim())
        .filter((owner): owner is string => Boolean(owner) && !/^(unknown|unassigned|n\/a)$/i.test(owner))
    )
  )
}

export function computeEvidenceReadiness(run: Run): EvidenceReadiness {
  const rows = stockLines(run)
  const totalLines = rows.length
  const invoiceMatched = rows.filter((row) => Boolean(row.invoice?.trim())).length
  const ownerVerified = rows.filter(
    (row) => Boolean(row.owner?.trim()) && !/^(unknown|unassigned|n\/a)$/i.test(row.owner.trim())
  ).length
  const owners = uniqueOwners(run)

  const confirmedFireMoves = (run.incident?.stock ?? []).reduce(
    (sum, row) => sum + row.movements.filter((m) => Boolean(m.proof?.trim())).length,
    0
  )
  const disputedFireMoves = run.incident?.disputed?.length ?? 0
  const matchedCountMoves = run.reviewed ? run.stock.matches.length : 0
  const conflictedCountMoves = run.reviewed ? run.stock.conflicts.length : 0
  const verifiedMoves = confirmedFireMoves + matchedCountMoves
  const totalMoves = verifiedMoves + disputedFireMoves + conflictedCountMoves

  const absGap = Math.abs(run.stock.gap)
  const absRemaining = Math.abs(run.stock.remaining)
  const held = run.stock.held ?? 0
  let physicalVerified = 0
  let physicalTotal = absGap || 1
  let physicalPct = 0
  let physicalDetail = ''

  if (!run.reviewed) {
    if (absGap === 0 && !run.stock.conflicts.length) {
      physicalVerified = 1
      physicalTotal = 1
      physicalPct = 100
      physicalDetail = `${run.exercise.count_site} count matches expected ledger; ${run.exercise.fire_site} damage survey pending clearance`
    } else {
      physicalVerified = 0
      physicalTotal = absGap
      physicalPct = 0
      physicalDetail = `${run.exercise.count_site} count review pending (${units(absGap)} units gap); ${run.exercise.fire_site} damage survey pending clearance`
    }
  } else if (absGap === 0) {
    physicalVerified = run.stock.conflicts.length ? 0 : 1
    physicalTotal = 1
    physicalPct = run.stock.conflicts.length ? 50 : 100
    physicalDetail = run.stock.conflicts.length
      ? `${run.exercise.count_site} count matches, ${run.stock.conflicts.length} conflict(s) open`
      : `${run.exercise.count_site} count reconciled; ${run.exercise.fire_site} damage survey pending clearance`
  } else {
    physicalVerified = Math.max(0, absGap - absRemaining)
    physicalTotal = absGap
    physicalPct = pct(physicalVerified, physicalTotal)
    physicalDetail = `${units(physicalVerified)} of ${units(absGap)} variance units reconciled · ${units(absRemaining)} unresolved${held ? ` · ${units(held)} on quality hold` : ''}`
  }

  const invoiceMatchingPct = pct(invoiceMatched, totalLines)
  const ownershipVerificationPct = pct(ownerVerified, totalLines)
  const transferReconciliationPct = pct(verifiedMoves, totalMoves)
  const physicalCountVerificationPct = physicalPct
  const overallPct = Math.round(
    (invoiceMatchingPct +
      ownershipVerificationPct +
      transferReconciliationPct +
      physicalCountVerificationPct) /
      4
  )

  const metrics: EvidenceReadinessMetric[] = [
    {
      key: 'invoice',
      label: 'Invoice matching',
      pct: invoiceMatchingPct,
      verifiedCount: invoiceMatched,
      totalCount: totalLines,
      detail: totalLines
        ? `${invoiceMatched} of ${totalLines} stock lines linked to purchase invoices`
        : 'No opening stock lines supplied',
    },
    {
      key: 'ownership',
      label: 'Ownership verification',
      pct: ownershipVerificationPct,
      verifiedCount: ownerVerified,
      totalCount: totalLines,
      detail: totalLines
        ? `${ownerVerified} of ${totalLines} stock lines separated under 3PL clients${owners.length ? ` (${owners.join(', ')})` : ''} vs operator ${run.exercise.operator}`
        : `No client ownership records supplied for operator ${run.exercise.operator}`,
    },
    {
      key: 'transfer',
      label: 'Transfer reconciliation',
      pct: transferReconciliationPct,
      verifiedCount: verifiedMoves,
      totalCount: totalMoves,
      detail: totalMoves
        ? `${verifiedMoves} of ${totalMoves} movements corroborated with unique proofs${disputedFireMoves + conflictedCountMoves ? ` · ${disputedFireMoves + conflictedCountMoves} disputed/conflicting` : ''}`
        : 'No movements reconciled yet',
    },
    {
      key: 'physical',
      label: 'Physical count verification',
      pct: physicalCountVerificationPct,
      verifiedCount: physicalVerified,
      totalCount: physicalTotal,
      detail: physicalDetail,
    },
  ]

  return {
    invoiceMatchingPct,
    ownershipVerificationPct,
    transferReconciliationPct,
    physicalCountVerificationPct,
    overallPct,
    metrics,
    disclaimer: EVIDENCE_READINESS_DISCLAIMER,
  }
}

export const PRE_ALARM_SNAPSHOT_LABEL = 'WH-04 Snapshot · 10:29 AM (1 min pre-alarm)'

function subtractOneMinuteLabel(alarm?: string): string | null {
  if (!alarm) return null
  const match = alarm.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (Number.isNaN(hours) || Number.isNaN(minutes) || hours > 23 || minutes > 59) return null
  const total = (hours * 60 + minutes - 1 + 1440) % 1440
  const hh24 = Math.floor(total / 60)
  const mm = total % 60
  const period = hh24 >= 12 ? 'PM' : 'AM'
  const hh12 = hh24 % 12 || 12
  return `${String(hh12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${period}`
}

/** Returns the pre-alarm snapshot label (defaults to 10:30 GST → 10:29 AM for WH-04). */
export function formatPreAlarmLabel(fireSite: string, alarm?: string): string {
  if (fireSite === 'WH-04' && (!alarm || alarm === '10:30')) {
    return PRE_ALARM_SNAPSHOT_LABEL
  }
  const time = subtractOneMinuteLabel(alarm)
  return time
    ? `${fireSite} Snapshot · ${time} (1 min pre-alarm)`
    : `${fireSite} Snapshot · Pre-alarm`
}

export type AuditCategory =
  | 'Verified'
  | 'Excluded / In Transit'
  | 'Previously Missing'
  | 'Potentially Affected'

export type ReverseInvestigationRow = {
  id: string
  category: AuditCategory
  site: string
  sku: string
  item: string
  invoice: string
  owner: string
  operator: string
  location: string
  units: number
  amountAed: number
  supportingRef: string
  secondaryRefs: string[]
  reason: string
}

export function buildReverseInvestigationRows(run: Run): ReverseInvestigationRow[] {
  const rows: ReverseInvestigationRow[] = []
  const operator = run.exercise.operator
  const fireSite = run.exercise.fire_site
  const alarmZone = run.exercise.alarm_zone
  const incident = run.incident

  if (incident) {
    for (const line of incident.stock) {
      const zone = line.location?.split('-')[0] ?? ''
      const inAlarmZone = Boolean(alarmZone && zone === alarmZone)
      if (line.remaining > 0) {
        rows.push({
          id: `${line.sku}-remaining`,
          category: inAlarmZone ? 'Potentially Affected' : 'Verified',
          site: incident.site,
          sku: line.sku,
          item: line.item,
          invoice: line.invoice,
          owner: line.owner,
          operator,
          location: line.location ?? 'Unassigned',
          units: line.remaining,
          amountAed: line.amount,
          supportingRef: line.invoice,
          secondaryRefs: line.location ? [line.location] : [],
          reason: inAlarmZone
            ? `Inside reported alarm Zone ${alarmZone}; retained in exposure pending post-clearance physical survey.`
            : `Verified on ledger outside reported alarm Zone ${alarmZone || 'area'}; physical damage remains unverified until clearance.`,
        })
      }

      for (const mv of line.movements) {
        rows.push({
          id: `${line.sku}-${mv.ref}`,
          category: 'Excluded / In Transit',
          site: incident.site,
          sku: line.sku,
          item: line.item,
          invoice: line.invoice,
          owner: line.owner,
          operator,
          location: line.location ?? 'Unassigned',
          units: mv.units,
          amountAed: mv.units * line.unit_cost,
          supportingRef: mv.ref,
          secondaryRefs: [mv.proof, line.invoice, ...(line.location ? [line.location] : [])],
          reason: `Confirmed pre-alarm exit at ${mv.time} GST (${mv.proof}); excluded from exposure.`,
        })
      }
    }

    for (const disputedRef of incident.disputed ?? []) {
      rows.push({
        id: `disputed-${disputedRef}`,
        category: 'Potentially Affected',
        site: incident.site,
        sku: 'UNCONFIRMED',
        item: 'Disputed movement',
        invoice: 'Pending',
        owner: 'Unconfirmed',
        operator,
        location: 'Unassigned',
        units: 0,
        amountAed: 0,
        supportingRef: disputedRef,
        secondaryRefs: [],
        reason: 'No unique matching pre-alarm proof; retained in exposure until corroborated.',
      })
    }
  } else {
    for (const line of run.exercise.opening_stock ?? []) {
      const zone = line.location?.split('-')[0] ?? ''
      const inAlarmZone = Boolean(alarmZone && zone === alarmZone)
      rows.push({
        id: `${line.sku}-opening`,
        category: inAlarmZone ? 'Potentially Affected' : 'Verified',
        site: fireSite,
        sku: line.sku,
        item: line.item,
        invoice: line.invoice,
        owner: line.owner,
        operator,
        location: line.location ?? 'Unassigned',
        units: line.units,
        amountAed: line.units * line.unit_cost,
        supportingRef: line.invoice,
        secondaryRefs: line.location ? [line.location] : [],
        reason: `Opening ledger record prior to incident activation (${line.invoice}).`,
      })
    }
  }

  const countRecord = run.records.find((r) => r.event === 'count')
  const unresolved = Math.abs(run.reviewed ? run.stock.remaining : run.stock.gap)
  if (unresolved > 0) {
    const holdRefs = (run.stock.holds ?? []).map((h) => h.ref)
    rows.push({
      id: `variance-${run.stock.sku}`,
      category: 'Previously Missing',
      site: run.exercise.count_site,
      sku: run.stock.sku,
      item: 'Unresolved count variance',
      invoice: 'Separate count ledger',
      owner: 'Separate 3PL count exercise',
      operator,
      location: countRecord?.location ?? 'Not supplied',
      units: unresolved,
      amountAed: 0,
      supportingRef: countRecord?.location ?? countRecord?.reference ?? run.stock.sku,
      secondaryRefs: [
        ...(countRecord?.reference ? [countRecord.reference] : []),
        ...holdRefs,
      ],
      reason: run.reviewed
        ? `${run.exercise.count_site} variance remains ${units(unresolved)} units unresolved after receipt matching (separate from ${fireSite} AED valuation).`
        : `${run.exercise.count_site} prior count shows ${units(unresolved)} units difference awaiting review (separate from ${fireSite} AED valuation).`,
    })
  }

  for (const conflictRef of run.stock.conflicts) {
    rows.push({
      id: `conflict-${conflictRef}`,
      category: 'Previously Missing',
      site: run.exercise.count_site,
      sku: run.stock.sku,
      item: 'Conflicting movement evidence',
      invoice: 'Separate count ledger',
      owner: 'Separate 3PL count exercise',
      operator,
      location: countRecord?.location ?? 'Not supplied',
      units: 0,
      amountAed: 0,
      supportingRef: conflictRef,
      secondaryRefs: countRecord?.location ? [countRecord.location] : [],
      reason: `Conflicting or missing confirmation for ${conflictRef} at ${run.exercise.count_site}.`,
    })
  }

  return rows
}

export type EvidencePassport = {
  key: string
  title: string
  site: string
  location: string
  purchaseInvoiceId: string
  clientOwner: string
  operator: string
  receivingConfirmation: string
  transferHistory: string[]
  inspectionRecord: string
  latestVerifiedLocation: string
  statusBadge: AuditCategory | 'Quality Hold' | 'Count Record' | 'Disputed'
  sourceRefs: string[]
}

function proofMentions(text: string, token: string): boolean {
  const hay = text.trim().toUpperCase()
  const needle = token.trim().toUpperCase()
  if (!needle) return false
  if (hay === needle) return true
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^A-Z0-9-])${escaped}([^A-Z0-9-]|$)`, 'i').test(hay)
}

function destinationLabel(run: Run, proof: string): string {
  const code = proof.toUpperCase().match(/\bWH-\d{2}\b/)?.[0]
  if (code) {
    const matchedSite = run.sites.find((s) => s.id === code)
    return matchedSite ? `${matchedSite.id} · ${matchedSite.name}` : code
  }
  if (/carrier|pickup|dispatch|pod/i.test(proof)) {
    return `In transit · ${proof}`
  }
  return proof
}

function linkedEntryFor(run: Run, record: Entry): Entry | undefined {
  return run.records.find(
    (candidate) =>
      candidate.reference !== record.reference &&
      ((record.match && candidate.reference === record.match) ||
        (candidate.match && candidate.match === record.reference))
  )
}

function uniqueStrings(items: (string | undefined)[]): string[] {
  return Array.from(new Set(items.filter((item): item is string => Boolean(item && item.trim()))))
}

export function buildEvidencePassport(run: Run, refOrLocation: string): EvidencePassport | null {
  const query = refOrLocation.trim()
  if (!query) return null
  const upper = query.toUpperCase()
  const operator = run.exercise.operator
  const fireSite = run.exercise.fire_site
  const countSite = run.exercise.count_site
  const alarmZone = run.exercise.alarm_zone
  const incident = run.incident

  // 1. Check incident / opening stock movements, invoices, SKUs, and bin locations.
  const incidentRows = incident?.stock ?? []
  for (const row of incidentRows) {
    for (const mv of row.movements) {
      if (mv.ref.toUpperCase() === upper || proofMentions(mv.proof, upper)) {
        const dest = destinationLabel(run, mv.proof)
        const docCode = mv.proof.match(/\b(?:GRN|POD|DN|TR|SHP)-\d+\b/i)?.[0]
        return {
          key: mv.ref,
          title: `${row.item} · ${mv.ref}`,
          site: incident?.site ?? fireSite,
          location: row.location ?? 'Unassigned',
          purchaseInvoiceId: row.invoice,
          clientOwner: row.owner,
          operator,
          receivingConfirmation: mv.confirmed_at
            ? `${mv.proof} · ${mv.confirmed_at} GST`
            : mv.proof,
          transferHistory: [
            `${mv.time} GST · ${mv.ref} · ${units(mv.units)} units (${row.sku}) moved out of ${incident?.site ?? fireSite}`,
            `${mv.confirmed_at ? mv.confirmed_at + ' GST' : 'Confirmed pre-alarm'} · ${mv.proof}`,
          ],
          inspectionRecord: `Verified pre-alarm exit (${mv.ref}); excluded from ${incident?.site ?? fireSite} exposure (${money(mv.units * row.unit_cost)}).`,
          latestVerifiedLocation: docCode ? `${dest} (${docCode})` : dest,
          statusBadge: 'Excluded / In Transit',
          sourceRefs: uniqueStrings([mv.ref, docCode, mv.proof, row.invoice, row.location]),
        }
      }
    }
  }

  for (const row of stockLines(run)) {
    if (
      row.invoice.toUpperCase() === upper ||
      row.sku.toUpperCase() === upper ||
      (row.location && row.location.toUpperCase() === upper)
    ) {
      const incidentRow = incidentRows.find((item) => item.sku === row.sku)
      const movements = incidentRow?.movements ?? []
      const remaining = incidentRow?.remaining ?? row.units
      const zone = row.location?.split('-')[0] ?? ''
      const inAlarmZone = Boolean(incident && alarmZone && zone === alarmZone)
      const receiptSummary = movements.length
        ? movements.map((m) => `${m.ref}: ${m.proof}${m.confirmed_at ? ' (' + m.confirmed_at + ' GST)' : ''}`).join(' · ')
        : `Opening ledger receipt at ${fireSite}${row.location ? ' bin ' + row.location : ''}`
      const history = movements.length
        ? movements.map((m) => `${m.time} GST · ${m.ref} · −${units(m.units)} units · ${m.proof}`)
        : ['No outbound pre-alarm movements recorded']
      const statusBadge: AuditCategory = inAlarmZone ? 'Potentially Affected' : 'Verified'
      const fireSiteObj = run.sites.find((s) => s.id === fireSite)
      return {
        key: row.invoice,
        title: `${row.item} (${row.sku})`,
        site: fireSite,
        location: row.location ?? 'Unassigned',
        purchaseInvoiceId: row.invoice,
        clientOwner: row.owner,
        operator,
        receivingConfirmation: receiptSummary,
        transferHistory: history,
        inspectionRecord: inAlarmZone
          ? `Inside reported alarm Zone ${alarmZone}; post-clearance physical damage inspection pending.`
          : `Outside reported alarm Zone ${alarmZone || 'area'}; ${units(remaining)} units retained pending post-clearance verification.`,
        latestVerifiedLocation: `${fireSite}${fireSiteObj ? ' · ' + fireSiteObj.name : ''}${row.location ? ' · Bin ' + row.location : ''}`,
        statusBadge,
        sourceRefs: uniqueStrings([
          row.invoice,
          row.sku,
          row.location,
          ...movements.flatMap((m) => [m.ref, m.proof]),
        ]),
      }
    }
  }

  // 2. Check disputed fire-site movement references.
  const disputed = incident?.disputed?.find((ref) => ref.toUpperCase() === upper)
  if (disputed) {
    return {
      key: disputed,
      title: `Disputed movement · ${disputed}`,
      site: incident?.site ?? fireSite,
      location: 'Unassigned',
      purchaseInvoiceId: 'Pending invoice link',
      clientOwner: 'Unconfirmed',
      operator,
      receivingConfirmation: 'No unique matching pre-alarm confirmation on file',
      transferHistory: [`${disputed} · Unconfirmed movement retained in exposure`],
      inspectionRecord: 'Disputed record — requires original dispatch and receiving documentation.',
      latestVerifiedLocation: `${incident?.site ?? fireSite} (retained in exposure)`,
      statusBadge: 'Disputed',
      sourceRefs: [disputed],
    }
  }

  // 3. Check count-site records (matches GRN-99, TR-499, SHP-41, POD-41, CNT-22, C-03-04, QC-BT17, QC-01-02, etc.).
  const matchedEntry =
    run.records.find((r) => r.reference.toUpperCase() === upper) ??
    run.records.find((r) => r.location && r.location.toUpperCase() === upper)

  if (matchedEntry) {
    const linked = linkedEntryFor(run, matchedEntry)
    const countEntry = run.records.find((r) => r.event === 'count')
    const holdEntries = run.records.filter((r) => r.event === 'inspection_fail')
    const countSiteObj = run.sites.find((s) => s.id === countSite)
    const siteLabel = `${countSite}${countSiteObj ? ' · ' + countSiteObj.name : ''}`
    const isHold = matchedEntry.event === 'inspection_fail'
    const isCount = matchedEntry.event === 'count'
    const isLateMove =
      matchedEntry.event === 'late_transfer' ||
      matchedEntry.event === 'transfer_receipt' ||
      matchedEntry.event === 'late_dispatch' ||
      matchedEntry.event === 'delivery_receipt'
    const isReceipt =
      matchedEntry.event === 'transfer_receipt' ||
      matchedEntry.event === 'delivery_receipt' ||
      matchedEntry.event === 'receipt'
    const unresolved = Math.abs(run.reviewed ? run.stock.remaining : run.stock.gap)

    const location = matchedEntry.location || countEntry?.location || 'Not supplied'
    const receivingConfirmation = isReceipt
      ? `${matchedEntry.reference} · ${matchedEntry.event.replace(/_/g, ' ')} (${units(matchedEntry.units)} units)${linked ? ` matching ${linked.reference}` : ''}`
      : linked && (linked.event === 'transfer_receipt' || linked.event === 'delivery_receipt')
        ? `${linked.reference} · ${linked.event.replace(/_/g, ' ')} (${units(linked.units)} units) matching ${matchedEntry.reference}`
        : isHold
          ? `Held within ${countEntry?.reference ?? 'count'} (${units(matchedEntry.units)} units quarantined)`
          : isCount
            ? `${matchedEntry.reference} physical count sheet (${units(matchedEntry.units)} units counted)`
            : 'No matching receiving confirmation recorded'

    const transferHistory: string[] = []
    if (isLateMove && linked) {
      const originRec = matchedEntry.match ? linked : matchedEntry
      const receiptRec = matchedEntry.match ? matchedEntry : linked
      transferHistory.push(
        `${originRec.reference} · ${originRec.event.replace(/_/g, ' ')} · ${units(originRec.units)} units (${originRec.sku})`,
        `${receiptRec.reference} · ${receiptRec.event.replace(/_/g, ' ')} · ${units(receiptRec.units)} units (matched to ${originRec.reference})`
      )
    } else if (isCount) {
      transferHistory.push(
        `${matchedEntry.reference} · Physical count · ${units(matchedEntry.units)} units (${matchedEntry.sku})`
      )
      for (const m of run.stock.matches) {
        transferHistory.push(`${m.ref} matched to ${m.proof} (${units(m.units)} units · ${m.event.replace(/_/g, ' ')})`)
      }
    } else {
      transferHistory.push(
        `${matchedEntry.reference} · ${matchedEntry.event.replace(/_/g, ' ')} · ${units(matchedEntry.units)} units (${matchedEntry.sku})`
      )
      if (linked) {
        transferHistory.push(
          `${linked.reference} · ${linked.event.replace(/_/g, ' ')} · ${units(linked.units)} units`
        )
      }
    }

    const inspectionRecord = isHold
      ? `Failed inspection · ${matchedEntry.reference} · ${units(matchedEntry.units)} units held at ${matchedEntry.location ?? 'quarantine bin'} (included in physical count).`
      : holdEntries.length
        ? `Quality hold recorded separately: ${holdEntries.map((h) => `${h.reference} (${units(h.units)} units${h.location ? ' at ' + h.location : ''})`).join(', ')}.`
        : run.reviewed
          ? 'Count reviewed; no quality inspection holds recorded.'
          : 'Pending physical count review.'

    const statusBadge: EvidencePassport['statusBadge'] = isHold
      ? 'Quality Hold'
      : isLateMove && linked
        ? 'Excluded / In Transit'
        : isCount
          ? unresolved > 0
            ? 'Previously Missing'
            : 'Verified'
          : 'Count Record'

    return {
      key: matchedEntry.reference,
      title: `${matchedEntry.event.replace(/_/g, ' ')} · ${matchedEntry.reference}`,
      site: countSite,
      location,
      purchaseInvoiceId: 'Separate count ledger (unit-only SKU)',
      clientOwner: `Unassigned (${countSite} 3PL count ledger)`,
      operator,
      receivingConfirmation,
      transferHistory,
      inspectionRecord,
      latestVerifiedLocation: isHold
        ? `${siteLabel} · Quarantine bin ${matchedEntry.location ?? location}`
        : isCount
          ? `${siteLabel} · Bin ${location}`
          : `${siteLabel}${matchedEntry.location ? ' · Bin ' + matchedEntry.location : ''}`,
      statusBadge,
      sourceRefs: uniqueStrings([
        matchedEntry.reference,
        matchedEntry.location,
        linked?.reference,
        linked?.location,
        ...(isCount ? holdEntries.flatMap((h) => [h.reference, h.location]) : []),
      ]),
    }
  }

  return null
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function reportContext(run: Run) {
  const fireSite = run.incident?.site ?? run.exercise.fire_site
  const fireSiteObj = run.sites.find((s) => s.id === fireSite)
  const preAlarmLabel = formatPreAlarmLabel(fireSite, run.exercise.alarm)
  const incident = run.incident
  const original = incident
    ? incident.original
    : (run.exercise.opening_stock ?? []).reduce((sum, r) => sum + r.units * r.unit_cost, 0)
  const value = incident ? incident.value : original
  const excluded = original - value
  const movements = (incident?.stock ?? []).flatMap((line) =>
    line.movements.map((mv) => ({
      sku: line.sku,
      item: line.item,
      invoice: line.invoice,
      owner: line.owner,
      ref: mv.ref,
      proof: mv.proof,
      time: mv.time,
      confirmedAt: mv.confirmed_at,
      units: mv.units,
      amount: mv.units * line.unit_cost,
    }))
  )
  const readiness = computeEvidenceReadiness(run)
  const rows = buildReverseInvestigationRows(run)
  const owners = uniqueOwners(run)
  const sourceRefs = Array.from(
    new Set([
      ...stockLines(run).map((r) => r.invoice),
      ...movements.flatMap((m) => {
        const docCode = m.proof.match(/\b(?:GRN|POD|DN|TR|SHP)-\d+\b/i)?.[0]
        return docCode ? [m.ref, docCode] : [m.ref, m.proof]
      }),
      ...(run.stock.holds ?? []).map((h) => h.ref),
    ])
  )
  const constraints = fireSiteObj
    ? run.sites
        .filter((s) => s.id !== fireSiteObj.id && (s.capacity > 0 || getSiteRecoveryConstraint(fireSiteObj, s).incompatible))
        .map((s) => ({ site: s, constraint: getSiteRecoveryConstraint(fireSiteObj, s) }))
    : []

  return {
    fireSite,
    fireSiteName: fireSiteObj?.name ?? fireSite,
    preAlarmLabel,
    incident,
    original,
    value,
    excluded,
    movements,
    readiness,
    rows,
    owners,
    sourceRefs,
    constraints,
  }
}

export function buildEvidenceReportMarkdown(run: Run): string {
  const ctx = reportContext(run)
  const snapshotBanner = ctx.fireSite === 'WH-04'
    ? 'WH-04 · 10:29 AM pre-alarm'
    : ctx.preAlarmLabel
  const lines: string[] = [
    `# Preliminary Insurance Evidence Report — ${ctx.fireSite} (${ctx.fireSiteName})`,
    '',
    `- **Operator (3PL):** ${run.exercise.operator}`,
    `- **Run ID:** ${run.id}`,
    `- **Incident Snapshot:** ${snapshotBanner} (${ctx.preAlarmLabel})`,
    `- **Reported Alarm:** ${run.exercise.alarm} GST`,
    `- **Recovery Plan Status:** ${ctx.incident ? (ctx.incident.approved ? `Approved v${ctx.incident.version} by ${ctx.incident.approved_by}` : `Proposed v${ctx.incident.version} (pending human approval)`) : 'No active incident plan'}`,
    '',
    `> ${EVIDENCE_READINESS_DISCLAIMER}`,
    '',
    '## Financial Reconciliation',
    '',
    '| Metric | Amount |',
    '| --- | ---: |',
    `| Opening ledger value | ${money(ctx.original)} |`,
    `| Excluded confirmed movements | -${money(ctx.excluded)} |`,
    `| Reconciled preliminary exposure | ${money(ctx.value)} |`,
    '',
  ]

  if (ctx.movements.length) {
    lines.push('### Excluded Pre-Alarm Movements', '')
    for (const mv of ctx.movements) {
      lines.push(
        `- **${mv.ref}** (${mv.sku} ${mv.item}, ${mv.invoice}, ${mv.owner}): ${units(mv.units)} units · -${money(mv.amount)} · Proof: ${mv.proof}${mv.confirmedAt ? ` (${mv.confirmedAt} GST)` : ''}`
      )
    }
    lines.push('')
  }

  lines.push(
    '## Evidence Readiness Breakdown',
    '',
    '| Category | Score | Verified / Total | Detail |',
    '| --- | ---: | ---: | --- |'
  )
  for (const m of ctx.readiness.metrics) {
    lines.push(`| ${m.label} | ${m.pct}% | ${m.verifiedCount}/${m.totalCount} | ${m.detail} |`)
  }
  lines.push(`| **Overall evidence readiness** | **${ctx.readiness.overallPct}%** | — | Weighted equal average across 4 evidence pillars |`, '')
  if (ctx.sourceRefs.length) {
    lines.push(`**Supporting Document References:** ${ctx.sourceRefs.join(', ')}`, '')
  }

  lines.push(
    '## 3PL Ownership Notes',
    '',
    `- **Warehouse Operator (Custodian):** ${run.exercise.operator} (3PL operator does not hold title to client goods).`,
    `- **Client Inventory Owners:** ${ctx.owners.length ? ctx.owners.join(', ') : 'None specified'}. Separate ownership schedules and policy entitlements apply per client agreement.`,
    '',
    '## Reverse Investigation Categories',
    '',
    '| Category | Site | Item / SKU | Invoice | Owner | Units | AED Amount | Supporting Ref | Reason |',
    '| --- | --- | --- | --- | --- | ---: | ---: | --- | --- |'
  )
  for (const r of ctx.rows) {
    lines.push(
      `| ${r.category} | ${r.site} | ${r.item} (${r.sku}) | ${r.invoice} | ${r.owner} | ${units(r.units)} | ${r.amountAed ? money(r.amountAed) : '—'} | ${r.supportingRef} | ${r.reason} |`
    )
  }

  if (ctx.constraints.length) {
    lines.push('', '## Dubai Recovery Jurisdiction & Storage Constraints', '')
    for (const { site, constraint } of ctx.constraints) {
      lines.push(
        `- **${site.id} · ${site.name}** (${constraint.jurisdiction} · ${constraint.storageClass}): ${constraint.badge ?? 'Compatible'}`
      )
    }
  }

  lines.push('', `---`, '', `*${EVIDENCE_READINESS_DISCLAIMER}*`)
  return lines.join('\n')
}

export function buildEvidenceReportHtml(run: Run): string {
  const ctx = reportContext(run)
  const e = escapeHtml

  const movementRows = ctx.movements.length
    ? ctx.movements
        .map(
          (mv) => `<tr>
            <td class="mono">${e(mv.ref)}</td>
            <td>${e(mv.item)} <span class="muted">(${e(mv.sku)})</span></td>
            <td>${e(mv.owner)}</td>
            <td class="mono">${e(mv.invoice)}</td>
            <td class="num">${e(units(mv.units))}</td>
            <td class="num danger">-${e(money(mv.amount))}</td>
            <td>${e(mv.proof)}${mv.confirmedAt ? ` <span class="muted">${e(mv.confirmedAt)} GST</span>` : ''}</td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="7" class="muted">No confirmed pre-alarm exclusions recorded.</td></tr>'

  const readinessBars = ctx.readiness.metrics
    .map(
      (m) => `<div class="meter-row">
        <div class="meter-head"><strong>${e(m.label)}</strong><span class="mono">${m.pct}% (${m.verifiedCount}/${m.totalCount})</span></div>
        <div class="meter-track"><div class="meter-fill${m.pct < 50 ? ' warn' : ''}" style="width:${m.pct}%"></div></div>
        <div class="muted small">${e(m.detail)}</div>
      </div>`
    )
    .join('')

  const categoryClass = (category: AuditCategory) => {
    if (category === 'Verified') return 'badge-verified'
    if (category === 'Excluded / In Transit') return 'badge-excluded'
    if (category === 'Previously Missing') return 'badge-missing'
    return 'badge-affected'
  }

  const auditRows = ctx.rows
    .map(
      (r) => `<tr>
        <td><span class="badge ${categoryClass(r.category)}">${e(r.category)}</span></td>
        <td class="mono">${e(r.site)}</td>
        <td>${e(r.item)}<div class="muted small">${e(r.sku)} · ${e(r.location)}</div></td>
        <td class="mono">${e(r.invoice)}</td>
        <td>${e(r.owner)}</td>
        <td class="num">${e(units(r.units))}</td>
        <td class="num">${r.amountAed ? e(money(r.amountAed)) : '—'}</td>
        <td class="mono">${e(r.supportingRef)}</td>
        <td class="small">${e(r.reason)}</td>
      </tr>`
    )
    .join('')

  const constraintRows = ctx.constraints
    .map(
      ({ site, constraint }) => `<tr>
        <td class="mono">${e(site.id)}</td>
        <td>${e(site.name)}</td>
        <td>${e(constraint.jurisdiction)}</td>
        <td>${e(constraint.storageClass)}</td>
        <td>${constraint.badge ? `<span class="badge ${constraint.incompatible ? 'badge-missing' : 'badge-excluded'}">${e(constraint.badge)}</span>` : '<span class="badge badge-verified">Compatible</span>'}</td>
      </tr>`
    )
    .join('')

  const snapshotBanner = ctx.fireSite === 'WH-04'
    ? 'WH-04 · 10:29 AM pre-alarm'
    : ctx.preAlarmLabel

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>RiskEngine Evidence Report — ${e(ctx.fireSite)}</title>
  <style>
    :root {
      --espresso: #442C1B;
      --sand: #E0D0B6;
      --paper: #F7F1E6;
      --ochre: #CC9E4C;
      --rust: #6B2717;
      --slate: #8B9EA5;
      --border: #C8B493;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      background: var(--paper);
      color: var(--espresso);
      font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .sheet {
      max-width: 1080px;
      margin: 0 auto;
      background: #FCF9F3;
      border: 1px solid var(--border);
      border-radius: 14px;
      overflow: hidden;
      box-shadow: 0 12px 34px rgba(68, 44, 27, 0.14);
    }
    header {
      background: var(--espresso);
      color: var(--sand);
      padding: 22px 28px;
      border-bottom: 4px solid var(--ochre);
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      flex-wrap: wrap;
    }
    header h1 { margin: 4px 0 6px; font-size: 22px; letter-spacing: 0.01em; color: #FCF9F3; }
    .eyebrow { font: 700 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ochre); }
    .pill {
      display: inline-block;
      padding: 5px 10px;
      border-radius: 999px;
      border: 1px solid var(--ochre);
      background: rgba(204, 158, 76, 0.16);
      color: var(--sand);
      font: 700 12px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
      white-space: nowrap;
    }
    main { padding: 24px 28px; display: grid; gap: 20px; }
    section {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px 18px;
      background: #FFFDF8;
    }
    h2 {
      margin: 0 0 12px;
      font-size: 14px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--espresso);
      border-bottom: 1px solid var(--sand);
      padding-bottom: 6px;
    }
    h3 { margin: 14px 0 8px; font-size: 13px; color: var(--espresso); }
    .kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
    .kpi {
      background: var(--sand);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px 14px;
    }
    .kpi small { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #5E402B; font-weight: 700; }
    .kpi strong { font-size: 20px; color: var(--espresso); }
    .kpi.accent strong { color: var(--rust); }
    .disclaimer {
      border-left: 4px solid var(--ochre);
      background: #F4E9D6;
      padding: 10px 14px;
      font-weight: 600;
      border-radius: 0 8px 8px 0;
    }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { text-align: left; padding: 8px 9px; border-bottom: 1px solid var(--sand); vertical-align: top; }
    th { background: #F1E6D2; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #5A3C26; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; white-space: nowrap; }
    .muted { color: #6B5340; }
    .small { font-size: 11.5px; }
    .danger { color: var(--rust); font-weight: 700; }
    .meter-grid { display: grid; gap: 10px; }
    .meter-head { display: flex; justify-content: space-between; margin-bottom: 4px; font-size: 12.5px; }
    .meter-track { height: 10px; border-radius: 999px; background: var(--sand); overflow: hidden; }
    .meter-fill { height: 100%; background: var(--ochre); }
    .meter-fill.warn { background: var(--rust); }
    .badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      white-space: nowrap;
      border: 1px solid transparent;
    }
    .badge-verified { background: #E9E2D4; color: var(--espresso); border-color: var(--border); }
    .badge-excluded { background: #F5E6C8; color: #5E3F0C; border-color: var(--ochre); }
    .badge-missing { background: #F1DFDA; color: var(--rust); border-color: var(--rust); }
    .badge-affected { background: #E5ECEE; color: #31444B; border-color: var(--slate); }
    .refs { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .ref-chip {
      font: 700 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
      padding: 3px 7px;
      border-radius: 6px;
      background: var(--sand);
      border: 1px solid var(--border);
      color: var(--espresso);
    }
    .ownership-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .ownership-card { background: #F6EFE2; border: 1px solid var(--border); border-radius: 8px; padding: 11px 13px; }
    footer {
      padding: 14px 28px 20px;
      border-top: 1px solid var(--sand);
      font-size: 11.5px;
      color: #6B5340;
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
    @media print {
      body { padding: 0; background: #fff; }
      .sheet { box-shadow: none; border: none; border-radius: 0; }
      section { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <header>
      <div>
        <div class="eyebrow">${e(run.exercise.operator)} · Synthetic Exercise · Run ${e(run.id.slice(0, 8))}</div>
        <h1>Preliminary Insurance Evidence Report</h1>
        <div>${e(ctx.fireSite)} · ${e(ctx.fireSiteName)}, Dubai · Reported alarm ${e(run.exercise.alarm)} GST</div>
      </div>
      <div>
        <div class="pill">${e(snapshotBanner)}</div>
        <div style="margin-top:6px;font-size:11px;text-align:right;color:var(--sand);">${e(ctx.preAlarmLabel)}</div>
      </div>
    </header>
    <main>
      <div class="disclaimer">${e(EVIDENCE_READINESS_DISCLAIMER)}</div>

      <section>
        <h2>Financial Reconciliation</h2>
        <div class="kpis">
          <div class="kpi"><small>Opening Ledger Value</small><strong>${e(money(ctx.original))}</strong></div>
          <div class="kpi"><small>Excluded Pre-Alarm Movements</small><strong>-${e(money(ctx.excluded))}</strong></div>
          <div class="kpi accent"><small>Reconciled Exposure</small><strong>${e(money(ctx.value))}</strong></div>
        </div>
        <h3>Confirmed Pre-Alarm Exclusions</h3>
        <table>
          <thead>
            <tr><th>Ref</th><th>Item</th><th>Client Owner</th><th>Invoice</th><th class="num">Units</th><th class="num">Excluded</th><th>Confirmation</th></tr>
          </thead>
          <tbody>${movementRows}</tbody>
        </table>
      </section>

      <section>
        <h2>Evidence Readiness Breakdown · Overall ${ctx.readiness.overallPct}%</h2>
        <div class="meter-grid">
          ${readinessBars}
          <div class="meter-row">
            <div class="meter-head"><strong>Overall evidence readiness</strong><span class="mono">${ctx.readiness.overallPct}%</span></div>
            <div class="meter-track"><div class="meter-fill" style="width:${ctx.readiness.overallPct}%"></div></div>
            <div class="muted small">Equal average of the four deterministic evidence checks above.</div>
          </div>
        </div>
        <h3>Supporting Document References</h3>
        <div class="refs">${ctx.sourceRefs.map((ref) => `<span class="ref-chip">${e(ref)}</span>`).join('')}</div>
      </section>

      <section>
        <h2>3PL Ownership Notes</h2>
        <div class="ownership-grid">
          <div class="ownership-card">
            <div class="eyebrow" style="color:var(--rust);">3PL Warehouse Operator (Custodian)</div>
            <strong>${e(run.exercise.operator)}</strong>
            <div class="muted small">Operates Dubai network facilities and holds custody of goods under service agreements. Does not hold inventory title.</div>
          </div>
          <div class="ownership-card">
            <div class="eyebrow" style="color:var(--espresso);">Client Inventory Owners</div>
            <strong>${e(ctx.owners.length ? ctx.owners.join(', ') : 'Unassigned')}</strong>
            <div class="muted small">Each client owner maintains separate title, purchase invoices, and insurance policy claims schedules.</div>
          </div>
        </div>
      </section>

      <section>
        <h2>Reverse Investigation Categories</h2>
        <table>
          <thead>
            <tr><th>Category</th><th>Site</th><th>Item / Location</th><th>Invoice</th><th>Owner</th><th class="num">Units</th><th class="num">AED Amount</th><th>Doc Ref</th><th>Basis</th></tr>
          </thead>
          <tbody>${auditRows}</tbody>
        </table>
      </section>

      ${ctx.constraints.length ? `<section>
        <h2>Dubai Recovery Jurisdiction &amp; Storage Constraints</h2>
        <table>
          <thead>
            <tr><th>Site</th><th>Facility</th><th>Jurisdiction</th><th>Storage Class</th><th>Constraint</th></tr>
          </thead>
          <tbody>${constraintRows}</tbody>
        </table>
      </section>` : ''}
    </main>
    <footer>
      <span>Simulated dossier · Original invoices, receipts, and post-clearance damage surveys must be verified independently.</span>
      <span>${e(snapshotBanner)}</span>
    </footer>
  </div>
</body>
</html>`
}
