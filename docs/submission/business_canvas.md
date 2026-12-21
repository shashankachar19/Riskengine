# RiskEngine — AI Agent Business Canvas (12 Sections)

> **Competition:** Dubai Chamber of Digital Economy — *Create AI Agents Championship*  
> **Category:** Best Business AI Agent  
> **Note on Validation Fields:** Unverified pilot / mentor interview metrics are explicitly marked `[TO FILL AFTER MENTOR CIRCLE / USER TESTING]` with zero fabricated claims.

---

## 1. Customer & Problem
1. **Who is the primary buyer and end user?**
   - **Primary Buyers:** Urban transport & civil defense authorities (e.g., RTA, Dubai Civil Defence / DCAS), major EPC mega-project contractors, and Tier-1 open-pit mining / hydroelectric operators.
   - **Primary End Users:** Control-room Incident Commanders (`COMMANDER` role) and Regulatory Compliance / Audit Officers (`OBSERVER` role).
2. **What acute operational pain does RiskEngine solve?**
   - Legacy SCADA/telemetry dashboards emit raw alarms but fail when **cascading secondary failures** (road crashes, arterial closures, bridge washouts) sever primary emergency routes—causing cognitive overload and multi-minute manual radio delays.
3. **What is the measurable cost of inaction?**
   - Delayed medical extraction increases fatality risk during the "golden window," while unplanned tunnel, metro-corridor, or haulage shutdowns cost industrial and mega-infrastructure operators hundreds of thousands of USD per hour in downtime and regulatory penalties.
4. **How do customers solve this today, and why does that break?**
   - Fragmented GIS viewers, manual VHF/TETRA radio trees, and static PDF SOP binders cannot dynamically invalidate blocked road-graph segments, verify noisy field reports, or enforce auditable Human-in-the-Loop route overrides under time pressure.

## 2. Value Proposition & Wedge
1. **What is RiskEngine's core value proposition?**
   - Closes the **Sense → Understand → Decide → Coordinate → Adapt → Audit** loop in seconds: fuses live anomalies, verifies field reports, computes deterministic bypass routes on real road/pit graphs, enforces **Protocol HITL-409** approval, and dispatches corridor clearance.
2. **Why is our wedge defensible on Day 1?**
   - **Zero rip-and-replace:** Sits cleanly as an autonomous orchestration layer over existing sensors, GIS graphs, and radio/ITS protocols via REST/WebSocket APIs without requiring hardware replacement.
3. **What quantifiable improvement does it deliver?**
   - Server-measured AI triage & graph replanning runs in **milliseconds to <5s** (`1.83s` across all 24 `RiskBench` cases; `~4.7s` vs. `60.45s` after local 7B optimization), separating genuine `AI_COMPUTE` speed from physical `FIELD_OPS` transit times.
4. **What is the immediate entry wedge in Dubai/UAE?**
   - Mega-infrastructure subterranean & arterial corridors (exemplified by our **Dubai Metro Blue Line** digital twin across Dubai Creek / Festival City / Ras Al Khor) plus industrial mining & flood-resilience operators across GCC/India.

## 3. AI Agent Architecture & Workflow
1. **What makes RiskEngine an agentic system rather than a static rule engine?**
   - **7 specialized agent roles** (`Perception`, `RiskAnalyst`, `CitizenIntel`, `RouteNavigator`, `CorridorClearance`, `FleetDispatcher`, `AuditSafety`) orchestrated over a **6-node stateful LangGraph `StateGraph`** with conditional `reject_replan` loops and natural-language constraint parsing.
2. **How are deterministic math and LLM reasoning separated?**
   - LLMs **never** hallucinate lat/lng coordinates or fleet inventory: NetworkX weighted A* solves `.graphml` topologies deterministically, while the LLM (`TacticalPlanDecision`) interprets natural-language commander directives (`"DCD-2 is stuck, avoid E44"`).
3. **How does the system support multi-modal environments?**
   - 2D imperative Leaflet GIS for urban/hydrological corridors (`dubai-metro-blue`, `flood-response`) and an interactive Three.js 3D Digital Twin (`Mine3DTwin`) with carved spiral haul ledges and safety berms for volumetric open-pit mining (`mine-crisis`).
4. **How is state preserved across long-running incidents?**
   - Every graph transition and `HITL-409` pause checkpoints into PostgreSQL (`AsyncPostgresSaver`) and SQLAlchemy/Alembic (`0003`) audit tables so approvals survive restarts.

## 4. Safety, Governance & Human Oversight
1. **Where do humans stay in control?**
   - **Protocol HITL-409** natively suspends LangGraph via `interrupt()` before any bypass route, fleet swap, or `CorridorClearance` broadcast executes. Commanders can **Approve** or **Reject & Replan** with plain-language feedback.
2. **How are unverified citizen/field reports prevented from hijacking routes?**
   - `CitizenIntel` runs deterministic anti-spoofing scoring (`>= 0.75` verification threshold). Rumors/noise (`UNVERIFIED_NOISE`) invalidate **0** road edges and never trigger `HITL-409`.
