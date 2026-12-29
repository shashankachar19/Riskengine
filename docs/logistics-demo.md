# RiskEngine V2 | Logistics warehouse demo

This submission prototype follows a fictional third-party logistics operator, GulfLink Logistics, across ten Dubai warehouses. The question for the operations commander is how to protect client orders and document stock exposure while one facility remains inaccessible. Other warehouse sectors would need their own rules, data and validation.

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

The left rail opens the network list, inventory review, recovery plan, insurance evidence, CSV import and assignments. The map uses the original satellite and dark tactical layers. Esri tiles require internet access. Pins show simulated facility locations. Connecting lines show backup capacity or order allocations. They do not indicate travel routes. The right drawer shows activity and the decision timeline. The Commander menu also lets you test the read-only Observer role.

## Exploring the 3D warehouse

Choose **3D twin** next to the map layers or in the site, inventory or impact report dialog. **Map** returns to the network. The existing launcher, scenario switcher, activity log and commander controls continue to use the same run. Switching scenarios while in 3D opens the corresponding facility.

- **Cutaway** removes the roof and near walls. Click a rack to enter its aisle. Drag to orbit and scroll to zoom. The bin selector and arrows also work from the keyboard. Use **Interior** to enter the currently selected aisle, or the reset camera icon to restore the view.
- **Warehouse Fire Recovery** marks the restricted facility and identifies the reported alarm zone in the sample. The agent selector shows the saved service recommendation, queue split and coordination priority as available. Select an eligible backup from the warehouse menu to see its available slots and the proposed or approved orders per day. Its coloured load represents recovery work as a share of the site's original compatible slots. A preview that hasn't been saved has no effect on the twin.
- **Inventory Discrepancy** uses the count row for the units outside hold and the inspection rows for the held units. The sample uses C-03-04 and QC-01-02. Choose **Review inventory → Investigate variance → 3D twin**. The model can prioritise quality, a recount or evidence. Choose a saved recommendation and click **Locate** to enter the matching aisle. **Next match** cycles through multiple relevant bins. An unresolved quantity identifies a reconciliation problem. No exact position of missing goods is known.
- **Insurance Evidence** lets you compare **Opening ledger** with **At alarm**. Inspect the headphones in B-01-02 to see 500 opening units become 450 after the pickup confirmation. The report also totals recorded exposure by zone. In the bundled case A holds AED 540,000 and B holds AED 210,000. The alarm zone is a simulated report. Physical damage remains unverified.

The [3D view](../src/warehouse/WarehouseTwin.tsx) reads the [current saved data](../src/warehouse/twinData.ts). Inspecting the scene never calls the model or grants access. The backend matches the accepted agent action to bins in that revision. It sends the model aggregate counts and values, keeping the bin codes local. Source labels show when rules or fallback produced a recommendation. A new CSV import removes the previous investigation's focus until you investigate again.

The layout uses illustrative dimensions, rack positions, cartons and equipment. A rack represents a supplied stock line, count or hold. Cartons illustrate relative quantities against the opening balance or count reference. Read the printed numbers for exact quantities. Up to six records appear in each section. Selecting another bin brings its section into view. The location format is `ZONE-RACK-BIN` with one to eight uppercase letters or digits in each segment. The drill accepts an optional `alarm_zone` and an optional unique `location` per stock line. Missing locations display as **Unassigned**. Sites with no item records have no inferred stock. WebGL 2 is required for rendering, and the record inspector is available without it.

Previously saved runs may lack bin codes. **Restart → Start fresh** loads the current sample without deleting the saved run. The app simulates a digital twin using recorded snapshots. It has no live warehouse sensors or surveyed floor plan.

## Three scenarios, one saved run

Use **Launch Command Center** as Commander. These examples use the bundled [fire drill](../backend/app/warehouse/data/drill.json) and [inventory export](../backend/app/warehouse/data/inventory.csv). If you have a previous run, use **Restart → Start fresh** once before the walkthrough. Switch scenarios without restarting to keep one timeline. You can start with any card.

### 1. Warehouse Fire Recovery

