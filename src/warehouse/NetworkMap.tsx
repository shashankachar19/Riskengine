import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { BasemapToggle, installTiles, type BasemapMode } from '../components/Basemap'
import { getMarkerSvgHtml } from '../components/icons/SvgIcons'
import { money, type Run } from './client'
import type { Scenario } from './scenarios'
import { inbound } from './twinData'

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
  const onSelect = useRef(select)
  onSelect.current = select

  useEffect(() => {
    const el = container.current!
    const instance = L.map(el, { zoomControl: false, attributionControl: false, zoomSnap: 0.1, minZoom: 7, maxZoom: 19 })
    L.control.zoom({ position: 'bottomright' }).addTo(instance)
    const fit = () => {
      instance.invalidateSize({ animate: false })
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
    const layer = L.layerGroup().addTo(map)
    setNoTiles(false)
    const tiles = installTiles(layer, mode)
    let rendered = false
    tiles.on('tileload', () => { rendered = true; setNoTiles(false) })
    tiles.on('tileerror', () => { if (!rendered) setNoTiles(true) })
    return () => { tiles.off('tileload tileerror'); layer.remove() }
  }, [map, mode])

  useEffect(() => {
    if (!map) return
    const layer = L.layerGroup().addTo(map)
    const c = run.incident
    // Lines represent order allocations. They never instruct people to approach the affected site.
    const links = new Map<string, L.Polyline[]>()
    if (!inventory) {
      for (const site of run.sites) {
        const id = site.id
        const slots = c ? c.allocation[id]??0 : site.capacity
        const received = inbound(run,id)
        if (!slots && !received.length) continue
        const path = [locations[fire], locations[id]]
        const border = L.polyline(path, { weight: 7, opacity: .7, color: '#442C1B', interactive: false }).addTo(layer)
        const link = L.polyline(path, { weight: 3, color: received.length ? '#8B9EA5' : !c || c.approved ? '#CC9E4C' : '#F6EFE2', opacity: 1,
          dashArray: received.length ? undefined : !c ? '11 7' : c.approved ? '16 5' : '5 9', className: 'warehouse-flow' })
          .bindTooltip(id + ' · ' + (slots??0) + ' orders/day · ' + (!c ? 'available' : c.approved ? 'approved' : 'proposed')+
            (received.length?' · '+received.length+' confirmed transfers':'')).addTo(layer)
        links.set(id, [border, link])
      }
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
      const anchors = new Map<string,L.Point>()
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
        const site = run.sites[markers.indexOf(marker)]
        anchors.set(site.id,position)
        const el = marker.getElement()
        if (el) {
          el.style.marginLeft = (dx - 17) + 'px'
          el.style.marginTop = (dy - 17) + 'px'
        }
      }
      const from=anchors.get(fire)!
      links.forEach((lines,id)=>{
        const position=anchors.get(id)!
        const dx=position.x-from.x, dy=position.y-from.y
        const arc=Array.from({length:33},(_,j)=>{
          const t=j/32, bend=.64*t*(1-t)
          return map.containerPointToLatLng([from.x+t*dx-dy*bend,from.y+t*dy+dx*bend])
        })
        lines.forEach(line=>line.setLatLngs(arc))
      })
    }
    separate()
    map.on('zoomend resize', separate)
    return () => { map.off('zoomend resize', separate); layer.remove() }
  }, [map, run, selected, inventory])

  return <div className="wh-map absolute inset-0">
    <div ref={container} className="absolute inset-0 z-0"/>
    <div className="ex-layers"><BasemapToggle basemapMode={mode} setBasemapMode={setMode}/></div>
    <div className="ex-key">
      <span><i/>{inventory?'Stock audit':run.incident?.approved?'Approved allocation':run.incident?'Proposed allocation':'Backup capacity'}</span>
      {run.incident&&!inventory && run.sites.some(s=>inbound(run,s.id).length>0) && <span><i className="transfer"/>Verified transfer</span>}
      <small>{noTiles?'Map unavailable · ':''}Esri · Simulated sites</small>
    </div>
  </div>
}
