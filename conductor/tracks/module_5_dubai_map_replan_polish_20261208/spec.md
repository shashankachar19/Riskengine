# Track Specification: Module 5 — Satellite/Tactical Map Overhaul, Fast Constraint-Aware Replanning, UI Bugfixes & Flagship Dubai Metro Blue Line Scenario

> **Track ID:** `module_5_dubai_map_replan_polish_20261208`  
> **Track Type:** Feature / Full-Stack Performance, Constraint Routing, Visual Craft & Flagship Scenario  
> **Branch:** `dubai-mvp`

---

## 1. Overview & Purpose

Module 5 upgrades RiskEngine across intelligence speed, constraint obedience, map fidelity, audit integrity, and Dubai Championship theater realism:

1. Eliminates unnecessary sequential LLM latency in `perception_node` and `risk_analyst_node` (~3–5x faster multi-agent execution) while introducing natural-language commander-constraint parsing and non-aerial forward-staging fallback routing so `"REJECT & REPLAN"` genuinely adapts routes instead of repeating rejected helicopter paths.
2. Replaces the inverted OpenStreetMap CSS filter with crisp zero-key **Esri World Imagery + CartoDB Dark Labels (`SATELLITE`)** and **CartoDB Dark Matter (`DARK TACTICAL`)** basemaps, fixes overflowing white popups and overlapping HUD overlays across `1280px–1440px` viewports.
3. Strips legacy hardcoded static metrics (`~38.2s`, `~9.4s`) and emojis out of Live Mode **ImpactReportModal** + Audit PDFs so only database-backed metrics, tool traces, and RTA / Dubai Civil Defence (DCD) compliance records appear.
4. Ships the flagship **Dubai Metro Blue Line (`dubai-metro-blue`)** theater first in `ALL_SCENARIOS` inside a balanced 2x2 Bento Welcome grid with authentic road-following waypoints sampled from `backend/app/routing/graphs/dubai-metro-blue.graphml`.

---

## 2. Functional Requirements

### 2.1 Agent Speed, Natural-Language Constraints & Non-Aerial Contingency (`backend/app/agents/`, `backend/app/routing/solver.py`)

1. **Deterministic Perception & Risk Evaluation (<5ms overhead):**
   - Remove sequential `invoke_structured_assessment` calls from `perception_node` and `risk_analyst_node` inside `backend/app/agents/graph.py`.
   - Preserve identical PII scrubbing (`sanitize_payload`, `sanitize_text`), `TelemetryBreachEvent`, `run_query_exposed_personnel` `ToolCallEvent`, and `AgentThoughtEvent` streams deterministically.
   - Reserve `invoke_structured_assessment` strictly for `route_navigator_node` (commander-constraint parsing + route rationale) and concise final synthesis so live local Ollama runs complete ~3–5x faster with zero change to protocol event sequences or zero-PII guarantees.

2. **Structured Commander Constraint Parsing (`backend/app/agents/llm.py`, `backend/app/agents/graph.py`):**
   - Define `CommanderConstraints` Pydantic v2 schema (`allow_aerial: bool`, `force_aerial: bool`, `avoid_keywords: list[str]`, `contingency_preference: Literal["default", "staging_extraction", "ground_detour", "aerial_extraction"]`, `widen_perimeter: bool`).
   - Implement `extract_deterministic_constraints(commander_note)` covering negative aircraft phrases (`"lack aircraft"`, `"lack air craft"`, `"no helicopter"`, `"without helicopter"`, `"no chopper"`, `"ground only"`, `"cannot fly"` -> `allow_aerial=False`, `force_aerial=False`), explicit aerial requests (`"force aerial"`, `"use helicopter"`, `"airlift"`, `"air rescue"` when not negated), named road/feature exclusions (`avoid <phrase>`, `block <phrase>`, `not <phrase>`), and perimeter widening (`widen`, `expand`, `larger`).
   - In `LLM_PROVIDER=ollama | cloud`, invoke `invoke_structured_assessment(CommanderConstraints, ...)` on PII-redacted `commander_note` and intersect deterministically with `extract_deterministic_constraints` safety overrides so hard negative constraints (`allow_aerial=False`) are never bypassed by local LLM hallucinations; in `LLM_PROVIDER=mock`, `MockCrisisChatModel` also supports `CommanderConstraints` cleanly.

