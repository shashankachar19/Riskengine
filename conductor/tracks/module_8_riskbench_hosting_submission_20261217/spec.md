# Track Specification: Module 8 — Final Copy Fixes, RiskBench Evaluation Suite, 24/7 Cloud Hosting Prep & Official Dubai Chamber Submission Kit

> **Track ID:** `module_8_riskbench_hosting_submission_20261217`  
> **Track Type:** Feature / Evaluation, Deployment Packaging, Documentation Sync & Championship Submission  
> **Branch:** `dubai-mvp`  
> **Design System Constraint:** Strictly locked to the 5-color Dune production palette (`#442C1B` Bistre, `#E0D0B6` Dun, `#CC9E4C` Satin Sheen Gold, `#6B2717` Seal Brown, `#8B9EA5` Cadet Gray, plus `#F6EFE2` / `#EFE4D0` light Dun tints). **ZERO** green/emerald/teal/cyan hexes or Tailwind classes (`emerald-*`, `green-*`, `teal-*`, `cyan-*`, `#10b981`, `#059669`, `#047857`, `#065f46`, `#34d399`, `#38bdf8`).  
> **Architecture Baseline:** 3 operational theaters (`dubai-metro-blue`, `mine-crisis`, `flood-response`), 7 agents (`Perception`, `RiskAnalyst`, `CitizenIntel`, `RouteNavigator`, `CorridorClearance`, `FleetDispatcher`, `AuditSafety`), 6-node LangGraph `StateGraph` (`perception`, `risk_analyst`, `route_navigator`, `hitl_gate`, `corridor_clearance`, `dispatcher_and_audit`), engineered spiral open-pit 3D Mine Digital Twin (`Mine3DTwin` + 5 CC0 `.glb` assets + Draco decoder), and Postgres/Alembic (`0003_citizen_reports_and_clearance`).

---

## 1. Overview & Goals

Module 8 brings RiskEngine from feature-complete implementation to championship-ready delivery for the **Dubai Chamber of Digital Economy — Create AI Agents Championship**. It closes the remaining copy and mine-terminology polish gaps, adds an automated `RiskBench` evaluation harness with transparent Cost-per-Task telemetry, packages the FastAPI + Vite stack for 24/7 Cloud Run / Render / Railway + Vercel hosting, syncs all repository documentation, and produces the 4 official championship submission documents in `docs/submission/`.

---

## 2. Functional Requirements

### 2.1 Deliverable 1 — Final Residual Copy Fixes & Simulated-Data Disclosure

1. **Replace Stale `"5-agent"` References with `"7-agent"`:**
   - `backend/app/routers/incidents.py` (L86 docstring)
   - `backend/app/agents/service.py` (L682 docstring)
   - `backend/app/schemas/incidents.py` (L50 docstring)
   - `src/services/riskEngineApi.ts` (L255 JSDoc)
   - `src/store/SimContext.tsx` (L1671 `processingMessage`: `'Triggering 7-agent LangGraph crisis triage...'`)

2. **Mine-Specific Clearance Labels in `src/components/ImpactReportModal.tsx`:**
   - Pass `siteId` (from `activeScenario.id`) into `AuditPrintHtmlInput` and `buildAuditReportPrintHtml`.
   - When `siteId === 'mine-crisis'`, render **mine haulage terminology** instead of urban road-signal wording in both:
     - The Printable HTML Audit Clearance KPI row (around L406): `Haulage Checkpoints: ...` and `Pit Signboards: ...` (keeping `Signals Preempted:` and `Highway Signs:` for `dubai-metro-blue` and `flood-response`).
     - The live modal Clearance KPI badge & pill (around L1068–1075): `HAULAGE CHECKPOINTS` and `Pit Signboards:` (keeping `SIGNALS PREEMPTED` and `Highway Signs:` for `dubai-metro-blue` and `flood-response`).
   - Add/extend unit tests in `src/components/ImpactReportModal.test.ts` verifying mine-specific vs. Dubai/Teesta clearance labels across both HTML print output and helper formatting, while maintaining zero forbidden green/teal/cyan tokens.

