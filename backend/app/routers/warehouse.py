"""Tenant-scoped sandbox for synthetic logistics drills."""
import csv
from datetime import datetime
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

from backend.app.warehouse.continuity import HAZARDS, Hazard, Proof, Warning, assess, check_plan, now, projection
from backend.app.warehouse.intelligence import predict
from backend.app.config import get_settings
from backend.app.db.models import WarehouseRun, WarehouseEvent
from backend.app.db.session import get_session_factory
from backend.app.schemas.security import AuthenticatedUser
from backend.app.security.auth import get_current_user, create_access_token
from backend.app.warehouse.scenario import Drill, load_drill, sample_csv
from backend.app.warehouse.stock import parse_csv
from backend.app.warehouse.orders import Book
from backend.app.warehouse.inventory_updates import apply_inventory, inventory_template, network_file, timestamp
from backend.app.warehouse.workflow import fresh, warehouse_graph, validate_review

router = APIRouter(prefix="/api/warehouse", tags=["warehouse"])


def require_staff(user: AuthenticatedUser = Depends(get_current_user)):
    cfg = get_settings()
    if user.client_scope or user.warehouse_scope not in (None, "owner") or (not cfg.enable_demo_auth and (
        not user.warehouse_staff or not user.mfa or len(cfg.jwt_secret_key) < 32
        or cfg.jwt_secret_key.startswith("riskengine-dev-")
    )):
        raise HTTPException(403, "Verified warehouse staff sign-in is required.")
    return user


def require_manager(user: AuthenticatedUser = Depends(require_staff)):
    if user.role != "COMMANDER":
        raise HTTPException(403, "Commander access required.")
    return user


@router.get("/runs/{key}/schedule")
def client_schedule(key: str, owner: str = "", user: AuthenticatedUser = Depends(get_current_user)):
    cfg = get_settings()
    if not cfg.enable_demo_auth and (not user.mfa or len(cfg.jwt_secret_key) < 32
                                    or cfg.jwt_secret_key.startswith("riskengine-dev-")):
        raise HTTPException(403, "Verified sign-in required.")
    if user.client_scope:
        if owner and owner != user.client_scope:
            raise HTTPException(403, "Outside your account.")
        owner = user.client_scope
    else:
        require_manager(require_staff(user))
    with get_session_factory()() as db:
        row = get_run(db, key, user)
        incident = row.snapshot.get("incident") or {}
        items = [{k: item[k] for k in ("sku", "remaining", "amount", "invoice")}
                 for item in incident.get("stock", []) if item["owner"] == owner]
        if not items:
            raise HTTPException(404, "No matching schedule.")
        return {"owner": owner, "revision": row.revision, "items": items,
                "status": "Preliminary exposure only. Physical damage unverified."}


class CountTarget(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    site: str = Field(min_length=1, max_length=16)
    lot: str = Field(min_length=1, max_length=96)
    observed: str = Field(min_length=1, max_length=64)
    reference: str = Field(min_length=1, max_length=80)


class Change(BaseModel):
    target: CountTarget | None = None
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=1)
    action: Literal["import", "investigate", "incident", "replan", "approve", "reject", "hold", "complete"]
    csv: str = Field(default="", max_length=65536)
    capacities: dict[str, StrictInt] = Field(default_factory=dict, strict=True)
    hazard: Hazard | None = None
    reason: str = Field(default="", max_length=200)
    policy: Literal["deadline", "balanced"] | None = None
    warning: Warning | None = None
    site: str = Field(default="", max_length=16)
    evidence: Proof | None = None
    receipt: str = Field(default="", max_length=80)
    request_id: str = Field(default="", max_length=64)
    baseline_seconds: StrictInt | None = Field(None, gt=0, le=86400)


class Simulation(BaseModel):
    current_shift: bool = Field(default=False, strict=True)
    model_config = ConfigDict(extra="forbid")
    hazard: Hazard
    revision: StrictInt
    capacities: dict[str, StrictInt]
    days: StrictInt = Field(ge=1, le=365)
    backlog: StrictInt = Field(ge=0, le=9999999)