3. **Edge Keyword Avoidance & Non-Aerial Staging Extraction Solver (`backend/app/routing/solver.py`, `backend/app/agents/tools.py`):**
   - Extend `compute_route(...)` and `run_compute_route(...)` with optional `avoid_keywords: list[str] | None = None` and `allow_staging_contingency: bool = False`, plus `contingency_type: Literal["none", "aerial_fallback", "staging_extraction"] = "none"` on `ComputedRouteResult`, `RouteResponse`, and `RoutePayloadResponse`.
   - Backward Compatibility: Calling `compute_route(..., allow_aerial_fallback=False, allow_staging_contingency=False)` preserves existing `RouteNotFoundError` behavior when all paths are blocked.
   - Keyword Filtering: Match lowercased `avoid_keywords` against MultiDiGraph edge `name` attributes and exclude matching edges during A* solving (ignoring empty/single-edge degenerate matches safely if needed, or letting contingency solver pick up if all surface links disconnect).
   - Non-Aerial Forward-Staging Fallback: When `allow_aerial_fallback=False`, `allow_staging_contingency=True`, and `nx.NetworkXNoPath` occurs between `orig_node` and `dest_node`:
     - Run `nx.single_source_dijkstra` on the unblocked subgraph from `orig_node` (weight=`"travel_time"`) to find reachable road nodes ahead of the blockage.
     - Select the reachable non-origin road node minimizing Haversine distance to `dest_node` (with graceful single-node staging anchor if zero outgoing edges remain open), reconstruct its real road polyline coordinates, and return `ComputedRouteResult(mode="ground", ground_reachable=False, contingency_type="staging_extraction", route_label=f"{site_id.upper()} FORWARD STAGING CORRIDOR (NON-AERIAL EXTRACTION)")`.
   - In `route_navigator_node`:
     - When `status == "REPLANNING"`, pass `allow_aerial_fallback=constraints.allow_aerial` and `allow_staging_contingency=not constraints.allow_aerial`.
     - If prior proposal was already `mode="aerial"` and commander rejects with non-aerial constraints (`allow_aerial=False`), solver MUST compute a ground detour or `staging_extraction` ground corridor — never repeating `mode="aerial"`.

4. **Strict Asset/Mode Alignment (`backend/app/agents/tools.py`, `backend/app/agents/graph.py`):**
   - Add `resolve_responder_for_route(site_id, mode, contingency_type)` returning matched `(unit_id, unit_label)`:
     - `mode == "aerial"` -> helicopter unit (`AIR-1` / `"Rescue Helicopter Air-1"` for `flood-response`; aerial wing unit for other sites).
     - `contingency_type == "staging_extraction"` -> forward staging squad (`"SDRF-STG-1"` / `"SDRF Swift-Water & Rope-Bridge Squad"` for `flood-response`; `"Forward Staging & Extraction Squad"` for other sites).
     - `mode == "ground"` -> ground responder (`"FLOOD-RES-2"` / `"SDRF All-Terrain Rescue Unit 2"` for `flood-response`, `"AMB-2"` / `"Ambulance 2"` for `mine-crisis`, `"TRU-2"` / `"Tunnel Rescue Unit 2"` for `metro-collapse`, `"DCD-TRU-2"` / `"DCD Tunnel Rescue Unit 2"` for `dubai-metro-blue`).
   - Emit matched responder identity cleanly in `proposal_summary` (`HITL_REQUIRED`) and `DispatchConfirmedEvent`, and include sanitized `applied_constraints`, `contingency_type`, and `responder_label` in `IncidentState.proposal` / `IncidentStateResponse.proposal`.