1. Select **Simulate fire → Start fire drill**. The operator triggers the exercise. The system excludes WH-04 in Al Quoz from the allocation pending official clearance. No alarm feed or emergency response is involved.
2. The server reads WH-04’s ledger and matches pre-alarm movements to independent confirmations. Evidence Verification chooses which supporting record to request first. The same snapshot feeds the insurance view.
3. Open **Review plan**. The site normally handles 120 urgent, 100 express and 80 standard orders daily. WH-01, WH-05 and WH-07 offer 90, 75 and 55 compatible slots. That covers 220 of 300 orders. From zero backlog at steady rates, 240 pending orders accumulate in 240 ÷ 80 = **3 days**. The closure has no estimated end date.
4. Inspect the service mix. The server assigns backup slots in configured site order up to demand. Both queue policies serve urgent orders first. Risk & Recovery chooses whether to prioritise express deadlines or share the spare capacity proportionally. At 220 available slots, these options yield 120/100/0 or 120/56/44 urgent/express/standard orders. The model cannot invent a fourth facility or extra slots.
5. Try `How long until backlog?` or `Prepare insurance evidence` with **Preview instruction**. These read the saved plan locally. Then enter `Limit WH-01 to 40` and preview it. Check the source beside the result. The draft now covers 170 orders, leaves 130 uncovered and reaches the same threshold in **1.85 days**. The sliders also work without a model. If capacity covers demand, there is no backlog growth.
6. **Reject & Replan** saves version 2 and requests a fresh service mix. The preview alone cannot be approved. The bundled drill permits five revisions. Review the new distribution, then choose **Approve recovery → Approve plan**. A stale revision or Observer role cannot approve.
7. Open **Assignments**. Coordination prioritises follow-up work and builds local tasks with three unsent drafts for Scheduling, Client services and Claims liaison. Audit & Insurance prioritises supporting evidence. Approval leaves WH-04 restricted. No booking, message or claim is sent.

### 2. Inventory Discrepancy

1. Select **Review inventory** at WH-02, Ras Al Khor. Use the sample or **Import CSV → Load records** with an authorised synthetic export. A CSV import replaces this count alone. It does not alter the fire valuation.
2. The reconciliation tool reads one product, HDP-11. Opening 1,000 + receipts 500 − dispatches 300 − transfers 100 − write-offs 20 = **1,080 expected**. A count of 1,050 leaves an initial gap of 30.
3. Choose **Investigate variance**. The tool matches SHP-41 to POD-41 for 15 units and TR-499 to GRN-99 for 10. Adjusted stock is 1,055. That leaves **5 unresolved**. The 8 units in inspection record QC-BT17 are already within the count. They remain on quality hold, leaving 1,042 outside that hold.
4. Inventory Intelligence ranks the next control, such as isolating failed lots or requesting a recount. Evidence Verification uses the match, conflict, shortage and hold totals to select the next document. Check **Open findings** and the timeline. The review records a recommendation. It cannot establish theft, diagnose a defect or change the warehouse books. There is no recovery approval step for a count review.

### 3. Insurance Evidence

1. Choose **View impact report** for the same fire. If you start here, **Simulate fire → Start fire drill** creates the shared case and opens the report. Reopening an existing report reads saved data and makes no new model call.
2. Check the four-product opening ledger at recorded cost. Laptops AED 300,000, smartphones AED 300,000, headphones AED 100,000 and monitors AED 120,000 total **AED 820,000**. Each line retains its client alias and invoice reference.
3. Trace the exclusions against the 10:15 GST alarm. TR-721 moved 20 laptops at 09:42, confirmed by GRN-412 at 10:02, worth AED 60,000. SHP-88 moved 50 headphones at 10:08, confirmed by POD-88 at 10:09, worth AED 10,000. A unique matching receipt must follow or coincide with its movement and precede the alarm. Disputed pre-alarm movements stay in exposure for review.
4. Verify **AED 750,000 preliminary inventory exposure**. The report shows the stock schedule, movement proof, recovery decision and outstanding evidence. Approval of the recovery plan adds a prioritised checklist covering incident references, ownership, confirmations and a damage survey. Actual damage, coverage and any payout remain unknown.
5. Use **Print Audit PDF** and select a local PDF destination. This is an internal draft with synthetic references. The app retrieves no original documents and files no claim.

## What each stage passes on

The [API](../backend/app/routers/warehouse.py) checks tenant, role and expected revision. The [LangGraph workflow](../backend/app/warehouse/workflow.py) passes the same structured run between stages. A later command resumes from the saved SQL state. Every accepted change ends in audit. Coordination runs only when a commander approves a saved plan.

| Stage | Input and output | When a model decides |
| --- | --- | --- |
| Data & Incident | Validates command, site eligibility, revision limits and capacities. Passes the validated action and records to inventory. | Never |
| Inventory Intelligence | Uses [ledger arithmetic and receipt matches](../backend/app/warehouse/stock.py) to prepare a count summary and controls, or supplies the fire ledger. | Investigation |
| Evidence Verification | Selects the next document from the count summary or from verified pre-alarm stock. Passes the restricted incident and exposure to recovery. | Investigation and fire start |
| Risk & Recovery | Calculates coverage, backlog and feasible service mixes. Saves a proposed policy and version for review. | Fire start and replan |
| Commander Approval | Pauses the proposal. On explicit approval the server rechecks access, capacities, allocation, service mix and exposure before permitting coordination. | Never |
| Coordination | Uses approved quantities to order simulated tasks and build three unsent drafts. | Approval |
| Audit & Insurance | Saves actor, time, version, capacities and stage outcomes. Adds a prioritised evidence checklist to the approved case. | Approval |