3. **How is personal data (PII) protected?**
   - A deterministic **Zero-Leakage PII Firewall** (`sanitizer.py`) masks Emirates IDs (`784-...`), Aadhaar numbers, phones, names, and prompt-injection strings *before* any LLM call or audit trace, with zero false-positive masking on GPS coordinates or ISO timestamps.
4. **How is unauthorized access prevented?**
   - JWT RBAC (`COMMANDER` vs. read-only `OBSERVER` blocked with HTTP `403`) plus strict multi-tenant isolation across REST and WebSocket channels.

## 5. Data & Integrations
1. **What geospatial and operational data does RiskEngine consume?**
   - Offline OpenStreetMap `.graphml` road networks (`dubai-metro-blue`: `3,644` nodes / `7,463` edges; `flood-response`: `42` nodes / `86` edges), engineered open-pit spiral haul-road graphs (`mine-crisis`: `152` nodes / `312` edges with `elev_m`), anonymized sector headcounts, and fleet manifests.
2. **What external channels does it integrate with (and what is currently simulated)?**
   - *Simulated Digital-Twin Integrations (explicitly disclosed in UI):* Sensor telemetry streams (`PIEZO-DUBAI-07`, `GEO-SENSOR-402`, `RADAR-GAUGE-09`), field report channels (`RTA MADINATI`, `DUBAI POLICE EYE`, `ERSS DIAL-112`, `PIT RADIO`), and outbound clearance protocols (`RTA_EC3_ITS`, `TELECOM_LAC`, `RTA_VMS_DMS`, `NDMA_SACHET_LAC`, `MINE_VHF_TETRA`).
3. **How does RiskEngine run in air-gapped or sovereign environments?**
   - Offline `.graphml` networks + single-env switch (`LLM_PROVIDER=ollama`) allow zero-external-internet operation on local VPC/GPU hardware.
4. **What compliance outputs are produced?**
   - One-click printable Dune-palette PDF audit reports tailored to jurisdiction authorities (**RTA / DCD**, **DGMS**, **NDMA**) with Dual-Clock timestamps and PII redaction counts.

## 6. Evaluation, Reliability & Technical Validation
1. **How is reliability measured objectively?**
   - Automated **24-case `RiskBench` evaluation suite** (`backend/evals/run_riskbench.py`) spanning 6 safety/functional categories (`spatial_physics_3d_spiral`, `nl_constraints_fleet_obedience`, `citizen_intel_anti_spoofing`, `corridor_clearance_governance`, `pii_firewall_zero_leakage`, `rbac_tenant_dual_clock`) — **24/24 (100.0%) passing** in `1,829.3 ms`.
2. **What real failures were caught and fixed during testing?**
   - (a) Fixed the **Generic-Phrase Fake-Unit Bug** (`is_generic_resource_phrase()`) so `"deploy some other available resources"` never creates phantom fleet assets.
   - (b) Reduced local 7B Ollama replan latency from **`60.45s` → `~4.7s`** via unified `TacticalPlanDecision` schema and `llm_max_tokens=384`.
3. **What automated test gates protect every release?**
   - Backend `pytest` (`97`+ tests including `test_riskbench.py`), frontend Vitest (`46/46`), strict TypeScript (`tsc --noEmit`), Vite bundle build, and zero-forbidden-color audit.
4. **How are LLM failures handled gracefully?**
   - Timeout budgets, automatic 1-shot JSON repair retry, and deterministic fallback keep pathfinding and HITL-409 functional even if an LLM endpoint drops.

## 7. Market Opportunity (Dubai, GCC & Industrial)
1. **Why Dubai & the UAE as the beachhead market?**
   - UAE infrastructure megaprojects (including the **AED 20.5B Dubai Metro Blue Line** and Vision 2031 smart-mobility/civil-defense mandates) combine dense subterranean construction with world-leading RTA/DCD digital readiness.
2. **What is the broader expansion path?**
   - **Phase 1 (Beachhead):** Dubai/UAE metro tunneling, arterial emergency corridors, and industrial civil contractors.
   - **Phase 2 (GCC Industrial):** Saudi Vision 2030 mega-sites (NEOM/Riyadh Metro), UAE/Oman ports, oil & gas, and mining corridors.
   - **Phase 3 (Global):** Tier-1 open-pit mining (India, Australia, LATAM) and Himalayan/hydrological dam operators.
3. **Who are the incumbents and why do we win?**
   - **Everbridge** (mass notification, no live road-graph rerouting), **Hexagon / Motorola CAD** (legacy dispatch, no multi-agent NL replanning or 3D pit twin), **Esri** (static GIS visualization, not autonomous HITL orchestration), **Presight / G42** (macro analytics, not tactical sub-minute corridor clearance), **WakeCap / Tenderd** (worker/equipment tracking sensors, complementary upstream feeds rather than crisis command).
4. **How do we partner rather than compete with sensor vendors?**
   - RiskEngine ingests WakeCap/RTLS headcounts and GroundProbe/piezometer streams as upstream telemetry inputs.

## 8. Customer Validation & Traction
1. **What technical and product milestones are already built and verified?**
   - Working full-stack live platform (`dubai-metro-blue`, `mine-crisis` 3D twin, `flood-response`), PostgreSQL/Alembic persistence, 24/24 `RiskBench` pass rate, and 24/7 Cloud Run + Vercel hosting readiness.
