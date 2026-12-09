# Implementation Plan: Module 5B — 3-Scenario Consolidation, Legitimate Field Timeline, Live Natural-Language Resource Sync & Playback Speed Controls

> **Track ID:** `module_5b_consolidation_timeline_fleet_playback_20261209`  
> **Branch:** `dubai-mvp`  
> **Specification:** [spec.md](./spec.md)  
> **Workflow:** [../../workflow.md](../../workflow.md)

---

## Phase 1: 3-Scenario Consolidation & Terrain-Calibrated Operational Parity (TDD)

- [x] Task: Purge `metro-collapse` across backend and frontend registries [89c6052]
  - [x] Write/update failing registry & routing parity tests in `backend/tests/test_routing.py`, `backend/tests/test_agents.py`, `backend/tests/test_security_and_persistence.py`, and frontend tests asserting strictly 3 active scenarios (`dubai-metro-blue`, `mine-crisis`, `flood-response`) and raising `UnknownSiteError` / fallback cleanly for removed `metro-collapse` (`Red`)
  - [x] Delete `backend/app/routing/graphs/metro-collapse.graphml` and remove `"metro-collapse"` from `backend/app/routing/sites.py` and `backend/app/agents/tools.py` (`SITE_TELEMETRY_PROFILES`, `SITE_FLEET_MANIFEST`, docstrings)
  - [x] Delete `src/scenarios/constructionScenario.ts`, remove all exports/imports in `src/scenarios/index.ts`, clean remaining references in `src/store/SimContext.tsx`, `src/components/Header.tsx`, and test files (`Green`)

- [x] Task: Audit and calibrate operational values, speeds, and offline scenario parity (`solver.py`, `scenarios/*.ts`, `tools.py`) [89c6052]
  - [x] Write failing tests verifying exact crew parity (`dubai-metro-blue = 52`, `mine-crisis = 42` with `S1=25 + S4=17`, `flood-response = 58`) and terrain-calibrated emergency route ETAs matching `.graphml` distances (`Red`)
  - [x] Fix `mineScenario.ts` Sector 1 crew count (`12` -> `25`), calibrate fallback road speed bounds per terrain/site in `backend/app/routing/solver.py` (verifying installed NetworkX/OSMnx edge handling), and align offline scenario metric cards/logs across `dubaiScenario.ts`, `mineScenario.ts`, and `floodScenario.ts` (`Green`)

- [x] Task: Redesign `WelcomeModal.tsx` into a balanced 3-scenario Dune layout [89c6052]
  - [x] Refactor `WelcomeModal.tsx` scenario grid to render flagship `dubai-metro-blue` as a prominent top wide card above `mine-crisis` and `flood-response` side-by-side (`1280x580` fit with zero scrolling, zero emojis, pure 5-color Dune palette)
  - [x] Verify `tsc --noEmit`, `vite build`, and Vitest pass cleanly

- [x] Task: Phase 1 Verification & Checkpoint [checkpoint: 89c6052] (Refer to `../../workflow.md` — `pytest`, `tsc`, `npm test`, `npm run build`)

---

## Phase 2: Dual-Clock Field Timeline & Natural-Language Fleet Sync Backend Engine (TDD)

- [x] Task: Extend shared Pydantic v2 protocol & REST schemas (`protocol.py`, `incidents.py`, `src/types/protocol.ts`) [b313239]
  - [x] Write failing contract tests in `backend/tests/test_protocol.py` and `src/services/riskEngineApi.test.ts` for `OperationalTimelineEntry` (`AI_COMPUTE` vs `FIELD_OPS`), `FleetUnitState` (`AVAILABLE`, `DISPATCHED`, `STUCK`, `NEWLY_DEPLOYED`), `AddedResourceSpec`, and 11th discriminated WebSocket event `FLEET_UPDATED` (`Red`)
  - [x] Add `OperationalTimelineEntry`, `FleetUnitStatus`, `FleetCategory`, `AddedResourceSpec`, `FleetUnitState`, and `FleetUpdatedEvent` in `backend/app/schemas/protocol.py`, extend `IncidentStateResponse` / `AuditReportResponse` in `backend/app/schemas/incidents.py`, and mirror all types in `src/types/protocol.ts` (`Green`)

- [x] Task: Implement Dual-Clock Timeline calculator & Fleet State mutation engine (`backend/app/agents/`) [b313239]
  - [x] Write failing unit/graph tests in `backend/tests/test_agents.py` verifying Dual-Clock timeline separation and natural-language resource addition + stuck exclusion + avoided corridor sync (`Red`)
  - [x] Implement deterministic timeline synthesis & fleet mutation helpers in `backend/app/agents/tools.py` driven by real `.graphml` `eta_seconds`, unit capacity/crew math, and DB tool/LLM latencies
  - [x] Extend `TacticalPlanDecision`, `MockCrisisChatModel`, and structured LLM prompt instructions in `backend/app/agents/llm.py` cleanly (`Green`)
  - [x] Wire `fleet_manifest`, `added_resources`, `excluded_units` (`STUCK`), `avoided_corridors`, `operational_timeline`, Alembic `0002`, and `FLEET_UPDATED` emission inside `backend/app/agents/graph.py` and `backend/app/agents/service.py` (`Green`)