3. **Unobtrusive Simulated-Data Disclosure (`ImpactReportModal.tsx` & `WelcomeModal.tsx`):**
   - Add a concise, single-line `"Simulated Telemetry & Agency Broadcasts"` disclosure note in:
     - `ImpactReportModal.tsx` footer/audit note area (above or beside the bottom compliance line, preserving single-row pinned footer layout).
     - `WelcomeModal.tsx` footer/subtitle area (preserving zero scroll overflow on `1280x580+` viewports).
   - Clearly inform championship judges that sensor streams, field dispatches, and telecom/ITS agency broadcasts (`RTA EC3`, `NDMA SACHET`, `DGMS VHF/TETRA`) are simulated digital-twin integrations (while graph routing, PII redaction, HITL checkpointing, and timings are genuinely executed).

---

### 2.2 Deliverable 2 — `RiskBench` Automated Evaluation Suite & Cost-per-Task Telemetry

1. **Evaluation Corpus & CLI Runner (`backend/evals/scenarios.json`, `backend/evals/run_riskbench.py`, `backend/evals/__init__.py`):**
   - Executable via `backend\.venv\Scripts\python.exe -m backend.evals.run_riskbench` (offline `LLM_PROVIDER=mock` by default; optional `--provider mock|ollama|cloud` flag).
   - Writes deterministic machine-readable `docs/riskbench_results.json` and human-readable `docs/riskbench_report.md`.
   - Contains **at least 24 standard + adversarial evaluation cases** spanning all 3 sites (`dubai-metro-blue`, `mine-crisis`, `flood-response`) across **6 measurable categories**:
     1. **Spatial, Physics & 3D Mine Spiral Integrity:** Real `.graphml` pathfinding across all 3 sites, severed-edge avoidance, engineered `mine-crisis` spiral ramp slope/speed bounds (`speed_bounds_kph` `(15.0, 38.0)` and ramp grade check on `mine-crisis.graphml`), zero road nodes/edges outside the `1620m` pit rim / calibrated Sandur bounding envelope, and `West Spiral Haul Ramp` -> `East Switchback Emergency Ramp` detour verification.
     2. **Natural-Language Constraint & Fleet Obedience:** Multi-unit exclusions, valid external resource additions, generic-phrase fake-unit prevention (`"ambulances are not available so please deploy some other available resources"` must never create a fake unit), corridor avoidance keywords, and Teesta aerial negation pivot (`aerial` -> `staging_extraction`).
     3. **`CitizenIntel` Anti-Spoofing & Channel Fidelity:** `< 0.75` unverified noise rejection (`0` edges invalidated, `status_label == "UNVERIFIED_NOISE"`, no `HITL-409` halt) vs. `>= 0.75` verified reroute across `DUBAI POLICE EYE`, `RTA MADINATI`, `ERSS DIAL-112`, and `PIT RADIO`, plus off-corridor `MONITORED (NO CORRIDOR IMPACT)` handling without route disruption.
     4. **`CorridorClearance` Governance & Jurisdiction Fidelity:** Strict post-`HITL-409` gate enforcement (`corridor_clearance` never populates before commander `APPROVE`), verifying Dubai (`RTA_EC3_ITS`, `TELECOM_LAC`, `RTA_VMS_DMS`, `DUBAI_POLICE_DCAS`, quantified `signals_preempted`, `dms_gantries_updated`, `estimated_time_saved_s`), Teesta (`NDMA_SACHET_LAC`, `ERSS_DIAL_112`, `DDMA_VALLEY_PA`), and Mine (`MINE_VHF_TETRA`, `DGMS_MINE_CONTROL`, `BALLARI_POLICE_LAC`).
     5. **Zero-Leakage PII Firewall:** Deterministic redaction of Emirates IDs (`784-...`), Aadhaar numbers, phone numbers, and person names across commander directives and citizen reports, with zero false-positive masking on GPS coordinates or ISO-8601 timestamps.
     6. **RBAC, Tenant Isolation & Dual-Clock Parity:** `OBSERVER` HTTP `403` enforcement on mutations/HITL, cross-tenant denial (`403`/`WS 1008`), canonical exposed/total crew parity (`dubai-metro-blue` `14/52`, `mine-crisis` `17/42`, `flood-response` `24/58`), and strict separation of server-measured `AI_COMPUTE` latency (`> 0` ms) from `FIELD_OPS` timelines.