2. **What external user/mentor validation has been completed?**
   - `[TO FILL AFTER MENTOR CIRCLE / USER TESTING]`
3. **What specific feedback are we testing in Mentor Circle & pilot interviews?**
   - `[TO FILL AFTER MENTOR CIRCLE / USER TESTING]` — Target questions: (a) HITL-409 approval ergonomics under stress, (b) `RTA_EC3_ITS` / `DUBAI_POLICE_EYE` integration schema fit, (c) sovereign VPC vs. cloud deployment preference, and (d) annual site licensing vs. per-corridor pricing.
4. **What design-partner LOIs or pilot targets are queued?**
   - `[TO FILL AFTER MENTOR CIRCLE / USER TESTING]`

## 9. Business Model & Pricing
1. **How does RiskEngine monetize?**
   - **B2G / B2B Enterprise SaaS + Edge Appliance License:** Annual per-site / per-corridor platform subscription (`Tiered by site complexity & active sensors`) plus optional on-premise sovereign VPC deployment pack.
2. **What are the target pricing tiers?**
   - `[TO FILL AFTER MENTOR CIRCLE / USER TESTING]` *(Proposed structure for mentor validation: Pilot Sandbox Tier, Single-Site Industrial / Tunnel Tier, Municipal / Multi-Corridor Enterprise Tier).*
3. **What is the unit cost per crisis task?**
   - **Cloud API + Cloud Run:** `~$0.00106` est. per full incident (`$0.00041` est. LLM tokens for ~1,450 prompt / ~320 completion tokens + `$0.00065` compute).
   - **Local Sovereign VPC (`Ollama`):** `$0.00000` external token spend (`~$0.00180` est. amortized GPU/host compute per incident).
4. **Why are gross margins structurally high?**
   - Heavy spatial computation runs in deterministic NetworkX/Three.js rather than expensive multimodal LLM calls (`llm_max_tokens=384`), keeping AI COGS sub-cent per incident.

## 10. Go-To-Market & Distribution
1. **How will RiskEngine reach initial Dubai/UAE customers?**
   - Ecosystem co-selling with Dubai Chamber / Sandbox Dubai cohorts, civil-defense & smart-mobility innovation challenges, and EPC safety integrators.
2. **What is our pilot-to-production playbook?**
   - **Step 1 (2-week Shadow Twin):** Import site `.graphml`/CAD + historical telemetry in read-only `OBSERVER` shadow mode. **Step 2 (6-week Drill Pilot):** Live `HITL-409` tabletop drills with safety officers. **Step 3 (Production):** Full API/SCADA webhook binding.
3. **How do we reduce enterprise procurement friction?**
   - Sovereign `Ollama` VPC mode keeps 100% of telemetry and PII inside UAE/client boundaries, paired with pre-built regulatory PDF audit exports.
4. **What strategic partnerships accelerate distribution?**
   - Wearable/RTLS providers (e.g., WakeCap), geotechnical radar vendors, and regional cloud/telecom integrators.

## 11. Team & Execution Advantage
1. **Who is building RiskEngine and what is our unfair execution advantage?**
   - `[TO FILL AFTER MENTOR CIRCLE / USER TESTING]` *(Insert founder/team bios, roles, and engineering credentials here prior to portal submission).*
2. **What engineering velocity have we demonstrated?**
   - Delivered 9 complete Conductor engineering modules (`Modules 0–8`) covering real OSMnx/NetworkX routing, 6-node LangGraph HITL-409 orchestration, Postgres persistence, a 3D Three.js open-pit digital twin, and a 24-case evaluation suite (`RiskBench`).
3. **What key talent or advisor gaps will we fill next?**
   - Dubai regulatory/emergency-management domain advisor (RTA/DCD procurement) and SCADA/OPC-UA field-integration engineer.
4. **How do we sustain 24/7 availability for judges and pilot evaluators?**
   - Containerized FastAPI backend (`backend/Dockerfile` for Cloud Run/Render) + Vercel SPA (`vercel.json`) with offline-capable `mock` and `cloud` LLM modes.

## 12. 12-Month Roadmap & Championship Milestones
1. **Q1 2027 (Championship Finals):** Complete Mentor Circle validation (`[TO FILL AFTER MENTOR CIRCLE / USER TESTING]`), deploy 24/7 Cloud Run + Vercel judge demo URLs, and record final 120s demo + 6-minute pitch videos.
2. **Q2 2027 (Shadow Digital Twin Pilot):** Execute shadow-mode pilot with a UAE infrastructure contractor or industrial site, binding live OPC-UA/MQTT sensor webhooks (`[TO FILL AFTER MENTOR CIRCLE / USER TESTING]`).
3. **Q3 2027 (Bilingual & Live ITS Adapter):** Add Arabic/English operator UI & clearance broadcasts plus live SCATS/VMS webhook adapters.
4. **Q4 2027 (GCC Commercial Scale):** Expand multi-tenant deployment across Saudi/UAE metro, port, and open-pit mining corridors.
