import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { BasemapToggle, installTiles, type BasemapMode } from '../components/Basemap'
import { getMarkerSvgHtml } from '../components/icons/SvgIcons'
import { money, type Run } from './client'
import type { Scenario } from './scenarios'
import { roadLinks } from './roadNetwork'

type Props = {
  run: Run
  scenario: Scenario
  selected: string
  select: (site: string) => void
}

export function NetworkMap({ run, scenario, selected, select }: Props) {
  const { fire_site: fire, count_site: count } = run.exercise
  const locations = Object.fromEntries(run.sites.map(site => [site.id, site.position]))
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<L.Map>()
  const [mode, setMode] = useState<BasemapMode>('satellite')
  const [noTiles, setNoTiles] = useState(false)
  const inventory = scenario.id === 'stock-variance'
  const origin = inventory ? count : fire
  const [selection, setSelection] = useState(() => ({
    origin, id: selected !== origin && !roadLinks(run, inventory).some(r => r.site.id === selected) ? selected : '',
  }))
  const preview = origin === selection.origin ? selection.id : ''
  const routes = roadLinks(run, inventory, preview)
  const onSelect = useRef(select)
  onSelect.current = select

  useEffect(() => {
    const el = container.current!
    const instance = L.map(el, { trackResize: false, zoomControl: false, attributionControl: false, zoomSnap: 0.1, minZoom: 7, maxZoom: 19 })
    L.control.zoom({ position: 'bottomright' }).addTo(instance)
    const fit = () => {
      // ResizeObserver owns sizing. Wait for the new bounds before requesting tiles.
      instance.invalidateSize({ animate: false, debounceMoveend: true })
      instance.fitBounds(Object.values(locations), {
        paddingTopLeft: [50,123],
        paddingBottomRight: [65,160], maxZoom: 12, animate: false,
      })
    }
    fit()
    const resize = new ResizeObserver(fit)
    resize.observe(el)
    setMap(instance)
    return () => { resize.disconnect(); instance.remove() }
  }, [])

  useEffect(() => {
    if (!map) return
    const layer = L.layerGroup()
    setNoTiles(false)
    const tiles = installTiles(layer, mode)
    layer.eachLayer(tile => {
      if (tile instanceof L.TileLayer) tile.options.updateWhenIdle = true
    })
    let rendered = false
    tiles.on('tileload', () => { rendered = true; setNoTiles(false) })
    tiles.on('tileerror', () => { if (!rendered) setNoTiles(true) })
    layer.addTo(map)
    return () => { tiles.off('tileload tileerror'); layer.remove() }
  }, [map, mode])

  useEffect(() => {
    if (!map) return
    const layer = L.layerGroup().addTo(map)
    const c = run.incident
    // Render the fixed road geometry in geographic coordinates. Marker collision
    // offsets must never pull road vertices away from the underlying basemap.
    const paths = routes.map(({ road, site, origin, detail, kind }) => {
      const points = road.coordinates as [number, number][]
      const startGap = map.distance(origin.position, points[0])
      const endGap = map.distance(site.position, points[points.length - 1])
      const gap = Math.max(startGap, endGap)
      // A custom exercise may reuse an ID for a different location.
      if (gap > 1600) return null
      const tooltip = document.createElement('div')
      const title = document.createElement('strong')
      title.textContent = origin.id + ' → ' + site.id + ' · ' + road.primaryCorridor
      const stats = document.createElement('div')
      stats.textContent = road.distanceKm.toFixed(1) + ' km · ~' + road.durationMin + ' min driving estimate'
      tooltip.append(title, stats, document.createTextNode(detail))
      if (gap > 250) {
        const note = document.createElement('div')
        note.textContent = 'Road ends ' + (gap / 1000).toFixed(1) + ' km from site pin'
        tooltip.append(note)
      }
      L.polyline(points, { smoothFactor: 0, weight: 8, opacity: .88, color: '#261b13', interactive: false }).addTo(layer)
      return { points, tooltip, kind, id: site.id, label: [title.textContent, stats.textContent, detail].join(' · ') }
    })
    for (const path of paths) {
      if (!path) continue
      const { points, kind, tooltip, id } = path
      const color = kind === 'transfer' ? '#4E9F7E' : kind === 'allocation' ? '#CC9E4C' : '#BBD1D9'
      L.polyline(points, { smoothFactor: 0, weight: 4, color, opacity: 1, interactive: false,
        className: 'wh-road is-' + kind, dashArray: kind === 'preview' ? '3 6' : undefined }).addTo(layer)
      if (kind === 'allocation') {
        L.polyline(points, { smoothFactor: 0, weight: 2, color: '#fff3c5', opacity: .95,
          dashArray: '7 13', className: 'warehouse-flow', interactive: false }).addTo(layer)
      }
      const hit = L.polyline(points, { smoothFactor: 0, weight: 14, opacity: 0, className: 'wh-road-hit' })
        .bindTooltip(tooltip, { className: 'wh-road-tip', sticky: true, direction: 'top', offset: [0, -7] })
        .addTo(layer)
      hit.getElement()?.setAttribute('data-destination', id)
      hit.getElement()?.setAttribute('aria-label', path.label)
      hit.getElement()?.setAttribute('tabindex', '0')
    }
    const markers: L.Marker[] = []
    for (const site of run.sites) {
      const id = site.id
      const restricted = !!c && id === fire
      const active = selected === id
      const hue = restricted ? '#6B2717' : active || id === count ? '#B88A3B' : '#442C1B'
      const glyph = restricted ? 'hazard' : site.capacity ? 'truck' : 'shield'
      const pin = document.createElement('div')
      pin.className = 'wh-pin' + (active ? ' chosen' : '') + (restricted ? ' restricted' : '')
      pin.style.setProperty('--pin-color', hue)
      pin.innerHTML = getMarkerSvgHtml(glyph, hue, 21)
      const label = document.createElement('span')
      label.textContent = id
      pin.append(label)
      const marker = L.marker(locations[id], {
        title: id + ' · ' + site.name,
        icon: L.divIcon({ className: 'wh-marker', html: pin, iconSize: [34, 34], iconAnchor: [17, 17] }),
        zIndexOffset: active ? 1000 : restricted ? 900 : 0,
      }).addTo(layer)
      marker.getElement()?.setAttribute('aria-label', id + ' ' + site.name)
      const info = document.createElement('span')
      info.textContent = site.name + ' · ' + (restricted ? 'Restricted' : money(site.value)) +
        (site.capacity ? ' · ' + (c?.caps[id] ?? site.capacity) + ' slots/day' : '')
      marker.bindTooltip(info, { className: 'custom-tooltip', direction: 'top', offset: [0, -18] })
      marker.on('click', () => onSelect.current(id))
      markers.push(marker)
    }
    // Keep nearby sites separately selectable at low zoom, including short laptop windows.
    const separate = () => {
      const used: L.Point[] = []
      const size=map.getSize()
      const small = size.x <= 315
      const legendHeight=container.current?.parentElement?.querySelector('.ex-key')?.clientHeight??0
      const offsets = [0, -1, 1, -2, 2].flatMap(i => [0, -1, 1, -2, 2].map(j => [i * 51, j * 53]))
        .sort(([x1,y1],[x2,y2]) => Math.hypot(x1,y1) - Math.hypot(x2,y2))
      const order = [...markers].sort((a, b) => (b.options.zIndexOffset ?? 0) - (a.options.zIndexOffset ?? 0))
      for (const marker of order) {
        const anchor = map.latLngToContainerPoint(marker.getLatLng())
        let dx = 0, dy = 0
        for (const [x, y] of offsets) {
          const boundary = anchor.x + x
          const row=anchor.y+y
          if(row<114 || row>size.y-legendHeight-124)continue
          if (boundary > 23 && boundary < size.x - 23 && !used.some(p => Math.abs(p.x - boundary) < (small ? 42 : 50) && Math.abs(p.y - row) < (small ? 45 : 52))) {
            dx = x; dy = y; break
          }
        }
        const position = anchor.add([dx, dy])
        used.push(position)
        const el = marker.getElement()
        if (el) {
          el.style.marginLeft = (dx - 17) + 'px'
          el.style.marginTop = (dy - 17) + 'px'
        }
      }
    }
    separate()
    map.on('zoomend resize', separate)
    return () => { map.off('zoomend resize', separate); layer.remove() }
  }, [map, run, selected, inventory, preview])

  return <div className="wh-map absolute inset-0">
    <div ref={container} className="absolute inset-0 z-0"/>
    <div className="ex-layers"><BasemapToggle basemapMode={mode} setBasemapMode={setMode}/></div>
    <div className="ex-key">
      {routes.some(r => r.kind === 'allocation') && <span><i/>Road allocation</span>}
      {routes.some(r => r.kind === 'transfer') && <span><i className="transfer"/>Verified transfer</span>}
      {inventory && !routes.some(r => r.kind === 'transfer') && <span>{count} · No named partner</span>}
      <select aria-label={'Preview road from ' + origin} value={preview} onChange={e => setSelection({ origin, id: e.target.value })}>
        <option value="">Preview road</option>
        {run.sites.filter(s => s.id !== origin).map(s => <option value={s.id} key={s.id}>{origin} → {s.id}</option>)}
      </select>
      <small>{noTiles?'Map unavailable · ':''}Esri · Simulated sites · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> · OSRM</small>
    </div>
  </div>
}