@router.post("/runs/{key}/simulate")
def simulate(key: str, body: Simulation, user: AuthenticatedUser = Depends(require_manager)):
    state = _snapshot(key, user, body.revision)
    drill = drill_for(state)
    try:
        # Always compare a fresh hypothetical shift. Do not credit real completed orders.
        if body.current_shift:
            case = state.get("incident") or {}
            forecast = projection(drill, state, body.hazard, body.capacities, case.get("policy", "deadline"))
            return forecast
        forecast = projection(drill, {**state, "completed": {}, "fulfilled": {}}, body.hazard, body.capacities)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    coverage = drill.demand - forecast["uncovered"]
    return {**forecast, "projected_backlog": body.backlog + forecast["uncovered"] * body.days,
            "urgent_short": drill.orders.urgent - forecast["finances"]["deadline"]["service"]["urgent"] if forecast.get("finances") else max(0, drill.orders.urgent - coverage),
            "reduction": coverage * body.days, "instruction": HAZARDS[body.hazard][1]}


def prepare(state, drill, body, user):
    case = state.get("incident") or {}
    action = body.action
    state.pop("requested_policy", None)
    if body.policy:
        if action != "replan" or not body.reason.strip():
            raise ValueError("Record a revision reason for a service change.")
        state["requested_policy"] = body.policy
    if (body.hazard and action not in ("incident", "replan")
            or body.baseline_seconds and action != "investigate"
            or (body.warning is not None) != (action == "hold")
            or (body.evidence and action != "replan")
            or (bool(body.site) != (body.evidence is not None or action == "complete"))
            or bool(body.receipt.strip()) != (action == "complete")):
        raise ValueError("Unexpected or missing command fields.")
    if action == "reject" and not body.reason.strip():
        raise ValueError("Record why the plan is being rejected.")
    if action == "replan" and not body.reason.strip() and (
            case.get("approved") or not body.capacities or case.get("caps") == body.capacities):
        raise ValueError("Record why this revision is needed.")
    if body.warning:
        if body.warning.site not in drill.backups:
            raise ValueError("Select a listed backup site.")
        warning = body.warning.model_dump()
        if any(w["reference"] == warning["reference"] for w in state.get("warnings", [])):
            raise ValueError("This warning is already recorded.")
        state.setdefault("warnings", []).append({**warning, "at": now().isoformat(), "actor": user.sub})
    if action in {"incident", "replan"}:
        current = case.get("hazard", "fire")
        state["active_hazards"] = sorted(set(state.get("active_hazards", [current] if case else []))
                                         | {body.hazard or current})
        if body.hazard and current != body.hazard:
            state.pop("triage", None)
    if body.evidence:
        site = body.site
        proof = body.evidence
        if site not in drill.backups or not body.reason.strip():
            raise ValueError("Identify a backup site and record the evidence review.")
        old = state.get("proofs", {}).get(site, {})
        if old and old.get("observed") and proof.observed and proof.observed <= datetime.fromisoformat(old["observed"].replace("Z", "+00:00")):
            raise ValueError("Replacement evidence must be newer than the current shift record.")
        if (old and old["source"].casefold() == proof.source.casefold()) or any(
            w["reference"].casefold() == proof.source.casefold() for w in state.get("warnings", [])
        ):
            raise ValueError("Use a new independent shift reference.")
        latest = state.get("count_history", {}).get(site, {})
        if latest and (not proof.observed or any(proof.observed <= timestamp(m["observed"]) for m in latest.values())):
            raise ValueError("Shift evidence must be newer than the inventory updates.")
        state.get("count_history", {}).pop(site, None)
        if site in (state.get("inventory_update") or {}).get("sites", []):
            state.pop("inventory_update", None)
        state.setdefault("proofs", {})[site] = proof.model_dump(mode="json")
        alerts = [w for w in state.get("warnings", []) if w["site"] == site]
        if alerts:
            if not proof.observed or any(proof.observed <= datetime.fromisoformat(w["at"]) for w in alerts):
                raise ValueError("Review needs evidence observed after the warning.")
            state["warnings"] = [w for w in state["warnings"] if w["site"] != site]
            if assess(drill, state, body.hazard or case.get("hazard", "fire"))[site]["hazards"]:
                raise ValueError("Cannot resolve a warning with incomplete or conflicting evidence.")
        state.pop("followup", None)
    return body.hazard or case.get("hazard", "fire")