5. **`ApprovalModal` Replan Fidelity (`src/components/ApprovalModal.tsx`, `src/store/SimContext.tsx`):**
   - Clicking `[ REJECT & REPLAN ]` strictly calls `submitLiveHitlDecision('reject_replan', commanderNote)` (`type="button"`, never triggers `approve`), leaves the modal open with inline progress, immediately updates `liveAlternateRoute` / `liveRouteMode` on `GISMap`, and displays a compact **Constraints Applied** badge (`Allow Aerial: No · Ground/Staging Mode`) alongside the updated `HITL-409` delta and responder unit when `HITL_REQUIRED` arrives.

---

### 2.2 Satellite & Dark Tactical Map Overhaul + Overlay Bugfixes (`src/components/GISMap.tsx`, `src/index.css`)

1. **Dual Zero-Key Production Basemaps + Switcher:**
   - Completely remove the `.leaflet-tile-pane { filter: invert(100%) ... }` CSS inversion hack from `src/index.css`.
   - Implement clean Leaflet basemap layer management in `GISMap.tsx` with a compact pill switcher (`SATELLITE` | `DARK TACTICAL`) positioned cleanly without colliding with HUD panels (`data-testid="map-layer-toggle"`):
     - **`SATELLITE` (default)**: Esri World Imagery (`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`) plus CartoDB Dark Labels overlay (`https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png`).
     - **`DARK TACTICAL`**: CartoDB Dark Matter (`https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png`).
   - Render `contingency_type === 'staging_extraction'` routes with an amber-emerald dashed stroke (`#f59e0b` / `#10b981`), distinct `STAGING CORRIDOR // NON-AERIAL` pill, and forward staging muster badge.

2. **Popup / Tooltip & Overlay Containment Fixes:**
   - Replace oversized unstyled white `.custom-tooltip` / `.custom-popup` rules in `src/index.css` with bounded dark-obsidian frosted cards (`max-width: 260px !important; white-space: normal !important; overflow-wrap: anywhere; background: rgba(15, 23, 42, 0.94) !important; color: #f8fafc !important; border: 1px solid rgba(255, 255, 255, 0.16) !important; border-radius: 14px !important`).
   - Update all Leaflet tooltip HTML blocks inside `GISMap.tsx` to high-contrast dark-card palette (`#f8fafc`, `#cbd5e1`, `#fca5a5`, `#6ee7b7`) with `maxWidth: 260`.
   - Clamp `activeGuidedTooltip` (`max-w-[min(90%,480px)]`, dark frosted HUD pill below top bar without covering sector markers or `INJECT LIVE HAZARD`) and enforce explicit pane ordering (`tooltipPane < 800`, interactive HUD controls `z-[1000]`) so no tooltip or panel overlaps `SlopeDisplacementPanel`, `INJECT LIVE HAZARD`, zoom controls, or bottom CTA at `1280x720` or `1440x900`.

---

### 2.3 Clean Live-Only Audit Report & RTA / DCD PDF (`src/components/ImpactReportModal.tsx`)

1. **Eliminate Legacy Hardcoded Benchmark Rows in Live Mode:**
   - When `engineMode === 'live'`, hide the legacy static `OPERATIONAL TELEMETRY & SIMULATION PARAMETERS` mock comparison table (`~38.2s`, `~9.4s`) in BOTH the modal body and `handleDownloadPDF()` HTML print template.
   - Render strictly authentic database-backed sections: server-measured KPI summary (`Coordination Cycle`, `Dynamic Replanning`, `Personnel Accountability`), `Tool Calls Logged`, `PII Redactions`, `Compliance Authority`, chronological **Agent Tool Execution Traces**, and **HITL-409 Commander Decision Audit Trail**.
   - Retain the legacy static comparison table strictly when `engineMode === 'offline'` (`?demo=offline` or unreachable backend).
