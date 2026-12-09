# Track Specification: Module 5B — 3-Scenario Consolidation, Legitimate Field Timeline, Live Natural-Language Resource Sync & Playback Speed Controls

> **Track ID:** `module_5b_consolidation_timeline_fleet_playback_20261209`  
> **Track Type:** Feature / Architecture Consolidation, Fleet Sync, Timeline Transparency & Presentation Controls  
> **Branch:** `dubai-mvp`  
> **Design System Constraint:** Locked strictly to the 5-color Dune production palette (`#442C1B` Bistre, `#E0D0B6` Dun, `#CC9E4C` Satin Sheen Gold, `#6B2717` Seal Brown, `#8B9EA5` Cadet Gray, plus light Dun card tints `#F6EFE2` / `#EFE4D0`). Zero green/emerald/teal classes or hexes, zero theme switchers, zero emojis.

---

## 1. Overview & Strategic Objective

Following Module 5 and the single-theme Enterprise UI + Dune palette lock (`75219ba`, `75122b9`), four operational and presentation gaps remain:
1. The scenario registry mixes a fourth Bengaluru tunnel theater (`metro-collapse`) whose presence unbalances the `WelcomeModal` grid and duplicates subterranean tunneling concepts already demonstrated better by flagship **Dubai Metro Blue Line (`dubai-metro-blue`)**.
2. Internal operational values contain cross-file contradictions (e.g., `mineScenario.ts` Sector 1 `workerCount: 12` vs `17` summing to `29` rather than `42`; offline logs quoting `1.8 km / 3.4 min` where the actual `.graphml` primary corridor is `2.54 km` / `182.6 s`), and audit timelines do not clearly separate real **AI Compute Latency** (ms/s) from **Projected Field Operations Time** (`T+MM:SS` dispatch, transit, and crew extraction).
3. Commanders who issue plain-language resource changes inside `REJECT & REPLAN` (e.g., `"Ambulance 2 is stuck in traffic, deploy 2 extra DCD rescue vans and avoid Ras Al Khor"`) can reassign the active unit, but dynamically requested additions, `STUCK` unit statuses, and avoided corridor constraints are not synchronized live into `ResourcePanel`, `GISMap`, or WebSocket `FLEET_UPDATED` events.
4. `GISMap` vehicle animations currently traverse multi-kilometer corridors in `2.6s–5.8s`, moving too fast for executive demos and lacking presentation `Pause/Play` or `0.5x | 1x | 2x | 4x` playback controls.

Module 5B resolves all four gaps end-to-end across backend schemas, LangGraph orchestration, routing calibration, WebSocket events, React state, map animation, and compliance audit exports.

---

## 2. Functional Requirements

### 2.1 Complete Removal of `metro-collapse` & Balanced 3-Scenario `WelcomeModal`
1. **Backend Consolidation:**
   - Remove `"metro-collapse"` completely from `SITE_CONFIGS` in `backend/app/routing/sites.py`.
   - Remove `"metro-collapse"` from `SITE_TELEMETRY_PROFILES`, `SITE_FLEET_MANIFEST`, and helper docstrings in `backend/app/agents/tools.py`.
   - Delete `backend/app/routing/graphs/metro-collapse.graphml`.
   - Update parameterized backend tests (`test_routing.py`, `test_agents.py`, `test_security_and_persistence.py`, `test_protocol.py`) to expect strictly the 3 canonical site IDs: `dubai-metro-blue`, `mine-crisis`, and `flood-response`.
2. **Frontend Consolidation:**
   - Delete `src/scenarios/constructionScenario.ts`.
   - Remove `constructionScenario` imports/exports from `src/scenarios/index.ts`; set `ALL_SCENARIOS` to `[dubaiScenario, mineScenario, floodScenario]` with `dubaiScenario` as default fallback.
   - Verify `SimContext.tsx`, `Header.tsx`, and any frontend tests contain zero references to `metro-collapse` or `constructionScenario`.
3. **Balanced 3-Scenario `WelcomeModal.tsx` Layout (`1280x580`):**
   - Replace the 2x2 grid with a balanced architectural 3-card layout:
     - **Top Featured Hero Card (`dubai-metro-blue`, `UAE FLAGSHIP`)** spanning the full row width (`lg:col-span-2`) with Bistre/Satin Sheen Gold highlight hierarchy, paired beneath with **two equal-width side-by-side cards** (`mine-crisis` and `flood-response`).
   - Fit title, 3 cards, and pinned `[ LAUNCH COMMAND CENTER ]` footer comfortably inside `1280x580` (`scrollHeight <= innerHeight`, zero horizontal/vertical clipping, zero emojis, pure 5-color Dune tokens).

