import * as T from 'three'
import { materials, texture, painter, type Finishes } from './twinMaterials'
import { floorPlan, profiles, type Bay, type FloorPlan, type TwinData } from './twinData'

export const sectionSize = 6
export type View = 'Overview' | 'Cutaway' | 'Interior'
export type Target = {
  kind: 'rack' | 'dock' | 'qc' | 'transfer' | 'receipt'
  index: number
  at: T.Vector3
  label: string
  detail: string
  box: T.Mesh
  size: T.Vector3
}

export function arrangement(count: number, layout: FloorPlan = floorPlan(profiles['WH-04'])) {
  const { grid, cols, w, d } = layout
  const rowsNeeded = Math.max(1, Math.ceil(count / Math.max(1, cols.length)))
  const sliceCount = Math.min(grid.length, rowsNeeded * cols.length)
  const positions = grid.slice(Math.max(0, grid.length - sliceCount)).slice(0, count)
  return { w, d, grid, positions }
}

const steel = 0x535e63
const iron = 0x333e41
const zinc = 0x839299
const trim = 0xd2d1bf
const yellow = 0xe1a43c
const amber = 0xb2722f
const dark = 0x202324
const ivory = 0xe6e2cd
const hazard = 0xd95338
const green = 0x75dcaf
const gold = 0xcc9e4c
const slate = 0x8b9ea5

type Batch = { matrix: T.Matrix4; color: number }
const format = (n: number) => n.toLocaleString('en-US')

function mapBaysToPositions(
  bays: Bay[],
  model: TwinData,
  fallbackPositions: { x: number; z: number; row?: number }[]
) {
  const { grid, front, cageX, cageZ } = model.layout
  const qcIndex = model.profile.hasCage || model.count ? bays.findIndex((b) => b.status === 'hold') : -1

  // Physically place Zone A stock in front of the fire lane and Zone B stock behind it.
  if (model.fire && model.zone) {
    const laneZ = front - 3.4
    const zoneACells = grid.filter((g) => g.z >= laneZ).sort((a, b) => a.x - b.x || b.z - a.z)
    const zoneBCells = grid.filter((g) => g.z < laneZ).sort((a, b) => a.x - b.x || b.z - a.z)
    const used = new Set<string>()
    const take = (pool: typeof grid) => {
      const hit = pool.find((p) => !used.has(p.x + ',' + p.z))
      if (hit) used.add(hit.x + ',' + hit.z)
      return hit
    }
    return bays.map((bay, i) => {
      if (i === qcIndex) return { x: cageX, z: cageZ }
      const prefix = bay.location?.split('-')[0]
      const preferred = prefix === model.zone ? take(zoneBCells) : take(zoneACells)
      return preferred ?? take(grid) ?? fallbackPositions[i] ?? { x: 0, z: 0 }
    })
  }

  return bays.map((_, i) => {
    if (i === qcIndex) return { x: cageX, z: cageZ }
    return fallbackPositions[i] ?? grid[i % grid.length] ?? { x: 0, z: 0 }
  })
}