def get_run(db, key: str, user: AuthenticatedUser) -> WarehouseRun:
    row = db.get(WarehouseRun, key)
    if (row is None or row.tenant_id != user.tenant_id
            or row.snapshot.get("demo", True) != get_settings().enable_demo_auth):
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


def public_run(key: str, revision: int, state: dict, tenant: str):
    fields = {k: v for k, v in state.items() if k not in ("drill", "count_history")}
    settings = get_settings()
    drill = drill_for(state)
    summary = drill.summary()
    case = state.get("incident")
    if case and case.get("hazard") != "fire" and case.get("hazard"):
        summary["exercise"]["alarm_zone"] = None
    if case and (not case.get("rejected") or case.get("inventory_pending")):
        try:
            check_plan(drill, state, allow_finished=True)
        except ValueError:
            fields.update(incident={**case, "approved": False, "paused": True}, tasks=[], drafts=[])
    if case and (fields["incident"].get("paused") or case.get("rejected")):
        done = state.get("completed", {})
        current = fields["incident"]
        fields.update(tasks=[], drafts=[], incident={
            **current, "historical": case["demand"]-case["uncovered"],
            "approved": False, "assignments": state.get("fulfilled", {}),
            "allocation": {k: done.get(k, 0) for k in case["allocation"]},
            "service": None, "finances": None, "days": None,
            "uncovered": case["demand"]-sum(done.values()),
            "rationale": "No further orders authorised. Request a fresh review.",
        })
    twin = (tenant in settings.warehouse_twin_tenants if settings.warehouse_twin_tenants
            else settings.warehouse_twin_enabled)
    return {"id": key, "revision": revision, "hazards": HAZARDS, "demo": settings.enable_demo_auth,
            "twin_enabled": twin, **summary, **fields}


def view(row: WarehouseRun):
    return public_run(row.id, row.revision, row.snapshot, row.tenant_id)


@router.post("/demo-owner")
def demo_owner(user: AuthenticatedUser = Depends(require_manager)):
    if not get_settings().enable_demo_auth:
        raise HTTPException(403, "Training only.")
    return {"token": create_access_token(sub="demo-owner", role="COMMANDER",
                                         tenant_id=user.tenant_id, warehouse_scope="owner")}


@router.post("/runs/{key}/preview-role")
def preview_role(key: str, scope: str, user: AuthenticatedUser = Depends(require_manager)):
    if not get_settings().enable_demo_auth:
        raise HTTPException(403, "Role previews are only available in training.")
    with get_session_factory()() as db:
        drill = drill_for(get_run(db, key, user).snapshot)
        if scope != "audit" and scope not in {s.id for s in drill.sites}:
            raise HTTPException(422, "Choose a warehouse or audit access.")
    return {"token": create_access_token(sub="demo-restricted", role="OBSERVER",
                                         tenant_id=user.tenant_id, warehouse_scope=scope)}


