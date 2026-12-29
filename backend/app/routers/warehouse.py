"""Tenant-scoped sandbox for synthetic logistics drills."""
import csv
import re
import json
from time import monotonic
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StrictInt
from sqlalchemy import update

from backend.app.warehouse.intelligence import predict
from backend.app.config import get_settings
from backend.app.db.models import WarehouseRun
from backend.app.db.session import get_session_factory
from backend.app.schemas.security import AuthenticatedUser
from backend.app.security.auth import get_current_user, require_commander
from backend.app.warehouse.scenario import Drill, load_drill, sample_csv
from backend.app.warehouse.stock import parse_csv
from backend.app.warehouse.workflow import fresh, warehouse_graph

router = APIRouter(prefix="/api/warehouse", tags=["warehouse"])


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=1)
    action: Literal["import", "investigate", "incident", "replan", "approve"]
    csv: str = Field(default="", max_length=65536)
    capacities: dict[str, StrictInt] = Field(default_factory=dict, strict=True)


def get_run(db, key: str, user: AuthenticatedUser) -> WarehouseRun:
    row = db.get(WarehouseRun, key)
    if row is None or row.tenant_id != user.tenant_id:
        raise HTTPException(404, "Simulation not found.")
    return row


def drill_for(state: dict) -> Drill:
    # Older V2 snapshots were created with the bundled exercise only.
    if "drill" in state:
        return Drill.model_validate(state["drill"])
    drill = load_drill(bundled=True)
    if state.get("incident"):
        # Preserve pre-location approvals without retroactively assigning synthetic bins.
        drill.alarm_zone = None
        for item in drill.stock:
            item.location = None
    return drill


def public_run(key: str, revision: int, state: dict):
    fields = {k: v for k, v in state.items() if k != "drill"}
    return {"id": key, "revision": revision, **drill_for(state).summary(), **fields}


def view(row: WarehouseRun):
    return public_run(row.id, row.revision, row.snapshot)


@router.get("/sample", response_class=PlainTextResponse)
def sample():
    return sample_csv()


@router.post("/runs")
def start(user: AuthenticatedUser = Depends(require_commander)):
    with get_session_factory()() as db:
        try:
            snapshot = fresh()
        except (OSError, ValueError, csv.Error) as exc:
            raise HTTPException(422, "Check the warehouse drill and inventory files before starting.") from exc
        row = WarehouseRun(id=str(uuid4()), tenant_id=user.tenant_id, revision=1, snapshot=snapshot)
        db.add(row)
        db.commit()
        return view(row)


@router.get("/runs/{key}")
def read(key: str, user: AuthenticatedUser = Depends(get_current_user)):
    with get_session_factory()() as db:
        return view(get_run(db, key, user))


def _snapshot(key, user, revision):
    with get_session_factory()() as db:
        row = get_run(db, key, user)
        if row.revision != revision:
            raise HTTPException(409, "Another action changed this simulation. Review the refreshed data.")
        return row.snapshot


def _commit(key, user, revision, result):
    with get_session_factory()() as db:
        changed = db.execute(update(WarehouseRun).where(
            WarehouseRun.id == key, WarehouseRun.tenant_id == user.tenant_id,
            WarehouseRun.revision == revision
        ).values(snapshot=result, revision=revision+1).execution_options(synchronize_session=False))
        if changed.rowcount != 1:
            raise HTTPException(409, "Another action changed this simulation. Review the refreshed data.")
        db.commit()
    return public_run(key, revision+1, result)