2. **Formal RTA / Dubai Civil Defence (DCD) Formatting & Zero Emojis:**
   - Clean corporate print typography (`Outfit` + `JetBrains Mono`), explicit `RTA / Dubai Civil Defence (DCD)` authority seal for `dubai-metro-blue`, 1–2 page `@media print` page-break styling (`break-inside: avoid` on sections/tables), and zero emoji characters in modals/PDF output.

---

### 2.4 Flagship 4th Scenario: Dubai Metro Blue Line (`src/scenarios/dubaiScenario.ts`, `src/scenarios/index.ts`, `WelcomeModal.tsx`, `Header.tsx`)

1. **Author `dubaiScenario` (`id: 'dubai-metro-blue'`):**
   - Domain Profile: Dubai Metro Blue Line Underground Cut & Creek Crossing (`Dubai Festival City / Creek / International City 1`, `lat: 25.198, lng: 55.378`), `52` total personnel (`14` in Sector 4 TBM chamber + `38` portal surface crew), primary sensor `PIEZO-DUBAI-07` (`16.2 bar` hydrostatic breach), secondary surface utility subsidence near Ras Al Khor / Al Khail approach, `DCD Tunnel Rescue Unit 2`, and `RTA / Dubai Civil Defence (DCD)` compliance authority.
   - Coordinates: Road-following primary and alternate fallback `[lat, lng]` paths sampled directly from `backend/app/routing/graphs/dubai-metro-blue.graphml` so `?demo=offline` plays smoothly on real Dubai roads.
2. **Default Flagship Registration & Layout Polish:**
   - Export and place `dubaiScenario` **first** in `ALL_SCENARIOS` (`src/scenarios/index.ts`) and set `dubaiScenario` as the initial `activeScenario` in `SimContext.tsx`.
   - Upgrade `WelcomeModal.tsx` scenario grid to a balanced 2x2 Bento layout (`grid-cols-1 md:grid-cols-2`) featuring a crisp `UAE FLAGSHIP` badge on `Dubai Metro Blue Line` without overflowing `1280x800` or `1440x900`.
   - Tighten `Header.tsx` button padding, gap rhythm, and responsive truncation so the 4-scenario dropdown, `LIVE AGENT` pill, center status pill, `COMMANDER`/`OBSERVER` toggle, clock, `RESET`, and `HOME` sit on a single balanced bar across `1280px–1440px` widths with zero wrapping or clipping.

---

## 3. Acceptance Criteria

1. `pytest` passes offline with new tests proving:
   - `"we lack air crafts or helicopters, come up with a different plan"` on severed `flood-response` resolves `allow_aerial=False`, never returns `mode="aerial"`, never names a helicopter asset, and produces a valid non-aerial `staging_extraction` ground route to the nearest reachable staging node.
   - Ground routes never label responders `"Rescue Helicopter Air-1"`.
   - `dubai-metro-blue` resolves `RTA / Dubai Civil Defence (DCD)` compliance metadata cleanly.
2. Live Playwright E2E against temporary local FastAPI (`LLM_PROVIDER=mock`) + Vite verifies cleanly:
   - All 4 scenarios appear in `WelcomeModal` 2x2 Bento grid with `Dubai Metro Blue Line` selected by default.
   - `SATELLITE` (Esri + labels) and `DARK TACTICAL` basemaps load and toggle without clipped overlays or oversized white popups overlapping controls.
   - Full `dubai-metro-blue` flow: create -> trigger -> click-to-block hazard -> `[ REJECT & REPLAN ]` with `"we lack helicopters, use ground bypass"` refreshes modal + map polyline cleanly -> `[ AUTHORIZE DYNAMIC REPLAN ]` -> Live Audit modal & printable PDF show authentic RTA/DCD DB records with zero legacy fake rows.
3. Temporary E2E processes are stopped cleanly; `backend\.venv\Scripts\python -m pytest -v`, `npm test`, `npx --no-install tsc --noEmit`, and `npm run build` all pass with exit code `0`.

---

## 4. Out of Scope for Module 5

- `RiskBench` automated benchmark scoring suite, multi-run adversarial evaluation reports, and cloud/container deployment manifests (`Module 6`).
