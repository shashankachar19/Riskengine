"""Evidence for one daily order basket. No sensor or model can grant access."""
from collections import Counter
from datetime import datetime, timezone, timedelta
from typing import Literal

from pydantic import AwareDatetime, Field

from .orders import assign, needs, totals
from .scenario import Drill, Label, Quantity, Record, SiteId

Hazard = Literal["fire", "flood", "quake", "dust", "heat", "power", "infrastructure"]
HAZARDS = {
    "fire": ("Fire", "Verify the perimeter, smoke exposure and independent access."),
    "flood": ("Flood", "Verify dry stock, accessible docks and passable roads."),
    "quake": ("Earthquake", "Require a structural and rack survey before using a site."),
    "dust": ("Dust storm", "Check visibility and carrier limits on exposed routes."),
    "heat": ("Extreme heat", "Confirm cooling and available loading shifts."),
    "power": ("Power outage", "Confirm backup power, storage history and working doors."),
    "infrastructure": ("Route disruption", "Confirm an alternative route and departure window."),
}


class Lot(Record):
    lot: Label
    sku: Label
    owner: Label
    units: Quantity
    held: Quantity
    reserved: Quantity
    count: Label | None = None
    quality: Label | None = None
    ownership: Label | None = None


class Proof(Record):
    source: Label
    observed: AwareDatetime | None = None
    expires: AwareDatetime | None = None
    lots: list[Lot] = Field(max_length=250)
    staffed: Quantity
    carrier_slots: Quantity
    transport: Label | None = None
    route: Label | None = None
    permission: Label | None = None
    capacity: Label | None = None
    customs: Label | None = None
    checks: dict[Hazard, Label | None] = Field(default_factory=dict)
    limits: dict[Hazard, Quantity] = Field(default_factory=dict)
    conflict: bool = Field(False, strict=True)


class Warning(Record):
    site: SiteId
    kind: Literal["access", "stock", "ownership", "transport", "capacity", "customs", "hazard"]
    reference: Label


def now():
    return datetime.now(timezone.utc)


def initial_proofs(drill, demo):
    evidence = {}
    stamp = now()
    for site in drill.sites:
        if site.id not in drill.backups or not site.proof:
            continue
        raw = site.proof.copy()
        minutes = raw.pop("sample_minutes", None)
        if minutes is not None:
            if not demo:
                continue
            raw.update(observed=stamp, expires=stamp + timedelta(minutes=minutes))
        evidence[site.id] = Proof.model_validate(raw).model_dump(mode="json")
    return evidence


def known(ref):
    return bool(ref and ref.casefold() not in {"unknown", "missing", "none", "pending", "unverified",
                                               "conflict", "n/a", "na", "false", "expired", "-", "null", "tbd", "unconfirmed"})


