# RiskEngine — Official Video Scripts & Storyboards

> **Deliverables:**  
> (a) **120-Second Demo Video Storyboard** (6 official beats, ~280 spoken words, embedded on Slide 4)  
> (b) **6-Minute Pitch Video Script** (4-minute continuous deck narration + 2-minute embedded demo)  
> **Compliance:** Includes founder webcam PiP and explicit on-screen `"Simulated Telemetry & Agency Broadcasts"` + speed-up callouts where applicable.

---

## Part (A): 120-Second Demo Video Storyboard (Slide 4 Embed — ~280 Spoken Words)

| Beat & Time | On-Screen Visual & Overlay Labels | Spoken Script (~280 words total) |
| :--- | :--- | :--- |
| **Beat 1: User & Problem**<br>`0:00 – 0:22` | Founder webcam PiP (bottom-right) + `WelcomeModal` showing 3 theaters & *"Simulated Telemetry & Agency Broadcasts"* subtitle. Click **Dubai Metro Blue Line** (`dubai-metro-blue`). | *"When a subterranean tunnel breach hits Dubai Metro Blue Line and a surface crash simultaneously severs Ras Al Khor E44, safety commanders don't lack sensors—they drown in disconnected alerts while rescue minutes tick away. RiskEngine turns that chaos into a verified, human-approved extraction plan in seconds."* |
| **Beat 2: Agent at Work**<br>`0:22 – 0:46` | `CommandCenter` in Live Ops mode (`COMMANDER`). Trigger incident → `PIEZO-DUBAI-07` hits `16.2 bar` (`14/52` crew). Open `CitizenIntel`: submit a noisy rumor (`< 0.75` → `UNVERIFIED_NOISE`, `0` edges cut), then click `BLOCK ROAD / ADD HAZARD` on E44 to trigger `HITL-409`. | *"Watch RiskEngine in action. Perception and Risk Analyst quantify 14 exposed crew in Sector 4. When an unverified rumor arrives in CitizenIntel, our anti-spoofing gate scores it below 0.75 and rejects it with zero disruption. Next, I inject a real E44 road blockage—Route Navigator severs the graph edges, halts the primary unit, and pauses at Protocol HITL-409."* |
| **Beat 3: How It Works**<br>`0:46 – 1:16` | In `ApprovalModal`: type `"DCD-2 is stuck in gridlock, avoid E44"` → click **Reject & Replan** (`[2x visual speed-up label]` if needed). Route & fleet swap cleanly to `RTA-BUS-1` / bypass. Click **Authorize Dynamic Replan** → `CorridorClearance` (`RTA_EC3_ITS`, `LAC-4242-*`) fires! Briefly toggle `Mine` 3D Twin (`Mine3DTwin`) showing carved spiral haul ledges & berms. | *"Instead of blindly obeying, I click Reject and Replan in plain English: 'DCD-2 is stuck, avoid E44.' Inside our 6-node LangGraph engine, a PII firewall strips personal IDs, a fake-unit guard prevents phantom assets, and NetworkX solves a new bypass over 3,644 real road nodes. Once I authorize HITL-409, CorridorClearance activates RTA EC3 signal green-waves and Telecom LAC alerts—and the same engine powers our volumetric 3D Open-Cast Mine Twin."* |
| **Beat 4: Evidence**<br>`1:16 – 1:40` | Open `ImpactReportModal` (showing `AI_COMPUTE` ms vs. `FIELD_OPS` timeline + simulated-data disclosure) → split overlay of `RiskBench` terminal output (`24/24 passed, 100.0% in 1829.3 ms`). | *"Every action exports to an RTA/DCD audit PDF separating real millisecond AI compute from field transit times. On our automated 24-case RiskBench suite, RiskEngine scores 100% across spatial routing, anti-spoofing, PII redaction, and RBAC—while keeping cost under 0.2 cents per incident."* |
| **Beat 5: Why It Wins**<br>`1:40 – 1:52` | Quick side-by-side card: `NetworkX + 7 Agents + HITL-409 + Air-Gapped Ollama` vs. legacy alert tools. | *"Legacy alert tools only notify; monolithic LLMs hallucinate routes. RiskEngine pairs deterministic road math with hard human governance and sovereign air-gapped deployment."* |
| **Beat 6: Next & Try It**<br>`1:52 – 2:00` | End card: Live Judge URL + GitHub `dubai-mvp` + *"Simulated Telemetry & Agency Broadcasts"*. | *"Next up: shadow-mode UAE infrastructure pilots. Try the live 24/7 RiskEngine sandbox at the link below."* |

