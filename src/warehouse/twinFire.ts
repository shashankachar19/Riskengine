import * as T from 'three'

export type FireOptions = {
  x: number
  z: number
  height: number
  primary: boolean
  seed: number
}

export type BayFire = {
  group: T.Group
  light: T.PointLight
  update: (elapsed: number) => void
  dispose: () => void
}

function seeded(seed: number) {
  let state = seed >>> 0 || 1
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0xffffffff
  }
}

function makeCanvas(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (ctx) draw(ctx)
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/**
 * Multi-tongue wispy flame silhouette (NormalBlending).
 * Narrow jagged tips tapering up from a softly feathered flat-bottomed base so
 * flames look anchored to burning cartons instead of floating oval petals.
 */
function createFlameBodyTexture(variant: 0 | 1) {
  return makeCanvas(128, 256, (ctx) => {
    ctx.clearRect(0, 0, 128, 256)

    const drawLick = (
      cx: number,
      baseW: number,
      tipX: number,
      tipY: number,
      sway: number,
      alpha: number
    ) => {
      const baseY = 250
      const span = baseY - tipY
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.beginPath()
      ctx.moveTo(cx - baseW * 0.5, baseY)
      ctx.bezierCurveTo(
        cx - baseW * 0.72 + sway * 0.15,
        baseY - span * 0.3,
        tipX - baseW * 0.25 - sway * 0.45,
        tipY + span * 0.36,
        tipX,
        tipY
      )
      ctx.bezierCurveTo(
        tipX + baseW * 0.18 + sway * 0.25,
        tipY + span * 0.34,
        cx + baseW * 0.68 - sway * 0.2,
        baseY - span * 0.28,
        cx + baseW * 0.5,
        baseY
      )
      ctx.closePath()

      const g = ctx.createLinearGradient(cx, baseY, tipX, tipY)
      g.addColorStop(0.0, 'rgba(255, 224, 148, 0.92)') // warm yellow-amber base
      g.addColorStop(0.18, 'rgba(255, 148, 38, 0.94)') // #FF9F2E bright amber
      g.addColorStop(0.48, 'rgba(226, 74, 22, 0.88)') // #E6511A burnt orange
      g.addColorStop(0.76, 'rgba(138, 28, 14, 0.62)') // #7A180E deep crimson lick
      g.addColorStop(1.0, 'rgba(92, 16, 10, 0.0)')
      ctx.fillStyle = g
      ctx.fill()
      ctx.restore()
    }

    if (variant === 0) {
      drawLick(64, 46, 56, 12, -16, 0.9)
      drawLick(42, 30, 30, 56, 14, 0.76)
      drawLick(86, 32, 98, 44, -18, 0.78)
      drawLick(56, 26, 74, 34, 12, 0.66)
      drawLick(74, 24, 52, 84, -12, 0.62)
    } else {
      drawLick(50, 38, 38, 16, -18, 0.88)
      drawLick(78, 36, 92, 26, 16, 0.86)
      drawLick(64, 32, 60, 48, 14, 0.74)
      drawLick(36, 24, 22, 82, 10, 0.66)
      drawLick(90, 22, 104, 88, -10, 0.62)
    }

    // Soft horizontal + bottom-only fade (leaves flame bases gently feathered into pallets, never egg-round).
    ctx.globalCompositeOperation = 'destination-in'
    const vFade = ctx.createLinearGradient(0, 256, 0, 0)
    vFade.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)')
    vFade.addColorStop(0.09, 'rgba(255, 255, 255, 0.96)')
    vFade.addColorStop(0.78, 'rgba(255, 255, 255, 0.9)')
    vFade.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)')
    ctx.fillStyle = vFade
    ctx.fillRect(0, 0, 128, 256)

    const hFade = ctx.createLinearGradient(0, 0, 128, 0)
    hFade.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)')
    hFade.addColorStop(0.14, 'rgba(255, 255, 255, 1.0)')
    hFade.addColorStop(0.86, 'rgba(255, 255, 255, 1.0)')
    hFade.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)')
    ctx.fillStyle = hFade
    ctx.fillRect(0, 0, 128, 256)
    ctx.globalCompositeOperation = 'source-over'
  })
}

