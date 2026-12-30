import { describe, expect, it } from 'vitest'
import drill from '../../backend/app/warehouse/data/drill.json'
import routes from './roadRoutes.json'

describe('bundled Dubai driving routes', () => {
  const sites = new Map(drill.sites.map(site => [site.id, site.position]))
  it('covers every destination from both exercise origins', () => {
    const pairs = [drill.fire_site, drill.count_site].flatMap(from =>
      drill.sites.filter(site => site.id !== from).map(site => from + '_' + site.id))
    expect(Object.keys(routes).sort()).toEqual(pairs.sort())
    expect(JSON.stringify(routes).length).toBeLessThan(50_000)
  })

  it.each(Object.entries(routes))('%s follows roads across Dubai', (key, route) => {
    const { coordinates: points, distanceKm, durationMin, primaryCorridor } = route
    expect(points.length).toBeGreaterThanOrEqual(10)
    expect(points.length).toBeLessThanOrEqual(120)
    expect(distanceKm).toBeGreaterThan(0)
    expect(durationMin).toBeGreaterThan(0)
    expect(primaryCorridor.trim()).not.toBe('')
    expect(points.every(([lat, lng]) => lat > 24.8 && lat < 25.4 && lng > 54.9 && lng < 55.6)).toBe(true)
    const km = (a: number[], b: number[]) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 100.8)
    const [from, to] = key.split('_')
    expect(km(points[0], sites.get(from)!)).toBeLessThan(0.2)
    // OSRM snapped the Dubai South seed point 1.4 km from the simulated site.
    expect(km(points[points.length - 1], sites.get(to)!)).toBeLessThan(to === 'WH-01' ? 1.6 : 0.2)
    const length = points.slice(1).reduce((total, p, i) => total + km(p, points[i]), 0)
    expect(Math.abs(length / distanceKm - 1)).toBeLessThan(0.02)
    // A single quadratic arc cannot make both left and right turns.
    const bends = points.slice(2).map(([lat, lng], i) => {
      const [x, y] = points[i], [u, v] = points[i + 1]
      return (u - x) * (lng - v) - (v - y) * (lat - u)
    })
    expect(Math.min(...bends)).toBeLessThan(-1e-8)
    expect(Math.max(...bends)).toBeGreaterThan(1e-8)
  })
})