The [model adapter](../backend/app/warehouse/intelligence.py) sends aggregate facts, permitted action choices and evidence keys for these decisions. It validates the returned action and evidence key. Code supplies message templates, quantities, bounds and approval rules. A separate capacity preview can send a short, vocabulary-checked instruction. A conflicting site or number is rejected. The raw CSV, client aliases and invoices stay out of the model prompt. The prototype has no live WMS, scanner, alarm, carrier or insurer connection.

## Verify live AI in the app

Open the right-hand **Activity Log**. **Activity** shows recent stages for the selected exercise. **Timeline** shows saved decisions across all three views, with timing, source and action. The connection indicator only establishes backend connectivity. Look at individual results, since a single run can mix sources.

| Display | Interpretation |
| --- | --- |
| **Live · gemini · gemini-3.5-flash-lite** or another provider and model | The server accepted a structured model response for that stage. |
| **Fallback · reason** | A provider attempt was unavailable, timed out, exhausted its budget or returned unusable output. That stage used its default. |
| **Rules only** | Mock mode was deliberately selected. |
| **Tool** | Code handled this stage, such as checking a revision or computing totals. |
| **Saved records** | A read-only question used the saved case. |

For one investigation, one fire, one replan and one approval, expect **2 + 2 + 1 + 2 = 7 saved model decisions**. A fully live run shows **7 live · 0 fallback · 0 rules only**. Check the separate capacity preview when it appears. Previews, read-only questions and ordinary tools do not increment those counters. Repeat actions add to the history. The number on the Timeline tab counts saved commands. If a connection drops, reopen the run and verify what committed.

## Replay all three modes

Run these commands from the checkout root in PowerShell. Each replay uses the real app in a temporary test database and leaves the browser session alone. The live replay uses the provider configured in this shell and can incur charges. The offline fallback test temporarily withholds credentials inside the test process.

```powershell
$env:LLM_PROVIDER = 'gemini'
.\backend\.venv\Scripts\python.exe -m backend.evals.warehouse_demo --live --out backend/warehouse-replay.local.json
.\backend\.venv\Scripts\python.exe -m backend.evals.warehouse_demo --fallback
.\backend\.venv\Scripts\python.exe -m backend.evals.warehouse_demo
```

Check for **PASS** after each command. The [replay](../backend/evals/warehouse_demo.py) requires all seven decisions and the separate preview to match the requested mode. Live mode also requires each model name. The JSON report captures action, provider, model, reason and timing. Running the same output path again replaces the local report. The automated preview halves the first backup’s capacity (90 to 45 in the sample). The manual walkthrough uses 40 to illustrate a different input.

## Prove that records drive the results

- **Count.** Choose **Import CSV → Download sample CSV**. Change the count row from `1050` to `1049`, load the edited file and investigate. Six units should remain unexplained. The fire valuation should be unchanged.
- **Alarm.** With the local server stopped, use the commands below to make a private copy and launch with that file. Change only the alarm in that copy from `10:15` to `10:09` before launching. Choose **Restart → Start fresh** and start a fire. POD-88 now coincides with the alarm. SHP-88 stays disputed and exposure becomes **AED 760,000**.
- **Capacity.** Change a backup limit or a demand queue in the private copy, start a fresh run and compare coverage with the sum of eligible slots capped at total demand.

```powershell
Copy-Item -LiteralPath .\backend\app\warehouse\data\drill.json -Destination .\drill.local.json
# Edit the new file before running the next command.
.\scripts\start-warehouse.ps1 -Provider mock -DrillFile .\drill.local.json
```

The launcher also supports the backend setting `WAREHOUSE_DRILL_FILE`. Each new run validates and stores its own drill. Later file edits apply to new runs. Older runs created before this feature use the bundled drill. Keep the sample within one business day in Dubai time, with WH-XX identifiers, integer AED costs and urgent, express and standard queues. The permitted actions and safety rules remain defined in code. Keep private examples in ignored `*.local.json` or `*.local.csv` files.

### Inventory CSV format

- Use a UTF-8 CSV up to 64 KB with at most 250 data rows. Use the sample header `reference,sku,event,units,match,location` or the original five-column header without `location`. Supply a bin only for `count` and `inspection_fail` rows. The count location represents units outside hold. Each inspection record can specify a separate hold bin.
- Use one SKU, unique references, nonnegative integer quantities, one `opening` row and one `count` row. Posted movements use `receipt`, `dispatch`, `transfer` or `writeoff`.
- Pair a `late_dispatch` with a `delivery_receipt` and a `late_transfer` with a `transfer_receipt`. Only the receipt sets `match` to the movement reference. The quantities must agree. Duplicate, conflicting and missing proofs require review.
- Optional `inspection_fail` rows record distinct, already counted units on hold. Failed quantities must be positive and cannot exceed the count in total. A human must ensure that lots do not overlap. Use the template only with authorised synthetic examples.

See the [V2 submission pack](submission/v2/README.md) for the rehearsal script, evidence and remaining requirements.
