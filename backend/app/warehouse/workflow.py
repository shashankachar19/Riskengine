"""Seven-stage warehouse graph. Review and approval are separate, versioned commands."""
from datetime import datetime, timezone
from functools import wraps
from time import monotonic
from typing import Literal, TypedDict

from langgraph.graph import END, START, StateGraph

from .intelligence import choose
from .scenario import Drill, Orders, load_drill, sample_csv
from .stock import exposure, parse_csv, reconcile


def fresh() -> dict:
    drill = load_drill()
    exposure(drill)  # Reject impossible movements before creating a run.
    records = parse_csv(sample_csv())
    return {"drill": drill.model_dump(mode="json"), "records": records, "imported": False, "reviewed": False,
            "stock": reconcile(records), "incident": None, "timeline": [], "tasks": [], "drafts": []}


class Run(TypedDict):
    drill: Drill
    state: dict
    action: Literal["investigate", "incident", "replan", "approve", "import"]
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


@stage("Data & Incident")
async def intake(run: Run):
    drill = run["drill"]
    action, case = run["action"], run["state"]["incident"]
    if action == "incident" and case:
        raise ValueError("This drill already has an incident.")
    if action in ("replan", "approve") and (not case or case["approved"]):
        raise ValueError("No plan is awaiting review.")
    if action == "replan":
        caps = run["capacities"]
        if not valid_caps(drill, caps):
            raise ValueError("Only verified backup warehouses and available capacities may be used.")
        if caps == case["caps"]:
            raise ValueError("Change at least one capacity before replanning.")
        if case["version"] > drill.max_replans:
            raise ValueError("Review the current proposal. The revision limit has been reached.")
    if action == "import":
        message = f"Validated {len(run['records'])} {drill.count_site} records for one SKU."
    elif action == "investigate":
        message = f"{drill.count_site} ledger, physical count and receipt references loaded."
    else:
        message = f"{drill.fire_site} restricted. {len(drill.backups)} backup sites are eligible."
    return run["state"], message, None


@stage("Inventory Intelligence")
async def inventory(run: Run):
    drill = run["drill"]
    state = run["state"]
    if run["action"] not in ("investigate", "import"):
        return state, f"{drill.fire_site} ledger covers {len(drill.stock)} products worth AED {drill.ledger:,}.", None
    if run["action"] == "import":
        state = {**state, "records": run["records"], "imported": True, "reviewed": False}
    stock = reconcile(state["records"])
    state = {**state, "stock": stock}
    msg = f"{stock['expected']:,} expected and {stock['counted']:,} counted. {stock['held']} on quality hold."
    if run["action"] != "investigate":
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
    decision = await choose("Inventory Intelligence", "Prioritise a control. Prevent release of failed "
                            "items, resolve disputed references and avoid assumptions about theft.",
                            facts, options, next(iter(options)), facts, ttl(run))
    stock["priorities"] = [options[decision.action]] + [
        value.replace(" first.", ".") for key, value in options.items() if key != decision.action
    ]
    return state, msg + " " + stock["priorities"][0], decision


@stage("Evidence Verification")
async def verify(run: Run):
    drill = run["drill"]
    state = run["state"]
    action = run["action"]
    if action == "investigate":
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
        decision = await choose("Evidence Verification", "Pick the next document needed to explain the "
                                "inventory difference. Conflicting evidence takes priority.",
                                facts, options, "originals" if stock["conflicts"] else "receipts", facts, ttl(run))
        stock["evidence_request"] = options[decision.action]
        return {**state, "reviewed": True}, options[decision.action], decision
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
    facts.update(zone_value(drill, snapshot))
    if facts.get("alarm_zone_bins"):
        options["zone"] = "Reconcile the alarm zone’s storage register remotely against the opening ledger."
    decision = await choose("Evidence Verification", "Prioritise the next evidence request for a "
                            "site with no physical access. Prefer records available remotely.",
                            facts, options, "custody", facts, ttl(run))
    case = {**snapshot, "site": drill.fire_site, "access": "restricted", "version": 0, "approved": False,
            "evidence_request": options[decision.action]}
    return {**state, "incident": case}, f"AED {original-value:,} excluded. " + options[decision.action], decision


def valid_caps(drill: Drill, caps: dict[str, int]) -> bool:
    allowed = drill.backups
    return caps.keys() == allowed.keys() and all(
        type(n) is int and 0 <= n <= allowed[site] for site, n in caps.items()
    )


def plan(drill: Drill, caps: dict[str, int]) -> dict:
    outstanding = drill.demand
    assignment = {}
    for site in drill.backups:
        accepted = min(caps[site], outstanding)
        assignment[site] = accepted
        outstanding -= accepted
    return {"caps": caps, "allocation": assignment, "demand": drill.demand,
            "uncovered": outstanding, "limit": drill.backlog_limit,
            "days": drill.backlog_limit / outstanding if outstanding else None}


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