---

### 2.2 Legitimate Operational Values & Transparent Dual-Clock Field Timeline
1. **Cross-Layer Telemetry, Crew & Graph Calibration:**
   - Enforce exact worker sector sums matching `SITE_TELEMETRY_PROFILES`:
     - `dubai-metro-blue`: **52** total crew (`S1 = 38`, `S4 = 14`), sensor `PIEZO-DUBAI-07` (`16.2 bar` breach vs `12.0 bar` threshold), depot->site primary `11.21 km`.
     - `mine-crisis`: **42** total crew (`S1 = 25`, `S4 = 17`), fixing `mineScenario.ts` Sector 1 `workerCount` from `12` to `25` (`25 + 17 = 42`), sensor `GEO-SENSOR-402` (`12.4 mm` breach vs `10.0 mm` threshold), `.graphml` primary `2.54 km`.
     - `flood-response`: **58** total crew (`S1 = 34`, `S4 = 24`), sensor `RADAR-GAUGE-09` (`4,820 m³/s` breach vs `3,500 m³/s` threshold), `.graphml` primary `3.12 km`, aerial corridor speed `180 km/h` (`Sky-3`).
   - Calibrate terrain-realistic emergency speed bounds in `backend/app/routing/solver.py` where OSM edge speed metadata is absent or unrealistically high for heavy rescue/quarry/mountain corridors (e.g., quarry haul road cap ~`35–40 km/h`, steep Sikkim mountain highway cap ~`30–35 km/h`, Dubai arterial emergency corridor ~`65–80 km/h`, aerial `180 km/h`), so `distance_km` and `eta_seconds` returned by NetworkX match physical emergency dispatch reality.
   - Align offline `?demo=offline` scenario logs and benchmark cards in `dubaiScenario.ts`, `mineScenario.ts`, and `floodScenario.ts` to those exact solver measurements without altering live DB behavior.
2. **Backend `OperationalTimelineEntry` Schema & Dual-Clock Synthesis (`backend/app/schemas/protocol.py`, `incidents.py`, `agents/`):**
   - Define Pydantic v2 schema (mirrored in `src/types/protocol.ts`):
     ```python
     TimelineSource = Literal["AI_COMPUTE", "FIELD_OPS"]

     class OperationalTimelineEntry(BaseModel):
         model_config = ConfigDict(extra="forbid")
         phase: str = Field(..., min_length=1)
         offset_seconds: float = Field(..., ge=0.0)
         label: str = Field(..., min_length=1)
         detail: str = Field(..., min_length=1)
         source: TimelineSource
         measured_ai_ms: float | None = Field(default=None, ge=0.0)
     ```
   - Compute chronological timeline deterministically from real tool trace latencies, HITL decision count, real `.graphml` route `eta_seconds`, realistic unit mobilization lag (`30s–45s`), and crew boarding/extraction time (based on `exposed_crew_count` and selected unit `capacity`/winch cycles):
     - Explicitly distinguish **AI Compute** entries (`source="AI_COMPUTE"`, `measured_ai_ms` populated from real DB tool/LLM measurements) from **Projected Field Operations** entries (`source="FIELD_OPS"`, `measured_ai_ms=None`, showing realistic `T+MM:SS` milestones from sensor breach -> AI route solve -> HITL authorization -> unit mobilization -> on-site arrival -> full crew extraction).
   - Expose `operational_timeline: list[OperationalTimelineEntry]` on `RouteComputedEvent`, `IncidentResolvedEvent`, `IncidentStateResponse`, and `AuditReportResponse`.
3. **Frontend `LOGS | TIMELINE` Tab (`CommandLog.tsx`) & Audit Export (`ImpactReportModal.tsx`):**
   - Add a 5-color Dune segmented tab bar (`LOGS | TIMELINE`) in the `CommandLog.tsx` header (preserving collapse rail and live counters):
     - `LOGS`: Existing real-time AI stream (`TOOL_CALL`, agent thoughts, `PII SAFE`).
     - `TIMELINE`: Chronological Dual-Clock breakdown visibly separating **AI COMPUTE** (`ms`/`s` measured chip) vs **FIELD OPS** (`T+MM:SS` projection badge).
   - Render a complete **Operational Dual-Clock Timeline** table inside `ImpactReportModal.tsx` and its printed Dune-themed Audit PDF (`buildAuditReportPrintHtml()`), replacing any ambiguity between AI execution speed and field emergency duration.

