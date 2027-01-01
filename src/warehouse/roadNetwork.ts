import { type Run, siteFor } from './client'
import { getSiteRecoveryConstraint } from './compliance'
import { inbound } from './twinData'
import roads from './roadRoutes.json'

// Offline OSRM driving routes on OpenStreetMap data (ODbL). Source positions come
// from drill.json. Simplification retains road endpoints and the largest bends.
// OSRM returns lon/lat. The committed paths are already in Leaflet lat/lon order.
type Corridor = { coordinates: number[][]; distanceKm: number; durationMin: number; primaryCorridor: string }
const corridors: Record<string, Corridor> = roads

export function roadLinks(run: Run, inventory: boolean, preview = '') {
  const origin = siteFor(run, inventory ? run.exercise.count_site : run.exercise.fire_site)
  const c = run.incident
  return run.sites.flatMap(site => {
    const road = corridors[origin.id + '_' + site.id]
    if (!road) return []
    const orders = inventory ? 0 : c ? c.paused||c.rejected?0:Math.max(0,(c.allocation[site.id]??0)-(run.completed?.[site.id]??0)) : site.capacity
    // The count ledger can confirm a receipt without specifying its destination.
    // Never assign such receipts to a partner from a route preview.
    const transfers = inventory
      ? run.stock.matches.filter(m => m.event === 'late_transfer' &&
          m.proof.toUpperCase().match(/\bWH-\d{2}\b/g)?.includes(site.id)).map(m => m.ref)
      : inbound(run, site.id).map(m => m.ref)
    const kind = transfers.length ? 'transfer' : orders ? 'allocation' : 'preview'
    if (kind === 'preview' && preview !== site.id) return []
    const state = !c ? 'available' : c.approved ? 'approved' : 'proposed'
    const detail = [
      kind === 'preview' && 'Preview only',
      transfers.length > 0 && transfers.join(', ') + (inventory ? ' · verified' : ' · pre-alarm'),
      orders > 0 && orders + ' orders/day ' + state,
      getSiteRecoveryConstraint(origin, site).customsRequired && 'JAFZA Customs',
    ].filter(Boolean).join(' · ')
    return [{ origin, site, road, kind, detail }]
  })
}
