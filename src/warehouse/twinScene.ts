import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { buildHall, type Target, type View } from './twinHall'
import type { Bay, TwinData } from './twinData'

export type Selection = { kind: Target['kind']; index: number }
export const easeInOutCubic = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2)
export type Pose = { eye: T.Vector3; look: T.Vector3; fov: number }

export function mountTwin(
  canvas: HTMLCanvasElement,
  tag: HTMLDivElement,
  model: TwinData,
  bays: Bay[],
  pick: (item: Selection) => void,
  unavailable: () => void,
  last?: Pose
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.shadowMap.enabled = true
  // Three r187 removed PCFSoftShadowMap and remaps it to PCFShadowMap. Use the supported path.
  renderer.shadowMap.type = Number(T.REVISION) >= 182 ? T.PCFShadowMap : T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true

  const maxAniso = renderer.capabilities.getMaxAnisotropy()
  const { w, d, back, center } = model.layout
  const wh = model.profile.wallHeight
  const extraYardZ = model.profile.hasYardTrailers ? 34 : 26

  const scene = new T.Scene()
  scene.background = new T.Color(0x161412)
  scene.fog = new T.FogExp2(0x161412, 0.0036)
  const camera = new T.PerspectiveCamera(last?.fov ?? 38, 1, 0.1, 420)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enableDamping = true
  orbit.dampingFactor = 0.11
  orbit.screenSpacePanning = false
  orbit.maxTargetRadius = Math.max(22, Math.max(w, d) * 0.48)
  orbit.minPolarAngle = 0.13
  orbit.maxPolarAngle = Math.PI * 0.465
  orbit.zoomSpeed = 0.72

  const hall = buildHall(scene, model, bays, maxAniso)
  const hemi = new T.HemisphereLight(0xfff2d7, 0xacafa9, 1.55)
  const key = new T.DirectionalLight(0xffe2b7, 3.6)
  key.position.set(-w * 0.52, Math.max(44, wh * 4.5), d * 0.58)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.radius = 2.1
  const halfShadow = Math.max(w / 2, d / 2) + 18
  Object.assign(key.shadow.camera, {
    left: -halfShadow,
    right: halfShadow,
    top: halfShadow,
    bottom: -halfShadow,
    near: 2,
    far: Math.max(140, halfShadow * 3.2),
  })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.bias = -0.00018
  key.shadow.normalBias = 0.025

  const rim = new T.DirectionalLight(0xadcdea, 2.0)
  rim.position.set(w * 0.4, 15, -d * 0.55)
  scene.add(key, hemi, rim)

  for (const z of [back + 8, center, 13]) {
    const lamp = new T.PointLight(0xffdea5, 76, Math.max(20, w * 0.45), 2)
    lamp.position.set(0, wh - 1.1, z)
    scene.add(lamp)
  }

  const ray = new T.Raycaster()
  const pointer = new T.Vector2()
  const down = new T.Vector2()
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let selected: Target | undefined
  let hovered: Target | undefined
  let mode: View = 'Cutaway'
  let frame = 0
  let disposed = false
  let dirty = true
  let first = true
  const doorStart = performance.now()
  const reset = canvas.parentElement?.querySelector<HTMLButtonElement>('.tw-mode button[aria-label]')
  let sampleStart = 0
  let frames = 0
  let lastFrame = 0
  let elapsed = 0
  let flight: { start: number; from: Pose; to: Pose } | undefined

  function pose(): Pose {
    return { eye: camera.position.clone(), look: orbit.target.clone(), fov: camera.fov }
  }
  if (last) {
    camera.position.copy(last.eye)
    orbit.target.copy(last.look)
  } else {
    camera.position.set(w * 0.58, Math.max(46, d * 1.1), Math.max(58, d * 1.45))
    orbit.target.set(0, 3, center)
  }
  camera.lookAt(orbit.target)

  function display(t: Target | undefined) {
    const active = t ?? (mode === 'Cutaway' ? selected : undefined)
    if (!active || (mode === 'Interior' && active === selected)) {
      tag.hidden = true
      return
    }
    const anchor = active.at.clone()
    anchor.y += active.size.y * 0.55
    anchor.project(camera)
    const x = (anchor.x + 1) * canvas.clientWidth / 2
    const y = (1 - anchor.y) * canvas.clientHeight / 2
    const parentRect = canvas.getBoundingClientRect()
    const footer = canvas.parentElement?.querySelector('.tw-inspector')?.getBoundingClientRect()
    const dock = canvas.closest('.ex-main')?.querySelector('.ex-nav')?.getBoundingClientRect()
    const camPill = canvas.parentElement?.querySelector('.tw-mode')?.getBoundingClientRect()
    const name = active.label
    if (tag.textContent !== name) tag.textContent = name
    const hitInspector = !!(footer && x < footer.right - parentRect.left + 64 && y > footer.top - parentRect.top - 10)
    const hitDock = !!(dock && x > dock.left - parentRect.left - 50 && x < dock.right - parentRect.left + 50 && y > dock.top - parentRect.top - 12)
    const hitCam = !!(camPill && x > camPill.left - parentRect.left - 50 && y < camPill.bottom - parentRect.top + 16)
    tag.hidden =
      anchor.z > 1 ||
      anchor.z < -1 ||
      x < 68 ||
      x > canvas.clientWidth - 68 ||
      y < 86 ||
      y > canvas.clientHeight - 24 ||
      hitInspector ||
      hitDock ||
      hitCam
    if (!tag.hidden) tag.style.transform = 'translate3d(' + x + 'px,' + (y - 9) + 'px,0) translate(-50%,-100%)'
  }

  function schedule() {
    if (!frame && !disposed && !document.hidden) frame = requestAnimationFrame(render)
  }
  function invalidate() {
    dirty = true
    schedule()
  }
  function limits() {
    const interior = mode === 'Interior'
    orbit.cursor.copy(interior ? orbit.target : new T.Vector3(0, 0, center))
    orbit.enablePan = !interior
    orbit.minDistance = interior ? 2.8 : 22
    orbit.maxDistance = interior ? 16 : Math.max(220, w * 3.4)
    orbit.minAzimuthAngle = interior ? -1.05 : -Infinity
    orbit.maxAzimuthAngle = interior ? 1.05 : Infinity
    orbit.minPolarAngle = interior ? 1.04 : 0.13
    orbit.maxPolarAngle = interior ? Math.PI * 0.585 : Math.PI * 0.465
  }

  function render(now: number) {
    frame = 0
    if (disposed) return
    let moving = false
    if (flight) {
      const part = motion.matches ? 1 : Math.min(1, Math.max(0, (now - flight.start) / 750))
      const k = easeInOutCubic(part)
      camera.position.lerpVectors(flight.from.eye, flight.to.eye, k)
      orbit.target.lerpVectors(flight.from.look, flight.to.look, k)
      camera.fov = T.MathUtils.lerp(flight.from.fov, flight.to.fov, k)
      camera.updateProjectionMatrix()
      camera.lookAt(orbit.target)
      moving = true
      if (part === 1) {
        flight = undefined
        hall.mode(mode)
        limits()
        orbit.enabled = true
      }
    } else {
      moving = orbit.update()
      if (camera.position.y < 0.55) {
        camera.position.y = 0.55
        camera.lookAt(orbit.target)
      }
    }
    const door = motion.matches ? 1 : easeInOutCubic(Math.min(1, Math.max(0, (now - doorStart) / 1300)))
    const effects = !motion.matches && (hall.animated || (hall.receiving && door < 1))
    if (moving || effects || dirty) {
      const delta = lastFrame ? Math.min(0.05, Math.max(0, (now - lastFrame) / 1000)) : 0.016
      if (!motion.matches && effects) elapsed += delta
      hall.animate(motion.matches ? 0.35 : elapsed, door)
      renderer.render(scene, camera)
      if (moving || dirty) display(hovered)
      if (!lastFrame || now - lastFrame > 500) {
        frames = 0
        sampleStart = now
      } else {
        frames++
      }
      if (reset && now - sampleStart >= 1500) {
        reset.title = 'Reset camera · ' + Math.round((frames * 1000) / (now - sampleStart)) + ' fps during playback'
        frames = 0
        sampleStart = now
      }
      lastFrame = now
      dirty = false
    }
    if (moving || effects || flight) schedule()
  }

  function view(item: Selection, desired: View, immediate = false) {
    selected =
      hall.targets.find((t) => t.index === item.index && t.kind === item.kind) ??
      hall.targets.find((t) => t.index === item.index && t.kind !== 'dock')
    mode = desired
    hovered = undefined
    hall.outline(undefined, true)
    hall.outline(mode === 'Overview' ? undefined : selected)
    const inside = mode === 'Interior' && selected
    const isDockOrTransfer = selected?.kind === 'dock' || selected?.kind === 'transfer' || selected?.kind === 'receipt'
    const isQc = selected?.kind === 'qc'
    const aim = inside ? inside.at.clone() : new T.Vector3(0, 2.8, center + 1.0)
    const eye = new T.Vector3()
    let fov = mode === 'Overview' ? 37 : 38
    if (inside) {
      if (isQc) {
        aim.z += 0.35
        aim.y = Math.min(3.0, Math.max(1.75, aim.y))
        eye.copy(aim).add(new T.Vector3(2.6, 3.2 - aim.y * 0.3, 10.2))
        fov = 56
      } else {
        aim.z += isDockOrTransfer ? 0.4 : 0.55
        aim.y = Math.min(3.5, Math.max(1.65, aim.y))
        eye.copy(aim).add(new T.Vector3(isDockOrTransfer ? 2.4 : 1.8, 2.6 - aim.y * 0.4, isDockOrTransfer ? 6.8 : 7.2))
        fov = 60
      }
    } else {
      const direction =
        mode === 'Overview' ? new T.Vector3(-0.62, 0.62, 1.18) : new T.Vector3(0.48, 0.96, 1.24)
      direction.normalize()
      const right = new T.Vector3().crossVectors(camera.up, direction).normalize()
      const up = new T.Vector3().crossVectors(direction, right)
      let distance = 0
      for (const x of [-w / 2 - 2, w / 2 + 2]) {
        for (const y of [-0.55, wh + 0.6]) {
          for (const z of [back - 2, extraYardZ]) {
            if (y > 0 && z > 20 && mode === 'Cutaway') continue
            const p = new T.Vector3(x, y, z).sub(aim)
            const vertical = p.dot(up)
            const h = Math.max(Math.abs(vertical) / (vertical > 0 ? 0.78 : 0.9), Math.abs(p.dot(right)) / camera.aspect / 0.88)
            distance = Math.max(distance, p.dot(direction) + h / Math.tan(T.MathUtils.degToRad(fov / 2)))
          }
        }
      }
      eye.copy(aim).addScaledVector(direction, Math.min(240, distance * 1.06))
      if (mode === 'Cutaway') {
        // Nudge slightly up-right so bottom dock & top-left HUD leave the warehouse crisp and centered.
        const shiftX = Math.min(6, Math.max(0, (camera.aspect - 1.3) * 10))
        aim.addScaledVector(right, -shiftX)
        eye.addScaledVector(right, -shiftX)
        aim.y -= 1.0
      }
    }
    hall.mode('Cutaway')
    orbit.enabled = false
    const to = { eye, look: aim, fov }
    const from = pose()
    if (first && last && from.eye.distanceTo(eye) < 0.1) from.eye.add(new T.Vector3(4, 5, 6))
    flight = { start: performance.now() - (immediate || (first && !last && !inside) ? 760 : 0), from, to }
    first = false
    invalidate()
  }

  function fit() {
    const cw = canvas.clientWidth
    const ch = canvas.clientHeight
    if (!cw || !ch) return
    camera.aspect = cw / ch
    camera.updateProjectionMatrix()
    renderer.setSize(cw, ch, false)
    if (selected) view(selected, mode, true)
  }

  const observer = new ResizeObserver(() => {
    if (
      Math.abs(canvas.clientWidth / canvas.clientHeight - camera.aspect) > 0.001 ||
      canvas.height !== Math.floor(canvas.clientHeight * renderer.getPixelRatio())
    ) {
      fit()
    }
  })
  observer.observe(canvas)
  const inspector = canvas.parentElement?.querySelector('.tw-inspector')
  const hud = new ResizeObserver(invalidate)
  if (inspector) hud.observe(inspector)
  fit()

  const boxes = hall.targets.map((t) => t.box)
  function hit(e: MouseEvent) {
    if (flight) return
    const rect = canvas.getBoundingClientRect()
    pointer.set(((e.clientX - rect.left) * 2) / rect.width - 1, 1 - ((e.clientY - rect.top) * 2) / rect.height)
    ray.setFromCamera(pointer, camera)
    const item = ray.intersectObjects(boxes, false)[0]
    if (!item) return
    const t = hall.targets[item.object.userData.key]
    if (mode === 'Overview' && t.kind !== 'dock' && t.kind !== 'transfer') return
    return t
  }
  function onDown(e: PointerEvent) {
    down.set(e.clientX, e.clientY)
  }
  function onClick(e: MouseEvent) {
    if (down.distanceTo(pointer.set(e.clientX, e.clientY)) > 6) return
    const t = hit(e)
    if (t) pick({ kind: t.kind, index: t.index })
  }
  function indicate(t?: Target) {
    if (hovered === t) return
    hovered = t
    canvas.style.cursor = t ? 'pointer' : 'grab'
    hall.outline(t, true)
    invalidate()
  }
  function onHover(e: PointerEvent) {
    if (!e.buttons) indicate(hit(e))
  }
  function onLeave() {
    indicate()
  }

  canvas.addEventListener('pointermove', onHover)
  canvas.addEventListener('pointerleave', onLeave)
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('click', onClick)
  canvas.addEventListener('webglcontextlost', unavailable)
  orbit.addEventListener('change', invalidate)
  document.addEventListener('visibilitychange', invalidate)
  motion.addEventListener('change', invalidate)

  return {
    view,
    pose,
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      hud.disconnect()
      canvas.removeEventListener('pointermove', onHover)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('click', onClick)
      canvas.removeEventListener('webglcontextlost', unavailable)
      document.removeEventListener('visibilitychange', invalidate)
      motion.removeEventListener('change', invalidate)
      orbit.dispose()
      hall.dispose()
      key.shadow.dispose()
      renderer.dispose()
    },
  }
}