---

### 2.3 Live Natural-Language Resource Sync (`ResourcePanel` & `GISMap`)
1. **No Manual `+ Add Resource` Form:**
   - All resource modifications originate strictly from commander plain-language directives inside `ApprovalModal` (`REJECT & REPLAN`) or WebSocket-backed backend planning cycles.
2. **Backend Fleet State, Schema & LLM Planner Extensions:**
   - Add unit lifecycle enums and models (`protocol.py`, `incidents.py`, `src/types/protocol.ts`):
     - `FleetUnitStatus = Literal["AVAILABLE", "DISPATCHED", "STUCK", "NEWLY_DEPLOYED"]`
     - `FleetCategory = Literal["medical", "rescue", "heavy", "aerial"]`
     - `AddedResourceSpec` (`name`, `category`, `mode_capability`, `capacity >= 1`, `note`)
     - `FleetUnitState` (`unit_id`, `name`, `category`, `mode_capability`, `status`, `capacity`, `equipment`, `base_location`, `added_by_commander`, `reason`)
   - Extend `TacticalPlanDecision` (`backend/app/agents/llm.py`) with `added_resources: list[AddedResourceSpec]` and `avoided_corridors: list[str]`.
   - Extend `MockCrisisChatModel` and deterministic extraction helpers (`llm.py`) so natural-language phrases like `"deploy 2 extra DCD rescue vans"`, `"add a mutual-aid rescue bus"`, `"send heavy utility unit"`, `"Ambulance 2 is stuck in traffic"`, `"mark DCD-2 stuck"`, and `"avoid Ras Al Khor"` are accurately structured offline for tests as well as parsed by live Ollama/Cloud LLMs.
   - Maintain per-incident mutable `fleet_manifest`, `excluded_units`, `added_resources`, and `avoided_corridors` inside `IncidentState` (`graph.py`) & `IncidentRecord` / persisted JSON (`service.py`), exposing typed fields on `IncidentStateResponse` & `AuditReportResponse`.
   - Add discriminated WebSocket event `FLEET_UPDATED` (`FleetUpdatedEvent`) as the 11th canonical protocol event carrying `fleet_manifest`, `excluded_unit_ids`, `added_resources`, and `avoided_corridors` (updating `RISK_ENGINE_EVENT_ADAPTER` and `test_protocol.py`).
   - Record an instrumented `ToolCallEvent` (`update_fleet_manifest` / `query_available_fleet`) whenever resources are added or marked `STUCK`.
3. **Live `ResourcePanel.tsx` Synchronization:**
   - Annotate `ResourcePanelItem` (`src/scenarios/types.ts` + 3 scenarios) with `category: FleetCategory` (`medical` | `rescue` | `heavy` | `aerial`) plus personnel row.
   - Wire `ResourcePanel.tsx` directly to `liveSession.fleetManifest`:
     - Plain-language additions increment the matching left-rail category badge live, show a subtle Satin Sheen Gold (`#CC9E4C`) `+N NEW` indicator, and list newly added units inside the hover tooltip (`NEWLY DEPLOYED` badge + commander note).
     - Excluded/stuck units decrement available counts cleanly and show a Seal Brown (`#6B2717`) `STUCK / UNAVAILABLE` status badge inside the category breakdown.
4. **Live `GISMap.tsx` Reflection (Pure 5-Color Dune):**
   - Clean any lingering non-Dune trail accent (e.g., line `1546` `#38bdf8` -> `#8B9EA5` Cadet Gray / `#EFE4D0`).
   - Render `STUCK` units as dedicated markers with Seal Brown (`#6B2717`) border + `STUCK` status tag near their stalled position/corridor.
   - Render `NEWLY_DEPLOYED` / newly added units with distinct Satin Sheen Gold (`#CC9E4C`) deployment markers animating cleanly along the updated bypass corridor.
   - Render compact avoided-corridor / constraint callout markers (`AVOIDED: ...`) in Bistre/Cadet Gray/Seal Brown (`#442C1B` / `#8B9EA5` / `#6B2717`) placed collision-safely when `avoided_corridors` are active.