/**
 * Narrow internal luminous flame tongues (AdditiveBlending at restrained opacity).
 */
function createFlameCoreTexture() {
  return makeCanvas(128, 256, (ctx) => {
    ctx.clearRect(0, 0, 128, 256)
    const drawInner = (cx: number, w: number, tipX: number, tipY: number, a: number) => {
      ctx.save()
      ctx.globalAlpha = a
      ctx.beginPath()
      ctx.moveTo(cx - w * 0.5, 246)
      ctx.quadraticCurveTo(cx - w * 0.6, (246 + tipY) * 0.58, tipX, tipY)
      ctx.quadraticCurveTo(cx + w * 0.6, (246 + tipY) * 0.58, cx + w * 0.5, 246)
      ctx.closePath()
      const g = ctx.createLinearGradient(cx, 246, tipX, tipY)
      g.addColorStop(0.0, 'rgba(255, 241, 194, 0.9)') // #FFF1C2 hot core
      g.addColorStop(0.35, 'rgba(255, 159, 46, 0.68)') // #FF9F2E amber
      g.addColorStop(0.75, 'rgba(230, 81, 26, 0.2)') // #E6511A orange
      g.addColorStop(1.0, 'rgba(122, 24, 14, 0.0)')
      ctx.fillStyle = g
      ctx.fill()
      ctx.restore()
    }
    drawInner(64, 30, 60, 74, 0.85)
    drawInner(48, 20, 42, 118, 0.55)
    drawInner(80, 20, 86, 112, 0.55)

    ctx.globalCompositeOperation = 'destination-in'
    const vFade = ctx.createLinearGradient(0, 256, 0, 40)
    vFade.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)')
    vFade.addColorStop(0.14, 'rgba(255, 255, 255, 1.0)')
    vFade.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)')
    ctx.fillStyle = vFade
    ctx.fillRect(0, 0, 128, 256)
    ctx.globalCompositeOperation = 'source-over'
  })
}

/**
 * Rich billowing charcoal-slate soot plume so smoke reads clearly against BOTH
 * the warm concrete hall AND the #161412 studio background — never pale steam.
 */
function createSmokeTexture(warmUnderGlow: boolean) {
  return makeCanvas(128, 128, (ctx) => {
    ctx.clearRect(0, 0, 128, 128)
    const lobes = [
      { x: 64, y: 62, r: 44, a: 0.9 },
      { x: 40, y: 58, r: 34, a: 0.78 },
      { x: 88, y: 56, r: 34, a: 0.74 },
      { x: 56, y: 38, r: 32, a: 0.7 },
      { x: 76, y: 78, r: 32, a: 0.66 },
      { x: 48, y: 78, r: 28, a: 0.62 },
    ]
    for (const l of lobes) {
      const g = ctx.createRadialGradient(l.x, l.y, 4, l.x, l.y, l.r)
      // Mid-dark smoky charcoal (#3E342E -> #2A221D) reads as real soot against dark #161412 backdrop.
      g.addColorStop(0.0, `rgba(64, 52, 46, ${l.a})`)
      g.addColorStop(0.45, `rgba(48, 38, 33, ${l.a * 0.78})`)
      g.addColorStop(0.78, `rgba(34, 27, 23, ${l.a * 0.34})`)
      g.addColorStop(1.0, 'rgba(31, 25, 22, 0.0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2)
      ctx.fill()
    }
    if (warmUnderGlow) {
      const glow = ctx.createRadialGradient(64, 86, 4, 64, 82, 42)
      glow.addColorStop(0.0, 'rgba(184, 82, 36, 0.62)') // warm flame reflection on lowest soot
      glow.addColorStop(0.5, 'rgba(138, 59, 30, 0.3)') // #8A3B1E
      glow.addColorStop(1.0, 'rgba(138, 59, 30, 0.0)')
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(64, 82, 42, 0, Math.PI * 2)
      ctx.fill()
    }
  })
}

function createEmberTexture() {
  return makeCanvas(32, 32, (ctx) => {
    ctx.clearRect(0, 0, 32, 32)
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 15)
    g.addColorStop(0.0, 'rgba(255, 244, 204, 1.0)')
    g.addColorStop(0.36, 'rgba(255, 194, 102, 0.96)') // #FFC266
    g.addColorStop(0.72, 'rgba(255, 110, 36, 0.45)') // #FF6E24
    g.addColorStop(1.0, 'rgba(255, 110, 36, 0.0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 32, 32)
  })
}

function createWarmSpillTexture() {
  return makeCanvas(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62)
    g.addColorStop(0.0, 'rgba(255, 118, 32, 0.42)')
    g.addColorStop(0.45, 'rgba(220, 72, 22, 0.2)')
    g.addColorStop(0.8, 'rgba(122, 24, 14, 0.05)')
    g.addColorStop(1.0, 'rgba(122, 24, 14, 0.0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
  })
}

