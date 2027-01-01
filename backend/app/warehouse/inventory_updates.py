"""Warehouse count changes are bounded by previously reviewed shift evidence."""
import csv
import re
from collections import Counter
from datetime import datetime
from io import StringIO
from uuid import uuid4

from .continuity import Proof, known, now
from .orders import needs
from .stock import parse_csv, reconcile

HEADER = ["site", "lot", "sku", "owner", "shift_units", "held", "reserved", "reference", "observed"]


def network_file(content):
    return next(csv.reader(StringIO(content.lstrip("\ufeff")), strict=True), []) == HEADER


def shortage_rows(state):
    """Demo-only example. Halve one outstanding product requirement across its lots."""
    assigned = (state.get("incident") or {}).get("assignments", {})
    pending, delivered = Counter(), Counter()
    for order in (state.get("book") or {}).get("orders", []):
        site = assigned.get(order["id"])
        if site:
            totals = delivered if order["id"] in state.get("fulfilled", {}) else pending
            for item, n in needs(order).items():
                totals[site, item] += n
    if not pending:
        raise ValueError("Open a plan with outstanding orders first.")
    key = max(pending, key=pending.get)
    site, item = key
    available = delivered[key] + pending[key] // 2
    rows = {}
    for lot in state["proofs"][site]["lots"]:
        if (lot["sku"], lot["owner"]) == item:
            blocked = lot["held"] + lot["reserved"]
            take = min(available, lot["units"] - blocked)
            rows[site, lot["lot"]] = take + blocked
            available -= take
    return rows


def inventory_template(state, example=False):
    replacements = shortage_rows(state) if example else {}
    out = StringIO()
    writer = csv.writer(out)
    writer.writerow(HEADER)
    stamp = now().isoformat()
    for site, proof in state.get("proofs", {}).items():
        for lot in proof["lots"]:
            if example and (site, lot["lot"]) not in replacements:
                continue
            identifiers = [site, lot["lot"], lot["sku"], lot["owner"]]
            if any(x.lstrip().startswith(("=", "+", "-", "@")) for x in identifiers):
                raise ValueError("Review unsafe spreadsheet identifiers before export.")
            writer.writerow([*identifiers, replacements.get((site, lot["lot"]), lot["units"]), lot["held"], lot["reserved"],
                             "COUNT-" + uuid4().hex[:16], stamp])
    if (len(out.getvalue().encode()) > 65536 or len(out.getvalue().splitlines()) > 251):
        raise ValueError("Use a smaller site export within the CSV limits.")
    return out.getvalue()


def timestamp(value):
    try:
        instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if instant.tzinfo is None:
            raise ValueError
        return instant
    except (ValueError, AttributeError):
        raise ValueError("Use a full observation timestamp with a time zone.") from None


def read_updates(content, target, state):
    if len(content.encode("utf-8")) > 65536:
        raise ValueError("Upload at most 64 KB.")
    if target:
        # A legacy ledger can be attached only to one explicitly selected, matching lot.
        result = reconcile(parse_csv(content))
        proof = state.get("proofs", {}).get(target.site, {})
        lot = next((v for v in proof.get("lots", []) if v["lot"] == target.lot), None)
        if not lot or result["sku"] != lot["sku"]:
            raise ValueError("The ledger product does not match the selected warehouse lot.")
        if result["conflicts"] or result["remaining"]:
            # Keep the previous proof and block this site until independent review.
            return [], (target, result)
        return [[target.site, target.lot, lot["sku"], lot["owner"], str(result["counted"]),
                 str(result["held"]), str(lot["reserved"]), target.reference, target.observed]], None
    reader = csv.reader(StringIO(content.lstrip("\ufeff")), strict=True)
    if next(reader, None) != HEADER:
        raise ValueError("Use the network inventory template.")
    rows = [[v.strip() for v in row] for row in reader if row]
    if not 1 <= len(rows) <= 250:
        raise ValueError("Supply 1 to 250 inventory rows.")
    return rows, None


