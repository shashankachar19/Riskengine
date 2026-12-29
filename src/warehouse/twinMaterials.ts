import * as T from 'three'
import type { TwinData } from './twinData'

// Repeatable studio finish keeps the same appearance across replays and cameras.
export function painter(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function texture(
  w: number,
  h: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
  linear = false,
  anisotropy = 4
) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  paint(c.getContext('2d')!)
  const map = new T.CanvasTexture(c)
  if (!linear) map.colorSpace = T.SRGBColorSpace
  map.anisotropy = anisotropy
  return map
}

export function materials(model: TwinData, maxAnisotropy = 4) {
  const { w, d, front, center, grid, doors, service, sign, cols, spacing, rowPitch } = model.layout
  const { feature, shortZone } = model.profile
  const rand = painter(784 + model.site.id.charCodeAt(4) * 37)
  const aniso = Math.min(8, Math.max(2, maxAnisotropy))

  function noise(base: string, contrast: number, linear = false) {
    return texture(
      512,
      512,
      (c) => {
        c.fillStyle = base
        c.fillRect(0, 0, 512, 512)
        const image = c.getImageData(0, 0, 512, 512)
        for (let i = 0; i < image.data.length; i += 4) {
          const v = (rand() - 0.5) * contrast
          for (let k = 0; k < 3; k++) image.data[i + k] += v
        }
        c.putImageData(image, 0, 0)
      },
      linear,
      aniso
    )
  }

  const slabBase =
    feature === 'partition'
      ? '#8b9698'
      : feature === 'electronics'
        ? '#90887c'
        : feature === 'inspection'
          ? '#968f80'
          : '#8d887c'

  const concrete = texture(
    2048,
    2048,
    (c) => {
      c.fillStyle = slabBase
      c.fillRect(0, 0, 2048, 2048)
      for (let i = 0; i < 64000; i++) {
        c.fillStyle = i % 2 ? '#fff5dd0e' : '#312e2710'
        const r = rand() * 4
        c.fillRect(rand() * 2048, rand() * 2048, r, r)
      }
      // Control expansion joints across concrete slab
      for (let i = 0; i < 2048; i += 204.8) {
        c.fillStyle = '#423e3688'
        c.fillRect(0, i, 2048, 2)
        c.fillRect(i, 0, 2, 2048)
        c.fillStyle = '#e5d7be60'
        c.fillRect(0, i + 2, 2048, 1)
        c.fillRect(i + 2, 0, 1, 2048)
      }
      // Subtle forklift tire wear on the dispatch apron
      for (let i = 0; i < 52; i++) {
        c.beginPath()
        c.arc(rand() * 2048, 1460 + rand() * 470, 120 + rand() * 220, 0, Math.PI * 0.86)
        c.strokeStyle = '#302e280a'
        c.lineWidth = 4 + rand() * 5
        c.stroke()
      }

      const x = (v: number) => ((v + w / 2) * 2048) / w
      const z = (v: number) => ((v - center + d / 2) * 2048) / d
      const rect = (a: number, b: number, width: number, depth: number, color = '#eeb845') => {
        c.fillStyle = color
        c.fillRect(x(a), z(b), (width * 2048) / w, (depth * 2048) / d)
      }
      const stencil = (text: string, a: number, b: number, size = 40, color = '#fff3cc') => {
        c.fillStyle = color
        c.font = 'bold ' + size + 'px Arial'
        c.textAlign = 'center'
        c.fillText(text, x(a), z(b))
      }

      // Baked contact AO under rack frames and subtle high-bay LED pools
      for (const point of grid) {
        const a = point.x
        const b = point.z
        const pool = c.createRadialGradient(x(a), z(b + 2.5), 0, x(a), z(b + 2.5), 175)
        pool.addColorStop(0, '#fff3bc44')
        pool.addColorStop(1, '#fff3bc00')
        c.fillStyle = pool
        c.fillRect(x(a) - 175, z(b + 2.5) - 175, 350, 350)
        for (let k = 0; k < 5; k++) {
          rect(a - 4.75 + k * 0.1, b - 1.48 + k * 0.09, 9.5 - k * 0.2, 2.96 - k * 0.18, '#1e160830')
        }
        rect(a - 4.55, b - 1.32, 9.1, 0.085)
        rect(a - 4.55, b + 1.32, 9.1, 0.085)
      }

      const start = Math.max(-w / 2 + 1.2, cols[0] - 4.8)
      const end = Math.min(w / 2 - 1.2, cols[cols.length - 1] + 4.8)
      const topZ = Math.max(20 - d + 1.2, front - (model.profile.rows - 1) * rowPitch - 3.2)
      for (const a of [start, end]) rect(a, topZ, 0.12, front + 2.4 - topZ)

      for (let j = 0; j < model.profile.rows; j++) {
        const b = front - (model.profile.rows - j - 1) * rowPitch + 2.55
        stencil('AISLE ' + String.fromCharCode(65 + j), cols[0], b, 30)
        for (let a = start; a < end; a += 1.45) rect(a, b + 0.52, 0.72, 0.065, '#fff4d4')
      }

      // Dedicated fire-lane / dual-zone markings for WH-04 (Fire Recovery & Insurance Evidence)
      if (model.fire) {
        const lane = front - 3.4
        const zoneADepth = front + 2.6 - (lane + 1.25)
        const zoneBDepth = lane - 1.25 - topZ
        if (!model.before) {
          // Zone B tinted warm crimson-amber, Zone A cool ledger slate
          rect(start, topZ, end - start, zoneBDepth, model.insurance ? '#7e2a1a52' : '#7e2a1a42')
          rect(start, lane + 1.25, end - start, zoneADepth, model.insurance ? '#364d5646' : '#3d4c5230')
        }
        rect(start, lane - 1.18, end - start, 2.36, model.restricted ? '#8e2d1eba' : '#8e5d2880')
        for (const dz of [-1.18, 1.18]) rect(start, lane + dz, end - start, 0.13)
        stencil(
          model.insurance && !model.before
            ? 'ZONE B · REPORTED ALARM   /   FIRE LANE   /   ZONE A · LEDGER'
            : 'ZONE B   /   FIRE LANE   /   ZONE A',
          (start + end) / 2,
          lane + 0.3,
          30
        )
      }

      // Stock variance highlight strip on WH-02
      if (model.audit) {
        const aLane = front - 2.0
        rect(start, topZ, end - start, aLane - topZ + 4.4, '#cc9e4c1a')
        stencil('PHYSICAL COUNT AUDIT ZONE  ·  ' + shortZone, (start + end) / 2, front + 2.2, 28, '#ffe7a6')
      }

      // Cross-dock / overflow receiving apron markings
      if (feature === 'crossdock' || feature === 'overflow') {
        stencil('FLOW-THROUGH CROSS-DOCK APRON', (start + end) / 2, front + 2.1, 28, '#dff2e6')
      }

      // Pedestrian walkway across loading apron
      const walk = front + 3.55
      if (walk < 17.6) {
        for (let a = -w / 2 + 1; a < w / 2 - 1; a += 0.85) rect(a, walk, 0.44, 1.25, '#f5eedc')
        for (const a of [walk - 0.18, walk + 1.4]) rect(1 - w / 2, a, w - 2, 0.11)
      }

      // Loading dock bays / slots
      doors.forEach((a, i) => {
        const span = Math.min(8, spacing - 1.1)
        const top = Math.min(13.6, walk + 2.0)
        for (const k of [-1, 1]) rect(a + (k * span) / 2, top, 0.12, 20 - top)
        rect(a - span / 2, top, span, 0.12)
        const slot = feature === 'crossdock' || feature === 'overflow'
        const bayLabel = (slot ? 'SLOT ' : 'DOCK ') + '0' + (i + 1)
        stencil(bayLabel, a, top + 2.0, 34)
        if (slot) {
          rect(a - 0.1, top + 2.8, 0.2, 2.8, '#fff4d4')
          stencil(i % 2 ? 'OUT' : 'IN', a, 17.8, 30)
        }
      })

      // Fenced QC Hold pad striping (aligned parametrically with service strip)
      if (model.profile.hasCage || model.count) {
        const padW = 9.0
        const padL = 8.1
        const padX = service - padW / 2
        const padZ = model.layout.cageZ - padL / 2
        c.save()
        c.beginPath()
        c.rect(x(padX), z(padZ), (padW * 2048) / w, (padL * 2048) / d)
        c.clip()
        for (let i = -8; i < 28; i++) {
          c.beginPath()
          c.moveTo(x(padX + i * 0.58), z(padZ))
          c.lineTo(x(padX + i * 0.58 + 1.4), z(padZ + padL))
          c.lineWidth = 9
          c.strokeStyle = '#edb93d75'
          c.stroke()
        }
        c.restore()
        rect(padX, padZ + padL + 0.12, padW, 1.45, '#59421f')
        stencil('QC HOLD', service, padZ + padL + 1.15, 36)
      }

      // Facility floor stencil with exact ID + Dubai industrial zone
      stencil(model.site.id + '  ·  ' + shortZone, -sign * 2.2, 19.1, 34, '#fff1c9')
      if (model.audit) stencil('SCAN  /  AUDIT', service, 14.3, 30)
    },
    false,
    aniso
  )

  const rough = noise('#c8c8c8', 84, true)
  rough.wrapS = rough.wrapT = T.RepeatWrapping
  rough.repeat.set(6, 6)
  const tarmac = noise('#343330', 22, false)
  tarmac.wrapS = tarmac.wrapT = T.RepeatWrapping
  tarmac.repeat.set(6, 6)
  const ribs = texture(
    512,
    512,
    (c) => {
      c.fillStyle = '#babbb3'
      c.fillRect(0, 0, 512, 512)
      for (let i = 0; i < 512; i += 16) {
        c.fillStyle = '#80898a'
        c.fillRect(i, 0, 4, 512)
        c.fillStyle = '#e7e2d5'
        c.fillRect(i + 4, 0, 2, 512)
      }
    },
    false,
    aniso
  )
  const cargo = (wrapped: boolean) =>
    texture(
      256,
      256,
      (c) => {
        c.fillStyle = wrapped ? '#a6b3b7' : '#deb479'
        c.fillRect(0, 0, 256, 256)
        for (let y = 0; y < 256; y += 85) {
          for (let x = 0; x < 256; x += 128) {
            c.fillStyle = '#503a2740'
            c.fillRect(x, y, 128, 2)
            c.fillRect(x, y, 2, 85)
            c.fillStyle = '#fff9e04d'
            c.fillRect(x + 59, y, 10, 84)
            c.fillStyle = '#fbefd9'
            c.fillRect(x + 10, y + 30, 33, 23)
            for (let k = 0; k < 12; k++) {
              c.fillStyle = '#28282b'
              c.fillRect(x + 13 + k * 2, y + 34, rand() + 0.7, 11)
            }
          }
        }
        for (const x of [35, 210]) {
          c.fillStyle = '#3a382dba'
          c.fillRect(x, 0, 4, 256)
        }
        if (wrapped) {
          for (let y = 0; y < 256; y += 4) {
            c.strokeStyle = 'rgba(255,255,255,' + rand() * 0.36 + ')'
            c.beginPath()
            c.moveTo(0, y)
            c.lineTo(256, y - 13)
            c.stroke()
          }
        }
      },
      false,
      aniso
    )
  const wood = texture(
    128,
    64,
    (c) => {
      c.fillStyle = '#b79161'
      c.fillRect(0, 0, 128, 64)
      for (let i = 0; i < 38; i++) {
        c.fillStyle = '#45362042'
        c.fillRect(rand() * 128, rand() * 64, rand() * 75, 1)
      }
    },
    false,
    aniso
  )
  const mesh = texture(
    64,
    64,
    (c) => {
      c.clearRect(0, 0, 64, 64)
      c.fillStyle = '#ffffff'
      for (let i = 0; i < 64; i += 8) {
        c.fillRect(i, 0, 1.35, 64)
        c.fillRect(0, i, 64, 1.35)
      }
    },
    false,
    aniso
  )
  const brushed = texture(
    128,
    128,
    (c) => {
      for (let y = 0; y < 128; y++) {
        const k = 222 + rand() * 32
        c.fillStyle = 'rgb(' + k + ',' + k + ',' + k + ')'
        c.fillRect(0, y, 128, 1)
      }
    },
    false,
    aniso
  )
  const pbr = (config: T.MeshStandardMaterialParameters = {}) => new T.MeshStandardMaterial(config)
  return {
    slab: pbr({ map: concrete, roughnessMap: rough, roughness: 0.78 }),
    asphalt: pbr({ map: tarmac, roughness: 0.96 }),
    steel: pbr({ map: brushed, metalness: 0.76, roughness: 0.34 }),
    cladding: pbr({ map: ribs, roughness: 0.84 }),
    carton: pbr({ map: cargo(false), roughness: 0.9 }),
    wrapped: pbr({ map: cargo(true), metalness: 0.12, roughness: 0.24 }),
    pallet: pbr({ map: wood, roughness: 0.86 }),
    matte: pbr({ roughness: 0.78, metalness: 0.14 }),
    mesh: pbr({ map: mesh, side: T.DoubleSide, alphaTest: 0.35 }),
    glow: new T.MeshBasicMaterial({ toneMapped: false }),
    glass: pbr({ transparent: true, opacity: 0.36, depthWrite: false, metalness: 0.16, roughness: 0.22 }),
    ghost: pbr({ transparent: true, opacity: 0.12, depthWrite: false, metalness: 0.35, roughness: 0.6 }),
  }
}

export type Finishes = ReturnType<typeof materials>
