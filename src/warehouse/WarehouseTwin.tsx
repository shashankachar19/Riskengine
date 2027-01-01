import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Crosshair, Focus as FocusIcon, RotateCcw } from 'lucide-react'
import { type Run } from './client'
import type { Panel, Scenario } from './scenarios'
import type { Focus } from './executive'
import { profiles, twinData } from './twinData'
import { sectionSize, type View } from './twinHall'
import { mountTwin, type Pose, type Selection } from './twinScene'
import './twin.css'

type Props = {
  run: Run
  scenario: Scenario
  selected: string
  select: (id: string) => void
  map: () => void
  open: (panel: Panel) => void
  focus?: Focus
}

const isCompactViewport = () => typeof window !== 'undefined' && window.innerWidth <= 1400

export default function WarehouseTwin({ run, scenario, selected, open, focus }: Props) {
  const [mode, setMode] = useState<View>(focus?.bin ? 'Interior' : 'Cutaway')
  const [opening, setOpening] = useState(false)
  const [agent, chooseAgent] = useState(0)
  const [manual, setManual] = useState<Selection>()
  const [expanded, expand] = useState(() => !isCompactViewport())
  const [failed, fail] = useState(false)

  const model = useMemo(() => twinData(run, selected, scenario.id, opening), [run, selected, scenario.id, opening])
  const { bays, stages, profile } = model
  const stage = stages[agent] ?? stages[0]
  const wanted = focus?.site === selected && focus.bin ? bays.findIndex((b) => b.location === focus.bin) : -1
  const index = manual?.kind === 'rack' && manual.index < bays.length ? manual.index : wanted >= 0 ? wanted : model.focus(stage)
  const first = Math.floor(index / sectionSize) * sectionSize
  const bay = bays[index]
  const dock = manual?.kind === 'dock'
  const cage = manual?.kind === 'qc'
  const transfer = manual?.kind === 'transfer' ? model.incoming[manual.index] : undefined
  const receipt = manual?.kind === 'receipt' ? model.receipts[manual.index] : undefined
  const canvas = useRef<HTMLCanvasElement>(null)
  const tag = useRef<HTMLDivElement>(null)
  const scene = useRef<ReturnType<typeof mountTwin> | undefined>(undefined)
  const camera = useRef<Pose | undefined>(undefined)
  const active: Selection =
    dock || cage || manual?.kind === 'transfer' || manual?.kind === 'receipt'
      ? manual!
      : { index: index - first, kind: 'rack' }

  useEffect(() => {
    setManual(undefined)
    chooseAgent(0)
    setOpening(false)
    const hasBinFocus = !!(focus?.site === selected && focus.bin)
    setMode(hasBinFocus ? 'Interior' : 'Cutaway')
    expand(hasBinFocus || !isCompactViewport())
  }, [selected, run.revision, scenario.id, focus])

  useEffect(() => {
    if (!canvas.current || !tag.current || failed) return
    try {
      scene.current = mountTwin(
        canvas.current,
        tag.current,
        model,
        bays.slice(first, first + sectionSize),
        (item) => {
          const isRack = item.kind === 'rack' && item.index >= 0
          setManual(isRack ? { kind: 'rack', index: first + item.index } : item)
          setMode('Interior')
          expand(true)
        },
        () => fail(true),
        camera.current
      )
    } catch (e) {
      console.warn('3D warehouse unavailable', e)
      fail(true)
    }
    return () => {
      camera.current = scene.current?.pose()
      scene.current?.dispose()
      scene.current = undefined
    }
  }, [model, bays, first, failed])

  useEffect(() => {
    scene.current?.view(active, mode)
  }, [model, active.kind, active.index, first, mode, failed, focus])

  const report = model.fire && run.incident && scenario.id === 'insurance-evidence'
  const targets = (stage?.locations ?? []).flatMap((loc) => bays.flatMap((b, i) => (b.location === loc ? [i] : [])))
  const locate = () => {
    const next = mode === 'Interior' && !dock && !cage ? (targets.indexOf(index) + 1) % targets.length : 0
    setManual({ kind: 'rack', index: targets[next] })
    setMode('Interior')
    expand(true)
  }

  const focusIssue = () => {
    if (model.incoming.length > 0 && !model.fire) {
      setManual({ kind: 'transfer', index: 0 })
    } else if (model.count) {
      const holdIdx = bays.findIndex((b) => b.status === 'hold')
      const varIdx = bays.findIndex((b) => b.status === 'variance')
      const pickIdx = holdIdx >= 0 ? holdIdx : Math.max(0, varIdx)
      setManual({ kind: 'rack', index: pickIdx })
    } else {
      const alarmIdx = bays.findIndex((b) => b.status === 'alarm')
      setManual({ kind: 'rack', index: alarmIdx >= 0 ? alarmIdx : model.focus(stage) })
    }
    setMode('Interior')
    expand(true)
  }

  const label = (i: number) => (bays[i].location || (model.fire || model.count ? 'Unassigned' : selected)) + ' · ' + bays[i].title
  const current = transfer
    ? transfer.ref + ' · Verified Transfer'
    : receipt
      ? receipt.proof + ' · Receipt'
      : dock
        ? (profile.feature === 'crossdock' || profile.feature === 'overflow' ? 'SLOT 0' : 'DOCK 0') + (active.index + 1)
        : cage
          ? 'QC HOLD'
          : label(index)
  const slots = model.slots
  const detail = transfer
    ? transfer.units + ' ' + transfer.item + ' · ' + transfer.proof + (transfer.confirmed_at ? ' (' + transfer.confirmed_at + ' GST)' : '')
    : receipt
      ? receipt.units + ' units confirmed matching transfer ' + receipt.ref
      : dock
        ? model.restricted
          ? 'Locked shutter · Access restricted'
          : !slots && !model.incoming.length
            ? 'Standby · No scheduled movement'
            : slots + ' compatible site slots/day · ' + model.planned + (model.approved ? ' approved' : ' proposed')
        : cage
          ? model.count
            ? model.hold + ' units on hold'
            : 'No inspection records supplied'
          : (bay.status === 'alarm' ? 'Alarm zone · ' : '') + bay.detail
  const targetValue = transfer
    ? 't' + manual!.index
    : receipt
      ? 'c' + manual!.index
      : dock
        ? 'd' + active.index
        : cage
          ? 'qc'
          : 'r' + index

  const dockPrefix = profile.feature === 'crossdock' || profile.feature === 'overflow' ? 'SLOT 0' : 'DOCK 0'
  const dockCount = profile.docks
  if (!profiles[selected]) return <section className="wh-twin"><div className="tw-unavailable">
    <strong>No layout supplied for {selected}</strong>
    <button onClick={()=>open('site')}>Review site records</button>
  </div></section>

  return (
    <section className="wh-twin" aria-label="Warehouse digital twin">
      {failed ? (
        <div className="tw-unavailable">
          <strong>WebGL 2 unavailable</strong>
          <p>The records below are still available.</p>
          <button onClick={() => fail(false)}>Retry 3D</button>
        </div>
      ) : (
        <canvas ref={canvas} aria-label="Drag to orbit, scroll to zoom, click a rack or dock to inspect it" />
      )}
      <div ref={tag} className="tw-anchor" hidden />

      {/* Camera mode pill tucked neatly below the top-right slim KPI pill — zero duplicate site bar */}
      <div className="tw-camera-bar">
        <div className="tw-mode" role="group" aria-label="3D camera mode">
          {(['Overview', 'Cutaway', 'Interior'] as const).map((v) => (
            <button
              key={v}
              aria-pressed={mode === v}
              onClick={() => {
                setMode(v)
                expand(v !== 'Overview')
              }}
            >
              {v}
            </button>
          ))}
          <button type="button" onClick={focusIssue} title="Focus primary scenario issue bay">
            <FocusIcon size={13} />
            Focus Issue
          </button>
          <button
            aria-label="Reset camera"
            title="Reset camera"
            onClick={() => scene.current?.view(active, mode)}
          >
            <RotateCcw size={14} />
          </button>
        </div>
      </div>

      {/* Compact collapsible focus chip at bottom-left, positioned cleanly above the bottom command dock */}
      <div className="tw-inspector">
        <button className="tw-toggle" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          <Crosshair size={14} />
          <span className="truncate">{current}</span>
          {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
        {expanded && (
          <div className="tw-info">
            <div className="tw-arch-line">
              {model.site.id} · {profile.shortZone} · {profile.archetype} · Illustrative layout
            </div>
            <strong aria-live="polite">{detail}</strong>
            {!dock && !cage && !transfer && !receipt && bay.reference && <p>{bay.reference}</p>}
            {model.incoming.map((m) => (
              <p key={m.ref}>
                {m.ref} · {m.units} {m.item} · {m.proof}
              </p>
            ))}
            <div className="tw-actions">
              <select
                aria-label="Inspect bin"
                value={targetValue}
                onChange={(e) => {
                  const value = e.target.value
                  if (value === 'qc') setManual({ index: -1, kind: 'qc' })
                  else if (value[0] === 'd') setManual({ kind: 'dock', index: Number(value.slice(1)) })
                  else if (value[0] === 't') setManual({ kind: 'transfer', index: Number(value.slice(1)) })
                  else if (value[0] === 'c') setManual({ kind: 'receipt', index: Number(value.slice(1)) })
                  else setManual({ kind: 'rack', index: Number(value.slice(1)) })
                  if (mode === 'Overview') setMode('Cutaway')
                }}
              >
                {bays.map((b, i) => (
                  <option value={'r' + i} key={b.key}>
                    {b.location || b.key}
                  </option>
                ))}
                {!bays.slice(first, first + sectionSize).some((b) => b.status === 'hold') && (profile.hasCage || model.count) && (
                  <option value="qc">QC HOLD</option>
                )}
                {model.incoming.map((tr, i) => (
                  <option key={'tr-' + tr.ref} value={'t' + i}>
                    {tr.ref} · {tr.units} {tr.item}
                  </option>
                ))}
                {model.receipts.map((rc, i) => (
                  <option key={'rc-' + rc.ref} value={'c' + i}>
                    {rc.proof} · {rc.ref}
                  </option>
                ))}
                {Array.from({ length: dockCount }, (_, i) => (
                  <option key={'dock' + i} value={'d' + i}>
                    {dockPrefix}
                    {i + 1}
                  </option>
                ))}
              </select>
              {model.fire && run.incident && (
                <select
                  aria-label="Stock snapshot"
                  value={opening ? 'open' : 'alarm'}
                  onChange={(e) => setOpening(e.target.value === 'open')}
                >
                  <option value="open">Opening ledger</option>
                  <option value="alarm">At alarm · {run.exercise.alarm}</option>
                </select>
              )}
              <button onClick={() => open(model.count ? 'inventory' : report ? 'report' : 'site')}>
                {model.count ? 'Ledger' : report ? 'Report' : 'Site'}
              </button>
            </div>
            {stage && (
              <div className="tw-actions" title={stage.message}>
                <select
                  aria-label="Agent recommendation"
                  value={stages.indexOf(stage)}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    chooseAgent(n)
                    setManual({ kind: 'rack', index: model.focus(stages[n]) })
                  }}
                >
                  {stages.map((s, i) => (
                    <option value={i} key={s.agent}>
                      {s.agent}
                    </option>
                  ))}
                </select>
                {targets.length > 0 && (
                  <button onClick={locate}>{mode === 'Interior' && targets.length > 1 ? 'Next match' : 'Locate'}</button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