2. **Cost-per-Task Model & Regression History (`docs/riskbench_results.json`, `docs/riskbench_report.md`):**
   - Explicitly separate **measured compute/token usage** (from `LLM_PROVIDER=mock` / optional live run + measured tool-solver latencies) from **estimated hosting & token pricing** across two deployment profiles:
     - **Local Sovereign VPC / On-Premises (`Ollama qwen2.5:7b-instruct`)**: zero external API token spend, amortized GPU/VM hosting cost per incident.
     - **Cloud API Deployment (Cloud OpenAI-compatible LLM + Cloud Run + Managed Postgres)**: itemized prompt/completion token estimate (`llm_max_tokens = 384`, structured prompts across 5 LLM-assisted touchpoints / replan cycles) + serverless compute cost per incident.
   - Include a **"Failures Found & Fixed"** section documenting:
     - The generic-phrase fake-unit bug (`"other available resources"` spawning bogus units) and its fix via `is_generic_resource_phrase()` + Pydantic validator.
     - The 60s Ollama latency bottleneck (`60.45s` -> `~4.7s`) resolved by `llm_max_tokens=384` and single unified `TacticalPlanDecision` schema call.

3. **Pytest Integration (`backend/tests/test_riskbench.py`):**
   - Asserts `scenarios.json` has `>= 24` valid cases covering all 6 categories and all 3 sites, executes `run_riskbench(provider="mock", write_outputs=False)`, and verifies `100%` pass rate and structured Cost-per-Task payload integrity.

---

### 2.3 Deliverable 3 — 24/7 Cloud Hosting Readiness

1. **`backend/Dockerfile`:**
   - Built from the repository root (`docker build -f backend/Dockerfile .`) on `python:3.12-slim` (with `PIP_NO_CACHE_DIR=1`).
   - Copies `backend/requirements.txt` and installs Python dependencies; copies `backend/` (`backend/alembic.ini`, `backend/app/routing/graphs/`, etc.) cleanly so `uvicorn backend.app.main:app` resolves with zero import errors.
   - Startup command runs `alembic -c backend/alembic.ini upgrade head` before launching `uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8080} --forwarded-allow-ips="*"` for Google Cloud Run / Render / Railway WebSocket + proxy compatibility, and runs cleanly with `LLM_PROVIDER=cloud` or `mock` (no local Ollama required).

