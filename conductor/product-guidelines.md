# Product Guidelines: RiskEngine

These guidelines preserve RiskEngine's award-winning UI/UX identity while enforcing enterprise-grade engineering rigor for the Dubai AI Agents Championship upgrade.

---

## 1. Visual Design & Brand Identity

- **Palette & Aesthetic:** Retain the signature warm geological parchment canvas (`#F4F1EA`) paired with clean white/frosted glass cards (`bg-white/95`, `backdrop-blur-xl`), dark slate accents for tactical contrast, and explicit safety color coding:
  - **Nominal / Operational:** Emerald (`#10b981` / `emerald-700`)
  - **Caution / Halted Buffer:** Amber (`#f59e0b` / `amber-700`)
  - **Critical Hazard / Severed Vector:** Crimson Red (`#ef4444` / `red-700`)
  - **Primary Route / Routing Logic:** Blue (`#3b82f6` / `blue-700`)
  - **Ops Command / Authority:** Purple (`purple-700`)
- **Typography:** Preserve `Outfit` for clean executive UI headings/labels and `JetBrains Mono` for telemetry readouts, agent log prefixes, GPS coordinates, and action command pills (`[ AUTHORIZE REPLAN ]`).
- **Map Visual Language:** Keep imperative Leaflet GIS (`L.map`) with dark-inverted OpenStreetMap styling (`.leaflet-tile-pane`), animated vector routes, circular SVG beacons (`SvgIcons.tsx`), and the RiskEngine kinetic hexagonal reticle logo.
- **Workspace Layout:** Maintain the streamlined viewport-pinned Bento Grid (`h-screen w-screen overflow-hidden`) inside `CommandCenter.tsx`:
  - Top `64px` status & scenario switcher header (`Header.tsx`)
  - Left `72px` resource dock (`ResourcePanel.tsx`)
  - Center `1fr` interactive GIS map + bottom command dock (`GISMap.tsx`, `HoverBottomNav.tsx`)
  - Right `520px` live AI Engine Logs stream (`RightSidebarResizable.tsx` / `CommandLog.tsx`)

---

## 2. UX & Safety Governance Principles

1. **Zero-Confusion Evaluator Flow:**
   - First-time judges and evaluators must immediately grasp the operational state, active hazard, why the route was invalidated, and what the alternate plan achieves without needing verbal explanation.
2. **Strict Human-in-the-Loop Authority:**
   - Autonomous agents analyze telemetry and compute candidate vectors, but **never execute route overrides without explicit human authorization (`Protocol HITL-409`)**.
   - Both **Approve** (`resume` dispatch) and **Reject & Replan** (supply constraint feedback / blacklist vector and re-run solver) must be clear, responsive, and audited.
3. **Unobstructed Map Clarity:**
   - Overlays on the map (`SlopeDisplacementPanel` telemetry card, banners, tooltips) must never permanently obscure routes or vehicle animations; keep the collapsible `SHRINK / EXPAND` toggle intact.
   - Modals (`ApprovalModal.tsx`, `ImpactReportModal.tsx`) must remain cleanly readable on standard laptop viewports (`1536x826` / `1080p`) without cut-off rows or truncated headlines.
4. **Honesty in Metrics & Logs:**
   - Never display fabricated latency figures once the live backend is active; show true server-measured durations (coordination time, graph solve ms, HITL wait time) clearly in both the command log and final audit report.
   - Never leak unredacted personnel names or sensitive identifiers into agent logs or LLM prompts.