---

### 2.4 Slower Realistic Vehicle Animation & Presentation Playback Speed Controls (`GISMap.tsx`)
1. **Realistic `1x` Base Traversal Speed:**
   - Replace fast `2.6s–5.8s` clamped durations in `GISMap.tsx` with calm, easily watchable `1x` traversal durations (~`12s` primary approach at Step 2; ~`16s–22s` bypass traversal at Step 4 calibrated to route length and mode) while retaining smooth trapezoidal accel/decel and bearing interpolation.
2. **Dune-Styled Map HUD Playback Bar (`1280x580` Safe):**
   - Add a compact playback toolbar (`data-testid="map-playback-controls"`) in Bistre (`#442C1B`) frosted glass (`bg-[var(--re-map-hud-bg)]`) with:
     - `Play / Pause` toggle button (`data-testid="playback-toggle-btn"`, paused pill in Seal Brown / active Satin Sheen Gold accents).
     - `0.5x | 1x | 2x | 4x` speed selector buttons (`data-testid="playback-speed-0.5x"` .. `"playback-speed-4x"`, active button `#CC9E4C` w/ `#442C1B` text).
   - Integrate `dt * playbackSpeed` cleanly into virtual elapsed animation progress inside `requestAnimationFrame` via refs so changing speed or pausing/resuming **continues seamlessly from current map progress** without resetting the vehicle back to depot.
   - Ensure playback speed ONLY scales visual map animation speed and NEVER mutates backend `eta_seconds`, `distance_km`, or `OperationalTimelineEntry` timestamps. Also pause/defer auto-opening `ImpactReportModal` until animation completes while not paused.
   - Position playback bar cleanly in top-right HUD stack (`top-[42px] right-2.5`) directly under the district badge and above `guided-status-banner` (`top-[74px]`), registering it as a HUD obstacle box so no route pill or control collides at `1280x580`.

---

## 3. Non-Functional & Quality Guardrails
- **Strict 5-Color Lock:** Zero `emerald`, `green-`, `teal-`, `#10b981`, `#059669`, `#047857`, `#065f46`, `#34d399`, `#38bdf8`, or theme toggles anywhere in `src/`.
- **Strict Zero-Emoji Policy:** No Unicode emojis in UI chrome, timeline rows, or exported Audit PDFs; use clean `lucide-react` icons or `SvgIcons.tsx` SVG vectors.
- **TDD & Parity Compliance:** Every schema change keeps Pydantic v2 (`backend/app/schemas/`) and TypeScript (`src/types/protocol.ts`) strictly synchronized (`extra="forbid"` on backend models) and preserves 100% PII redaction and HTTP 403 RBAC (`OBSERVER` vs `COMMANDER`).
- **Context7 MCP Check:** Before editing LangGraph / FastAPI / OSMnx / Leaflet code during implementation, verify current library signatures via Context7 MCP per `conductor/workflow.md`.

---

## 4. Acceptance Criteria
1. Zero references to `metro-collapse` / `constructionScenario` exist in code, `.graphml` files, or active tests; `WelcomeModal` renders 3 scenarios inside `1280x580` with `0` scroll overflow.
2. All 3 scenarios report matching crew sums (`52 / 42 / 58`), solver-grounded distances/ETAs, and clear Dual-Clock `AI_COMPUTE` (`ms`) vs `FIELD_OPS` (`T+MM:SS`) timeline rows in both `CommandLog` (`LOGS | TIMELINE` tab) and `ImpactReportModal` + printed Audit PDF.
3. Issuing a natural-language `REJECT & REPLAN` command that excludes an existing unit and requests new units updates `fleet_manifest` over REST/WS (`FLEET_UPDATED`), increments/decrements `ResourcePanel` counters & hover details live, and renders `STUCK`, `NEWLY_DEPLOYED`, and `AVOIDED` markers cleanly on `GISMap`.
4. Playback controls (`Pause/Play`, `0.5x | 1x | 2x | 4x`) smoothly scale visual vehicle speed from the current position without mutating telemetry metrics and without colliding with any HUD elements at `1280x580`.
5. `.\backend\.venv\Scripts\python.exe -m pytest backend\tests -v`, `npm test -- --run`, `npx --no-install tsc --noEmit`, `npm run build`, green-string source grep, and full Playwright `1280x580` verification all pass cleanly; gitignored local files remain untouched and changes stay local on `dubai-mvp`.
