# RiskEngine — Official 12-Slide Pitch Deck Blueprint

> **Competition:** Dubai Chamber of Digital Economy — *Create AI Agents Championship*  
> **Rubric Alignment:** 20% Problem & Value | 20% Technical & Reliability | 15% Safety & Oversight | 15% Innovation & Defensibility | 20% Business Viability | 10% Pitch Execution  
> **Format:** Cover + 12 Content Slides + Thank You (`14` slides total; Slide 4 embeds the 120s Demo Video)

---

### Cover Slide
- **Visual:** Dune-palette dark tactical hero (`#442C1B` / `#CC9E4C` / `#E0D0B6`) featuring the RiskEngine kinetic reticle logo and split visual of Dubai Creek GIS + 3D Open-Cast Mine Digital Twin.
- **Headline:** **RiskEngine** — *Autonomous Multi-Agent Crisis Command Layer & Geospatial Digital Twin*
- **Subhead:** *Dubai Chamber Create AI Agents Championship · Best Business AI Agent*

---

### Slide 1 — The Problem: Sensor Alerts Do Not Equal an Orchestrated Response *(Rubric: Problem & Value — 20%)*
- **Core Pain:** High-risk urban corridors (metro tunneling, arterial highways), open-pit mines, and hydro dams already invest millions in sensors—yet when a primary failure triggers a **cascading secondary road blockage**, control rooms drown in fragmented alerts and manual radio coordination.
- **Consequence:** Lost "golden window" extraction minutes, stranded emergency responders, and costly multi-hour shutdowns.
- **Visual:** Split timeline contrasting legacy manual radio/GIS silos vs. cascading corridor severance.

---

### Slide 2 — The Solution: Sense → Understand → Decide → Coordinate → Adapt → Audit *(Rubric: Problem & Value — 20%)*
- **Core Value:** RiskEngine transforms raw sensor & field triggers into verified, human-authorized evacuation routes and multi-agency corridor clearances in seconds.
- **Zero Rip-and-Replace:** Sits atop existing sensors, road networks, and dispatch desks via REST/WebSockets.
- **3 Verified Theaters:**
  1. **Dubai Metro Blue Line (`dubai-metro-blue`):** Dubai Creek sabkha ingress + E44 arterial closure (**RTA / DCD**).
  2. **Open-Cast Iron Ore Mine (`mine-crisis`):** Volumetric 3D pit twin with carved spiral haul ledges (**DGMS**).
  3. **Teesta Dam Glacial Flood (`flood-response`):** GLOF bridge washout + helicopter/staging pivot (**NDMA**).

---

### Slide 3 — Target Users, Buyers & Beachhead Use Case *(Rubric: Problem & Value — 20%)*
- **Buyers:** Municipal transport & civil defense authorities (RTA, DCD), EPC mega-contractors, Tier-1 mining & hydro operators.
- **Users:** `COMMANDER` (JWT-authenticated triage & `HITL-409` decision authority) and `OBSERVER` (regulators & engineers with read-only audit access).
- **Dubai Wedge:** Sub-surface & surface corridor resilience across Dubai's **AED 20.5B Metro Blue Line** expansion (Dubai Creek / Festival City / Ras Al Khor).

---

### Slide 4 — Agent at Work *(120-Second Embedded Demo Video)* *(Rubric: Pitch & Product — 10% + Technical)*
- **Embed:** Full-bleed **120-second Demo Video** (`docs/submission/video_scripts.md`) with Founder webcam PiP and explicit `"Simulated Telemetry & Agency Broadcasts"` badge.
- **Shown Live:** Triggering `dubai-metro-blue` → `CitizenIntel` anti-spoofing + click-to-block hazard → `HITL-409` **Reject & Replan** with plain-English constraint → **Approve** unlocking `CorridorClearance` (`RTA_EC3_ITS` / `TELECOM_LAC`) → switching to 3D `mine-crisis` spiral quarry twin → Dune Audit PDF export.

---

