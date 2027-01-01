"""Seven-stage warehouse graph. Review and approval are separate, versioned commands."""
from datetime import datetime, timezone
from functools import wraps
from time import monotonic
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from backend.app.config import get_settings
from .continuity import HAZARDS, initial_proofs, projection, check_plan, known
from .intelligence import choose
from .orders import sample_book, totals
from .scenario import Drill, Orders, load_drill, sample_csv
from .stock import exposure, parse_csv, reconcile


def fresh(book=None) -> dict:
    drill = load_drill()
    exposure(drill)  # Reject impossible movements before creating a run.
    records = parse_csv(sample_csv())
    orders = book.bind(drill) if book else sample_book(drill)
    return {"book": orders, "proofs": initial_proofs(drill, get_settings().enable_demo_auth), "drill": drill.model_dump(mode="json"), "records": records, "imported": False, "reviewed": False,
            "stock": reconcile(records), "incident": None, "timeline": [], "tasks": [], "drafts": []}


class Run(TypedDict):
    drill: Drill
    state: dict
    action: str
    hazard: str
    reason: str
    site: str
    receipt: str
    capacities: dict[str, int]
    records: list[dict]
    actor: str
    deadline: float
    trace: list[dict]


def zone_value(drill: Drill, case: dict) -> dict:
    """The provider gets totals only. Bin labels stay inside the application."""
    if not drill.alarm_zone:
        return {}
    affected = [r for r in case["stock"] if r.get("location", "").split("-")[0] == drill.alarm_zone]
    return {"alarm_zone_bins": len(affected), "alarm_zone_recorded_aed": sum(r["amount"] for r in affected)}


def focus_bins(state: dict, drill: Drill, action: str, choice: str) -> list[str]:
    """Resolve a validated agent priority against this revision's evidence."""
    if action == "investigate":
        event = "inspection_fail" if choice in {"quality", "inspection"} else "count"
        return sorted({r["location"] for r in state["records"] if r["event"] == event and r.get("location")})
    case = state.get("incident")
    if not case:
        return []
    rows = [r for r in case["stock"] if r.get("location")]
    if choice in {"survey", "official", "zone"}:
        rows = [r for r in rows if r["location"].split("-")[0] == drill.alarm_zone]
    elif choice in {"movements", "transfer"}:
        rows = [r for r in rows if r["movements"]]
    elif choice == "custody":
        rows = sorted((r for r in rows if r["amount"]), key=lambda r: -r["amount"])
    else:
        return []
    return [r["location"] for r in rows]


def stage(name: str):
    """Trace public outcomes only. Never stream prompts, reasoning or raw model text."""
    def decorate(fn):
        @wraps(fn)
        async def node(run: Run):
            started = monotonic()
            state, message, decision = await fn(run)
            item = {"agent": name, "message": message, "at": datetime.now(timezone.utc).isoformat(),
                    "ms": round((monotonic()-started)*1000),
                    "source": decision.source if decision else "tool"}
            if decision:
                item.update(locations=focus_bins(state, run["drill"], run["action"], decision.action),
                            model=decision.model, reason=decision.reason, action=decision.action,
                            evidence=decision.evidence, model_ms=decision.elapsed_ms)
            trace = [*run.get("trace", []), item]
            if fn.__name__ == "audit":
                state["timeline"][-1]["agents"] = trace
            return {"state": state, "trace": trace}
        return node
    return decorate


def ttl(run: Run, maximum: float = 10) -> float:
    return min(run["deadline"], monotonic() + maximum)