async def _progress(key, user, body, state, records):
    # Do not hold a database connection during model I/O. The compare-and-swap
    # below commits the event and its decision together, or neither of them.
    drill = drill_for(state)
    state = {**state, "drill": drill.model_dump(mode="json")}
    inputs = {"drill": drill, "state": state, "action": body.action, "actor": user.sub, "records": records,
              "capacities": body.capacities, "trace": [], "deadline": monotonic()+21}
    async for chunk in warehouse_graph.astream(inputs, stream_mode="updates"):
        for node, data in chunk.items():
            state = data["state"]
            if node not in {"gate", "coordinate", "audit"}:
                yield {"type": "stage", "stage": data["trace"][-1]}
    saved = await run_in_threadpool(_commit, key, user, body.revision, state)
    # Never present a provisional approval or task as a committed decision.
    for item in saved["timeline"][-1]["agents"]:
        if item["agent"] in {"Commander Approval", "Coordination", "Audit & Insurance"}:
            yield {"type": "stage", "stage": item}
    yield {"type": "result", "run": saved}


async def _ndjson(events):
    try:
        async for event in events:
            yield json.dumps(event, allow_nan=False) + "\n"
    except (HTTPException, ValueError) as exc:
        status, detail = (exc.status_code, exc.detail) if isinstance(exc, HTTPException) else (422, str(exc))
        yield json.dumps({"type": "error", "status": status, "message": detail}) + "\n"
    except Exception:
        yield json.dumps({"type": "error", "status": 500, "message": "Refresh to verify the stored decision."}) + "\n"


@router.post("/runs/{key}")
async def change(key: str, body: Change, request: Request, user: AuthenticatedUser = Depends(require_commander)):
    state = await run_in_threadpool(_snapshot, key, user, body.revision)
    if (body.action != "replan" and body.capacities) or (body.action != "import" and body.csv):
        raise HTTPException(422, "Only a replan can change capacity. Only import accepts records.")
    try:
        records = parse_csv(body.csv) if body.action == "import" else []
        events = _progress(key, user, body, state, records)
        if "application/x-ndjson" in request.headers.get("accept", ""):
            return StreamingResponse(_ndjson(events), media_type="application/x-ndjson",
                                     headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})
        async for event in events:
            if event["type"] == "result":
                return event["run"]
    except (ValueError, csv.Error) as exc:
        raise HTTPException(422, str(exc)) from exc


class Instruction(BaseModel):
    text: str = Field(min_length=3, max_length=260)
    run_id: str | None = Field(default=None, max_length=36)
    revision: int | None = Field(default=None, ge=1)


class Limit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    site: str
    slots: int = Field(strict=True, ge=0)


async def question(body, user, normalized):
    if not body.run_id or not body.revision:
        raise HTTPException(422, "Open a recovery plan first.")
    state = await run_in_threadpool(_snapshot, body.run_id, user, body.revision)
    drill = drill_for(state)
    case = state["incident"]
    if not case:
        raise HTTPException(422, "Open an incident first.")
    # Never relay a free-text question or an imported identifier to the model.
    if re.search(r"\b(APPROVE|SUBMIT|REOPEN|SEND|BOOK|IGNORE|DISPATCH NOW|OVERRIDE)\b", normalized):
        raise HTTPException(422, "Only read-only stock and capacity questions are supported.")
    if re.search(r"\b(INSURANCE|EXPOSURE|EXCLUDE INVENTORY|EVIDENCE|DISCREPANCIES)\b", normalized):
        movements = ", ".join(m["ref"] for r in case["stock"] for m in r["movements"])
        dispute = ("Check " + ", ".join(case["disputed"]) if case.get("disputed") else
                   f"No other {drill.fire_site} discrepancy is established by the supplied records")
        answer = (f"AED {case['original']:,} less AED {case['original']-case['value']:,} "
                  f"({movements or 'no verified movements'}) leaves AED {case['value']:,} in preliminary exposure. "
                  f"{dispute}. {drill.count_site} is separate. Damage is unverified. Open View evidence for the draft.")
    elif re.search(r"\b(HOW LONG|BACKLOG|SUSTAIN|DEMAND|SHORTFALL)\b", normalized):
        gap = case["uncovered"]
        forecast = (f"At {gap} uncovered per day, a {case['limit']}-order backlog builds from zero in "
                    f"{case['days']:.2f} days at steady demand." if gap else
                    "There is no backlog growth at steady demand.")
        answer = (f"Saved plan v{case['version']} covers {case['demand']-gap} of {case['demand']} orders/day. "
                  f"{forecast} Reopening still requires clearance.")
    else:
        raise HTTPException(422, "Ask about insurance evidence or backlog, or preview a capacity limit.")
    return {"answer": answer, "provider": "records"}