def apply_inventory(state, drill, content, target):
    """Called on an isolated snapshot. Never commit a partially validated file."""
    rows, dispute = read_updates(content, target, state)
    at = now()
    proofs = state.get("proofs", {})
    history = state.setdefault("count_history", {})
    used = {r.casefold() for e in state["timeline"] for r in e.get("count_refs", [])}
    used.update(l["count"].casefold() for p in proofs.values() for l in p["lots"] if l.get("count"))
    seen = set()
    changes = []
    touched = set()
    changed_sites = set()
    relevant = False
    demand = {(i["sku"], i["owner"]) for o in (state.get("book") or {}).get("orders", [])
              for i in o["items"]} or {(i.sku, i.owner) for i in drill.basket}
    if dispute:
        target, result = dispute
        lot = next(l for l in proofs[target.site]["lots"] if l["lot"] == target.lot)
        rows = [[target.site, target.lot, lot["sku"], lot["owner"], str(lot["units"]),
                 str(lot["held"]), str(lot["reserved"]), target.reference, target.observed]]
    for number, row in enumerate(rows, 2):
        if len(row) != len(HEADER):
            raise ValueError(f"Row {number}: expected {len(HEADER)} columns.")
        site, lot_id, sku, owner, qty, held, reserved, ref, observed = row
        if site not in drill.backups or site not in proofs:
            raise ValueError(f"Row {number}: select a backup with reviewed shift evidence.")
        proof = Proof.model_validate(proofs[site])
        matches = [v for v in proofs[site]["lots"] if v["lot"] == lot_id]
        if len(matches) != 1 or (matches[0]["sku"], matches[0]["owner"]) != (sku, owner):
            raise ValueError(f"Row {number}: lot, product or ownership mismatch.")
        lot = matches[0]
        key = lot_id.casefold()
        if key in seen or not known(ref) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}", ref):
            raise ValueError(f"Row {number}: repeated lot or invalid count reference.")
        if ref.casefold() in used:
            raise ValueError(f"Row {number}: this count reference was already used.")
        seen.add(key)
        used.add(ref.casefold())
        instant = timestamp(observed)
        meta = history.setdefault(site, {}).get(lot_id)
        if (not proof.observed or not proof.expires or not proof.observed < instant <= at < proof.expires
                or (meta and instant <= timestamp(meta["observed"]))):
            raise ValueError(f"Row {number}: stale, future or out-of-shift count. Refresh the evidence.")
        if not all(re.fullmatch(r"[0-9]{1,7}", v) for v in (qty, held, reserved)):
            raise ValueError(f"Row {number}: use non-negative whole quantities.")
        qty, held, reserved = map(int, (qty, held, reserved))
        ceiling = meta["ceiling"] if meta else lot["units"]
        if qty > ceiling or held < lot["held"] or reserved < lot["reserved"]:
            raise ValueError(f"Row {number}: new supply or release of holds requires reviewed shift evidence.")
        if held + reserved > qty or not known(lot.get("count")):
            raise ValueError(f"Row {number}: invalid totals or missing original count proof.")
        before = lot["units"] - lot["held"] - lot["reserved"]
        after = qty - held - reserved
        history[site][lot_id] = dict(observed=observed, ceiling=ceiling)
        if dispute:
            state.setdefault("warnings", []).append(dict(site=site, kind="stock", reference=ref, at=at.isoformat()))
        else:
            lot.update(units=qty, held=held, reserved=reserved, count=ref)
        if before != after and (sku, owner) in demand:
            relevant = True
            changed_sites.add(site)
        touched.add(site)
        changes.append(dict(site=site, lot=lot_id, sku=sku, reference=ref, before=before, after=after,
                            observed=observed, held=held, reserved=reserved))
    # Opening shift counts include previously delivered units. Never undo a delivery.
    required = Counter()
    for order in (state.get("book") or {}).get("orders", []):
        site = state.get("fulfilled", {}).get(order["id"])
        if site in touched:
            for k, n in needs(order).items():
                required[site, k] += n
    for site in touched:
        stock = Counter()
        for lot in proofs[site]["lots"]:
            stock[lot["sku"], lot["owner"]] += lot["units"] - lot["held"] - lot["reserved"]
        if any(stock[k] < n for (sid, k), n in required.items() if sid == site):
            raise ValueError("Counts contradict recorded deliveries. Include dispatched units in shift totals.")
    case = state.get("incident")
    auto = bool(case and (relevant or dispute))
    update = dict(changes=changes, sites=sorted(changed_sites or touched), replan=auto, disputed=bool(dispute),
                  previous_version=case["version"] if case else None,
                  previous_gap=case["uncovered"] if case else None,
                  previous_allocation=case["allocation"] if case else {})
    if dispute:
        update.update(unresolved=abs(result["remaining"]), conflicts=len(result["conflicts"]))
    state["inventory_update"] = update
    if case and not auto:
        case.pop("inventory_change", None)
    if auto:
        state["incident"] = {**case, "approved": False, "inventory_pending": True}
        state.update(tasks=[], drafts=[])
        state.pop("checklist", None)
    return update