@stage("Incident Detection")
async def intake(run: Run):
    drill = run["drill"]
    action, case = run["action"], run["state"]["incident"]
    if action == "incident" and case:
        raise ValueError("This drill already has an incident.")
    if action not in ("import", "investigate", "incident") and not case:
        raise ValueError("Open an incident first.")
    if action in ("approve", "reject") and (case["approved"] or case.get("rejected")):
        raise ValueError("Request a new plan before making another decision.")
    if action == "incident" or (action == "replan" and run["hazard"] != case.get("hazard")):
        hazard = run["hazard"]
        facts = {"hazard": hazard, "sites": len(drill.sites), "backup_count": len(drill.backups)}
        choices = {"boundary": HAZARDS[hazard][1], "dependencies": "Check shared utilities and routes at connected sites first."}
        d = await choose("Incident Detection", "Prioritise the first operational check after a reported disruption.",
                         facts, choices, "boundary", ttl(run))
        return {**run["state"], "triage": choices[d.action]}, choices[d.action], d
    if action == "import":
        message = f"Validated {len(run['records'])} {drill.count_site} records for one SKU."
    elif action == "investigate":
        message = f"{drill.count_site} ledger, physical count and receipt references loaded."
    else:
        message = f"{drill.fire_site} restricted. {len(drill.backups)} backup sites listed for verification."
    return run["state"], message, None


def inventory_context(state, forecast):
    """Send only aggregate count changes and constraints, never spreadsheet text."""
    update = state.get("inventory_update")
    if not update:
        return {}
    changes = [r for r in update["changes"] if r["before"] != r["after"]] or update["changes"]
    return {"inventory": {
        "affected_sites": len(update["sites"]), "lot_count": len(changes),
        "units_before": sum(r["before"] for r in changes),
        "units_after": sum(r["after"] for r in changes),
        "disputed": update["disputed"], "previous_gap": update["previous_gap"],
        "eligible_limits": [v["limit"] for v in forecast["checks"].values()],
        "completed": sum(state.get("completed", {}).values()),
        "urgent_at_risk": {k: state["drill"]["orders"]["urgent"] - p["service"]["urgent"]
                           for k, p in forecast.get("finances", {}).items()},
    }}


@stage("Business Impact")
async def inventory(run: Run):
    drill = run["drill"]
    state = run["state"]
    if run["action"] in ("incident", "replan"):
        result = projection(drill, state, run["hazard"], run["capacities"] or drill.backups)
        facts = {"gap": result["uncovered"], "urgent": drill.orders.urgent, "orders": drill.demand,
                 "blocked_sites": sum(bool(v["hazards"]) for v in result["checks"].values()),
                 "capacity": drill.demand - result["uncovered"]}
        facts.update(inventory_context(state, result))
        choices = {"deadlines": "Review customer deadlines against eligible stock.",
                   "reserves": "Confirm replacement inventory and transport."}
        if facts["blocked_sites"]:
            choices["holds"] = "Resolve missing documents before counting blocked sites."
        d = await choose("Business Impact", "Prioritise urgent misses, then the biggest operational constraint.",
                         facts, choices, "deadlines", ttl(run))
        return {**state, "impact": choices[d.action]}, choices[d.action], d
    if run["action"] not in ("investigate", "import"):
        return state, "Retained the source stock ledger.", None
    if run["action"] == "import":
        state = {**state, "records": run["records"], "imported": True, "reviewed": False}
    stock = reconcile(state["records"])
    state = {**state, "stock": stock}
    msg = f"{stock['expected']:,} expected and {stock['counted']:,} counted. {stock['held']} on quality hold."
    if run["action"] == "import" and not state["incident"]:
        return state, msg, None
    # Only aggregates reach the model. The evidence stage still checks every receipt.
    options = {}
    facts = {}
    if stock["conflicts"]:
        options["documents"] = "Reconcile the disputed movement references first."
        facts["conflicting_records"] = len(stock["conflicts"])
    if stock["held"]:
        options["quality"] = "Isolate the failed inspection lots for quality review first."
        facts["held_units"] = stock["held"]
    if stock["remaining"]:
        options["recount"] = "Request an independent recount of the remaining difference first."
        facts["unresolved_units"] = abs(stock["remaining"])
    if not options:
        options["archive"] = "Retain matching evidence and close the count review."
        facts["balanced"] = True
    facts["located_hold_records"] = sum(bool(r.get("location")) for r in state["records"]
                                        if r["event"] == "inspection_fail")
    decision = await choose("Business Impact", "Prioritise a control. Prevent release of failed "
                            "items, resolve disputed references and avoid assumptions about theft.",
                            facts, options, next(iter(options)), ttl(run))
    stock["priorities"] = [options[decision.action]] + [
        value.replace(" first.", ".") for key, value in options.items() if key != decision.action
    ]
    return state, msg + " " + stock["priorities"][0], decision