type FlameUnit = {
  pivot: T.Group
  bodyMat: T.MeshBasicMaterial
  coreMat: T.MeshBasicMaterial
  baseW: number
  baseH: number
  baseBodyOpacity: number
  baseCoreOpacity: number
  phase: number
  speed: number
  tiltX: number
  tiltZ: number
}

type SmokePuff = {
  sprite: T.Sprite
  baseX: number
  baseY: number
  baseZ: number
  rise: number
  driftX: number
  driftZ: number
  startScale: number
  endScale: number
  maxOpacity: number
  speed: number
  phase: number
  rotSpeed: number
  baseRot: number
}

type EmberSeed = {
  x: number
  y: number
  z: number
  rise: number
  speed: number
  phase: number
  curl: number
  freq: number
  color: T.Color
}

/**
 * Procedural Zone B rack fire cluster:
 * - Multi-tongue jagged crossed-quad flames (0 / 60 / 120 deg) seated inside pallet levels
 *   with NormalBlending crimson-orange body + restrained AdditiveBlending yellow-amber core
 * - Dynamic warm-orange PointLight bounce (finite range, decay=2)
 * - Charcoal-slate soot plumes with warm #8A3B1E flame under-glow near the crown
 * - Additive amber embers drifting upward with sinusoidal curl and vertical fade
 */