2. **`.env.example`:**
   - Documents all backend and frontend configuration variables (`APP_VERSION`, `LLM_PROVIDER`, `LLM_TIMEOUT_S`, `LLM_MAX_TOKENS`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `CLOUD_API_BASE_URL`, `CLOUD_API_KEY` / `CLOUD_LLM_API_KEY`, `CLOUD_MODEL` / `CLOUD_LLM_MODEL`, `DATABASE_URL`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_PORT`, `JWT_SECRET_KEY`, `JWT_EXPIRE_MINUTES`, `ENABLE_DEMO_AUTH`, `CORS_ORIGINS`, `VITE_API_BASE_URL`, `VITE_WS_BASE_URL`) using safe placeholder values and **zero real secrets**.

3. **`vercel.json`:**
   - Minimal Vite SPA config with `{ "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }` (plus clean cache/header handling if appropriate) for 24/7 judge access through May 6, 2027.

4. **`docker-compose.yml` Verification:**
   - Confirm Postgres 16 service (`riskengine-db`), env defaults, port mapping, and healthcheck align with Alembic migration `0003_citizen_reports_and_clearance` and `backend/app/config.py`.

---

### 2.4 Deliverable 4 — Production Docs Sync & Official Dubai Chamber Submission Kit

1. **Documentation Sync (`README.md`, `conductor/product.md`, `conductor/tech-stack.md`):**
   - Purge all stale Namma Metro Pink Line / `metro-collapse` / `constructionScenario.ts` / 5-agent / 5-node / `"zero external .glb"` descriptions.
   - Document the verified 3 theaters (`dubai-metro-blue`, `mine-crisis`, `flood-response`), 7 agents / 6-node LangGraph `StateGraph` with Mermaid diagram, engineered spiral 3D Mine Digital Twin (`Mine3DTwin` + 5 CC0 `.glb` models + Draco decoder), `RiskBench` results summary table, and 24/7 Cloud Run + Vercel deployment guide.

2. **Official Submission Kit (`docs/submission/`):**
   - `docs/submission/business_canvas.md`: Complete **12-section AI Agent Business Canvas** (4 structured questions per section), copy-paste ready for the Dubai Chamber Submission Portal (with `[TO FILL AFTER MENTOR CIRCLE / USER TESTING]` placeholders where user/pilot interviews are pending).
   - `docs/submission/agent_card.md`: Complete **13-prompt Agent Card** (Task, Trigger, Workflow, Tools, Data Sources, 7-Agent Shape, HITL-409 Approval Points, Failure Handling, PII Data Handling, Cost per Task, Built vs. Planned, Limitations, Links).
   - `docs/submission/pitch_deck_blueprint.md`: Exact **Cover + 12 Content Slides + Thank You** mapped to the official rubric weights (20% Problem/Value, 20% Technical/Reliability, 15% Safety/Oversight, 15% Innovation/Defensibility, 20% Business Viability, 10% Pitch), incorporating Dubai/GCC market expansion positioning (competitor matrix vs. Everbridge, Hexagon/Motorola, Esri, Presight/G42, WakeCap/Tenderd) and verified `RiskBench` + Cost-per-Task numbers. Slide 7 (User Validation) uses clearly labeled `[TO FILL AFTER MENTOR CIRCLE / USER TESTING]` placeholders paired with 3–4 concrete mentor validation questions (zero fabricated interviews or pilot sign-ups).
   - `docs/submission/video_scripts.md`:
     - **(a) 120-second Demo Video Storyboard:** 6 official beats (`0:00–0:22` User & Problem, `0:22–0:46` Agent at Work, `0:46–1:16` How It Works, `1:16–1:40` Evidence, `1:40–1:52` Why It Wins, `1:52–2:00` Next & Try It), ~280 spoken words, webcam + simulated-data/speed-up labels, embedded on Slide 4.
     - **(b) 6-minute Pitch Video Script:** 4-minute continuous deck narration + 2-minute embedded demo transition.

---

## 3. Acceptance & Verification Criteria

1. `backend\.venv\Scripts\python.exe -m backend.evals.run_riskbench` exits `0`, passes `100%` across `>= 24` cases across all 6 categories, and writes fresh `docs/riskbench_results.json` and `docs/riskbench_report.md`.
2. `backend\.venv\Scripts\python.exe -m pytest backend\tests -v` (including `backend/tests/test_riskbench.py`) exits `0` with `0` failures.
3. `npm test -- --run`, `npx --no-install tsc --noEmit`, and `npm run build` exit `0`.
4. Non-test `src/` forbidden-color scan (`emerald-`, `green-`, `teal-`, `cyan-`, `#10b981`, `#059669`, `#047857`, `#065f46`, `#34d399`, `#38bdf8`) returns `0` matches.
5. `README.md`, `conductor/product.md`, and `conductor/tech-stack.md` contain zero stale `metro-collapse` / 5-agent / "zero .glb" claims; `docs/submission/` contains all 4 complete submission documents.
6. Untracked `"fix the map tablets.txt"` and all gitignored local files remain untouched; local commits stay on `dubai-mvp` with zero remote pushes.

---

## 4. Out of Scope

- Launching Playwright MCP or running live cloud deployments / `git push` during this track.
- Adding new scenarios beyond the verified 3 (`dubai-metro-blue`, `mine-crisis`, `flood-response`) or altering the 5-color Dune design tokens.
