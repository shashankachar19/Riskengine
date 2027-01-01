# RiskEngine V2 | Logistics warehouse demo

This submission prototype follows a fictional third-party logistics operator, GulfLink Logistics, across ten Dubai warehouses. The question for the operations manager is how to protect client orders and document stock exposure while one facility remains inaccessible. Other warehouse sectors would need their own rules, data and validation.

## Run locally on Windows

Start in the repository root with Node dependencies and the Python environment installed. On a fresh checkout, use `npm.cmd ci`, create the environment with `py -m venv backend\.venv` and install the backend requirements with `.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt`.

Use the local launcher. It builds the frontend, migrates a separate SQLite database in `backend/warehouse_agents.db` and serves the frontend and API on loopback. Stop it with Ctrl+C. The launcher uses the V1 provider settings. For Gemini, configure `GEMINI_API_KEY` or `GEMINI_API_KEYS` in a private `backend/.env` or the shell. Keep credentials out of Git, browser configuration and recordings.

```powershell
.\scripts\start-warehouse.ps1 -Provider gemini
```

Use `-Provider mock` for the network-free agent path or `-Provider ollama -OllamaModel llama3.1:8b` with that model already running locally. The cloud adapter is available via `-Provider cloud`. The verified live rehearsal used Gemini. A provider name alone does not demonstrate successful inference. Check each entry in the timeline. A missing key, timeout or rejected output can activate fallback.