- [x] Task: Phase 2 Verification & Checkpoint [checkpoint: b313239] (Refer to `../../workflow.md` — full `pytest -v` zero-failure gate: 80/80 passed, `tsc` 0, Vitest 18/18 passed)

---

## Phase 3: Live `ResourcePanel` & `GISMap` Fleet Reflection, `LOGS | TIMELINE` UI, Audit PDF & Playback Controls (TDD)

- [x] Task: Wire `SimContext.tsx` & `ImpactReportModal.tsx` for Fleet Sync and Dual-Clock Timeline [7d0c7f1]
  - [x] Write failing Vitest unit tests extending `src/services/riskEngineApi.test.ts` and `src/components/ImpactReportModal.test.ts` to cover `FLEET_UPDATED` parsing, live category tally computation (`NEWLY_DEPLOYED` vs `STUCK`), and Operational Dual-Clock Timeline rendering in Audit PDF HTML with zero greens/emojis (`Red`)
  - [x] Update `src/store/SimContext.tsx` to hydrate `fleetManifest`, `addedResources`, `avoidedCorridors`, and `operationalTimeline` from both WebSocket events and REST snapshot/audit responses (`Green`)
  - [x] Add the **Operational Dual-Clock Timeline** table (`Phase`, `Clock / Time`, `Type: AI COMPUTE vs FIELD OPS`, `Detail`) inside `ImpactReportModal.tsx` modal view and `buildAuditReportPrintHtml()` Dune PDF layout (`Green`)

- [x] Task: Add `LOGS | TIMELINE` segmented view in `CommandLog.tsx` & live category sync in `ResourcePanel.tsx` [7d0c7f1]
  - [x] Add 5-color Dune `LOGS | TIMELINE` segmented tab switcher in `CommandLog.tsx` (Satin Sheen Gold active pill w/ Bistre ink, displaying `AI COMPUTE` ms chips distinctly from `FIELD OPS` `T+MM:SS` stamps)
  - [x] Add typed `category` mapping to `ResourcePanelItem` (`src/scenarios/types.ts` & 3 scenarios) and bind `ResourcePanel.tsx` left-rail counters + hover tooltips to `liveSession.fleetManifest` (showing `+N NEW` `#CC9E4C` pulse badges, `NEWLY DEPLOYED` rows, and `STUCK` `#6B2717` exclusion badges)

- [x] Task: Calibrate `GISMap.tsx` animation speed, Playback Control Bar & live Fleet/Constraint markers [7d0c7f1]
  - [x] Slow default `1x` `requestAnimationFrame` responder speed to realistic watchable pace (~`12s–22s`), fix line `1546` trail hex (`#38bdf8` -> Cadet Gray/Dun `#8B9EA5`/`#E0D0B6`), and drive traversal via virtual delta progress refs (`isPaused`, `playbackSpeed`) so toggling `Pause/Play` or `0.5x | 1x | 2x | 4x` never restarts routes or alters backend ETAs
  - [x] Add compact top-right HUD Playback Control Bar (`data-testid="map-playback-controls"`, `top-[42px] right-2.5`, registered in `hudObstacles`) strictly styled in Bistre/Satin Sheen Gold/Seal Brown/Dun
  - [x] Render `STUCK` unit markers (`#6B2717`), `NEWLY_DEPLOYED` responder markers (`#CC9E4C`), and avoided-corridor callouts collision-safely on Leaflet layers (checking Leaflet API via Context7 MCP before editing as needed)

- [x] Task: Full-Stack Verification Gates & Playwright `1280x580` Audit [7d0c7f1]
  - [x] Run green-string grep across `src/` confirming zero `emerald`, `green-`, `teal-`, `#10b981`, `#059669`, `#047857`, `#065f46`, `#34d399`, `#38bdf8`, or theme toggles remain
  - [x] Start temporary isolated FastAPI (`LLM_PROVIDER=mock`, temp SQLite DB) + Vite dev server and run Playwright MCP audit at `1280x580` verifying balanced 3-card `WelcomeModal`, `LOGS | TIMELINE`, live `ResourcePanel` & `GISMap` markers, playback speed bar vertical clearance, Audit PDF Dual-Clock timeline, and zero console errors
  - [x] Shut down temporary servers, delete temp E2E DB & `.playwright-mcp/` artifacts cleanly, preserve all untracked/gitignored local files untouched
  - [x] Run final exit-0 gates: `.\backend\.venv\Scripts\python.exe -m pytest backend\tests -v`, `npm test -- --run`, `npx --no-install tsc --noEmit`, `npm run build`

- [x] Task: Phase 3 Verification & Track Sign-Off [checkpoint: 7d0c7f1] (Refer to `../../workflow.md`; local commits only on `dubai-mvp`, zero `git push`)