@stage("Risk & Recovery")
async def recover(run: Run):
    drill = run["drill"]
    state = run["state"]
    if run["action"] not in ("incident", "replan"):
        return state, "No backup capacity changes requested.", None
    previous = state["incident"]
    caps = drill.backups if run["action"] == "incident" else run["capacities"]
    case = {**previous, **plan(drill, caps), "version": previous["version"] + 1}
    capacity = case["demand"] - case["uncovered"]
    options = service_options(capacity, drill.orders)
    facts = {"capacity": capacity, "daily_gap": case["uncovered"], "backlog_threshold": case["limit"],
             "orders_due": drill.orders.model_dump(), "proposals": options}
    policies = {"deadline": "Prioritise earlier express cutoffs after urgent orders.",
                "balanced": "Share remaining capacity proportionally across express and standard orders."}
    decision = await choose("Risk and Recovery", "Select a feasible fulfilment policy. Protect urgent "
                            "orders first. Prefer meeting express cutoffs if all express orders can fit. "
                            "When they cannot, consider maintaining some service for both queues.",
                            facts, policies, "deadline", facts, ttl(run))
    case.update(policy=decision.action, rationale=policies[decision.action], service=options[decision.action],
                alternatives=options)
    return {**state, "incident": case}, f"{capacity} slots/day. " + case["rationale"], decision


@stage("Commander Approval")
async def gate(run: Run):
    drill = run["drill"]
    state = run["state"]
    case = state["incident"]
    if run["action"] != "approve":
        message = "No assignments created."
        if case and not case["approved"]:
            message = f"Plan v{case['version']} paused for a commander decision."
        return state, message, None
    caps = case["caps"]
    if (case["access"] != "restricted" or case["site"] != drill.fire_site or not valid_caps(drill, caps)
            or any(case[k] != v for k, v in plan(drill, caps).items())):
        raise ValueError("Plan changed. Review the latest proposal.")
    # Older V2 runs may predate service-level allocations. Never add a new
    # policy at approval if it was absent from the reviewed proposal.
    if "policy" in case:
        policies = service_options(drill.demand - case["uncovered"], drill.orders)
        if (case["policy"] not in policies or policies[case["policy"]] != case.get("service")
                or any(case.get(k) != v for k, v in exposure(drill).items())):
            raise ValueError("Evidence or order commitments changed. Review a fresh plan.")
    state = {**state, "incident": {**case, "approved": True, "approved_by": run["actor"]}}
    return state, f"Commander approved plan v{case['version']}. {drill.fire_site} remains restricted.", None


@stage("Coordination")
async def coordinate(run: Run):
    drill = run["drill"]
    case = run["state"]["incident"]
    if run["action"] != "approve" or not case["approved"]:
        raise ValueError("No approved decision.")
    gap = case["uncovered"]
    facts = {"uncovered": gap, "assignment": case["allocation"], "covered": drill.demand-gap,
             "daily_demand": drill.demand, "priorities": case.get("service", {})}
    choices = {"accounts": "Ask account managers to review client commitments."}
    if gap:
        choices["scheduling"] = "Escalate the uncovered orders to scheduling."
    if drill.demand > gap:
        choices["capacity"] = "Confirm the available backup slots before updating delivery estimates."
    decision = await choose("Coordination", "Select the first internal workstream for this approved "
                            "simulation. Escalate large gaps or unmet urgent demand immediately.",
                            facts, choices, "scheduling" if gap else "capacity", facts, ttl(run))
    by_team = {
        "capacity": [f"Request {qty} order slots per day at {site}."
                     for site, qty in case["allocation"].items() if qty],
        "scheduling": [f"Escalate {gap} uncovered orders per day to scheduling."] if gap else [],
        "accounts": ["Request client-specific updates from account managers."],
    }
    tasks = by_team.pop(decision.action) + [t for group in by_team.values() for t in group]
    drafts = [
        {"to": "Scheduling", "message": f"Plan v{case['version']} covers {drill.demand-gap} of {drill.demand} "
         f"orders daily. Review the remaining {gap} and confirm alternative capacity. Keep {drill.fire_site} excluded."},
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
    if action in ("incident", "approve", "replan"):
        title = {"incident": f"{drill.fire_site} restricted", "approve": "Recovery approved",
                 "replan": "Previous plan rejected"}[action]
        detail = f"Plan v{case['version']} · {case['uncovered']} uncovered orders/day"
        capacities = case["caps"]
        if action == "approve":
            facts = {"unverified_damage": True, "recorded_exposure": case["value"],
                     "movements_excluded": case["original"]-case["value"],
                     "missing_official_references": True, "disputed_moves": len(case.get("disputed", []))}
            facts.update(zone_value(drill, case))
            checks = {
                "official": "Obtain the incident reference and current access restrictions from authorised staff.",
                "custody": "Match each invoice to the client agreement and proof of custody.",
                "transfer": "Archive receiving and pickup confirmations separately from exposed stock.",
                "survey": "Keep damage unverified until an authorised survey is available.",
            }
            decision = await choose("Audit and Insurance", "Prioritise the most important missing "
                                    "evidence for an internal draft. There is no confirmed loss or coverage.",
                                    facts, checks, "official", facts, ttl(run))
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
        event.update(service=case.get("service", {}), version=case["version"])
    return {**state, "timeline": [*state["timeline"], event]}, msg, decision


builder = StateGraph(Run)
for node in [intake, inventory, verify, recover, gate, coordinate, audit]:
    builder.add_node(node.__name__, node)
for a, b in [(START, "intake"), ("intake", "inventory"), ("inventory", "verify"),
             ("verify", "recover"), ("recover", "gate"), ("coordinate", "audit"), ("audit", END)]:
    builder.add_edge(a, b)
builder.add_conditional_edges("gate", lambda x: "coordinate" if x["action"] == "approve" else "audit")
warehouse_graph = builder.compile()