If port 8012 is already serving the demo, open [the scenario chooser](http://127.0.0.1:8012/) directly. Use [the original V1 interface](http://127.0.0.1:8012/?v=1) for comparison. For development with hot reload, run `.\scripts\start-dev.ps1 -LlmProvider mock` with demo authentication enabled locally. The development URL is [localhost on port 5173](http://localhost:5173/). A separately hosted frontend can set `VITE_WAREHOUSE_API_URL` at build time.

Keep demo authentication local. Use synthetic records only. The browser stores a demo tenant and run identifier. The backend stores the current records, plan, tasks and activity log in SQL. After reloading, launch a scenario to reopen that browser’s run. **Restart** and **Start fresh** create a new run for all three views and leave the old run in the database.

## Command center

The three cards use the original RiskEngine launcher. **Warehouse Fire Recovery** and **Insurance Evidence** show the same WH-04 incident from different perspectives. **Inventory Discrepancy** uses a separate WH-02 ledger. Use the scenario selector under the RiskEngine logo to switch views without clearing decisions.

The left rail opens the network list, inventory review, recovery plan, insurance evidence, CSV import and assignments. The map uses the original satellite and dark tactical layers. Esri tiles require internet access. Pins show simulated facility locations. Connecting lines show backup capacity or order allocations. They do not indicate travel routes. The right drawer shows activity and the decision timeline. The role menu also lets you test the read-only Viewer role.

## Business owner walkthrough

Open **Owner brief** on the map toolbar. Review scheduled orders, product-level opening values and the commercial impact of the latest revision. Search the order register by customer, product, status or site. When an earlier workspace lacks the new evidence or order data, **Reset → Reset workspace** starts a fresh exercise and leaves the previous run stored. Never assume an earlier authorisation still applies.

- **Business Owner** can perform operations and start a new exercise with replacement order and pricing data. Use **Owner brief → Order data and rates → Download shift data** and edit the JSON file. Use synthetic customer aliases, unique order IDs, whole AED amounts, the working hours in a shift and a transport and handling rate for every backup. Load the edited file with **Start new exercise with file**. This starts from the configured shift evidence.
- **Operations Manager** can approve, reject, suspend and revise work. The internal **Viewer** can read the full workspace. **Review staff access** in the owner brief shows separate read-only views for the auditor and individual warehouse managers. These views request a server-filtered response using a scoped token. The role switch is for training only. It does not authenticate real employees.
- Each order identifies its queue, customer, items, stock owners, revenue, normal variable cost and one missed-order penalty. An order must fit at one site. Both strategies prioritise urgent orders, using input order within each queue. The chosen site has the lowest extra cost available at that step. This greedy approach may miss a better global arrangement. Transport is charged per order, handling per unit. The prototype does not model shared trucks or split shipments.
- Compare **Express first** and **Balanced** in the recovery dialog. Choosing another mix creates a revision requiring approval. The estimated net benefit adds revenue and penalties avoided, then subtracts ordinary variable cost and extra recovery cost. This assumes a missed order loses its sale and incurs the penalty. Delayed revenue divided by shift hours is an average exposure. Actual loss, payment and profit remain unknown.
- Receipt references credit the exact orders assigned to the site batch. The brief separates delivered orders, authorised work still outstanding, proposals and unassigned demand. A pause or rejection removes all outstanding authorisations. New shift evidence must describe the opening quantities for this shift because the planner subtracts recorded deliveries.

## Browser regression check

Use a separate local test database and a loopback server with the bundled exercise, mock provider and twin enabled. With Chrome installed and Playwright available to Node, run `node scripts/warehouse-browser.cjs 8027` using the test server port. The script creates its own synthetic session, exercises the controls, checks downloadable files and intercepts the print command. It does not operate the system print dialog. It also simulates network and rendering errors. No real customer records or booking services are involved.

## What-if planning and continuous recovery

Use **What-if planning** to compare a disruption before creating a case. Enter the duration, existing backlog and temporary limits. The preview reads the saved revision without writing a decision, calculating a new claim or contacting a model. Starting a drill uses the chosen disruption and the saved evidence. For an open case, expand **Review evidence, report changes or reject plan** to compare another disruption. A comparison assumes a fresh shift with existing restrictions and no credit for completed orders. Multiple days assume replenishment and renewed permissions. They do not predict a reopening date.

| Training case | Operational constraint | Sample eligible orders out of 300 |
| --- | --- | --- |
| Fire | Perimeter and smoke checks | 220 |
| Flood | WH-05 lacks dry access confirmation | 145 |
| Earthquake | WH-07 lacks a rack survey | 165 |
| Dust storm | Carrier visibility limits | 132 |
| Extreme heat | Reduced loading shifts | 176 |
| Power outage | WH-01 lacks backup power evidence | 130 |
| Route disruption | WH-05 lacks a diversion | 145 |

These are sample inputs. The server evaluates each record and never draws inventory from the incident site. No IoT connection, 3D model or live AI provider is required. The normal dashboard works with site lists and evidence tables. Add `-Twin` to the local launcher for the optional visual model. For separate deployments set `WAREHOUSE_TWIN_ENABLED=true`. In a shared deployment a nonempty comma-separated `WAREHOUSE_TWIN_TENANTS` takes precedence. Keep demo authentication off for real accounts. This setting controls the feature, without billing or licence enforcement.

### Rehearse an evolving incident

1. Start a flood. WH-01 can support 90 orders and WH-07 can support 55. Approve the proposal. This creates internal work only.
2. Open **Manage plan**. With WH-01 selected, enter a synthetic delivery reference and record the 90-order batch. Receipts are operator attestations. The app cannot contact carriers to authenticate them. Only whole assigned site batches are supported, consumed urgent first.
3. Choose WH-07, select a hold reason and enter a different reference. **Hold WH-07 and revise** records the warning immediately without waiting for the model. Outstanding assignments and unsent drafts are paused. The journal retains earlier versions. The 90 deliveries remain credited. The 210 other orders cannot be promised at this point.
4. Add a dust storm with a reason and request a new plan. Both hazards remain active. A switch cannot remove the existing flood checks. A hold needs a reviewed replacement shift record covering every outstanding issue at that site. A replacement does not constitute an approval.
5. A standalone **Reject plan** with a reason stops a proposal without creating new work. **Request replanning** recalculates even after approval. Removing the demo revision cap lets later warnings continue. Each replacement needs a new human decision. A stale version cannot commit. Review any interrupted save before retrying. The interface refreshes changed cases while idle. No background service watches real warehouses.
6. The CEO brief distinguishes recorded deliveries from remaining proposals, with backlog reduction relative to zero recovery. On the inventory screen, enter a measured manual matching time in seconds to compare with server matching plus ranking. This excludes human work, input preparation and network round trips. Without a baseline, time saved remains unknown.

### Shift evidence and trust boundaries

New exercises use the commercial profiles in the drill or an imported shift file. The original common basket remains available to older exercises without an order register. They have no commercial estimates.

Each backup has a `proof` object in the [sample drill](../backend/app/warehouse/data/drill.json). an operations manager can upload one replacement object in **Reject, change disruption or submit reviewed evidence**. Copy only the selected site's proof, remove `sample_minutes`, set a new `source`, and include `observed` and `expires` with full ISO 8601 dates, times and time zone offsets. Use an actual observation and expiry, at most one day apart. The sample shift clock is generated only in demo mode. Limits are conservative software checks, never legal or physical clearance.

The record includes lots with separate count, ownership and quality references, holds and reservations. Staffed slots, transport slots, route, permission, capacity evidence and matching hazard checks are required. Cross-jurisdiction transfers require a customs reference. The configured storage class must match. The minimum supported quantity sets the limit. Missing evidence, duplicate lots, conflicts and expired windows block allocation. The server checks the saved record at review, at approval commit and at delivery. A warning is not cleared by a model. Real expiry windows and document authenticity need owner-controlled source systems.

Use the owner-specific schedule download under **Insurer Evidence** for a single-customer extract. Full reports are internal. The schedule endpoint filters on the server. Client-scoped identity tokens cannot open a full run. For any non-demo integration the server requires a separate signing secret, signed multi-factor authentication confirmation (`mfa`) and a trusted staff claim (`warehouse_staff`) or a client scope (`client_scope`). Staff and client scopes must be issued by a trusted identity service, never entered by a user. Keep the sandbox and operational databases separate. The local launcher explicitly enables demo sign-in. The included UI uses demo sign-in and is unsuitable for live customer data.

The database stores an additional decision journal in the same transaction as each revision. Restrict journal modification privileges and define retention with the operator before use. There is no independent tamper-proof archive, production identity provider, client portal, verified emergency alert feed, offline mobile reporting, external dispatch or live warehouse-system integration. These need site approval and testing. Keep all drills synthetic.

## Exploring the 3D warehouse

Choose **3D twin** next to the map layers or in the site, inventory or impact report dialog. **Map** returns to the network. The existing launcher, scenario switcher, activity log and commander controls continue to use the same run. Switching scenarios while in 3D opens the corresponding facility.

- **Cutaway** removes the roof and near walls. Click a rack to enter its aisle. Drag to orbit and scroll to zoom. The bin selector and arrows also work from the keyboard. Use **Interior** to enter the currently selected aisle, or the reset camera icon to restore the view.
- **Warehouse Fire Recovery** marks the restricted facility and identifies the reported alarm zone in the sample. The agent selector shows the saved service recommendation, queue split and coordination priority as available. Select an eligible backup from the warehouse menu to see its available slots and the proposed or approved orders per day. Its coloured load represents recovery work as a share of the site's original compatible slots. A preview that hasn't been saved has no effect on the twin.
- **Inventory Discrepancy** uses the count row for the units outside hold and the inspection rows for the held units. The sample uses C-03-04 and QC-01-02. Choose **Review inventory → Investigate variance → 3D twin**. The model can prioritise quality, a recount or evidence. Choose a saved recommendation and click **Locate** to enter the matching aisle. **Next match** cycles through multiple relevant bins. An unresolved quantity identifies a reconciliation problem. No exact position of missing goods is known.
- **Insurance Evidence** lets you compare **Opening ledger** with **At alarm**. Inspect the headphones in B-01-02 to see 500 opening units become 450 after the pickup confirmation. The report also totals recorded exposure by zone. In the bundled case A holds AED 540,000 and B holds AED 210,000. The alarm zone is a simulated report. Physical damage remains unverified.

The [3D view](../src/warehouse/WarehouseTwin.tsx) reads the [current saved data](../src/warehouse/twinData.ts). Inspecting the scene never calls the model or grants access. The backend matches the accepted agent action to bins in that revision. It sends the model aggregate counts and values, keeping the bin codes local. Source labels show when rules or fallback produced a recommendation. A new CSV import removes the previous investigation's focus until you investigate again.

The layout uses illustrative dimensions, rack positions, cartons and equipment. A rack represents a supplied stock line, count or hold. Cartons illustrate relative quantities against the opening balance or count reference. Read the printed numbers for exact quantities. Up to six records appear in each section. Selecting another bin brings its section into view. The location format is `ZONE-RACK-BIN` with one to eight uppercase letters or digits in each segment. The drill accepts an optional `alarm_zone` and an optional unique `location` per stock line. Missing locations display as **Unassigned**. Sites with no item records have no inferred stock. WebGL 2 is required for rendering, and the record inspector is available without it.

Previously saved runs may lack bin codes. **Reset → Reset workspace** loads the current sample without deleting the saved run. The app simulates a digital twin using recorded snapshots. It has no live warehouse sensors or surveyed floor plan.

## Three scenarios, one saved run

Choose **Operations Manager**. These examples use the bundled [fire drill](../backend/app/warehouse/data/drill.json) and [inventory export](../backend/app/warehouse/data/inventory.csv). If you have a previous run, use **Reset → Reset workspace** once before the walkthrough. Switch scenarios without restarting to keep one timeline. You can start with any card.

### 1. Warehouse Fire Recovery

1. Select **What-if planning → Fire → Simulate WH-04 Closure**. The operator triggers the exercise. The system excludes WH-04 in Al Quoz from the allocation pending official clearance. No alarm feed or emergency response is involved.
2. The server reads WH-04’s ledger and matches pre-alarm movements to independent confirmations. Incident Update & Verification chooses which supporting record to request first. The same snapshot feeds the insurance view.
3. Open **Review Recovery**. The site normally handles 120 urgent, 100 express and 80 standard orders daily. WH-01, WH-05 and WH-07 offer 90, 75 and 55 compatible slots. That covers 220 of 300 orders. From zero backlog at steady rates, 240 pending orders accumulate in 240 ÷ 80 = **3 days**. The closure has no estimated end date.
4. Inspect the service mix. The server checks whole orders and eligible lots before allocating backup capacity. Both queue policies serve urgent orders first. Risk & Recovery chooses whether to prioritise express deadlines or share the spare capacity proportionally. At 220 available slots, these options yield 120/100/0 or 120/56/44 urgent/express/standard orders. The model cannot invent a fourth facility or extra slots. If both options give exactly the same allocation, the server skips this model call and records a tool result.
5. Try `How long until backlog?` or `Prepare insurance evidence` with **Preview instruction**. These read the saved plan locally. Then enter `Limit WH-01 to 40` and preview it. Check the source beside the result. The draft now covers 170 orders, leaves 130 uncovered and reaches the same threshold in **1.85 days**. The sliders also work without a model. If capacity covers demand, there is no backlog growth.
6. **Request replanning** saves version 2 and requests a fresh service mix. The preview alone cannot be approved. Further changes create new versions. Review the new distribution, then choose **Approve recovery → Approve plan**. A stale revision or Viewer role cannot approve.
7. Open **Manage plan**. Coordination prioritises follow-up work and builds local tasks with three unsent drafts for Scheduling, Client services and Claims liaison. Audit & Insurance prioritises supporting evidence. Approval leaves WH-04 restricted. No booking, message or claim is sent.

### 2. Inventory Discrepancy

1. Select **Review inventory** at WH-02, Ras Al Khor. Use the sample or **Import CSV → Load records** with an authorised synthetic export. A CSV import replaces this count alone. It does not alter the fire valuation.
2. The reconciliation tool reads one product, HDP-11. Opening 1,000 + receipts 500 − dispatches 300 − transfers 100 − write-offs 20 = **1,080 expected**. A count of 1,050 leaves an initial gap of 30.
3. Choose **Investigate variance**. The tool matches SHP-41 to POD-41 for 15 units and TR-499 to GRN-99 for 10. Adjusted stock is 1,055. That leaves **5 unresolved**. The 8 units in inspection record QC-BT17 are already within the count. They remain on quality hold, leaving 1,042 outside that hold.
4. Business Impact ranks the next control, such as isolating failed lots or requesting a recount. Incident Update & Verification uses the match, conflict, shortage and hold totals to select the next document. Check **Open findings** and the timeline. The review records a recommendation. It cannot establish theft, diagnose a defect or change the warehouse books. There is no recovery approval step for a count review.

### 3. Insurance Evidence

1. Choose **Reports & Evidence** for the same fire. If you start here, **What-if planning → Fire → Simulate WH-04 Closure** creates the shared case and opens the report. Reopening an existing report reads saved data and makes no new model call.
2. Check the four-product opening ledger at recorded cost. Laptops AED 300,000, smartphones AED 300,000, headphones AED 100,000 and monitors AED 120,000 total **AED 820,000**. Each line retains its client alias and invoice reference.
3. Trace the exclusions against the 10:30 GST alarm. TR-721 moved 20 laptops at 09:42, confirmed by GRN-412 at 10:02, worth AED 60,000. SHP-88 moved 50 headphones at 10:08, confirmed by POD-88 at 10:09, worth AED 10,000. A unique matching receipt must follow or coincide with its movement and precede the alarm. Disputed pre-alarm movements stay in exposure for review.
4. Verify **AED 750,000 preliminary inventory exposure**. The report shows the stock schedule, movement proof, recovery decision and outstanding evidence. Approval of the recovery plan adds a prioritised checklist covering incident references, ownership, confirmations and a damage survey. Actual damage, coverage and any payout remain unknown.
5. Use **Print Audit PDF** and select a local PDF destination. This is an internal draft with synthetic references. The app retrieves no original documents and files no claim.

## What each stage passes on

The [API](../backend/app/routers/warehouse.py) checks tenant, role and expected revision. The [LangGraph workflow](../backend/app/warehouse/workflow.py) passes the same structured run between stages. A later command resumes from the saved SQL state. Every accepted change ends in audit. Coordination runs only when an operations manager approves a saved plan.

| Stage | Input and output | When a model decides |
| --- | --- | --- |
| Incident Detection | Validates the incoming command and ranks the first disruption check. | Initial incident or additional hazard |
| Business Impact | Uses [ledger arithmetic and receipt matches](../backend/app/warehouse/stock.py) to prepare a count summary and controls, or supplies the fire ledger. | Investigation, incident and replan |
| Incident Update & Verification | Selects the next document from the count summary or from verified pre-alarm stock. Passes the restricted incident and exposure to recovery. | Investigation, incident and open warning review |
| Risk & Recovery | Calculates coverage, backlog and feasible service mixes. Saves a proposed policy and version for review. | Fire start and replan |
| Human decision | Pauses the proposal. On explicit approval the server rechecks access, capacities, allocation, service mix and exposure before permitting coordination. | Never |
| Coordination | Uses approved quantities to order simulated tasks and build three unsent drafts. | Approval |
| Audit & Insurance | Saves actor, time, version, capacities and stage outcomes. Adds a prioritised evidence checklist to the approved case. | Approval |

The [model adapter](../backend/app/warehouse/intelligence.py) sends aggregate facts, permitted action choices and evidence keys for these decisions. It checks the returned action against its own permitted evidence keys. For example, an unexplained count difference cannot support a quality hold. Code supplies message templates, quantities, bounds and approval rules. A separate capacity preview can send a short, vocabulary-checked instruction. A conflicting site or number is rejected. The raw CSV, client aliases and invoices stay out of the model prompt. The prototype has no live WMS, scanner, alarm, carrier or insurer connection.

## Verify live AI in the app

Open the right-hand **Pipeline**. **Agent Feed** shows recent stages for the selected exercise. **Audit Timeline** shows saved decisions across all three views, with timing, source and action. The connection indicator only establishes backend connectivity. Look at individual results, since a single run can mix sources.

| Display | Interpretation |
| --- | --- |
| **Live · gemini · gemini-3.5-flash-lite** or another provider and model | The server accepted a structured model response for that stage. |
| **Fallback · reason** | A provider attempt was unavailable, timed out, exhausted its budget or returned unusable output. That stage used its default. |
| **Rules only** | Mock mode was deliberately selected. |
| **Tool** | Code handled this stage, such as checking a revision or computing totals. |
| **Saved records** | A read-only question used the saved case. |

For one investigation, one fire, one replan and one approval, expect **2 + 4 + 2 + 2 = 10 saved model decisions**. A fully live run shows **10 live · 0 fallback · 0 rules only**. Check the separate capacity preview when it appears. Previews, read-only questions and ordinary tools do not increment those counters. Repeat actions add to the history. The number on the Timeline tab counts saved commands. If a connection drops, reopen the run and verify what committed.

## Replay all three modes

Run these commands from the checkout root in PowerShell. Each replay uses the real app in a temporary test database and leaves the browser session alone. The live replay uses the provider configured in this shell and can incur charges. The offline fallback test temporarily withholds credentials inside the test process.

```powershell
$env:LLM_PROVIDER = 'gemini'
.\backend\.venv\Scripts\python.exe -m backend.evals.warehouse_demo --live --out backend/warehouse-replay.local.json
.\backend\.venv\Scripts\python.exe -m backend.evals.warehouse_demo --fallback
.\backend\.venv\Scripts\python.exe -m backend.evals.warehouse_demo
```

Check for **PASS** after each command. The [replay](../backend/evals/warehouse_demo.py) requires all ten decisions and the separate preview to match the requested mode. Live mode also requires each model name. The JSON report captures action, provider, model, reason and timing. Running the same output path again replaces the local report. The automated preview halves the first backup’s capacity (90 to 45 in the sample). The manual walkthrough uses 40 to illustrate a different input.

## Prove that records drive the results

- **Count.** Choose **Import CSV → Download sample CSV**. Change the count row from `1050` to `1049`, load the edited file and investigate. Six units should remain unexplained. The fire valuation should be unchanged.
- **Alarm.** With the local server stopped, use the commands below to make a private copy and launch with that file. Change only the alarm in that copy from `10:30` to `10:09` before launching. Choose **Reset → Reset workspace** and start a fire. POD-88 now coincides with the alarm. SHP-88 stays disputed and exposure becomes **AED 760,000**.
- **Capacity.** Change a backup limit or a demand queue in the private copy, start a fresh run and compare coverage with the sum of eligible slots capped at total demand.

```powershell
Copy-Item -LiteralPath .\backend\app\warehouse\data\drill.json -Destination .\drill.local.json
# Edit the new file before running the next command.
.\scripts\start-warehouse.ps1 -Provider mock -DrillFile .\drill.local.json
```

The launcher also supports the backend setting `WAREHOUSE_DRILL_FILE`. Each new run validates and stores its own drill. Later file edits apply to new runs. Older runs created before this feature use the bundled drill. Keep the sample within one business day in Dubai time, with WH-XX identifiers, integer AED costs and urgent, express and standard queues. The permitted actions and safety rules remain defined in code. Keep private examples in ignored `*.local.json` or `*.local.csv` files.

### Automatic replanning after a stock count

Open **Upload CSV** and choose **Download network CSV**. During an active training plan with pending assignments, **Download shortage example** also generates a smaller file from the current orders. It limits one product at one backup to half the units needed for its pending orders. Downloading alone changes nothing. Choose the downloaded file and click **Load records**.

- Keep the header `site,lot,sku,owner,shift_units,held,reserved,reference,observed`. Use UTF-8, up to 64 KB and 250 rows. Keep only the rows you want to change. A single invalid row rejects the entire upload.
- Preserve the warehouse, lot, product and owner. Use a unique count reference per row. Replace the sample time with the actual count time including its time zone. It must be newer than the reviewed evidence and last accepted count, within the current shift and no later than server time.
- Report total units for the shift, including units already dispatched. Subtract held and reserved units to get usable stock. The planner accounts for completed deliveries once. Increasing supply beyond the reviewed ceiling or reducing holds or reservations requires separate reviewed evidence.
- Before a disruption, stock changes inform the next simulation. During a disruption, a relevant availability change suspends existing assignments. The server keeps recorded deliveries and recalculates feasible orders across all eligible backups. Prior capacity limits, ownership, transport, permissions and disaster checks still apply.
- Business Impact and Risk & Recovery use aggregate inventory changes, limits and feasible options. The model sees no raw spreadsheet. Equivalent plans need no model choice. Check the activity feed for the provider or fallback. Review the new proposal and approve it before assigning work. If interrupted, refresh and request replanning. Opening book value remains a historical measure.
- In the bundled fire exercise, the first example cuts one site's usable units to 45. The other two sites already have full workloads, so the gap grows from 80 to 125 orders. With a smaller order book, other sites can absorb the shortage. The plan displays each site's previous and new allocations.

### Single-product inventory CSV format

These files default to the separate inventory audit. To apply one to recovery, select a matching backup lot under **Count ledger destination**, enter an independent count reference and local observation time, then load it. The count must include held units and prior dispatches for this shift. A disputed ledger blocks the selected warehouse pending independent review. An unmatched product is rejected.

- Use a UTF-8 CSV up to 64 KB with at most 250 data rows. Use the sample header `reference,sku,event,units,match,location` or the original five-column header without `location`. Supply a bin only for `count` and `inspection_fail` rows. The count location represents units outside hold. Each inspection record can specify a separate hold bin.
- Use one SKU, unique references, nonnegative integer quantities, one `opening` row and one `count` row. Posted movements use `receipt`, `dispatch`, `transfer` or `writeoff`.
- Pair a `late_dispatch` with a `delivery_receipt` and a `late_transfer` with a `transfer_receipt`. Only the receipt sets `match` to the movement reference. The quantities must agree. Duplicate, conflicting and missing proofs require review.
- Optional `inspection_fail` rows record distinct, already counted units on hold. Failed quantities must be positive and cannot exceed the count in total. A human must ensure that lots do not overlap. Use the template only with authorised synthetic examples.

See the [V2 submission pack](submission/v2/README.md) for the rehearsal script, evidence and remaining requirements.