@stage("Incident Update & Verification")
async def verify(run: Run):
    drill = run["drill"]
    state = run["state"]
    action = run["action"]
    if action == "investigate" or (action == "import" and state["incident"]):
        stock = state["stock"]
        facts = {"located_count_or_hold_bins": len({r["location"] for r in state["records"] if r.get("location")}),
                 "matched_receipts": len(stock["matches"]), "conflicts": len(stock["conflicts"]),
                 "unresolved": abs(stock["remaining"]), "inspection_holds": stock["held"]}
        options = {"receipts": "Keep the original ledger and linked receipts with the count sheet."}
        if stock["remaining"]:
            options["count_sheet"] = "Obtain a signed second count before changing the book balance."
        if stock["conflicts"]:
            options["originals"] = "Request the missing or conflicting movement originals."
        if stock["held"]:
            options["inspection"] = "Obtain the inspection record and a separate quality release."
        decision = await choose("Incident Update & Verification", "Pick the next document needed to explain the "
                                "inventory difference. Conflicting evidence takes priority.",
                                facts, options, "originals" if stock["conflicts"] else "receipts", ttl(run))
        stock["evidence_request"] = options[decision.action]
        if action == "import":
            return state, options[decision.action] + " Count ledger only. No backup lot changed.", decision
        return {**state, "reviewed": True}, options[decision.action], decision
    if action == "replan" and state.get("warnings"):
        facts = {"issues": [w["kind"] for w in state["warnings"]], "hazard": run["hazard"]}
        choices = {"scope": "Confirm the affected boundaries with the shift lead.",
                   "source": "Obtain independent evidence for each reported hold."}
        d = await choose("Incident Update & Verification", "Choose the first check for outstanding reports.",
                         facts, choices, "source", ttl(run))
        return {**state, "followup": choices[d.action]}, choices[d.action], d
    if action != "incident":
        return state, "Retained the ledger and its linked evidence.", None
    snapshot = exposure(drill)
    value, original = snapshot["value"], snapshot["original"]
    facts = {"unverified_damage": True, "ledger_aed": original, "excluded_aed": original-value,
             "exposure_aed": value, "unmatched_moves": len(snapshot["disputed"]), "owners": drill.owners}
    options = {
        "custody": "Collect client ownership agreements and original invoices for the exposed stock.",
        "movements": "Preserve the carrier pickup and receiving-site receipts for the excluded goods.",
        "survey": "Request an authorised damage survey only after official clearance.",
    }
    if run["hazard"] == "fire":
        facts.update(zone_value(drill, snapshot))
    if facts.get("alarm_zone_bins"):
        options["zone"] = "Reconcile the alarm zone’s storage register remotely against the opening ledger."
    decision = await choose("Incident Update & Verification", "Prioritise the next evidence request for a "
                            "site with no physical access. Prefer records available remotely.",
                            facts, options, "custody", ttl(run))
    case = {**snapshot, "site": drill.fire_site, "access": "restricted", "version": 0, "approved": False,
            "evidence_request": options[decision.action]}
    return {**state, "incident": case}, f"AED {original-value:,} excluded. " + options[decision.action], decision