@router.get("/runs/{key}/restricted")
def restricted(key: str, user: AuthenticatedUser = Depends(get_current_user)):
    scope = user.warehouse_scope
    if not scope or scope == "owner" or user.client_scope:
        raise HTTPException(403, "Scoped sign-in required.")
    require_staff(user.model_copy(update={"warehouse_scope": None}))
    with get_session_factory()() as db:
        run = view(get_run(db, key, user))
    if scope == "audit":
        return {"heading": "Auditor", "revision": run["revision"], "lines": [
            f"{e['at']} · {e['title']} · {e['actor']}" for e in run["timeline"]
        ]}
    site = next((s for s in run["sites"] if s["id"] == scope), None)
    if not site:
        raise HTTPException(403, "Outside site scope.")
    c = run.get("incident") or {}
    completed = run.get("completed", {}).get(scope, 0)
    authorised = c.get("allocation", {}).get(scope, 0) - completed if c.get("approved") else 0
    lines = [f"Opening inventory · AED {site['value']:,}", f"Recorded deliveries · {completed}",
             f"Authorised orders remaining · {authorised}"]
    if scope == c.get("site"):
        lines.append("Restricted · no access")
    lines.extend((c.get("checks") or {}).get(scope, {}).get("hazards", []))
    return {"heading": scope + " · " + site["name"], "revision": run["revision"], "lines": lines}


@router.get("/runs/{key}/inventory-template")
def template(key: str, revision: int, example: bool = False, user: AuthenticatedUser = Depends(require_manager)):
    state = _snapshot(key, user, revision)
    try:
        if example and not get_settings().enable_demo_auth:
            raise HTTPException(403, "Synthetic shortages are for training only.")
        return {"csv": inventory_template(state, example)}
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.get("/sample", response_class=PlainTextResponse)
def sample():
    return sample_csv()


class Start(BaseModel):
    model_config = ConfigDict(extra="forbid")
    book: Book | None = None


@router.post("/runs")
def start(user: AuthenticatedUser = Depends(require_manager), body: Start | None = None):
    if body and body.book and user.warehouse_scope != "owner":
        raise HTTPException(403, "Business owner access is required to replace the rates.")
    with get_session_factory()() as db:
        try:
            snapshot = fresh(body.book if body else None)
            snapshot["demo"] = get_settings().enable_demo_auth
        except (OSError, ValueError, csv.Error, KeyError, TypeError) as exc:
            raise HTTPException(422, "Check the warehouse drill and inventory files before starting.") from exc
        row = WarehouseRun(id=str(uuid4()), tenant_id=user.tenant_id, revision=1, snapshot=snapshot)
        db.add(row)
        db.commit()
        return view(row)


@router.get("/runs/{key}")
def read(key: str, user: AuthenticatedUser = Depends(require_staff)):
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
        event = result["timeline"][-1]
        if event["action"] == "approve":
            validate_review(drill_for(result), result)
        if event["action"] == "complete":
            check_plan(drill_for(result), result, allow_finished=True)
        changed = db.execute(update(WarehouseRun).where(
            WarehouseRun.id == key, WarehouseRun.tenant_id == user.tenant_id,
            WarehouseRun.revision == revision
        ).values(snapshot=result, revision=revision+1).execution_options(synchronize_session=False))
        if changed.rowcount != 1:
            raise HTTPException(409, "Another action changed this simulation. Review the refreshed data.")
        db.add(WarehouseEvent(run_id=key, revision=revision+1, payload={
            "event": event, "actor": user.sub, "tenant": user.tenant_id,
            "records": result["records"] if event["action"] in ("import", "investigate") else None,
            "incident": result.get("incident"), "tasks": result["tasks"],
            "proofs": result.get("proofs"), "warnings": result.get("warnings"), "completed": result.get("completed"),
        }))
        db.commit()
    return public_run(key, revision+1, result, user.tenant_id)


async def _inventory_upload(key, user, body, state):
    """Commit stock and revoke outdated approvals before waiting for any AI output."""
    drill = drill_for(state)
    prepare(state, drill, body, user)
    update = apply_inventory(state, drill, body.csv, body.target)
    sites = ", ".join(update["sites"])
    detail = f"{sites} · {len(update['changes'])} lot records"
    if update["disputed"]:
        detail += " · disputed ledger, site held"
        state["warnings"][-1]["actor"] = user.sub
    if update["replan"]:
        detail += " · assignments suspended for automatic replanning"
    else:
        detail += " · no active order allocation affected"
    event = dict(action="inventory", title="Network inventory updated", detail=detail,
                 count_refs=[r["reference"] for r in update["changes"]], inventory=update,
                 actor=user.sub, at=now().isoformat(), caps={}, agents=[], request_id=body.request_id,
                 revision=body.revision+1, role=user.warehouse_scope or user.role)
    state["timeline"] = [*state["timeline"], event]
    saved = await run_in_threadpool(_commit, key, user, body.revision, state)
    if not update["replan"]:
        yield {"type": "result", "run": saved}
        return
    revision = Change(action="replan", revision=saved["revision"],
                      reason=f"Automatic inventory replan · {sites}")
    async for event in _progress(key, user, revision, state, []):
        yield event