---

## Part (B): 6-Minute Pitch Video Script (4-Min Continuous Deck + 2-Min Demo Embed)

- **Structure:** Continuous 6-minute recording with Founder webcam PiP throughout:
  - `0:00 – 1:15` **Cover + Slides 1–3** (Problem, Solution, Beachhead)
  - `1:15 – 3:15` **Slide 4: Embedded 120s Demo Video** *(Play Part A cleanly without interrupting cadence)*
  - `3:15 – 6:00` **Slides 5–12 + Thank You** (Architecture, `RiskBench` Evidence, Validation Plan, Safety/PII, Competitive Moat, Unit Economics, GTM, Team & Ask)

### Continuous Narration Script (`0:00 – 1:15` & `3:15 – 6:00`)

- **`0:00 – 0:25` (Cover & Slide 1 — Problem):**
  *"Hello Dubai Chamber judges—I'm presenting RiskEngine, an autonomous multi-agent crisis command layer for safety-critical infrastructure. Across metro tunneling, open-pit mines, and dams, operators already have millions in telemetry sensors. The failure happens when a primary crisis triggers a cascading secondary blockage—severing the rescue road while control rooms drown in raw alerts and manual radio calls."*
- **`0:25 – 0:50` (Slide 2 — Solution):**
  *"RiskEngine closes the Sense-to-Audit loop without ripping out existing hardware. It fuses sensor breaches and field reports, dynamically invalidates blocked road-graph edges, proposes verified bypass routes across 2D urban GIS or volumetric 3D mine twins, and enforces strict human authorization before dispatching corridor clearances."*
- **`0:50 – 1:15` (Slide 3 — Users & Dubai Wedge):**
  *"Built for JWT-authenticated Incident Commanders and Regulatory Observers, our flagship theater models the Dubai Metro Blue Line beneath Dubai Creek and Ras Al Khor—protecting 52 site personnel under RTA and Dubai Civil Defence governance. Let's see the live platform in action."*
- **`1:15 – 3:15` (Slide 4 — Play 120s Demo Video from Part A):**
  *[Seamless playback of the 2-minute Demo Video storyboard above.]*
- **`3:15 – 3:55` (Slides 5–6 — Architecture & `RiskBench` Evidence):**
  *"Under the hood, seven specialized agent roles run across a six-node LangGraph StateGraph. Crucially, the LLM never invents map coordinates—NetworkX solves real `.graphml` graphs deterministically while `TacticalPlanDecision` translates plain-English commander feedback. On our 24-case RiskBench suite, RiskEngine achieves 24 out of 24—100%—in 1.83 seconds, after catching and fixing both a generic-phrase fake-unit bug and a 60-second local 7B GPU latency bottleneck down to ~4.7 seconds."*
- **`3:55 – 4:25` (Slides 7–8 — Validation Plan & Safety/Oversight):**
  *"While the software and evaluation suite are production-tested, we are now entering Mentor Circle and operator validation—specifically testing HITL-409 stress ergonomics and RTA/DCD integration schemas rather than claiming premature pilots. Safety stays non-negotiable: Protocol HITL-409 blocks clearances until commander approval, our PII firewall masks Emirates IDs and Aadhaar before any LLM call, and RBAC enforces read-only observer boundaries."*
- **`4:25 – 5:10` (Slides 9–10 — Defensibility & Cost-per-Task):**
  *"Unlike mass-alert tools like Everbridge or static GIS viewers like Esri, RiskEngine combines live graph replanning, volumetric 3D mine modeling, and air-gapped Ollama sovereignty—while complementing sensor firms like WakeCap as upstream telemetry feeds. Because spatial math runs deterministically with a 384-token LLM cap, estimated cost per crisis is roughly $0.00106 on Cloud API or $0.00180 on local sovereign VPC with zero external token spend."*
- **`5:10 – 6:00` (Slides 11–12 & Thank You — GTM, Roadmap & Ask):**
  *"Our go-to-market starts with a zero-risk two-week shadow twin, followed by six-week HITL-409 drills and production webhook integration across UAE and GCC mega-infrastructure. Deployed 24/7 on Cloud Run and Vercel, RiskEngine is ready for judges to test today. Thank you—we welcome your guidance on Dubai pilot pathways."*