def service_options(covered: int, due: Orders) -> dict:
    """Both policies protect urgent orders first and never exceed queue demand."""
    urgent = min(covered, due.urgent)
    spare = covered - urgent
    express = min(due.express, spare)
    other = due.express + due.standard
    split = round(spare * due.express / other) if other else 0
    return {
        "deadline": {"urgent": urgent, "express": express, "standard": spare-express},
        "balanced": {"urgent": urgent, "express": split, "standard": spare-split},
    }


def remaining_mix(drill, state, case):
    if case.get("finances"):
        return {k: v["service"] for k, v in case["finances"].items()}
    served = state.get("served", {})
    due = Orders(**{k: n - served.get(k, 0) for k, n in drill.orders.model_dump().items()})
    count = case["demand"] - case["uncovered"] - sum(served.values())
    return {policy: {k: n + served.get(k, 0) for k, n in split.items()}
            for policy, split in service_options(count, due).items()}


def validate_review(drill, state):
    case = state["incident"]
    check_plan(drill, state)
    mixes = remaining_mix(drill, state, case)
    if (case["policy"] not in mixes or mixes[case["policy"]] != case.get("service")
            or any(case.get(k) != v for k, v in exposure(drill).items())):
        raise ValueError("Evidence or order commitments changed. Review a fresh plan.")


def pending(state):
    return {k: n - state.get("completed", {}).get(k, 0)
            for k, n in state["incident"]["allocation"].items()}


def mark_complete(state, drill, site, receipt):
    case = state["incident"]
    if not case["approved"] or not known(receipt) or not pending(state).get(site):
        raise ValueError("Supply a new delivery reference for outstanding approved work.")
    if any(e.get("receipt", "").casefold() == receipt.casefold() for e in state["timeline"]):
        raise ValueError("Delivery reference already used.")
    check_plan(drill, state)
    count = pending(state)[site]
    served = state.setdefault("served", {})
    if state.get("book"):
        delivered = state.setdefault("fulfilled", {})
        batch = {ref: sid for ref, sid in case["assignments"].items() if sid == site and ref not in delivered}
        if len(batch) != count:
            raise ValueError("Order references changed. Request a new review.")
        delivered.update(batch)
        served.update(totals(state["book"], delivered)["service"])
        count = 0
    # Each batch consumes the published priority queue, urgent first.
    for queue in ("urgent", "express", "standard"):
        take = min(count, case["service"][queue] - served.get(queue, 0))
        served[queue] = served.get(queue, 0) + take
        count -= take
    state.setdefault("completed", {})[site] = case["allocation"][site]
    state["tasks"] = [t for t in state["tasks"] if site not in t]
    state["drafts"] = []