@router.post("/interpret")
async def interpret(body: Instruction, user: AuthenticatedUser = Depends(require_commander)):
    """Propose a single capacity edit. No documents or credentials enter the prompt."""
    msg = body.text.strip()
    invalid = HTTPException(422, "Limit or exclude one eligible backup site. Check the site and number of slots.")
    if re.search(r"\b(INSURANCE|EXPOSURE|EVIDENCE|DISCREPANCIES|HOW LONG|BACKLOG|SUSTAIN|DEMAND|SHORTFALL)\b", msg.upper()):
        return await question(body, user, msg.upper())
    if not re.fullmatch(r"[a-zA-Z0-9 ,.-]+", msg):
        raise invalid
    if (body.run_id is None) != (body.revision is None):
        raise invalid
    if body.run_id is not None:
        state = await run_in_threadpool(_snapshot, body.run_id, user, body.revision)
        backups = drill_for(state).backups
    else:
        backups = load_drill().backups
    normalized = msg.upper()
    sites = re.findall(r"\bWH-\d{2}\b", normalized)
    if len(sites) != 1 or sites[0] not in backups:
        raise invalid
    site = sites[0]
    stub = normalized.replace(site, "SITE")
    terms = set(
        "PLEASE SET LIMIT REDUCE CAP EXCLUDE USE REMOVE ONLY AT MOST TAKE KEEP THE DAILY "
        "ORDER ORDERS PER DAY SLOT SLOTS CAPACITY IS TO FOR CAN HANDLE ACCEPT AVAILABLE "
        "UNAVAILABLE CLOSED SITE HAS A MAXIMUM OF NO MORE THAN".split()
    )
    words = stub.removesuffix(".").replace(",", " ").split()
    if any(w not in terms and not re.fullmatch(r"\d{1,7}", w) for w in words):
        raise invalid
    numbers = re.findall(r"\d+", stub)
    disabled = re.search(r"\b(EXCLUDE|REMOVE|UNAVAILABLE|CLOSED)\b", stub)
    if (disabled and numbers) or (not disabled and len(numbers) != 1):
        raise invalid
    qty = 0 if disabled else int(numbers[0])
    if qty > backups[site]:
        raise HTTPException(422, f"{site} has only {backups[site]} verified slots.")
    provider = "rules"
    reason = model = ""
    cfg = get_settings()
    if cfg.llm_provider != "mock":
        schema = Limit.model_json_schema()
        schema["properties"]["site"]["enum"] = list(backups)
        raw, model, reason = await predict(cfg, schema, [
            ("system", "Translate one logistics capacity instruction to JSON with site and integer slots. "
             "Use the exact WH-XX code and count in the instruction. Exclusion means zero."),
            ("human", msg),
        ], monotonic()+9)
        if not reason:
            try:
                prediction = Limit.model_validate(raw)
            except ValueError:
                raise invalid from None
            if (prediction.site, prediction.slots) != (site, qty):
                raise invalid
            provider = cfg.llm_provider
    # Offline support for the explicit training phrases only.
    if provider == "rules" and not re.fullmatch(
        r"(?:LIMIT SITE TO \d{1,7}(?: ORDERS(?: PER DAY)?)?|EXCLUDE SITE)[.]?", stub
    ):
        raise invalid
    detail = {"model": model} if model else {}
    if reason:
        detail = {"reason": reason}
        provider = "fallback"
    return {"site": site, "slots": qty, "provider": provider, **detail}