export function createBayFire({ x, z, height, primary, seed }: FireOptions): BayFire {
  const rand = seeded(seed)
  const group = new T.Group()
  group.position.set(x, 0, z)

  const disposables = new Set<{ dispose: () => void }>()
  const bodyTexA = createFlameBodyTexture(0)
  const bodyTexB = createFlameBodyTexture(1)
  const coreTex = createFlameCoreTexture()
  const sootTex = createSmokeTexture(false)
  const warmSootTex = createSmokeTexture(true)
  const emberTex = createEmberTexture()
  const spillTex = createWarmSpillTexture()
  for (const t of [bodyTexA, bodyTexB, coreTex, sootTex, warmSootTex, emberTex, spillTex]) {
    disposables.add(t)
  }

  const quadGeo = new T.PlaneGeometry(1, 1)
  quadGeo.translate(0, 0.5, 0)
  disposables.add(quadGeo)

  const spillGeo = new T.PlaneGeometry(primary ? 6.6 : 3.4, primary ? 3.8 : 2.2)
  disposables.add(spillGeo)

  // Subtle warm orange floor reflection beneath the burning bay (no white core).
  const glowMat = new T.MeshBasicMaterial({
    map: spillTex,
    transparent: true,
    opacity: primary ? 0.44 : 0.22,
    blending: T.AdditiveBlending,
    depthWrite: false,
    toneMapped: true,
    side: T.DoubleSide,
  })
  disposables.add(glowMat)
  const floorSpill = new T.Mesh(spillGeo, glowMat)
  floorSpill.rotation.x = -Math.PI / 2
  floorSpill.position.set(primary ? -0.25 : 2.0, 0.14, primary ? 1.1 : 0.65)
  floorSpill.renderOrder = 1
  group.add(floorSpill)

  // Seated directly into rack levels (top shelf top is ~5.65 m; top cartons end ~6.75–7.05 m).
  // Crown bases sink slightly into the cartons (5.30–5.55 m) so zero flames hover in midair!
  const crownBase = Math.max(4.6, height - 1.72) // ~5.46 m on WH-04 (height 7.18 m)
  const specs = primary
    ? [
        // Lower-mid weaving pockets (level 2–3, tucked naturally between cartons)
        { dx: -1.7, dy: 2.05, dz: 0.46, w: 1.05, h: 1.85, bodyOp: 0.72, coreOp: 0.3, v: 0 },
        { dx: 0.4, dy: 2.1, dz: 0.38, w: 0.95, h: 1.7, bodyOp: 0.64, coreOp: 0.24, v: 1 },
        // Mid-rack roaring heart (level 3, nestled inside bay)
        { dx: -2.05, dy: 3.72, dz: 0.3, w: 1.55, h: 2.75, bodyOp: 0.84, coreOp: 0.36, v: 1 },
        { dx: -0.7, dy: 3.68, dz: 0.45, w: 1.85, h: 3.05, bodyOp: 0.88, coreOp: 0.4, v: 0 },
        { dx: 0.68, dy: 3.74, dz: 0.25, w: 1.5, h: 2.65, bodyOp: 0.82, coreOp: 0.34, v: 1 },
        { dx: 1.85, dy: 3.78, dz: 0.4, w: 1.15, h: 2.15, bodyOp: 0.7, coreOp: 0.26, v: 0 },
        // Upper rack crown erupting straight out of top cartons (~8.0–8.9 m tips, 0.9–1.9 m above top cartons)
        { dx: -2.05, dy: crownBase - 0.12, dz: 0.05, w: 1.85, h: 3.05, bodyOp: 0.9, coreOp: 0.38, v: 0 },
        { dx: -0.85, dy: crownBase - 0.08, dz: 0.36, w: 2.2, h: 3.45, bodyOp: 0.94, coreOp: 0.42, v: 1 },
        { dx: 0.22, dy: crownBase - 0.1, dz: -0.1, w: 1.95, h: 3.25, bodyOp: 0.92, coreOp: 0.38, v: 0 },
        { dx: 1.25, dy: crownBase - 0.12, dz: 0.34, w: 1.58, h: 2.75, bodyOp: 0.84, coreOp: 0.32, v: 1 },
        { dx: 2.2, dy: crownBase - 0.18, dz: 0.08, w: 1.2, h: 2.25, bodyOp: 0.72, coreOp: 0.24, v: 0 },
      ]
    : [
        // Smaller secondary flare near the inner edge of Zone B rear bay (B-02-01)
        { dx: 1.55, dy: 3.82, dz: 0.36, w: 0.92, h: 1.8, bodyOp: 0.74, coreOp: 0.26, v: 0 },
        { dx: 2.45, dy: 3.86, dz: 0.08, w: 0.78, h: 1.55, bodyOp: 0.64, coreOp: 0.22, v: 1 },
        { dx: 1.82, dy: crownBase - 0.08, dz: 0.24, w: 1.28, h: 2.35, bodyOp: 0.82, coreOp: 0.3, v: 1 },
        { dx: 2.62, dy: crownBase - 0.12, dz: -0.08, w: 1.0, h: 1.95, bodyOp: 0.68, coreOp: 0.24, v: 0 },
      ]

  const flames: FlameUnit[] = specs.map((spec, idx) => {
    const bodyMat = new T.MeshBasicMaterial({
      map: spec.v === 0 ? bodyTexA : bodyTexB,
      transparent: true,
      opacity: spec.bodyOp,
      blending: T.NormalBlending,
      depthWrite: false,
      side: T.DoubleSide,
      toneMapped: false,
    })
    const coreMat = new T.MeshBasicMaterial({
      map: coreTex,
      transparent: true,
      opacity: spec.coreOp,
      blending: T.AdditiveBlending,
      depthWrite: false,
      side: T.DoubleSide,
      toneMapped: true,
    })
    disposables.add(bodyMat)
    disposables.add(coreMat)

    const pivot = new T.Group()
    pivot.position.set(spec.dx, spec.dy, spec.dz)
    const baseRotY = idx * 0.52 + rand() * 0.45
    // Three crossed quads (0 / 60 / 120 deg) prevent flat knife-edge silhouettes from any angle.
    for (let k = 0; k < 3; k++) {
      const rotY = baseRotY + (k * Math.PI) / 3
      const rotX = (rand() - 0.5) * 0.08
      const bodyPlane = new T.Mesh(quadGeo, bodyMat)
      bodyPlane.rotation.y = rotY
      bodyPlane.rotation.x = rotX
      bodyPlane.renderOrder = 3
      pivot.add(bodyPlane)

      const corePlane = new T.Mesh(quadGeo, coreMat)
      corePlane.rotation.y = rotY
      corePlane.rotation.x = rotX
      corePlane.scale.set(0.68, 0.72, 0.68)
      corePlane.renderOrder = 4
      pivot.add(corePlane)
    }
    pivot.scale.set(spec.w, spec.h, spec.w)
    group.add(pivot)
    return {
      pivot,
      bodyMat,
      coreMat,
      baseW: spec.w,
      baseH: spec.h,
      baseBodyOpacity: spec.bodyOp,
      baseCoreOpacity: spec.coreOp,
      phase: rand() * Math.PI * 2,
      speed: 4.9 + rand() * 3.1,
      tiltX: (rand() - 0.5) * 0.08,
      tiltZ: (rand() - 0.5) * 0.09,
    }
  })

  // Dynamic warm-orange PointLight nestled inside the burning bay (decay=2, finite range).
  const baseLightIntensity = primary ? 112 : 42
  const light = new T.PointLight(0xff6318, baseLightIntensity, primary ? 17.5 : 13.5, 2)
  const lightBaseX = primary ? -0.35 : 2.05
  const lightBaseY = primary ? 4.3 : 4.9
  const lightBaseZ = primary ? 1.95 : 1.45
  light.position.set(lightBaseX, lightBaseY, lightBaseZ)
  light.castShadow = false
  group.add(light)

  // Billowing smoky charcoal plumes rising visibly through the crown flames and above the bay.
  const puffCount = primary ? 20 : 8
  const puffs: SmokePuff[] = []
  for (let i = 0; i < puffCount; i++) {
    const lowWarm = i % 3 === 0
    const mat = new T.SpriteMaterial({
      map: lowWarm ? warmSootTex : sootTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: T.NormalBlending,
      color: 0xffffff,
    })
    disposables.add(mat)
    const sprite = new T.Sprite(mat)
    sprite.renderOrder = 2
    group.add(sprite)
    puffs.push({
      sprite,
      baseX: (primary ? -0.3 : 2.0) + (rand() - 0.5) * (primary ? 4.2 : 1.8),
      baseY: Math.max(5.3, height - (primary ? 0.65 : 0.4)) + rand() * 0.6,
      baseZ: (rand() - 0.5) * (primary ? 1.3 : 0.8),
      rise: (primary ? 4.5 : 3.0) + rand() * (primary ? 1.5 : 0.9),
      driftX: (rand() - 0.3) * (primary ? 2.1 : 1.0),
      driftZ: -0.25 + (rand() - 0.5) * 0.9,
      startScale: (primary ? 2.3 : 1.35) + rand() * 0.55,
      endScale: (primary ? 5.6 : 3.4) + rand() * 1.1,
      maxOpacity: lowWarm ? (primary ? 0.72 : 0.46) : primary ? 0.88 : 0.56,
      speed: 0.12 + rand() * 0.08,
      phase: i / puffCount + rand() * 0.04,
      rotSpeed: (rand() - 0.5) * 0.42,
      baseRot: rand() * Math.PI * 2,
    })
  }

  // Rising additive amber embers (22 primary + 6 secondary = 28 total).
  const emberCount = primary ? 22 : 6
  const emberSeeds: EmberSeed[] = []
  const emberPositions = new Float32Array(emberCount * 3)
  const emberColors = new Float32Array(emberCount * 3)
  for (let i = 0; i < emberCount; i++) {
    emberSeeds.push({
      x: (primary ? -0.35 : 2.0) + (rand() - 0.5) * (primary ? 4.5 : 1.8),
      y: primary ? 4.8 + rand() * 2.4 : 5.2 + rand() * 1.4,
      z: (rand() - 0.5) * 1.55,
      rise: (primary ? 5.0 : 3.3) + rand() * 1.6,
      speed: 0.22 + rand() * 0.2,
      phase: rand(),
      curl: 0.35 + rand() * 0.55,
      freq: 2.1 + rand() * 2.5,
      color: new T.Color(i % 2 === 0 ? 0xffc266 : 0xff6e24),
    })
  }
  const emberGeo = new T.BufferGeometry()
  emberGeo.setAttribute('position', new T.BufferAttribute(emberPositions, 3))
  emberGeo.setAttribute('color', new T.BufferAttribute(emberColors, 3))
  disposables.add(emberGeo)

  const emberMat = new T.PointsMaterial({
    map: emberTex,
    size: primary ? 0.42 : 0.28,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.96,
    vertexColors: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  })
  disposables.add(emberMat)

  const embers = new T.Points(emberGeo, emberMat)
  embers.renderOrder = 5
  group.add(embers)

  function update(elapsed: number) {
    for (const f of flames) {
      const t = elapsed * f.speed + f.phase
      const n1 = Math.sin(t)
      const n2 = Math.sin(t * 2.17 + 1.3)
      const n3 = Math.cos(t * 1.63 + 0.7)
      const n4 = 0.5 + 0.5 * Math.sin(t * 2.89 + 2.1)
      f.pivot.scale.set(
        f.baseW * (0.92 + 0.09 * n3),
        f.baseH * (0.86 + 0.14 * n1 + 0.07 * n2),
        f.baseW * (0.92 + 0.09 * n3)
      )
      f.pivot.rotation.z = f.tiltZ + 0.09 * n3
      f.pivot.rotation.x = f.tiltX + 0.045 * Math.sin(t * 1.41)
      f.bodyMat.opacity = f.baseBodyOpacity * (0.82 + 0.18 * n4)
      f.coreMat.opacity = f.baseCoreOpacity * (0.74 + 0.26 * n4)
    }

    const flicker =
      0.86 +
      0.13 * Math.sin(elapsed * 7.3 + seed * 0.1) +
      0.08 * Math.sin(elapsed * 13.7 + 1.2) +
      0.05 * Math.cos(elapsed * 21.9 + 0.4)
    light.intensity = baseLightIntensity * flicker
    light.position.set(
      lightBaseX + Math.sin(elapsed * 5.2 + seed) * 0.14,
      lightBaseY + Math.cos(elapsed * 6.8 + seed) * 0.1,
      lightBaseZ + Math.sin(elapsed * 4.4) * 0.08
    )
    glowMat.opacity = (primary ? 0.42 : 0.22) * (0.84 + 0.18 * flicker)

    for (const p of puffs) {
      const life = (elapsed * p.speed + p.phase) % 1
      const scale = p.startScale + (p.endScale - p.startScale) * Math.pow(life, 0.8)
      p.sprite.scale.set(scale, scale * 0.9, 1)
      p.sprite.position.set(
        p.baseX + p.driftX * life + Math.sin(life * 5.2 + p.phase * 9.0) * 0.3,
        p.baseY + p.rise * life,
        p.baseZ + p.driftZ * life + Math.cos(life * 4.1 + p.phase * 7.0) * 0.2
      )
      p.sprite.material.rotation = p.baseRot + life * p.rotSpeed * 3.0
      const fadeIn = Math.min(1, life / 0.14)
      const fadeOut = Math.pow(Math.max(0, 1 - life), 1.25)
      p.sprite.material.opacity = p.maxOpacity * fadeIn * fadeOut
    }

    const posAttr = emberGeo.attributes.position as T.BufferAttribute
    const colAttr = emberGeo.attributes.color as T.BufferAttribute
    for (let i = 0; i < emberSeeds.length; i++) {
      const s = emberSeeds[i]
      const life = (elapsed * s.speed + s.phase) % 1
      const angle = life * s.freq * Math.PI + s.phase * Math.PI * 2
      posAttr.setXYZ(
        i,
        s.x + Math.sin(angle) * s.curl,
        s.y + life * s.rise,
        s.z + Math.cos(angle * 0.85) * s.curl * 0.65
      )
      const bright = Math.min(1, life / 0.08) * Math.pow(Math.max(0, 1 - life), 1.3)
      colAttr.setXYZ(i, s.color.r * bright, s.color.g * bright, s.color.b * bright)
    }
    posAttr.needsUpdate = true
    colAttr.needsUpdate = true
  }

  update(0.35)

  return {
    group,
    light,
    update,
    dispose() {
      disposables.forEach((asset) => asset.dispose())
    },
  }
}