### Slide 5 — System Architecture: 7 Agents / 6-Node LangGraph + Deterministic Solvers *(Rubric: Technical — 20%)*
- **Key Insight:** LLMs **never** hallucinate coordinates or fake rescue units.
- **Architecture Diagram:**
  - `CitizenIntel` intake (`>= 0.75` anti-spoofing gate) → `perception` (`Perception`) → `risk_analyst` (`RiskAnalyst`) → `route_navigator` (`RouteNavigator` + `FleetDispatcher` over NetworkX `.graphml` A*) → `hitl_gate` (`Protocol HITL-409`) ↔ loop on `reject_replan` → `corridor_clearance` (`CorridorClearance`) → `dispatcher_and_audit` (`AuditSafety`).
- **Dual Persistence:** `AsyncPostgresSaver` + Alembic `0003` (`tenants`, `incidents`, `telemetry_events`, `agent_tool_traces`, `hitl_decisions`).

---

### Slide 6 — Technical Depth, Reliability & `RiskBench` Results *(Rubric: Technical — 20%)*
- **Automated Evaluation (`RiskBench`):** **24 / 24 (100.0%)** passing in **`1,829.3 ms`** across 6 categories:
  - Spatial, Physics & 3D Mine Spiral Integrity: **4 / 4** (`242.95 ms` avg)
  - NL Constraint & Fleet Obedience: **4 / 4** (`3.48 ms` avg)
  - `CitizenIntel` Anti-Spoofing (`< 0.75` vs. `>= 0.75`): **4 / 4** (`49.71 ms` avg)
  - `CorridorClearance` Governance & Jurisdictions: **4 / 4** (`34.73 ms` avg)
  - Zero-Leakage PII Firewall: **4 / 4** (`0.11 ms` avg)
  - RBAC, Tenant Isolation & Dual-Clock Parity: **4 / 4** (`126.30 ms` avg)
- **Failures Found & Fixed:**
  1. **Generic-Phrase Fake-Unit Bug:** Prevented `"deploy some other available resources"` from creating bogus units (`is_generic_resource_phrase()`).
  2. **60s Local LLM Bottleneck:** Reduced Ollama 7B replan latency from **`60.45s` → `~4.7s`** via unified `TacticalPlanDecision` + `llm_max_tokens=384`.

---

### Slide 7 — User Validation & Mentor Feedback *(Rubric: Business Viability / Execution — 20%)*
- **Current Verified Build Status:** End-to-end 3-theater software, `RiskBench` 24/24 evaluation, and 24/7 Cloud Run + Vercel hosting packages are complete.
- **External Validation Status:** **`[TO FILL AFTER MENTOR CIRCLE / USER TESTING]`** *(Zero fabricated interviews or pilot LOIs.)*
- **4 Concrete Questions for Mentor Circle & Domain Reviewers:**
  1. *HITL-409 Ergonomics:* Under real control-room stress, is a typed natural-language `Reject & Replan` prompt fast enough, or should we pair it with 1-click preset constraint chips?
  2. *Agency Integration Fit:* Which specific field-report and preemption message schemas (`RTA EC3` SCATS, `Dubai Police Eye`, or civil-contractor HSE feeds) carry the lowest integration barrier for a shadow pilot?
  3. *Sovereign vs. Cloud Hosting:* Do UAE civil/infrastructure buyers require on-premise `Ollama` VPC deployment from Day 1, or is UAE-region Cloud API acceptable for Phase 1 drills?
  4. *Procurement & Pricing:* Is an annual per-site / per-corridor SaaS license or an EPC project-duration license preferred during Metro/tunnel construction?

---

### Slide 8 — Safety, Governance & Sovereign Privacy *(Rubric: Safety & Oversight — 15%)*
- **Protocol HITL-409:** Hard server-side LangGraph `interrupt()`—no reroute or `CorridorClearance` broadcast fires before `COMMANDER` approval (`RB-CLR-01` verified).
- **Zero-Leakage PII Firewall:** Scrubs Emirates IDs (`784-...`), Aadhaar, phones, names, and prompt injections *before* LLM prompts while preserving GPS coords & ISO timestamps.
- **RBAC & Dual-Clock Audit:** `OBSERVER` blocked with HTTP `403`; printable PDF separates server-measured `AI_COMPUTE` ms from `FIELD_OPS` timelines + explicit *"Simulated Telemetry & Agency Broadcasts"* disclosure.

