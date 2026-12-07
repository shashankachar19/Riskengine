# Implementation Plan: Module 5 — Satellite/Tactical Map Overhaul, Fast Constraint-Aware Replanning, UI Bugfixes & Flagship Dubai Metro Blue Line Scenario

> **Track ID:** `module_5_dubai_map_replan_polish_20261208`  
> **Branch:** `dubai-mvp`  
> **Specification:** [spec.md](./spec.md)  
> **Workflow:** [../../workflow.md](../../workflow.md)

---

## Phase 1: Fast Agent Pipeline, Natural-Language Constraints & Non-Aerial Contingency Solver (TDD)

- [x] Task: Sample real Dubai Metro Blue Line road waypoints & extend schemas (`protocol.py`, `routing.py`, `incidents.py`, `src/types/protocol.ts`) (`c8b754a`)
  - [x] Sample road-following primary and alternate `[lng, lat]` -> `[lat, lng]` coordinates from `backend/app/routing/graphs/dubai-metro-blue.graphml` cleanly for flagship fallback
  - [x] Add optional `contingency_type` (`"none" | "aerial_fallback" | "staging_extraction"`) field (default `"none"`) to `ComputedRouteResult`, `RouteResponse`, `RoutePayloadResponse`, and mirrored TypeScript interfaces cleanly without breaking existing strict protocol parity tests

- [x] Task: Implement edge keyword exclusion & non-aerial forward-staging fallback in `solver.py` + `tools.py` (`Red` -> `Green`) (`050b61c`)
  - [x] Write failing tests in `backend/tests/test_routing.py` proving `avoid_keywords` excludes named edges and `allow_aerial_fallback=False, allow_staging_contingency=True` on severed `flood-response` computes a real partial ground route to the nearest reachable staging node (`contingency_type="staging_extraction"`), while keeping default `allow_staging_contingency=False` raising `RouteNotFoundError` (`Red`)
  - [x] Implement `avoid_keywords`, `allow_staging_contingency`, `contingency_type`, and strict mode-aligned `resolve_responder_for_route(site_id, mode, contingency_type)` in `solver.py` & `tools.py` (`Green`) and confirm tests pass

- [x] Task: Remove redundant LLM bottlenecks & wire dual-mode `CommanderConstraints` parsing in `llm.py` + `graph.py` (`Red` -> `Green`) (`03b01d4`)
  - [x] Write failing tests in `backend/tests/test_agents.py` proving `"we lack air crafts or helicopters, come up with a different plan"` sets `allow_aerial=False`, blocks repeated `aerial` loops, returns `staging_extraction` with non-helicopter responder naming, and `dubai-metro-blue` emits `RTA / Dubai Civil Defence (DCD)` audit compliance cleanly (`Red`)
  - [x] Refactor `perception_node` and `risk_analyst_node` to deterministic <5ms evaluation (preserving zero-PII guarantees & WS event structure), implement `CommanderConstraints` structured LLM + deterministic constraint extraction in `llm.py` & `graph.py`, and run `backend\.venv\Scripts\python -m pytest -v` (`Green`)

- [x] Task: Phase Verification & Checkpoint (`checkpoint: 03b01d4` — 66/66 backend tests passing)

---

## Phase 2: Satellite/Tactical Map Overhaul, Tooltip Containment & Clean Live Audit

- [x] Task: Overhaul `GISMap.tsx` & `src/index.css` with Satellite + Dark Tactical basemaps and popup/overlay containment fixes (`bfb806f`)
  - [x] Remove CSS `.leaflet-tile-pane` invert filter from `src/index.css`
  - [x] Implement `SATELLITE` (Esri World Imagery + CartoDB Dark Labels) default and `DARK TACTICAL` (CartoDB Dark Matter) basemap toggle cleanly inside `GISMap.tsx` (`data-testid="map-layer-toggle"`), plus high-contrast `staging_extraction` corridor styling
  - [x] Style `.custom-tooltip` / `.custom-popup` as dark-obsidian frosted cards (`max-width: 260px`, explicit wrapping, clean z-index layering) and reposition/bound `activeGuidedTooltip` + `SlopeDisplacementPanel` so zero popups overflow or collide at `1280px–1440px`

- [x] Task: Harden `ApprovalModal.tsx`, `SimContext.tsx`, and `ImpactReportModal.tsx` (Live-only audit cleanup & replan acknowledgment) (`bfb806f`)
  - [x] Guarantee `[ REJECT & REPLAN ]` dispatches `decision="reject_replan"` with exact note text, displays **Applied Commander Constraints** + matched responder unit on refresh, and updates `GISMap` alternate polyline immediately
  - [x] Remove legacy hardcoded `OPERATIONAL TELEMETRY & SIMULATION PARAMETERS` table & emojis from Live Mode `ImpactReportModal.tsx` and `handleDownloadPDF()`, retaining static metrics strictly for `?demo=offline` and featuring clean formal `RTA / Dubai Civil Defence (DCD)` 1–2 page print styling
  - [x] Update frontend unit tests in `src/services/riskEngineApi.test.ts` / `src/utils/geo.test.ts` as needed and verify `npm test`, `npx --no-install tsc --noEmit`, and `npm run build`

- [x] Task: Phase Verification & Checkpoint (`checkpoint: bfb806f` — 11/11 vitest, tsc & vite build passing)

---

## Phase 3: Flagship Dubai Metro Blue Line Scenario, 2x2 Welcome Grid, Header Polish & Full E2E

- [x] Task: Author `dubaiScenario.ts` & promote first across `src/scenarios/index.ts`, `SimContext.tsx`, `WelcomeModal.tsx`, and `Header.tsx` (`96c09e6`)
  - [x] Create `src/scenarios/dubaiScenario.ts` (`id: "dubai-metro-blue"`, Creek / Festival City / Intl City 1, `52` crew, `PIEZO-DUBAI-07`, `DCD Tunnel Rescue Unit 2`, authentic GraphML waypoints, clean domain copy without emojis)
  - [x] Register `dubaiScenario` first in `ALL_SCENARIOS` (`src/scenarios/index.ts`) and set it as default initial scenario in `SimContext.tsx`
  - [x] Upgrade `WelcomeModal.tsx` to a balanced 2x2 Bento layout with subtle `UAE FLAGSHIP` pill and polish `Header.tsx` padding/truncation for clean single-row fit at `1280px–1440px`

- [x] Task: Execute cross-stack verification suite and Playwright MCP live E2E check
  - [x] Start temporary FastAPI (`LLM_PROVIDER=mock`) + Vite servers cleanly and verify via Playwright MCP: 4-card Welcome UI (`Dubai Metro Blue Line` default), Satellite/Dark basemap switch, bounded dark tooltips with zero overlap, live `dubai-metro-blue` click-to-block + `reject_replan` (`"we lack helicopters, use ground bypass"`) + `approve` -> clean RTA/DCD Audit modal & PDF with zero fake rows, plus non-aerial staging fallback and `?demo=offline` sanity
  - [x] Shut down both temporary background servers cleanly and verify zero dangling ports (`8000` / `5173`)
  - [x] Run `backend\.venv\Scripts\python -m pytest -v`, `npm test`, `npx --no-install tsc --noEmit`, and `npm run build` cleanly with zero errors

- [x] Task: Phase Verification & Checkpoint (`checkpoint: 96c09e6` — 66/66 pytest, 11/11 vitest, tsc & vite build, Playwright E2E verified)