@stage("Risk & Recovery")
async def recover(run: Run):
    drill = run["drill"]
    state = run["state"]
    if run["action"] not in ("incident", "replan", "hold"):
        return state, "No backup capacity changes requested.", None
    previous = state["incident"]
    caps = drill.backups if run["action"] == "incident" else run["capacities"]
    forecast = projection(drill, state, run["hazard"], caps)
    case = {**previous, **forecast, "version": previous["version"] + 1,
            "approved": False, "rejected": False}
    case.pop("approved_by", None)
    if case.pop("inventory_pending", None):
        update = state["inventory_update"]
        case["inventory_change"] = update
    else:
        case.pop("inventory_change", None)
    state = {**state, "tasks": [], "drafts": []}
    state.pop("checklist", None)
    capacity = case["demand"] - case["uncovered"]
    options = remaining_mix(drill, state, case)
    if run["action"] == "hold":
        state.pop("impact", None)
        case.update(policy="deadline", service=options["deadline"], alternatives=options,
                    rationale="Precautionary hold. Review the evidence before making new commitments.")
        return {**state, "incident": case}, case["rationale"], None
    completed = sum(state.get("completed", {}).values())
    if options["deadline"] == options["balanced"] and (
            not case.get("finances") or case["finances"]["deadline"] == case["finances"]["balanced"]):
        if capacity == completed:
            rationale = ("No eligible new assignments. Review evidence and backup limits."
                         if case["uncovered"] else "All orders already have recorded deliveries.")
        else:
            rationale = "Both priorities cover the same orders. Retain the urgent-first allocation."
        case.update(policy="deadline", service=options["deadline"], alternatives=options, rationale=rationale)
        return {**state, "incident": case}, rationale, None
    facts = {"capacity": capacity, "completed": completed, "daily_gap": case["uncovered"],
             "backlog_threshold": case["limit"],
             "orders_due": drill.orders.model_dump(), "proposals": options}
    policies = {"deadline": "Prioritise earlier express cutoffs after urgent orders.",
                "balanced": "Share remaining capacity proportionally across express and standard orders."}
    if case.get("finances"):
        facts["proposals"] = case["finances"]
    facts.update(inventory_context(state, case))
    override = state.pop("requested_policy", None)
    if override:
        case.update(projection(drill, state, run["hazard"], caps, override))
        case.update(policy=override, rationale="Manager selection. " + policies[override],
                    service=options[override], alternatives=options)
        return {**state, "incident": case}, case["rationale"], None
    decision = await choose("Risk and Recovery", "Select a feasible fulfilment policy. Protect urgent "
                            "orders first. Prefer meeting express cutoffs if all express orders can fit. "
                            "Use the latest inventory limits and compare feasible order counts, recovery costs and net contribution. "
                            "Keep urgent service first. Consider a higher net contribution if urgent service is equal.",
                            facts, policies, "deadline", ttl(run))
    if decision.action != "deadline":
        case.update(projection(drill, state, run["hazard"], caps, decision.action))
    case.update(policy=decision.action, rationale=policies[decision.action], service=options[decision.action],
                alternatives=options)
    return {**state, "incident": case}, f"{drill.demand-case['uncovered']-completed} new orders this shift. " + case["rationale"], decision


@stage("Human decision")
async def gate(run: Run):
    state = run["state"]
    case = state["incident"]
    if run["action"] == "reject":
        return {**state, "incident": {**case, "rejected": True}}, "Rejected without assignments.", None
    if run["action"] == "complete":
        mark_complete(state, run["drill"], run["site"], run["receipt"])
        return state, "Delivery recorded against the approved batch.", None
    if run["action"] != "approve":
        return state, "No assignments created.", None
    drill = run["drill"]
    validate_review(drill, state)
    state = {**state, "incident": {**case, "approved": True, "approved_by": run["actor"]}}
    return state, f"Commander approved plan v{case['version']}. {drill.fire_site} remains restricted.", None


@stage("Coordination")
async def coordinate(run: Run):
    drill = run["drill"]
    case = run["state"]["incident"]
    if run["action"] != "approve" or not case["approved"]:
        raise ValueError("No approved decision.")
    gap = case["uncovered"]
    facts = {"uncovered": gap, "assignment": pending(run["state"]), "covered": drill.demand-gap,
             "daily_demand": drill.demand, "priorities": case.get("service", {})}
    choices = {"accounts": "Ask account managers to review client commitments."}
    if gap:
        choices["scheduling"] = "Escalate the uncovered orders to scheduling."
    if any(pending(run["state"]).values()):
        choices["capacity"] = "Confirm the available backup slots before updating delivery estimates."
    decision = await choose("Coordination", "Select the first internal workstream for this approved "
                            "simulation. Escalate large gaps or unmet urgent demand immediately.",
                            facts, choices, "scheduling" if gap else "capacity", ttl(run))
    by_team = {
        "capacity": [f"Request {qty} order slots this shift at {site}."
                     for site, qty in pending(run["state"]).items() if qty],
        "scheduling": [f"Escalate {gap} uncovered orders this shift to scheduling."] if gap else [],
        "accounts": ["Request client-specific updates from account managers."],
    }
    tasks = by_team.pop(decision.action) + [t for group in by_team.values() for t in group]
    drafts = [
        {"to": "Scheduling", "message": f"Plan v{case['version']} covers {drill.demand-gap} of {drill.demand} "
         f"orders this shift. Review the remaining {gap} and confirm alternative capacity. Keep {drill.fire_site} excluded."},
        {"to": "Client services", "message": f"{drill.district} remains restricted. Confirm affected order IDs "
         "with each client separately before offering revised delivery windows."},
        {"to": "Claims liaison", "message": f"Preliminary stock exposure is AED {case['value']:,}. "
         "Physical damage remains unassessed. Please reconcile the attached schedule with the originals."},
    ]
    return {**run["state"], "tasks": tasks, "drafts": drafts}, choices[decision.action], decision