def assess(drill: Drill, state: dict, hazard: Hazard, at=None):
    at = at or now()
    origin = next(s for s in drill.sites if s.id == drill.fire_site)
    hazards = set(state.get("active_hazards", [])) | {hazard}
    proofs = {k: Proof.model_validate(v) for k, v in state.get("proofs", {}).items()}
    lots = Counter(l.lot.casefold() for p in proofs.values() for l in p.lots)
    sources = Counter(p.source.casefold() for p in proofs.values())
    results = {}
    for site in drill.sites:
        if site.id not in drill.backups:
            continue
        sid = site.id
        p = proofs.get(sid)
        problems = ["Reported " + w["kind"] + " issue" for w in state.get("warnings", []) if w["site"] == sid]
        if not known(site.storage_class) or site.storage_class != origin.storage_class:
            problems.append("Storage incompatible or unknown")
        cross = site.jurisdiction != origin.jurisdiction
        if not known(site.jurisdiction) or not known(origin.jurisdiction):
            problems.append("Jurisdiction unknown")
        stock = 0
        if not p:
            problems.append("Missing site evidence")
        else:
            if (not p.observed or not p.expires or not p.observed <= at < p.expires
                    or p.expires - p.observed > timedelta(days=1)):
                problems.append("Missing, future, expired or overlong shift window")
            if p.conflict or not known(p.source) or sources[p.source.casefold()] != 1:
                problems.append("Conflicting site evidence")
            checks = ["transport", "route", "permission", "capacity"] + (["customs"] if cross else [])
            for key in checks:
                if not known(getattr(p, key)):
                    problems.append("Missing " + key)
            for risk in sorted(hazards):
                if not known(p.checks.get(risk)):
                    problems.append(HAZARDS[risk][1])
            quantities = Counter()
            for lot in p.lots:
                available = lot.units - lot.held - lot.reserved
                if lots[lot.lot.casefold()] != 1 or available < 0:
                    problems.append("Conflicting lot or quantity")
                if not all(map(known, [lot.lot, lot.sku, lot.owner, lot.quality, lot.count, lot.ownership])):
                    problems.append("Missing count, quality or ownership")
                quantities[lot.sku, lot.owner] += max(0, available)
            if state.get("book"):
                # Upper bound only. Allocation decrements every required item.
                rows = state["book"]["orders"]
                stock = sum(all(quantities[k] >= n for k, n in needs(row).items()) for row in rows)
                common = needs(rows[0])
                for row in rows[1:]:
                    common &= needs(row)
                    if not common:
                        break
                for k, n in common.items():
                    stock = min(stock, quantities[k] // n)
            else:
                required = needs({"items": [item.model_dump() for item in drill.basket]})
                stock = min((quantities[k] // n for k, n in required.items()), default=0)
            if stock == 0:
                problems.append("No matching, unreserved owner stock")
        limit = 0 if problems else min(stock, site.capacity, p.staffed, p.carrier_slots,
                                       min(p.limits.get(risk, site.capacity) for risk in hazards))
        results[sid] = dict(limit=limit, stock=stock, hazards=problems,
                            expires=p.expires.isoformat() if p and p.expires else None)
    return results


def projection(drill, state, hazard, caps, policy="deadline"):
    if caps.keys() != drill.backups.keys() or any(
        type(n) is not int or n < 0 or n > drill.backups[k] for k, n in caps.items()
    ):
        raise ValueError("Only listed backup sites and their available slots may be used.")
    checks = assess(drill, state, hazard)
    done = state.get("completed", {})
    left = drill.demand - sum(done.values())
    allocation = {}
    for k in drill.backups:
        limit = max(0, min(caps[k], checks[k]["limit"]) - done.get(k, 0))
        allocation[k] = min(limit, left)
        left -= allocation[k]
        allocation[k] += done.get(k, 0)
    if left < 0:
        raise ValueError("Completed work exceeds demand.")
    future = max(0, drill.demand - sum(min(caps[k], v["limit"]) for k, v in checks.items()))
    detail = {}
    if book := state.get("book"):
        prior = state.get("fulfilled", {})
        limits = {k: min(caps[k], v["limit"]) for k, v in checks.items()}

        def plan(kind, recorded):
            return assign(book, state.get("proofs", {}), limits, recorded, kind)

        plans = {k: plan(k, prior) for k in ("deadline", "balanced")}
        selected = plans[policy]
        counts = Counter(selected.values())
        allocation = {k: counts[k] for k in caps}
        left = drill.demand - len(selected)
        future = drill.demand - len(plan(policy, {})) if prior else left
        detail = dict(prior=dict(prior), assignments=selected,
                      finances={k: totals(book, p) for k, p in plans.items()})
    days = (drill.backlog_limit / left if left >= drill.backlog_limit else
            1 + (drill.backlog_limit-left) / future if future else None)
    return dict(hazard=hazard, checks=checks, future_gap=future, caps=caps, allocation=allocation, demand=drill.demand,
                uncovered=left, limit=drill.backlog_limit, days=days, **detail)


def check_plan(drill, state, allow_finished=False):
    c = state["incident"]
    if not c or c.get("inventory_pending") or c.get("rejected") or not c.get("policy") or not c.get("checks"):
        raise ValueError("Request a fresh proposal before approval.")
    snapshot = state
    if state.get("book"):
        prior = c.get("prior", {})
        fulfilled = state.get("fulfilled", {})
        if (not prior.items() <= fulfilled.items() or not fulfilled.items() <= c.get("assignments", {}).items()
                or dict(Counter(fulfilled.values())) != state.get("completed", {})):
            raise ValueError("Delivered orders conflict with plan.")
        snapshot = {**state, "fulfilled": prior, "completed": dict(Counter(prior.values()))}
    validated = projection(drill, snapshot, c["hazard"], c["caps"], c["policy"])
    if c["access"] != "restricted" or c["site"] != drill.fire_site or any(c.get(k) != v for k, v in validated.items()):
        raise ValueError("Evidence or capacity changed. Replan before continuing.")
    if not allow_finished and sum(c["allocation"].values()) <= sum(state.get("completed", {}).values()):
        raise ValueError("No eligible work to approve.")