async def _progress(key, user, body, state, records):
    # Do not hold a database connection during model I/O. The compare-and-swap
    # below commits the event and its decision together, or neither of them.
    drill = drill_for(state)
    state = {**state, "drill": drill.model_dump(mode="json")}
    started = monotonic()
    hazard = prepare(state, drill, body, user)
    warning = body.warning
    reason = (warning.site + " · " + warning.kind + " · " + warning.reference if warning else
              body.site + " · " + body.receipt if body.action == "complete" else body.reason.strip())
    inputs = {"hazard": hazard, "reason": reason, "site": body.site, "receipt": body.receipt.strip(),
              "drill": drill, "state": state, "action": body.action, "actor": user.sub, "records": records,
              "capacities": body.capacities or (state.get("incident") or {}).get("caps", {}), "trace": [], "deadline": monotonic()+21}
    async for chunk in warehouse_graph.astream(inputs, stream_mode="updates"):
        for node, data in chunk.items():
            state = data["state"]
            if node not in {"gate", "coordinate", "audit"}:
                yield {"type": "stage", "stage": data["trace"][-1]}
    if body.action == "import":
        state.pop("timing", None)
    if body.action == "investigate":
        state["timing"] = {"seconds": round(monotonic()-started, 3), "baseline": body.baseline_seconds}
    state["timeline"][-1].update(request_id=body.request_id, role=user.warehouse_scope or user.role, revision=body.revision+1)
    saved = await run_in_threadpool(_commit, key, user, body.revision, state)
    # Never present a provisional approval or task as a committed decision.
    for item in saved["timeline"][-1]["agents"]:
        if item["agent"] in {"Human decision", "Coordination", "Audit & Insurance"}:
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
async def change(key: str, body: Change, request: Request, user: AuthenticatedUser = Depends(require_manager)):
    state = await run_in_threadpool(_snapshot, key, user, body.revision)
    if body.request_id and any(e.get("request_id") == body.request_id for e in state["timeline"]):
        raise HTTPException(409, "Operation already saved. Review the latest data.")
    if (body.action != "replan" and body.capacities) or (body.action != "import" and body.csv):
        raise HTTPException(422, "Only a replan can change capacity. Only import accepts records.")
    try:
        if body.target and body.action != "import":
            raise ValueError("Only an inventory import takes a lot target.")
        if body.action == "import" and (body.target or network_file(body.csv)):
            events = _inventory_upload(key, user, body, state)
        else:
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
        try:
            check_plan(drill, state, allow_finished=True)
        except ValueError:
            return {"answer": "Forecast suspended. Review shift evidence and replan.", "provider": "records"}
        gap = case["uncovered"]
        forecast = (f"At {gap} uncovered per day, a {case['limit']}-order backlog builds from zero in "
                    f"{case['days']:.2f} days at steady demand." if case["days"] is not None else
                    "There is no backlog growth at steady demand.")
        answer = (f"Saved plan v{case['version']} covers {case['demand']-gap} of {case['demand']} orders/day. "
                  f"{forecast} Reopening still requires clearance.")
    else:
        raise HTTPException(422, "Ask about insurance evidence or backlog, or preview a capacity limit.")
    return {"answer": answer, "provider": "records"}


@router.post("/interpret")
async def interpret(body: Instruction, user: AuthenticatedUser = Depends(require_manager)):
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