---

### Slide 9 — Innovation, Defensibility & Competitive Matrix *(Rubric: Innovation & Defensibility — 15%)*
- **Why Competitors Fall Short in Dubai/GCC:**

| Capability | **RiskEngine** | Everbridge | Hexagon / Motorola | Esri GIS | Presight / G42 | WakeCap / Tenderd |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Live `.graphml` Bypass + Multimodal Pivot | **Yes** | No | Limited | Static | Analytics | No |
| 7-Agent NL `Reject & Replan` + Fake-Unit Guard | **Yes** | No | No | No | No | No |
| Native `HITL-409` Checkpointing & Dual-Clock PDF | **Yes** | No | Partial | No | Partial | No |
| Volumetric 3D Open-Pit Twin (`Three.js`) | **Yes** | No | No | Add-on | No | No |
| Air-Gapped Sovereign `Ollama` + Sub-Cent Cost | **Yes** | SaaS | Heavy | SaaS | Enterprise | Sensor SaaS |

- **Complementary Moat:** Ingests WakeCap/RTLS & geotechnical radar feeds as upstream inputs rather than competing with sensor hardware.

---

### Slide 10 — Business Model & Unit Economics *(Rubric: Business Viability — 20%)*
- **Revenue Model:** B2G / B2B Annual Site & Corridor Subscription + Optional Air-Gapped Sovereign VPC Pack (`[TO FILL AFTER MENTOR CIRCLE / USER TESTING]` final tier pricing).
- **Transparent Cost per Task (Measured Tokens + Estimated Hosting):**
  - **Cloud API + Cloud Run:** **`~$0.00106` est./incident** (`$0.00041` est. LLM tokens for ~1,450 in / ~320 out tokens + `$0.00065` est. Cloud Run compute).
  - **Local Sovereign VPC (`Ollama`):** **`$0.00000`** external API token cost (`~$0.00180` est./incident amortized GPU/host compute).
- **Margin Advantage:** Keeping spatial math in deterministic NetworkX/Three.js (`llm_max_tokens=384`) delivers SaaS-grade margins without LLM runaway spend.

---

### Slide 11 — Go-To-Market & 12-Month Dubai Roadmap *(Rubric: Business Viability — 20%)*
- **Land-and-Expand GTM:**
  1. **2-Week Shadow Twin:** Load client `.graphml`/site geometry in read-only `OBSERVER` mode (zero operational risk).
  2. **6-Week `HITL-409` Drill Pilot:** Run tabletop & live-sim corridor drills with safety officers.
  3. **Production Binding:** Connect live SCADA/OPC-UA & ITS/TETRA webhooks.
- **Milestones:** Q1 2027 Mentor Validation & Live Judge Demo → Q2 2027 UAE Shadow Pilot → Q3 2027 Arabic/English & ITS Adapters → Q4 2027 GCC Metro/Mining Expansion.

---

### Slide 12 — Team & Championship Ask *(Rubric: Pitch — 10% + Viability)*
- **Execution Proof:** Built and verified 9 engineering modules (`Modules 0–8`)—real `.graphml` routing, 7-agent / 6-node LangGraph `HITL-409`, 3D Mine Twin, Postgres/Alembic persistence, `24/24` `RiskBench`, and Cloud Run + Vercel packaging.
- **Team Bios:** `[TO FILL AFTER MENTOR CIRCLE / USER TESTING]` *(Add founder/co-founder names, roles, and track record).*
- **Championship Ask:** Mentor feedback on RTA/DCD shadow-pilot pathways, Sandbox Dubai access, and commercial pilot introductions.

---

### Thank You Slide
- **RiskEngine** · *Autonomous, Human-Governed Crisis Command*
- Repo: `github.com/shashankachar19/Riskengine` (`dubai-mvp`) · Live Demo: `[DEPLOY_VERCEL_FRONTEND_URL]`
