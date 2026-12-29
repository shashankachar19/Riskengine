"""Logistics ledger and receipt checks. No sensor, insurer or external WMS writes."""
import csv
from collections import Counter
from io import StringIO
import re

from pydantic import TypeAdapter

from .scenario import Drill, Location

BIN = TypeAdapter(Location)

HEADER = ["reference", "sku", "event", "units", "match"]
POSTED = {"opening": 1, "receipt": 1, "dispatch": -1, "transfer": -1, "writeoff": -1}
MATCH = {"late_transfer": "transfer_receipt", "late_dispatch": "delivery_receipt"}


def parse_csv(content: str) -> list[dict]:
    if not content or len(content) > 65536:
        raise ValueError("Upload a non-empty export of at most 64 KB.")
    reader = csv.reader(StringIO(content.lstrip("\ufeff")), strict=True)
    header = next(reader, [])
    if header not in (HEADER, [*HEADER, "location"]):
        raise ValueError("Use the exact column headers in the inventory template.")
    records = []
    seen = set()
    for i, row in enumerate(reader, 2):
        if not row:
            continue
        if len(row) != len(header) or len(records) >= 250:
            raise ValueError(f"Row {i}: expected {len(header)} fields and at most 250 records.")
        ref, sku, event, qty, link = [s.strip() for s in row[:len(HEADER)]]
        if any(not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,23}", v)
               for v in [ref, sku] + ([link] if link else [])):
            raise ValueError(f"Row {i}: use short alphanumeric identifiers.")
        if ref in seen or not re.fullmatch(r"[0-9]{1,7}", qty):
            raise ValueError(f"Row {i}: duplicate reference or invalid unit count.")
        if event not in {*POSTED, *MATCH, *MATCH.values(), "count", "inspection_fail"}:
            raise ValueError(f"Row {i}: unsupported event.")
        if bool(link) != (event in MATCH.values()):
            raise ValueError(f"Row {i}: only receipts for late movements require a match.")
        seen.add(ref)
        record = dict(zip(HEADER, [ref, sku, event, int(qty), link]))
        if len(row) > len(HEADER) and (location := row[-1].strip()):
            if event not in {"count", "inspection_fail"}:
                raise ValueError(f"Row {i}: only counts and inspection holds have a current bin.")
            try:
                record["location"] = BIN.validate_python(location)
            except ValueError as exc:
                raise ValueError(f"Row {i}: use ZONE-RACK-BIN in uppercase letters and digits.") from exc
        records.append(record)
    if len({r["sku"] for r in records}) != 1 or any(
        sum(r["event"] == e for r in records) != 1 for e in ("opening", "count")
    ):
        raise ValueError("Use one SKU, one opening balance and one physical count.")
    return records


def inspection_holds(records: list[dict]) -> dict:
    """Each inspection record covers a distinct part of the physical count."""
    failed = [{"ref": r["reference"], "units": r["units"]} for r in records
              if r["event"] == "inspection_fail"]
    counted = next(r["units"] for r in records if r["event"] == "count")
    held = sum(item["units"] for item in failed)
    if any(item["units"] == 0 for item in failed) or held > counted:
        raise ValueError("Failed inspections must cover positive, distinct units in the physical count.")
    return {"holds": failed, "held": held, "outside_hold": counted-held}


def reconcile(records: list[dict]) -> dict:
    expected = sum(POSTED.get(r["event"], 0) * r["units"] for r in records)
    counted = next(r["units"] for r in records if r["event"] == "count")
    proofs, gaps = [], []
    used = set()
    for r in records:
        event, ref = r["event"], r["reference"]
        if event not in MATCH:
            continue
        docs = [x for x in records if x["match"] == ref]
        if len(docs) == 1 and docs[0]["event"] == MATCH[event] and docs[0]["units"] == r["units"]:
            used.add(docs[0]["reference"])
            proofs.append({"ref": ref, "proof": docs[0]["reference"], "units": r["units"], "event": event})
        else:
            gaps.append(ref)
    gaps.extend(r["reference"] for r in records if r["match"] and r["reference"] not in used)
    adjusted = expected - sum(p["units"] for p in proofs)
    if adjusted < 0:
        raise ValueError("Movements exceed recorded available units. Check the ledger.")
    return {**inspection_holds(records), "sku": records[0]["sku"], "expected": expected, "counted": counted,
            "gap": expected - counted, "adjusted": adjusted, "remaining": adjusted - counted,
            "matches": proofs, "conflicts": gaps}


def exposure(drill: Drill) -> dict:
    """Exclude only movements with one independent, matching pre-alarm receipt."""
    rows, disputed = [], set()
    counts = Counter(move.ref for move in drill.movements)
    proof_counts = Counter(receipt.proof for receipt in drill.confirmations)
    for item in drill.stock:
        movements = []
        for move in drill.movements:
            if move.sku != item.sku or move.time >= drill.alarm:
                continue
            proofs = [p for p in drill.confirmations if p.ref == move.ref]
            if len(proofs) != 1 or counts[move.ref] != 1 or not move.units:
                disputed.add(move.ref)
                continue
            receipt = proofs[0]
            if (receipt.sku != move.sku or receipt.units != move.units or receipt.kind != move.kind
                    or not move.time <= receipt.time < drill.alarm or proof_counts[receipt.proof] != 1):
                disputed.add(move.ref)
                continue
            movements.append(dict(units=move.units, time=move.time, ref=move.ref,
                                  proof=receipt.proof, confirmed_at=receipt.time))
        remaining = item.units - sum(m["units"] for m in movements)
        if remaining < 0:
            raise ValueError("Verified movements exceed the opening snapshot.")
        rows.append({**item.model_dump(exclude_none=True), "movements": movements, "remaining": remaining,
                     "amount": remaining * item.unit_cost})
    return {"stock": rows, "original": drill.ledger,
            "value": sum(r["amount"] for r in rows), "disputed": sorted(disputed)}