export function buildHall(scene: T.Scene, model: TwinData, bays: Bay[], maxAnisotropy = 4) {
  const { w, d, grid, positions } = arrangement(bays.length, model.layout)
  const {
    center,
    back,
    service,
    sign: sideSign,
    doors,
    spacing,
    cols,
    front,
    officeX,
    officeZ,
    cageX,
    cageZ,
    aisleMarginX,
    rowPitch,
  } = model.layout
  const { profile } = model
  const wh = profile.wallHeight
  const stamp = model.site.id + '  ·  ' + profile.shortZone
  const r = painter(361 + model.site.id.charCodeAt(4) * 19)
  const m = materials(model, maxAnisotropy)
  const aniso = Math.min(8, Math.max(2, maxAnisotropy))

  const fixed = new T.Group()
  const near = new T.Group()
  const roof = new T.Group()
  const web = new T.Group()
  const haze = new T.Group()
  scene.add(fixed, near, roof, web, haze)

  const batches = new Map<T.Group, Map<keyof Finishes, Batch[]>>()
  const tmp = new T.Object3D()
  let parent = fixed

  function box(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    color: number,
    mat: keyof Finishes = 'matte',
    rotX = 0,
    rotZ = 0
  ) {
    tmp.position.set(x, y, z)
    tmp.rotation.set(rotX, 0, rotZ)
    tmp.scale.set(sx, sy, sz)
    tmp.updateMatrix()
    if (!batches.has(parent)) batches.set(parent, new Map())
    const group = batches.get(parent)!
    if (!group.has(mat)) group.set(mat, [])
    group.get(mat)!.push({ matrix: tmp.matrix.clone(), color })
  }

  function sign(
    x: number,
    y: number,
    z: number,
    label: string,
    width: number,
    height: number,
    bg: number,
    angle = 0,
    fg = '#fff5d9',
    border?: string
  ) {
    const ratio = width / height
    const map = texture(
      1024,
      Math.max(128, Math.ceil(1024 / ratio)),
      (ctx) => {
        const ch = ctx.canvas.height
        ctx.fillStyle = '#' + bg.toString(16).padStart(6, '0')
        ctx.fillRect(0, 0, 1024, ch)
        if (border) {
          ctx.strokeStyle = border
          ctx.lineWidth = Math.max(8, Math.floor(ch * 0.08))
          ctx.strokeRect(4, 4, 1016, ch - 8)
        }
        ctx.font = 'bold ' + Math.ceil(ch * 0.54) + 'px Arial'
        ctx.fillStyle = fg
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(label, 512, ch * 0.52, 968)
      },
      false,
      aniso
    )
    const plate = new T.Mesh(
      new T.PlaneGeometry(width, height),
      new T.MeshBasicMaterial({ map, toneMapped: false, fog: false })
    )
    plate.position.set(x, y, z)
    plate.rotation.y = angle
    parent.add(plate)
  }

  const targets: Target[] = []
  const hidden = new T.MeshBasicMaterial({ visible: false, side: T.DoubleSide })
  function target(
    kind: Target['kind'],
    index: number,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    label: string,
    detail: string
  ) {
    const hitBox = new T.Mesh(new T.BoxGeometry(width, height, depth), hidden)
    hitBox.position.set(x, y, z)
    hitBox.userData.key = targets.length
    scene.add(hitBox)
    targets.push({
      kind,
      index,
      box: hitBox,
      label,
      detail,
      at: hitBox.position.clone(),
      size: new T.Vector3(width, height, depth),
    })
  }

  // Seamless studio apron fading gently into the warm-charcoal background.
  const pavement = new T.Mesh(new T.PlaneGeometry(w + 56, d + 72, 48, 48), m.asphalt)
  const vertices = pavement.geometry.attributes.position
  const colors: number[] = []
  for (let i = 0; i < vertices.count; i++) {
    const a = T.MathUtils.smoothstep(
      Math.max(Math.abs(vertices.getX(i)) / (w / 2 + 28), Math.abs(vertices.getY(i)) / (d / 2 + 36)),
      0.66,
      0.98
    )
    colors.push(1, 1, 1, 1 - a)
  }
  pavement.geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
  m.asphalt.transparent = true
  m.asphalt.vertexColors = true
  pavement.rotation.x = -Math.PI / 2
  pavement.position.set(0, -0.53, center + 6)
  pavement.receiveShadow = true
  fixed.add(pavement)

  const floor = new T.Mesh(new T.PlaneGeometry(w, d), m.slab)
  floor.rotation.x = -Math.PI / 2
  floor.position.z = center
  floor.receiveShadow = true
  fixed.add(floor)
  box(0, -0.28, center, w + 0.16, 0.52, d + 0.16, 0x626158)

  // Exterior yard parking stripes and dock wheel stops
  for (let i = 2 - w / 2; i < w / 2 - 2; i += profile.docks > 4 ? 1.5 : 2.1) {
    box(i, -0.505, 25.8, 0.72, 0.025, 0.14, trim)
  }

  // Perimeter structural I-beams, insulated cladding, clerestory glazing & accent bands
  const lowerH = wh - 2.35
  const glassY = lowerH + 0.74
  const fasciaY = wh - 0.34
  function side(sideWall: boolean, opposite: boolean) {
    const half = sideWall ? d / 2 : w / 2
    const edge = (sideWall ? w : d) / 2
    const k = opposite ? -1 : 1
    const part = (
      a: number,
      y: number,
      offset: number,
      l: number,
      h: number,
      t: number,
      col: number,
      mat: keyof Finishes = 'steel'
    ) => {
      if (sideWall) box(k * (offset - edge), y, a + center, t, h, l, col, mat)
      else box(a, y, center + k * (offset - edge), l, h, t, col, mat)
    }
    const isFront = opposite && !sideWall
    const baysCount = 8
    for (let i = 0; i < baysCount; i++) {
      const a = -half + (i + 0.5) * (half / (baysCount / 2))
      const seg = half / (baysCount / 2)
      if (!isFront) {
        part(a, lowerH / 2, 0, seg - 0.04, lowerH, 0.18, 0xc4c3ba, 'cladding')
      } else {
        part(a, lowerH - 1.0, 0, seg - 0.04, 2.0, 0.18, 0xc4c3ba, 'cladding')
      }
      part(a, glassY, 0.02, seg, 1.32, 0.1, 0x9cb3bd, 'glass')
      part(a, fasciaY, 0, seg, 0.58, 0.2, 0x8e9998, 'cladding')
      part(a, glassY + 0.04, 0.1, seg, 0.055, 0.08, iron)
    }
    if (!isFront) {
      part(0, 0.56, 0.12, half * 2, 1.12, 0.14, 0x4f5757, 'matte')
      part(0, 1.18, 0.14, half * 2, 0.08, 0.12, amber)
    }
    for (let i = 0; i <= baysCount; i++) {
      const a = -half + i * (half / (baysCount / 2))
      part(a, wh / 2, 0.22, 0.12, wh, 0.44, zinc)
      for (const b of [0.09, 0.45]) part(a, wh / 2, b, 0.38, wh, 0.08, steel)
      part(a, 0.4, 0.28, 0.5, 0.8, 0.62, amber, 'matte')
      if (i < baysCount) {
        const seg = half / (baysCount / 2)
        for (let v = 1; v < 4; v++) {
          part(a + (v * seg) / 4, glassY, 0.13, 0.07, 1.48, 0.09, iron)
        }
      }
    }
    part(0, wh - 0.06, 0.18, 2 * half, 0.24, 0.56, steel)
    part(0, lowerH - 0.26, 0.48, 2 * half, 0.13, 0.11, profile.accent, 'matte')
    part(0, lowerH - 0.54, 0.49, 2 * half, 0.09, 0.09, zinc)
  }

  side(false, false)
  side(true, false)
  sign(-w / 2 + 0.58, wh * 0.56, center, stamp, Math.min(13, d * 0.34), 1.32, iron, Math.PI / 2)
  sign(0, wh - 1.55, back + 0.64, stamp, Math.min(15.5, w * 0.35), 1.3, profile.accent)

  parent = near
  side(false, true)
  side(true, true)

  // Ghostable overhead roof trusses & linear LED fixtures
  parent = web
  for (let z = back + 1.2; z < 20; z += 6.3) {
    for (const y of [wh - 1.12, wh + 0.12]) box(0, y, z, w, 0.17, 0.2, steel, 'steel')
    for (let i = 1 - w / 2; i < w / 2; i += 2.2) {
      box(i, wh - 0.5, z, 0.1, 2.25, 0.12, zinc, 'steel', 0, (Math.floor(i + w / 2) % 2) ? 0.99 : -0.99)
    }
    for (let x = 4 - w / 2; x < w / 2 - 2; x += 6.2) {
      box(x, wh - 1.36, z, 2.7, 0.14, 0.46, iron, 'steel')
      const ledColor = profile.feature === 'partition' ? 0xdbf0f8 : 0xffebc6
      box(x, wh - 1.46, z, 2.42, 0.06, 0.32, ledColor, 'glow')
    }
  }

  // Skylight roof panels
  parent = roof
  const sheets = Math.round(w / 5.75)
  const span = w / sheets
  for (let i = 0; i < sheets; i++) {
    const x = -w / 2 + (i + 0.5) * span
    box(x - 0.47, wh + 0.28, center, span - 0.94, 0.22, d + 0.5, 0x727c7d, 'cladding')
    box(x + span / 2 - 0.47, wh + 0.38, center, 0.92, 0.1, d + 0.4, 0xb9d4d5, 'glass')
    for (let z = back; z <= 20; z += 4.2) {
      box(x + span / 2 - 0.47, wh + 0.46, z, 0.94, 0.07, 0.08, steel, 'steel')
    }
  }
  parent = fixed

  // Parametric mezzanine dispatch office (left / right / rear) with access stairs
  const mezW = profile.office === 'rear' ? 11.4 : 8.8
  const mezD = 7.4
  const mezH = 4.3
  for (const dx of [-mezW / 2 + 0.5, 0, mezW / 2 - 0.5]) {
    for (const dz of [-mezD / 2 + 0.6, mezD / 2 - 0.6]) {
      box(officeX + dx, mezH / 2, officeZ + dz, 0.24, mezH, 0.24, steel, 'steel')
    }
  }
  box(officeX, mezH, officeZ, mezW + 0.2, 0.3, mezD + 0.4, iron, 'steel')
  box(officeX, mezH + 0.68, officeZ - 0.4, mezW - 0.2, 1.12, mezD - 1.2, profile.accent, 'cladding')
  box(officeX, mezH + 1.96, officeZ - 0.4, mezW - 0.24, 1.48, mezD - 1.2, 0x86b4cc, 'glass')
  for (const dx of [-mezW / 2 + 0.2, -mezW / 4, 0, mezW / 4, mezW / 2 - 0.2]) {
    box(officeX + dx, mezH + 1.96, officeZ + mezD / 2 - 0.98, 0.1, 1.56, 0.1, steel)
  }
  box(officeX, mezH + 2.8, officeZ - 0.4, mezW + 0.1, 0.22, mezD - 0.9, trim)
  sign(officeX, mezH + 0.68, officeZ + mezD / 2 - 0.96, model.site.id + '  /  DISPATCH', 6.4, 0.78, iron)

  const stairX = profile.office === 'rear' ? officeX + mezW / 2 + 1.15 : officeX - sideSign * 3.1
  for (let i = 0; i < 16; i++) {
    box(stairX, mezH - i * 0.268, officeZ + mezD / 2 + 0.35 + i * 0.26, 1.48, 0.12, 0.28, zinc, 'steel')
    if (!(i % 4)) box(stairX + 0.72, mezH + 0.56 - i * 0.268, officeZ + mezD / 2 + 0.35 + i * 0.26, 0.065, 1.08, 0.065, yellow)
  }
  box(stairX + 0.72, mezH * 0.72, officeZ + mezD / 2 + 2.35, 0.08, 0.08, 5.8, yellow, 'matte', 0.78)

  // Overhead bridge crane for Mega Hubs (WH-01 Dubai South, WH-05 Jebel Ali)
  if (profile.feature === 'crane' || profile.feature === 'freight') {
    const z = profile.feature === 'crane' ? back + 11.4 : 4.2
    for (const k of [-1, 1]) {
      box(0, wh - 1.32, z + k * 0.94, w - 0.7, 0.62, 0.34, yellow, 'steel')
      box(k * (w / 2 - 0.85), wh - 1.54, center, 0.42, 0.24, d, iron, 'steel')
    }
    box(-w * 0.16, wh - 1.22, z, 2.35, 0.74, 2.42, profile.accent)
    for (const dx of [-0.42, 0.42]) box(-w * 0.16 + dx, wh - 2.55, z, 0.05, 2.08, 0.05, dark)
    box(-w * 0.16, wh - 3.65, z, 1.15, 0.48, 0.48, yellow)
    sign(w * 0.2, wh - 1.35, z + 1.13, 'BRIDGE CRANE · ' + model.site.id, 5.8, 0.66, iron)
  }

  // Fenced QC Quarantine Cage (parametrically placed at service strip — fixes WH-02 left-office mirroring!)
  if (profile.hasCage || model.count) {
    const cW = 9.0
    const cD = 8.1
    const x0 = cageX - cW / 2
    const x1 = cageX + cW / 2
    const z0 = cageZ - cD / 2
    const z1 = cageZ + cD / 2
    for (let j = 0; j <= 5; j++) {
      const fx = x0 + j * (cW / 5)
      box(fx, 1.67, z0, 0.1, 3.34, 0.1, yellow)
      if (j < 5) box(fx + cW / 10, 1.58, z0, cW / 5 - 0.04, 3.06, 0.026, amber, 'mesh')
    }
    for (const fx of [x0, x1]) {
      for (let j = 0; j <= 4; j++) {
        const fz = z0 + j * (cD / 4)
        box(fx, 1.67, fz, 0.105, 3.34, 0.105, yellow)
        if (j < 4) box(fx, 1.56, fz + cD / 8, 0.026, 3.06, cD / 4 - 0.04, yellow, 'mesh')
      }
      for (const fy of [0.17, 3.31]) box(fx, fy, cageZ, 0.12, 0.13, cD + 0.12, yellow)
    }
    // Front access framing with high-visibility amber header
    for (const fx of [x0 + 1.35, x1 - 1.35]) {
      box(fx, 1.52, z1, 2.6, 3.04, 0.03, yellow, 'mesh')
      box(fx, 3.11, z1, 2.72, 0.12, 0.14, yellow)
    }
    const qcSignText = model.count && model.hold > 0 ? 'QC HOLD · ' + format(model.hold) + ' UNITS' : 'QC HOLD BAY'
    sign(cageX, 3.12, z1 + 0.1, qcSignText, 2.3, 0.34, 0x8a5614, 0, '#fff5d9', '#f0b84e')
  }

  // Feature-specific interior architectural equipment
  if (model.count || profile.feature === 'returns' || profile.feature === 'parcel') {
    const laneZ = model.count ? 10.6 : 2.6
    const convLen = profile.feature === 'parcel' ? 11.4 : 8.4
    const convX = profile.feature === 'parcel' ? service : service
    box(convX, 0.97, laneZ, convLen, 0.21, 1.42, iron, 'steel')
    for (let j = -convLen / 2 + 0.4; j <= convLen / 2 - 0.4; j += 2.0) {
      for (const dz of [-0.6, 0.6]) box(convX + j, 0.46, laneZ + dz, 0.14, 0.92, 0.14, zinc, 'steel')
    }
    for (let j = -16; j <= 16; j++) box(convX + 0.24 * j, 1.09, laneZ, 0.135, 0.1, 1.28, zinc, 'steel')
    for (const dz of [-0.77, 0.77]) box(convX + 1.9, 1.99, laneZ + dz, 0.34, 2.14, 0.16, profile.accent)
    box(convX + 1.9, 3.03, laneZ, 0.45, 0.19, 1.75, iron)
    box(convX + 1.9, 2.9, laneZ, 0.17, 0.05, 1.47, model.audit ? gold : green, 'glow')
    for (let i = 0; i < 3; i++) box(convX - 3.0 + i * 1.55, 1.56, laneZ, 1.1, 0.84, 1.06, 0xffffff, 'carton')
    sign(convX, 1.03, laneZ + 0.79, model.count ? 'BARCODE AUDIT' : 'PARCEL SORT', 4.3, 0.52, iron)

    // Dedicated inspection workbench with dual monitors for WH-02 Audit Facility
    if (model.count) {
      const wx = service - sideSign * 2.2
      const wz = 13.9
      box(wx, 0.88, wz, 3.4, 0.12, 1.2, 0x6f573b, 'pallet')
      for (const lx of [-1.5, 1.5]) for (const lz of [-0.45, 0.45]) box(wx + lx, 0.42, wz + lz, 0.1, 0.84, 0.1, steel, 'steel')
      for (const mx of [-0.65, 0.65]) {
        box(wx + mx, 1.38, wz - 0.3, 0.72, 0.48, 0.06, dark)
        box(wx + mx, 1.38, wz - 0.26, 0.64, 0.4, 0.02, 0x3b6375, 'glow')
      }
    }
  } else if (profile.feature === 'partition') {
    for (let j = 0; j < 3; j++) {
      const z = -12 + j * 9.5
      box(service, 3.0, z, 9.2, 6.0, 0.19, 0xbfdae3, 'cladding')
      box(service, 2.0, z + 0.18, 3.6, 4.0, 0.27, steel)
      box(service, 4.15, z + 0.19, 2.8, 0.09, 0.12, 0x9de0f0, 'glow')
      sign(service, 5.0, z + 0.16, 'COLD CELL 0' + (j + 1), 5.2, 0.9, iron)
    }
  } else if (profile.feature === 'bulk' || profile.feature === 'freight' || profile.feature === 'overflow') {
    for (let j = 0; j < 3; j++) {
      const z = -6 + 5.2 * j
      box(service, 1.68, z, 8.2, 3.36, 3.6, j % 2 ? 0x9e6047 : profile.accent, 'cladding')
      for (const y of [0.1, 3.32]) box(service, y, z, 8.32, 0.14, 3.69, steel, 'steel')
      sign(service, 2.0, z + 1.88, 'BULK 0' + (j + 1), 3.6, 0.64, iron)
    }
  }

  // Loading docks / active receiving bays / audit outbound indicators
  const shutters: T.Group[] = []
  const receiving = !model.restricted && (model.slots > 0 || model.incoming.length > 0)
  const activeDoors = receiving
    ? Math.max(1, Math.ceil((doors.length * model.slots) / Math.max(1, model.site.capacity)))
    : 0

  for (let j = 0; j < doors.length; j++) {
    const x = doors[j]
    const matched = model.outbound.filter((_, i) => i % doors.length === j)
    const label = (profile.feature === 'crossdock' || profile.feature === 'overflow' ? 'SLOT ' : 'DOCK ') + '0' + (j + 1)
    const lit = j < activeDoors
    const isInboundDoor = model.incoming.length > 0 && j === 0
    const signal = model.restricted
      ? hazard
      : matched.length
        ? yellow
        : isInboundDoor || (lit && model.approved)
          ? green
          : lit
            ? gold
            : steel
    const detail = model.restricted
      ? 'Locked · Access restricted pending Civil Defence clearance'
      : matched.length
        ? matched.map((mm) => mm.ref + ' · ' + format(mm.units) + ' units matched to ' + mm.proof).join(' / ')
        : isInboundDoor
          ? model.incoming.map((tr) => tr.ref + ' · ' + format(tr.units) + ' ' + tr.item + ' (' + tr.proof + ')').join(' / ')
          : lit
            ? model.slots + ' compatible slots/day · ' + model.planned + (model.approved ? ' approved' : ' proposed')
            : 'Standby · No scheduled movement'
    const tag = matched[0]?.ref ?? (isInboundDoor ? model.incoming[0].ref : label)
    target('dock', j, x, 2.1, 20.05, 5.8, 4.9, 1.9, tag, detail)

    if (matched.length || lit || isInboundDoor) {
      const marker = matched[0]?.ref ?? (isInboundDoor ? model.incoming[0].ref + ' RECEIPT' : 'RECEIVING')
      sign(x, 4.03, 20.59, marker, 4.8, 0.76, matched.length ? 0x8a5614 : 0x1e5c4a, 0, '#fff5d9')
      box(x, 5.28, 20, 3.8, 0.17, 0.39, signal, 'glow')
    }
    for (const s of [-1, 1]) {
      box(x + s * 2.74, 2.42, 20, 0.46, 4.84, 0.8, iron, 'steel')
      box(x + s * 2.14, 0.14, 20.72, 0.45, 1.19, 0.47, dark)
      box(x + s * 2.86, 2.04, 20.46, 0.14, 2.44, 0.13, signal, 'glow')
      box(x + s * 3.2, -0.49, 23.05, 0.11, 0.04, 5.9, amber)
      for (const z of [18.8, 21.4]) {
        box(x + s * 3.05, 0.54, z, 0.21, 1.94, 0.21, yellow)
        for (const y of [0.45, 1.15]) box(x + s * 3.05, y, z, 0.22, 0.34, 0.22, iron)
      }
    }
    box(x, 4.86, 20, 5.95, 0.41, 1.04, steel, 'steel')
    box(x, 5.17, 20.32, 5.9, 0.12, 0.13, signal, 'glow')
    box(x, 0.022, 19.33, 3.58, 0.062, 2.86, steel, 'steel')
    box(x, -0.14, 20.98, 3.58, 0.14, 1.7, iron, 'steel', 0.18)
    for (const s of [1, -1]) sign(x, 4.87, 20 + s * 0.54, label, 2.68, 0.5, iron, s === 1 ? 0 : Math.PI)

    const shutter = new T.Group()
    shutter.position.set(x, 4.65, 20)
    fixed.add(shutter)
    shutters.push(shutter)
    parent = shutter
    for (let k = 0; k < 12; k++) {
      box(0, -0.193 - k * 0.386, 0, 5.03, 0.37, 0.18, k === 6 ? iron : model.restricted ? 0x6c4239 : 0x828d90)
      if (k === 6) for (const a of [-1.49, 0, 1.49]) box(a, -2.5, 0, 1.23, 0.25, 0.21, 0xa2bbca)
    }
    if (model.restricted) {
      for (let i = 0; i < 16; i++) {
        box(i * 0.31 - 2.34, -3.45, 0, 0.3, 0.34, 0.24, i % 2 ? dark : hazard, i % 2 ? 'matte' : 'glow')
      }
    }
    parent = fixed

    if (lit) {
      box(x, 4.57, 19.53, 3.8, 0.06, 0.12, 0xffebbd, 'glow')
      box(x, 0.077, 18.5, 3.1, 0.04, 0.16, signal, 'glow')
    }
    // Staged outbound pallets inside WH-02 audit docks linked to SHP-41 / TR-499
    if (matched.length) {
      box(x, 0.08, 16.5, 2.6, 0.14, 1.8, 0xffffff, 'pallet')
      box(x, 0.65, 16.5, 2.3, 1.0, 1.5, 0xebc172, 'carton')
      box(x, 0.05, 16.5, 2.85, 0.04, 2.05, yellow, 'glow')
    }
    // Glow perimeter cordon across restricted loading apron
    if (model.restricted) {
      box(x, -0.462, 24.4, spacing, 0.08, 0.22, hazard, 'glow')
      for (let b = 0; b < 3; b++) {
        const u = x - 2.4 + b * 2.4
        box(u, 0.08, 24.38, 0.16, 1.15, 0.19, amber)
        box(u, -0.41, 24.38, 0.51, 0.19, 0.51, iron)
      }
      box(x, 0.44, 24.41, spacing, 0.095, 0.095, hazard, 'glow')
    }

    parent = near
    for (const s of [-1, 1]) box(x + s * (spacing / 4 + 1.5), 2.7, 20, Math.max(0.2, spacing / 2 - 3), 5.42, 0.23, trim, 'cladding')
    parent = fixed
  }

  for (const s of [-1, 1]) box((w / 2 - 0.36) * s, 0.44, center, 0.22, 0.86, d, steel, 'matte')
  for (const s of [-1, 1]) box((w / 2 - 1) * s, 2.7, 20, 2, 5.42, 0.23, trim, 'cladding')
  parent = near
  sign(0, lowerH - 1.15, 20.24, stamp, Math.min(16, w * 0.38), 1.2, profile.accent)
  parent = fixed

  // Non-blocking restricted site banner on back fascia (keeps all loading dock shutters unobstructed)
  if (model.restricted) {
    for (const x of [2 - w / 2, w / 2 - 2]) box(x, -0.46, 22.42, 0.2, 0.07, 4.14, hazard, 'glow')
    sign(0, wh - 2.85, back + 0.68, 'ACCESS RESTRICTED · CIVIL DEFENCE CLEARANCE', Math.min(22, w * 0.5), 0.92, 0x6b2717, 0, '#fff4dc', '#d95338')
    sign(0, 0.92, 24.5, 'RESTRICTED · DO NOT ENTER', Math.min(11.5, w * 0.28), 0.68, 0x6b2717, 0, '#fff4dc', '#d95338')
  }

  // Clickable verified inbound transfer pallet island on backup receiving sites (e.g. TR-721 / GRN-412 at WH-07)
  if (model.incoming.length > 0) {
    model.incoming.forEach((tr, idx) => {
      const doorX = doors[Math.min(idx, doors.length - 1)]
      const px = doorX
      const pz = 14.5
      // Glowing emerald/gold staging pad
      box(px, 0.035, pz, 4.4, 0.04, 3.1, green, 'glow')
      box(px, 0.06, pz, 4.1, 0.03, 2.8, 0x24594d)
      for (const ox of [-1.05, 1.05]) {
        box(px + ox, 0.14, pz, 1.55, 0.14, 1.75, 0xffffff, 'pallet')
        box(px + ox, 0.78, pz, 1.42, 1.12, 1.55, 0x9bd6b5, 'wrapped')
      }
      sign(px, 2.15, pz + 0.02, tr.ref + ' · ' + format(tr.units) + ' ' + tr.item.toUpperCase(), 4.3, 0.74, 0x1e5c4a, 0, '#f4fff8', '#75dcaf')
      target(
        'transfer',
        idx,
        px,
        1.1,
        pz,
        4.6,
        2.6,
        3.2,
        tr.ref + ' · ' + tr.item,
        format(tr.units) + ' units confirmed · ' + tr.proof + (tr.confirmed_at ? ' (' + tr.confirmed_at + ' GST)' : '')
      )
    })
  }

  // Clickable GRN-99 / TR-499 linked receipt indicator in WH-02 Audit View
  if (model.audit && model.receipts.length > 0) {
    model.receipts.forEach((rc, idx) => {
      const doorX = doors[Math.min(doors.length - 1, idx + 1)]
      const rx = doorX
      const rz = 13.6
      box(rx, 0.04, rz, 3.6, 0.04, 2.4, green, 'glow')
      box(rx, 0.14, rz, 1.6, 0.14, 1.6, 0xffffff, 'pallet')
      box(rx, 0.68, rz, 1.4, 0.94, 1.4, 0x9ad3b2, 'carton')
      sign(rx, 1.85, rz, rc.proof + ' · ' + rc.ref, 4.0, 0.66, 0x1e5c4a, 0, '#f4fff8', '#75dcaf')
      target(
        'receipt',
        idx,
        rx,
        0.95,
        rz,
        3.8,
        2.2,
        2.6,
        rc.proof + ' · ' + rc.ref,
        format(rc.units) + ' units verified receipt matching inter-warehouse transfer ' + rc.ref
      )
    })
  }

  // Parked box trailers on outer docks for Mega Hubs / Overflow Shed
  if (!model.restricted && profile.hasYardTrailers) {
    const trailerDoors = profile.feature === 'crane' ? [doors[0], doors[doors.length - 1]] : [doors[0]]
    for (const x of trailerDoors) {
      box(x, 1.75, 26.8, 3.1, 3.3, 11.5, trim, 'cladding')
      box(x, 1.25, 26.8, 3.15, 0.44, 11.6, profile.accent)
      box(x, -0.04, 26.8, 2.82, 0.22, 11.6, dark)
      sign(x, 2.05, 32.58, model.site.id, 2.36, 0.68, profile.accent)
      for (const dz of [22, 23.2, 30.6]) {
        for (const s of [-1, 1]) {
          const tire = new T.Mesh(new T.CylinderGeometry(0.54, 0.54, 0.46, 16), m.steel)
          tire.position.set(x + s * 1.24, 0, dz)
          tire.rotation.z = Math.PI / 2
          fixed.add(tire)
        }
      }
    }
  }

  // Thermal exclusion volume + rising smoke/heat particles for WH-04 reported alarm zone
  const thermal: T.Mesh<T.BoxGeometry, T.MeshBasicMaterial>[] = []
  const vapor: T.Points[] = []
  function alarm(x: number, z: number, height: number) {
    const material = new T.MeshBasicMaterial({
      color: hazard,
      transparent: true,
      opacity: 0.27,
      depthWrite: false,
      toneMapped: false,
    })
    const volume = new T.Mesh(new T.BoxGeometry(9.35, height + 0.9, 3.1), material)
    volume.position.set(x, (height + 0.9) / 2, z)
    fixed.add(volume)
    thermal.push(volume)
    const stroke = new T.LineSegments(
      new T.EdgesGeometry(volume.geometry),
      new T.LineBasicMaterial({ color: 0xff9360, toneMapped: false })
    )
    stroke.position.copy(volume.position)
    fixed.add(stroke)
    for (const s of [-1, 1]) {
      box(x, height + 0.9, z + s * 1.55, 9.42, 0.09, 0.09, 0xff7241, 'glow')
      for (const corner of [-1, 1]) box(x + corner * 4.67, (height + 0.9) / 2, z + s * 1.55, 0.09, height + 0.9, 0.09, hazard, 'glow')
    }
    box(x, 0.04, z, 9.51, 0.035, 3.26, 0x6b2717)
    box(x, 0.07, z + 1.64, 9.55, 0.053, 0.095, hazard, 'glow')
    const pts = new T.BufferGeometry()
    const p = Array.from({ length: 28 }, () => [(r() - 0.5) * 7.2, r() * 4.2, (r() - 0.5) * 1.5]).flat()
    pts.setAttribute('position', new T.Float32BufferAttribute(p, 3))
    const mist = texture(64, 64, (c) => {
      const g = c.createRadialGradient(32, 32, 0, 32, 32, 32)
      g.addColorStop(0, '#ceb8a8c4')
      g.addColorStop(1, '#75685900')
      c.fillStyle = g
      c.fillRect(0, 0, 64, 64)
    })
    const smoke = new T.Points(
      pts,
      new T.PointsMaterial({ map: mist, size: 3.1, transparent: true, opacity: 0.48, depthWrite: false })
    )
    smoke.position.set(x, height - 0.5, z)
    haze.add(smoke)
    vapor.push(smoke)
  }

  // Two-zone forensic perimeter frame on WH-04 in Insurance Evidence mode
  if (model.fire && model.insurance && !model.before && model.zoneExposure.length > 0) {
    const laneZ = front - 3.4
    const startX = Math.max(-w / 2 + 1.4, cols[0] - 4.7)
    const endX = Math.min(w / 2 - 1.4, cols[cols.length - 1] + 4.7)
    const spanW = endX - startX
    const cx = (startX + endX) / 2
    const topZ = Math.max(back + 1.5, front - (profile.rows - 1) * rowPitch - 3.2)
    const zA = model.zoneExposure.find((z) => !z.alarm)
    const zB = model.zoneExposure.find((z) => z.alarm)
    if (zA) {
      sign(cx, 0.08, front + 2.8, 'ZONE ' + zA.zone + ' · AED ' + format(zA.amount), Math.min(12.5, spanW * 0.62), 1.1, 0x3b4e57, 0, '#f5ebd8', '#8b9ea5')
      const last = parent.children[parent.children.length - 1]
      last.rotation.x = -Math.PI / 2
      box(cx, 0.06, front + 2.15, spanW, 0.05, 0.14, slate, 'glow')
    }
    if (zB) {
      sign(cx, 0.08, topZ - 0.85, 'ZONE ' + zB.zone + ' · ALARM · AED ' + format(zB.amount), Math.min(13.5, spanW * 0.72), 1.15, 0x6b2717, 0, '#fff3dc', '#d95338')
      const last = parent.children[parent.children.length - 1]
      last.rotation.x = -Math.PI / 2
      box(cx, 0.06, laneZ - 1.35, spanW, 0.05, 0.14, hazard, 'glow')
    }
  }

  // Build racks parametrically (matching each warehouse's exact tier height!)
  const points = mapBaysToPositions(bays, model, positions)
  const alerted = model.count && bays.some((b) => b.status === 'hold' || b.status === 'variance')

  function rack(x: number, z: number, idx: number) {
    const bay = idx >= 0 ? bays[idx] : undefined
    const qc = bay?.status === 'hold'
    const flag = qc || bay?.status === 'variance'
    const alarmed = bay?.status === 'alarm'
    const receivingBay = bay && ['approved', 'proposed', 'capacity'].includes(bay.status)
    const neutral = !bay || bay.status === 'empty'
    const shade = alerted && !flag ? 0.4 : neutral ? 0.78 : 1
    const code = bay?.location || (receivingBay ? 'RECEIVING' : 'UNASSIGNED')
    const tint = alarmed
      ? 0xa8402b
      : flag
        ? 0x96631c
        : receivingBay && model.approved
          ? 0x24594d
          : 0x36454b
    const tiers = qc ? 2 : profile.tiers
    const height = tiers * 1.72 + 0.3
    const occupancy = bay && bay.referenceCount ? Math.min(1, bay.count / bay.referenceCount) : 0
    for (let post = 0; post <= 5; post++) {
      const a = x - 4.22 + post * 1.688
      for (const dz of [-0.95, 0.95]) {
        box(a, height / 2, z + dz, 0.088, height, 0.117, 0x4b6e7a, 'steel')
        box(a, 0.35, z + dz, 0.21, 0.64, 0.21, amber)
        box(a, 0.095, z + dz, 0.31, 0.16, 0.35, iron)
      }
      for (let j = 0; j < tiers; j++) box(a, 1 + j * 1.72, z, 0.057, 0.062, 2.49, zinc, 'steel', j % 2 ? 0.72 : -0.72)
    }
    for (let level = 0; level < tiers; level++) {
      const y = level * 1.72 + 0.21
      for (const dz of [-0.95, 0.95]) box(x, y, z + dz, 8.64, 0.155, 0.138, 0xc17a3c)
      for (let wire = 0; wire < 7; wire++) box(x, y, z - 0.86 + wire * 0.285, 8.39, 0.054, 0.036, zinc, 'steel')
      for (let j = 0; j < 5; j++) {
        const a = x - 3.375 + j * 1.688
        const fraction = neutral
          ? r() < 0.67
            ? 1
            : 0
          : T.MathUtils.clamp(occupancy * tiers * 5 * 0.79 - level * 5 - j, 0, 1)
        if (!fraction) continue
        const h = (0.86 + 0.4 * r()) * Math.max(0.28, fraction)
        for (const dz of [-0.64, 0, 0.64]) box(a, y + 0.13, z + dz, 1.47, 0.125, 0.17, 0xffffff, 'pallet')
        for (const dx of [-0.58, -0.18, 0.18, 0.58]) box(a + dx, y + 0.22, z, 0.24, 0.095, 1.57, 0xffffff, 'pallet')
        const wrapped = r() > 0.68
        const col = new T.Color(receivingBay ? (model.approved ? 0x98cdac : 0xf5c876) : 0xffffff)
        col.multiplyScalar(shade * (0.7 + 0.3 * r()))
        box(a, y + 0.28 + h / 2, z, 1.42, h, 1.54, col.getHex(), wrapped ? 'wrapped' : 'carton')
        box(a, y, z + 1.031, 0.29, 0.1, 0.01, ivory)
      }
    }
    if (!bay) return
    target(qc ? 'qc' : 'rack', idx, x, height / 2, z, 8.72, height + 0.2, 2.26, code, bay.detail)
    if (!neutral) {
      sign(x, height - 0.15, z + 1.09, code, qc ? 2.05 : 3.8, qc ? 0.4 : 0.76, tint)
      sign(x + 4.38, height - 0.55, z, code, qc ? 1.05 : 1.85, qc ? 0.24 : 0.44, tint, Math.PI / 2)
      sign(x, 1.98, z + 1.07, receivingBay ? format(bay.count) + ' / DAY' : format(bay.count) + ' UNITS', qc ? 1.35 : 2.25, qc ? 0.24 : 0.38, iron)
    }

    // Verified pre-alarm departure indicator in Insurance Evidence mode
    const bayDepartures = model.insurance && !model.before ? model.departures.get(bay.key) : undefined
    if (bayDepartures && bayDepartures.length > 0) {
      const totalMoved = bayDepartures.reduce((n, dItem) => n + dItem.units, 0)
      const label = 'EXCLUDED −' + format(totalMoved) + ' · ' + bayDepartures[0].ref
      sign(x, height + 1.05, z + 1.06, label, 5.2, 0.76, 0x705115, 0, '#fff5d9', '#cc9e4c')
      const outlineGeo = new T.BoxGeometry(8.92, height + 0.22, 2.46)
      const outline = new T.LineSegments(
        new T.EdgesGeometry(outlineGeo),
        new T.LineBasicMaterial({ color: gold, toneMapped: false })
      )
      outlineGeo.dispose()
      outline.position.set(x, height / 2, z)
      fixed.add(outline)
    }

    if (alarmed) alarm(x, z, height)
    if (flag) {
      const geometry = new T.BoxGeometry(8.9, height + 0.18, 2.44)
      const outline = new T.LineSegments(
        new T.EdgesGeometry(geometry),
        new T.LineBasicMaterial({ color: gold, toneMapped: false })
      )
      geometry.dispose()
      outline.position.set(x, height / 2, z)
      fixed.add(outline)
      const cone = new T.Mesh(
        new T.ConeGeometry(3.3, Math.min(8.2, wh - 0.8), 24, 1, true),
        new T.MeshBasicMaterial({
          color: 0xffcc66,
          transparent: true,
          opacity: 0.068,
          depthWrite: false,
          blending: T.AdditiveBlending,
        })
      )
      cone.position.set(x, Math.min(4.7, wh * 0.5), z)
      fixed.add(cone)
      const spot = new T.SpotLight(0xffdb8a, 140, 15, 0.68, 0.76)
      spot.position.set(x, wh - 0.6, z + 1.8)
      spot.target.position.set(x, 0, z)
      scene.add(spot, spot.target)
    }
  }

  for (const { x, z } of grid) {
    const idx = points.findIndex((p) => Math.abs(p.x - x) < 0.01 && Math.abs(p.z - z) < 0.01)
    rack(x, z, idx)
  }
  const qcIdx = model.profile.hasCage || model.count ? bays.findIndex((b) => b.status === 'hold') : -1
  if (qcIdx >= 0) {
    rack(points[qcIdx].x, points[qcIdx].z, qcIdx)
  } else if (profile.hasCage || model.count) {
    target(
      'qc',
      -1,
      cageX,
      1.77,
      cageZ,
      9.2,
      3.56,
      8.1,
      'QC HOLD',
      model.count ? format(model.hold) + ' units held within count' : 'Quarantine area · No bin record supplied'
    )
  }

  // Parametric counterbalance forklift kept strictly inside the wide side aisle
  const fx = aisleMarginX
  const fz = Math.min(11.5, front + 0.8)
  const lift = (a: number, b: number, c: number, l: number, h: number, t: number, color: number, rx = 0) =>
    box(fx + a * 0.9, b * 0.9, fz + c * 0.9, l * 0.9, h * 0.9, t * 0.9, color === yellow ? 0xb88136 : color, 'matte', rx)
  lift(0, 0.65, 0, 1.45, 0.68, 2.48, yellow)
  lift(0, 0.84, -1.05, 1.54, 0.75, 0.7, 0x925723)
  lift(0, 0.49, -1.38, 1.45, 0.24, 0.17, iron)
  lift(0, 1, 0, 1.35, 0.18, 1.5, dark)
  lift(0, 1.28, -0.45, 0.83, 0.25, 0.74, dark)
  lift(0, 1.61, -0.72, 0.78, 0.87, 0.17, dark, -0.11)
  lift(0, 1.3, 0.49, 0.1, 0.77, 0.1, iron, -0.31)
  lift(0, 1.68, 0.37, 0.51, 0.07, 0.27, dark)
  lift(0, 2.66, -0.05, 1.55, 0.14, 1.9, iron)
  lift(0, 2.8, -0.77, 0.15, 0.22, 0.15, hazard)
  for (const s of [-1, 1]) {
    for (const offset of [-0.86, 0.81]) {
      lift(s * 0.66, 1.82, offset, 0.099, 1.65, 0.11, iron)
      for (const [radius, length, col] of [
        [0.42, 0.27, dark],
        [0.24, 0.29, steel],
        [0.126, 0.32, yellow],
      ]) {
        const wheel = new T.Mesh(
          new T.CylinderGeometry(radius, radius, length, 18),
          new T.MeshStandardMaterial({ color: col })
        )
        wheel.rotation.z = Math.PI / 2
        wheel.position.set(fx + s * 0.64, 0.4, fz + offset * 0.9)
        wheel.castShadow = true
        fixed.add(wheel)
      }
    }
    lift(s * 0.51, 1.61, 1.36, 0.15, 3.1, 0.15, iron)
    lift(s * 0.34, 1.6, 1.37, 0.08, 2.77, 0.08, steel)
    lift(s * 0.43, 0.65, 1.6, 0.13, 1.05, 0.12, dark)
    lift(s * 0.43, 0.16, 2.45, 0.13, 0.085, 1.75, iron)
    lift(s * 0.55, 2.52, 0.94, 0.25, 0.14, 0.085, ivory)
  }
  for (let l = 0; l < 4; l++) lift(0, 0.54 + l * 0.36, 1.49, 1.28, 0.085, 0.1, iron)
  lift(0, 3.09, 1.36, 1.16, 0.12, 0.18, iron)

  const cube = new T.BoxGeometry()
  for (const [group, batch] of batches) {
    for (const [name, parts] of batch) {
      const inst = new T.InstancedMesh(cube, m[name], parts.length)
      parts.forEach(({ matrix, color }, i) => {
        inst.setMatrixAt(i, matrix)
        inst.setColorAt(i, new T.Color(color))
      })
      if (group === web) inst.userData.finish = m[name]
      inst.castShadow = group === fixed && !['glow', 'glass', 'pallet', 'mesh'].includes(name)
      inst.receiveShadow = group === fixed
      group.add(inst)
    }
  }

  const unit = new T.EdgesGeometry(cube)
  const focus = new T.LineSegments(unit, new T.LineBasicMaterial({ color: 0xffca66, toneMapped: false }))
  const hover = new T.LineSegments(unit, new T.LineBasicMaterial({ color: 0xfff3dd, toneMapped: false }))
  focus.visible = hover.visible = false
  scene.add(focus, hover)

  function outline(t: Target | undefined, highlight = false) {
    const wire = highlight ? hover : focus
    wire.visible = !!t
    if (!t) return
    wire.position.copy(t.at)
    wire.scale.copy(t.size).addScalar(0.18)
  }

  function mode(view: View) {
    const cut = view === 'Cutaway'
    near.visible = roof.visible = !cut
    for (const part of web.children) {
      if (part instanceof T.InstancedMesh) {
        part.material = cut ? m.ghost : part.userData.finish
      }
    }
  }

  function animate(time: number, part: number) {
    shutters.forEach((leaf, i) => {
      leaf.scale.y = i < activeDoors ? 1 - 0.92 * part : 1
    })
    thermal.forEach((v, i) => {
      v.material.opacity = 0.28 + 0.08 * Math.sin(time * 2.1 + i)
    })
    vapor.forEach((p) => {
      const pos = p.geometry.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const y = (time * 0.56 + i * 0.671) % 4.9
        pos.setY(i, y)
        pos.setZ(i, Math.sin(i * 3 + y * 0.6) * 0.54)
      }
      pos.needsUpdate = true
    })
  }

  function dispose() {
    const assets = new Set<{ dispose: () => void }>(Object.values(m))
    for (const mat of Object.values(m)) {
      for (const v of Object.values(mat)) {
        if (v instanceof T.Texture) assets.add(v)
      }
    }
    scene.traverse((obj) => {
      if (obj instanceof T.InstancedMesh) assets.add(obj)
      if (obj instanceof T.Line || obj instanceof T.Mesh || obj instanceof T.Points) {
        assets.add(obj.geometry)
        assets.add(obj.material)
        if ('map' in obj.material && obj.material.map) assets.add(obj.material.map)
      }
    })
    assets.forEach((a) => a.dispose())
  }

  return { targets, outline, mode, animate, dispose, animated: thermal.length > 0, receiving }
}