@stage("Audit & Insurance")
async def audit(run: Run):
    drill = run["drill"]
    state = run["state"]
    case, stock, action = state["incident"], state["stock"], run["action"]
    decision = None
    msg = "Saved the review and evidence references."
    if action in ("incident", "approve", "replan", "hold", "reject", "complete"):
        title = {"incident": f"{drill.fire_site} restricted", "approve": "Recovery approved",
                 "replan": "Recovery revised",
                 "reject": "Plan rejected", "hold": "Work paused after warning", "complete": "Delivery recorded"}[action]
        detail = f"Plan v{case['version']} · {case['uncovered']} uncovered orders this shift"
        if run["reason"]:
            detail += " · " + run["reason"]
        capacities = case["caps"]
        if action == "replan" and case.get("inventory_change"):
            detail += f" · previous gap {case['inventory_change']['previous_gap']}"
        if action == "approve":
            facts = {"unverified_damage": True, "recorded_exposure": case["value"],
                     "movements_excluded": case["original"]-case["value"],
                     "missing_official_references": True, "disputed_moves": len(case.get("disputed", []))}
            if case.get("hazard") == "fire":
                facts.update(zone_value(drill, case))
            checks = {
                "official": "Obtain the incident reference and current access restrictions from authorised staff.",
                "custody": "Match each invoice to the client agreement and proof of custody.",
                "transfer": "Archive receiving and pickup confirmations separately from exposed stock.",
                "survey": "Keep damage unverified until an authorised survey is available.",
            }
            decision = await choose("Audit and Insurance", "Prioritise the most important missing "
                                    "evidence for an internal draft. There is no confirmed loss or coverage.",
                                    facts, checks, "official", ttl(run))
            msg = checks[decision.action]
            state = {**state, "checklist": [msg] + [v for k, v in checks.items() if k != decision.action]}
    else:
        title = f"{drill.count_site} export loaded" if action == "import" else f"{drill.count_site} stock reviewed"
        detail = f"{stock['sku']} · {len(state['records'])} records"
        if action == "investigate":
            detail += f" · {abs(stock['remaining'])} units unresolved · {stock['held']} units on quality hold"
        capacities = {}
    event = dict(title=title, detail=detail, action=action, caps=capacities, actor=run["actor"],
                 at=datetime.now(timezone.utc).isoformat())
    if capacities:
        event.update(service=case.get("service", {}), version=case["version"], hazard=case.get("hazard"),
                     allocation=case["allocation"], receipt=run["receipt"], site=run["site"])
    return {**state, "timeline": [*state["timeline"], event]}, msg, decision


builder = StateGraph(Run)
for node in [intake, inventory, verify, recover, gate, coordinate, audit]:
    builder.add_node(node.__name__, node)
for a, b in [(START, "intake"), ("intake", "inventory"), ("inventory", "verify"),
             ("verify", "recover"), ("recover", "gate"), ("coordinate", "audit"), ("audit", END)]:
    builder.add_edge(a, b)
builder.add_conditional_edges("gate", lambda x: "coordinate" if x["action"] == "approve" else "audit")
warehouse_graph = builder.compile()
