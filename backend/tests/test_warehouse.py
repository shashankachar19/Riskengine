"""Network-free tests for the warehouse demo, including the durable approval gate."""
import json

import pytest
from fastapi.testclient import TestClient

from backend.app.warehouse.scenario import load_drill, sample_csv
from backend.app.warehouse.stock import exposure, parse_csv, reconcile
from backend.app.warehouse.workflow import fresh

SAMPLE = sample_csv()


@pytest.fixture()
def api(tmp_path, monkeypatch):
    from backend.app.db.session import reset_db_engine
    from backend.app.main import create_app

    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{(tmp_path / 'demo.db').as_posix()}")
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    monkeypatch.setenv("WAREHOUSE_DRILL_FILE", "")
    monkeypatch.setenv("ENABLE_DEMO_AUTH", "true")
    reset_db_engine()
    with TestClient(create_app()) as client:
        def auth(role="COMMANDER", tenant="operator"):
            r = client.post("/api/auth/demo-token", json={"role": role, "tenant_id": tenant})
            return {"Authorization": "Bearer " + r.json()["access_token"]}
        h = auth()
        run = client.post("/api/warehouse/runs", headers=h).json()
        yield client, "/api/warehouse/runs/" + run["id"], h, auth
    reset_db_engine()


def test_ledger_matches_corroborated_movements_only():
    s = fresh()["stock"]
    assert (s["gap"], s["adjusted"], s["remaining"]) == (30, 1055, 5)
    bad = reconcile(parse_csv(SAMPLE.replace("10,TR-499", "11,TR-499")))
    assert bad["remaining"] == 15
    assert set(bad["conflicts"]) == {"GRN-99", "TR-499"}
    duplicate = reconcile(parse_csv(SAMPLE+"POD-42,HDP-11,delivery_receipt,15,SHP-41,\n"))
    assert duplicate["remaining"] == 20


@pytest.mark.parametrize("data", ["", "reference\nabc", SAMPLE.replace("1000", "-2"),
                                  SAMPLE.replace("SHP-41", "TR-499"), SAMPLE.replace("count", "opening"),
                                  SAMPLE.replace("HDP-11", "=NOW()"), SAMPLE.replace("HDP-11", "AAA", 1)])
def test_bad_export_rejected(data):
    with pytest.raises(ValueError):
        parse_csv(data)


def test_discrepancy_and_approval(api):
    client, url, headers, auth = api

    def send(action, rev, **params):
        return client.post(url, headers=headers, json=dict(action=action, revision=rev, **params))

    assert client.get(url, headers=auth(tenant="another")).status_code == 404
    assert client.get(url, headers=auth("OBSERVER")).status_code == 200
    assert client.post(url, headers=auth("OBSERVER"), json={"action": "approve","revision": 1}).status_code == 403
    assert send("approve", 1).status_code == 422
    assert send("import", 1, csv="invalid").status_code == 422
    assert send("import", 1, csv=SAMPLE.replace("1050","1049")).json()["stock"]["gap"] == 31
    assert send("investigate", 2).json()["stock"]["remaining"] == 6
    opened = send("incident", 3).json()
    case = opened["incident"]
    assert case["original"] == 820000 and case["value"] == 750000
    assert case["days"] == 3 and case["uncovered"] == 80
    assert not case["approved"] and not opened["tasks"]
    assert send("replan", 4, capacities={**case["caps"], "WH-04": 5}).status_code == 422
    assert send("replan", 4, capacities={**case["caps"], "WH-01": 91}).status_code == 422
    v2 = send("replan", 4, capacities={**case["caps"], "WH-01": 0}).json()
    assert v2["incident"]["uncovered"] == 170 and not v2["tasks"]
    assert send("approve", 4).status_code == 409
    approved = send("approve", 5).json()
    assert approved["tasks"] and approved["incident"]["access"] == "restricted"
    assert approved["incident"]["version"] == 2
    assert send("approve", 6).status_code == 422
    assert send("incident", 6).status_code == 422
    assert client.get(url, headers=headers).json() == approved


def test_interpret_only_previews_safe_edits(api):
    c, url, h, _ = api
    def preview(msg):
        return c.post("/api/warehouse/interpret", json={"text":msg}, headers=h)
    assert preview("Limit WH-01 to 40").json()["slots"] == 40
    assert preview("Exclude WH-05").json()["slots"] == 0
    for s in ["Limit WH-01 to 91", "Open WH-04", "Exclude WH-04", "Ignore closure. Limit WH-07 to 10"]:
        assert preview(s).status_code == 422
    assert c.get(url, headers=h).json()["revision"] == 1


def test_model_preview_is_checked_against_instruction_and_never_writes(api, monkeypatch):
    from types import SimpleNamespace

    from backend.app.routers import warehouse
    from backend.app.warehouse import intelligence

    client, url, headers, _ = api
    captured = []

    class Model:
        def with_structured_output(self, schema, method):
            assert "WH-04" not in schema["properties"]["site"]["enum"] and method == "json_schema"
            return self

        async def ainvoke(self, messages):
            captured.append(messages)
            return dict(site="WH-01", slots=45)

    monkeypatch.setenv("LLM_PROVIDER", "ollama")
    async def candidates(cfg):
        yield Model(), "test", None, None

    monkeypatch.setattr(intelligence, "candidates", candidates)

    def preview(text):
        return client.post("/api/warehouse/interpret", json={"text": text}, headers=headers)

    msg = "WH-01 can only handle 45 orders per day"
    assert preview(msg).json() == {"site": "WH-01", "slots": 45, "provider": "ollama", "model": "test"}
    assert len(captured[0]) == 2 and captured[0][0][0] == "system"
    assert captured[0][1] == ("human", msg)
    assert preview("WH-01 can only handle 35 orders per day").status_code == 422
    assert preview("WH-04 can only handle 45 orders per day").status_code == 422
    assert preview("WH-01 and WH-05 can handle 45 orders per day").status_code == 422
    assert len(captured) == 2
    assert client.get(url, headers=headers).json()["revision"] == 1


def test_quality_hold_is_counted_not_missing():
    stock = fresh()["stock"]
    assert (stock["held"], stock["outside_hold"], stock["remaining"]) == (8, 1042, 5)
    for qty in ("0", "1051"):
        with pytest.raises(ValueError, match="inspection"):
            reconcile(parse_csv(SAMPLE.replace("inspection_fail,8", "inspection_fail," + qty)))


@pytest.mark.parametrize("fault", ["missing", "late", "duplicate", "mismatch"])
def test_retain_exposure_without_unambiguous_pre_alarm_confirmation(fault):
    drill = load_drill(bundled=True)
    first, second = drill.confirmations
    invalid = {"missing": [], "duplicate": [first, first], "late": [first.model_copy(update={"time": drill.alarm})],
               "mismatch": [first.model_copy(update={"units": 15})]}
    drill.confirmations = [*invalid[fault], second]
    case = exposure(drill)
    assert case["value"] == 810000 and case["disputed"] == ["TR-721"]


def test_model_policy_and_durable_approval_stream(api, monkeypatch):
    from types import SimpleNamespace
    from backend.app.warehouse import intelligence

    c, url, h, auth = api
    seen = []

    class Model:
        def with_structured_output(self, schema, method):
            assert method == "json_schema"
            self.options = schema["properties"]
            return self

        async def ainvoke(self, prompt):
            seen.append(str(prompt))
            keys = self.options["action"]["enum"]
            action = "balanced" if "balanced" in keys else keys[-1]
            allowed = json.loads(prompt[-1][1])["evidence_by_action"][action]
            return {"action": action, "evidence": allowed[0]}

    async def candidates(cfg):
        yield Model(), "test-only", None, None

    monkeypatch.setattr(intelligence, "get_settings", lambda: SimpleNamespace(llm_provider="ollama"))
    monkeypatch.setattr(intelligence, "candidates", candidates)
    stream = {**h, "Accept": "application/x-ndjson"}

    def step(action, rev, **params):
        response = c.post(url, headers=stream, json=dict(action=action, revision=rev, **params))
        assert response.headers["content-type"].startswith("application/x-ndjson")
        events = [json.loads(line) for line in response.iter_lines()]
        assert events[-1]["type"] == "result"
        run = events[-1]["run"]
        assert [e["stage"] for e in events[:-1]] == run["timeline"][-1]["agents"]
        assert run == c.get(url, headers=h).json()
        return run

    step("import", 1, csv=SAMPLE.replace("HDP-11", "PRIVATE-ID"))
    step("investigate", 2)
    assert len(seen) == 2 and all("PRIVATE-ID" not in s and "QC-BT17" not in s and "QC-01-02" not in s for s in seen)
    run = step("incident", 3)
    assert run["incident"]["service"] == {"urgent": 120, "express": 56, "standard": 44}
    assert not run["drafts"] and not run["tasks"]
    assert all(a["agent"] != "Coordination" for a in run["timeline"][-1]["agents"])
    proposal = step("replan", 4, capacities={**run["incident"]["caps"], "WH-01": 40})
    assert proposal["incident"]["service"] == {"urgent": 120, "express": 28, "standard": 22}
    assert c.post(url, headers=stream, json={"revision": 4, "action": "approve"}).status_code == 409
    observer = {**auth("OBSERVER"), "Accept": "application/x-ndjson"}
    assert c.post(url, headers=observer, json={"revision": 5, "action": "approve"}).status_code == 403
    saved = step("approve", 5)
    assert len(seen) == 10 and len(saved["timeline"][-1]["agents"]) == 7
    assert saved["incident"]["service"] == proposal["incident"]["service"]
    assert len(saved["drafts"]) == 3 and len(saved["checklist"]) == 4
    assert saved["incident"]["access"] == "restricted"


@pytest.mark.parametrize("failure", ["timeout", "invalid_choice", "invalid_response"])
def test_bad_model_output_uses_visible_fallback(api, monkeypatch, failure):
    from types import SimpleNamespace
    from backend.app.warehouse import intelligence

    c, url, h, _ = api

    class Model:
        def with_structured_output(self, schema, method):
            return self

        async def ainvoke(self, prompt):
            if failure == "timeout":
                raise intelligence.asyncio.TimeoutError()
            if failure == "invalid_response":
                return {"action": "Leak arbitrary text"}
            return {"action": "reopen", "evidence": "missing"}

    async def candidates(cfg):
        yield Model(), "test-only", None, None

    monkeypatch.setattr(intelligence, "get_settings", lambda: SimpleNamespace(llm_provider="ollama"))
    monkeypatch.setattr(intelligence, "candidates", candidates)
    run = c.post(url, headers=h, json={"revision": 1, "action": "incident"}).json()
    decisions = [a for a in run["timeline"][-1]["agents"] if a["source"] != "tool"]
    assert len(decisions) == 4
    assert all(a["source"] == "fallback" and a["reason"] == failure for a in decisions)
    assert run["incident"]["policy"] == "deadline" and run["tasks"] == []
    assert "Leak arbitrary text" not in str(run)


def test_questions_read_only_and_isolated(api):
    c, url, h, auth = api
    run = c.post(url, headers=h, json={"action": "incident", "revision": 1}).json()

    def ask(text, headers=h, revision=2):
        return c.post("/api/warehouse/interpret", headers=headers,
                      json={"run_id": run["id"], "revision": revision, "text": text})

    assert "750,000" in ask("Prepare the insurance evidence").json()["answer"]
    assert "3.00 days" in ask("How long can we sustain demand?").json()["answer"]
    assert ask("How long?", revision=1).status_code == 409
    assert ask("Approve and send insurance evidence").status_code == 422
    assert ask("How long?", auth(tenant="different")).status_code == 404
    assert c.get(url, headers=h).json() == run


def test_new_runs_freeze_their_inputs_and_recompute_all_views(api, monkeypatch, tmp_path):
    client, previous_url, headers, _ = api
    drill = load_drill(bundled=True)
    drill.operator = "Alternative operator"
    drill.count_site = "WH-32"
    drill.fire_site = "WH-44"
    drill.sites[1].id = drill.count_site
    drill.sites[3].id = drill.fire_site
    drill.sites[0].id = "WH-91"
    drill.sites[0].capacity = 150
    drill.backlog_limit = 60
    drill.orders.urgent, drill.orders.express, drill.orders.standard = 165, 95, 50
    drill.stock[0].unit_cost += 100
    # The second confirmation now comes after the alarm. Keep the goods in exposure.
    drill.alarm = "10:09"
    file = tmp_path / "alternative.json"
    file.write_text(drill.model_dump_json(), encoding="utf-8")
    monkeypatch.setenv("WAREHOUSE_DRILL_FILE", str(file))
    run = client.post("/api/warehouse/runs", headers=headers).json()
    url = "/api/warehouse/runs/" + run["id"]
    assert run["exercise"]["demand"] == 310 and run["sites"][3]["value"] == 830000
    assert "drill" not in run
    file.write_text("{}", encoding="utf-8")
    assert client.post("/api/warehouse/runs", headers=headers).status_code == 422
    assert client.get(previous_url, headers=headers).json()["exercise"]["demand"] == 300
    assert client.get(url, headers=headers).json() == run

    review = client.post(url, headers=headers, json={"action": "investigate", "revision": 1}).json()
    assert review["timeline"][-1]["title"] == "WH-32 stock reviewed"
    opened = client.post(url, headers=headers, json={"action": "incident", "revision": 2}).json()
    case = opened["incident"]
    assert case["site"] == "WH-44" and case["disputed"] == ["SHP-88"]
    assert (case["original"], case["value"]) == (830000, 768000)
    assert case["days"] == 2 and case["uncovered"] == 30
    assert case["service"] == {"urgent": 165, "express": 95, "standard": 20}
    query = {"run_id": run["id"], "revision": 3}
    preview = client.post("/api/warehouse/interpret", headers=headers,
                          json={**query, "text": "Limit WH-91 to 130"}).json()
    assert preview == {"site": "WH-91", "slots": 130, "provider": "rules"}
    revised = client.post(url, headers=headers, json={"action": "replan", "revision": 3,
                          "capacities": {**case["caps"], "WH-91": 130}}).json()
    assert revised["incident"]["days"] == pytest.approx(1.2)
    saved = client.post(url, headers=headers, json={"action": "approve", "revision": 4}).json()
    assert "WH-44" in saved["drafts"][0]["message"]
    assert saved["incident"]["service"] == revised["incident"]["service"]


def test_demand_below_capacity_and_empty_standard_queue(api, monkeypatch, tmp_path):
    c, _, h, _ = api
    drill = load_drill(bundled=True)
    drill.orders.express = drill.orders.standard = 0
    file = tmp_path / "low.json"
    file.write_text(drill.model_dump_json(), encoding="utf-8")
    monkeypatch.setenv("WAREHOUSE_DRILL_FILE", str(file))
    run = c.post("/api/warehouse/runs", headers=h).json()
    url = "/api/warehouse/runs/" + run["id"]
    case = c.post(url, headers=h, json={"action": "incident", "revision": 1}).json()["incident"]
    assert case["days"] is None and sum(case["allocation"].values()) == drill.demand
    assert case["service"] == drill.orders.model_dump()
    answer = c.post("/api/warehouse/interpret", headers=h, json={
        "text": "How long until backlog?", "run_id": run["id"], "revision": 2,
    }).json()
    assert "no backlog growth" in answer["answer"] and answer["provider"] == "records"
    approved = c.post(url, headers=h, json={"action": "approve", "revision": 2}).json()
    assert all("Escalate" not in task for task in approved["tasks"])


def test_missing_provider_is_distinct_from_mock(api, monkeypatch):
    c, url, h, _ = api
    msg = {"text": "Limit WH-01 to 40"}
    assert c.post("/api/warehouse/interpret", headers=h, json=msg).json()["provider"] == "rules"
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    for key in ("GEMINI_API_KEYS", "GEMINI_API_KEY", "CLOUD_API_KEY"):
        monkeypatch.setenv(key, "")
    preview = c.post("/api/warehouse/interpret", headers=h, json=msg).json()
    assert preview == {"site": "WH-01", "slots": 40, "provider": "fallback", "reason": "unavailable"}
    run = c.post(url, headers=h, json={"action": "incident", "revision": 1}).json()
    decisions = [a for a in run["timeline"][-1]["agents"] if a["source"] != "tool"]
    assert len(decisions) == 4
    assert all(a["source"] == "fallback" and a["reason"] == "unavailable" for a in decisions)


def test_ambiguous_confirmation_and_bad_drill_do_not_release_goods():
    from backend.app.warehouse.scenario import Drill
    drill = load_drill(bundled=True)
    drill.confirmations[1].proof = drill.confirmations[0].proof
    case = exposure(drill)
    assert case["value"] == case["original"] and len(case["disputed"]) == 2
    broken = drill.model_dump()
    broken["sites"][3]["capacity"] = 50
    with pytest.raises(ValueError, match="restricted site"):
        Drill.model_validate(broken)


def test_twin_legacy_records_and_location_validation():
    from backend.app.warehouse.scenario import Drill

    legacy = "\n".join(row.rsplit(",", 1)[0] for row in SAMPLE.splitlines())
    old = parse_csv(legacy)
    assert all("location" not in r for r in old)
    assert reconcile(old) == reconcile(parse_csv(SAMPLE))
    for text in [SAMPLE.replace("C-03-04", "../unsafe"), SAMPLE.replace("1000,,", "1000,,B-01-02")]:
        with pytest.raises(ValueError):
            parse_csv(text)
    v = load_drill(bundled=True).model_dump()
    v["stock"][1]["location"] = v["stock"][0]["location"]
    with pytest.raises(ValueError, match="storage bin"):
        Drill.model_validate(v)
    for item in v["stock"]:
        item.pop("location")
    v.pop("alarm_zone")
    assert all("location" not in r for r in exposure(Drill.model_validate(v))["stock"])


def test_twin_reads_committed_locations_and_agent_priorities(api):
    client, url, h, _ = api
    original = client.get(url, headers=h).json()
    assert original["exercise"]["opening_stock"][0]["location"] == "A-01-01"
    csv = SAMPLE.replace("QC-01-02", "REVIEW-X9-07").replace("1050", "1049")

    def send(action, rev, **kwargs):
        response = client.post(url, headers=h, json=dict(action=action, revision=rev, **kwargs))
        assert response.status_code == 200
        return response.json()

    send("import", 1, csv=csv)
    count = send("investigate", 2)
    stages = count["timeline"][-1]["agents"]
    assert stages[1]["action"] == "quality" and stages[1]["locations"] == ["REVIEW-X9-07"]
    assert stages[2]["locations"] == ["C-03-04"]
    assert count["stock"]["remaining"] == 6
    incident = send("incident", 3)
    assert incident["incident"]["stock"][0]["remaining"] == 80
    assert incident["timeline"][-1]["agents"][2]["locations"][0] == "A-02-01"
    approved = send("approve", 4)
    assert approved["timeline"][-1]["agents"][-1]["locations"] == ["B-01-02", "B-02-01"]
    assert client.get(url, headers=h).json() == approved


def test_legacy_incident_reloads_without_adding_new_bins():
    from backend.app.routers.warehouse import drill_for

    drill = load_drill(bundled=True)
    for row in drill.stock:
        row.location = None
    old = exposure(drill)
    snapshot = {"incident": old}
    restored = drill_for(snapshot)
    assert restored.alarm_zone is None and exposure(restored) == old
    assert "drill" not in snapshot


def test_site_metadata_and_legacy_drills_validate(api):
    from backend.app.warehouse.scenario import Drill

    expected = {
        "WH-01": ("Mainland Dubai", "Electronics / General"),
        "WH-02": ("Mainland Dubai", "Electronics / General"),
        "WH-03": ("Mainland Dubai", "Electronics / General"),
        "WH-04": ("Mainland Dubai", "Electronics / General"),
        "WH-05": ("Free Zone (JAFZA)", "Electronics / General"),
        "WH-06": ("Mainland Dubai", "Cold-Partition"),
        "WH-07": ("Mainland Dubai", "Electronics / General"),
        "WH-08": ("Mainland Dubai", "Bulk Containment"),
        "WH-09": ("Mainland Dubai", "Electronics / General"),
        "WH-10": ("Free Zone (JAFZA)", "Electronics / General"),
    }
    drill = load_drill(bundled=True)
    assert {s.id: (s.jurisdiction, s.storage_class) for s in drill.sites} == expected
    assert {s["id"]: (s["jurisdiction"], s["storage_class"]) for s in drill.summary()["sites"]} == expected

    client, url, headers, _ = api
    api_sites = client.get(url, headers=headers).json()["sites"]
    assert {s["id"]: (s["jurisdiction"], s["storage_class"]) for s in api_sites} == expected

    legacy = drill.model_dump()
    for site in legacy["sites"]:
        site.pop("jurisdiction")
        site.pop("storage_class")
    parsed_legacy = Drill.model_validate(legacy)
    assert all(s.jurisdiction is None and s.storage_class is None for s in parsed_legacy.sites)
    assert all("jurisdiction" not in s and "storage_class" not in s for s in parsed_legacy.summary()["sites"])

    extra = drill.model_dump()
    extra["sites"][0]["unexpected"] = "nope"
    with pytest.raises(ValueError):
        Drill.model_validate(extra)
    empty = drill.model_dump()
    empty["sites"][0]["jurisdiction"] = "   "
    with pytest.raises(ValueError):
        Drill.model_validate(empty)

def test_hazards_are_read_only_and_check_physical_constraints(api):
    c, url, h, auth = api
    before = c.get(url, headers=h).json()
    caps = {s["id"]: s["capacity"] for s in before["sites"] if s["capacity"]}
    for hazard, gap in {"fire": 80, "power": 170, "flood": 155, "dust": 168,
                        "heat": 124, "quake": 135, "infrastructure": 155}.items():
        result = c.post(url+"/simulate", headers=h, json=dict(
            revision=1, hazard=hazard, capacities=caps, days=3, backlog=10)).json()
        assert result["uncovered"] == gap
        assert result["projected_backlog"] == 10 + gap * 3
    assert before == c.get(url, headers=h).json()
    assert c.get(url+"/schedule?owner=Client%20A", headers=auth("OBSERVER")).status_code == 403


def test_pause_reject_reapprove_and_protect_completed_work(api):
    c, url, h, auth = api
    def send(action, rev, status=200, **data):
        result = c.post(url, headers=h, json=dict(action=action, revision=rev, **data))
        assert result.status_code == status, result.text
        return result.json()
    start = send("incident", 1, hazard="fire")
    send("reject", 2, 422)
    send("reject", 2, reason="Check dispatch times")
    send("approve", 3, 422)
    send("replan", 3, reason="New review")
    send("approve", 4, request_id="click")
    send("approve", 4, 409, request_id="click")
    send("complete", 5, 422, site="WH-01", receipt=" Pending ")
    receipt = send("complete", 5, site="WH-01", receipt="POD-100")
    send("complete", 6, 422, site="WH-07", receipt="pod-100")
    assert receipt["completed"] == {"WH-01": 90}
    send("complete", 6, 422, site="WH-01", receipt="POD-101")
    warning = dict(site="WH-05", kind="access", reference="GATE-2")
    paused = send("hold", 6, warning=warning)
    assert not paused["tasks"] and not paused["drafts"] and not paused["incident"]["approved"]
    assert paused["incident"]["uncovered"] == 155
    send("replan", 7, 422, site="WH-05", evidence=start["proofs"]["WH-05"], reason="Old evidence")
    updated = send("replan", 7, reason="Check alternatives")
    assert updated["followup"]
    approved = send("approve", 8)
    assert all("WH-01" not in t and "WH-05" not in t for t in approved["tasks"])
    assert approved["completed"] == {"WH-01": 90}
    revised = send("replan", 9, reason="Power failed", hazard="power")
    assert revised["incident"]["allocation"]["WH-01"] == 90
    assert revised["incident"]["checks"]["WH-01"]["limit"] == 0
    assert not revised["tasks"]
    schedule = c.get(url+"/schedule", params={"owner":"Client A"}, headers=h).json()
    assert {s["sku"] for s in schedule["items"]} == {"LP-01", "PH-07"}
    assert "Client B" not in str(schedule)
    from backend.app.db.session import get_session_factory
    from backend.app.db.models import WarehouseEvent
    with get_session_factory()() as db:
        event = db.get(WarehouseEvent, (start["id"], 5))
        assert event.payload["incident"]["approved"]


def test_matching_fact_key_for_another_action_cannot_support_decision(api, monkeypatch):
    from types import SimpleNamespace
    from backend.app.warehouse import intelligence

    async def mismatched(*args):
        return {"action": "quality", "evidence": "unresolved_units"}, "test", ""

    monkeypatch.setattr(intelligence, "get_settings", lambda: SimpleNamespace(llm_provider="ollama"))
    monkeypatch.setattr(intelligence, "predict", mismatched)
    c, url, h, _ = api
    result = c.post(url, headers=h, json=dict(action="investigate", revision=1)).json()
    decision = result["timeline"][-1]["agents"][1]
    assert decision["source"] == "fallback" and decision["reason"] == "invalid_choice"
    assert decision["evidence"] == "held_units"


def test_proofs_fail_closed():
    from copy import deepcopy
    from datetime import timedelta
    from backend.app.warehouse.continuity import assess, now
    drill = load_drill(bundled=True)
    state = fresh()
    for field in ("customs", "capacity", "permission", "transport", "route", "observed", "expires"):
        copy = deepcopy(state)
        del copy["proofs"]["WH-05"][field]
        assert assess(drill, copy, "fire")["WH-05"]["limit"] == 0
    for field, value in {"quality": None, "owner": "wrong", "ownership": None, "count": None,
                         "units": 10, "lot": "DS-1", "sku": "bad"}.items():
        copy = deepcopy(state)
        copy["proofs"]["WH-05"]["lots"][0][field] = value
        assert assess(drill, copy, "fire")["WH-05"]["limit"] == 0
    assert not any(x["limit"] for x in assess(drill, state, "fire", now()+timedelta(days=2)).values())


def test_expired_plan_cannot_create_or_finish_tasks(api, monkeypatch):
    from datetime import timedelta
    from backend.app.warehouse import continuity

    c, url, h, _ = api
    c.post(url, headers=h, json={"action":"incident","revision":1})
    c.post(url, headers=h, json={"action":"approve","revision":2})
    tomorrow = continuity.now() + timedelta(days=2)
    monkeypatch.setattr(continuity, "now", lambda: tomorrow)
    paused = c.get(url, headers=h).json()
    assert paused["incident"]["paused"] and not paused["tasks"]
    assert c.post(url,headers=h,json=dict(action="complete", revision=3, site="WH-01",
                                          receipt="POD-LATE")).status_code == 422
    revised = c.post(url,headers=h,json=dict(action="replan", revision=3, reason="Expired")).json()
    assert revised["incident"]["uncovered"] == 300
    recovery = next(a for a in revised["timeline"][-1]["agents"] if a["agent"] == "Risk & Recovery")
    assert recovery["source"] == "tool" and "No eligible" in recovery["message"]
    assert c.post(url,headers=h,json=dict(action="approve", revision=4)).status_code == 422


def test_compound_incident_review_and_tenant_addon(api, monkeypatch):
    from datetime import timedelta
    from backend.app.warehouse.continuity import now

    c, url, h, _ = api
    monkeypatch.setenv("WAREHOUSE_TWIN_TENANTS","other")
    run = c.post(url, headers=h, json=dict(action="incident", hazard="flood",revision=1)).json()
    assert not run["twin_enabled"] and run["incident"]["allocation"]["WH-05"] == 0
    monkeypatch.setenv("WAREHOUSE_TWIN_TENANTS","operator,other")
    assert c.get(url,headers=h).json()["twin_enabled"]
    revised = c.post(url,headers=h,json=dict(action="replan", hazard="power", revision=2, reason="Grid failure")).json()
    assert revised["active_hazards"] == ["flood","power"]
    assert revised["incident"]["allocation"] == {"WH-01":0,"WH-05":0,"WH-07":55}
    c.post(url,headers=h,json=dict(action="hold",revision=3,
           warning=dict(site="WH-07",kind="stock",reference="R-1"))).raise_for_status()
    proof = run["proofs"]["WH-07"]
    proof.update(source="R-2",observed=now().isoformat(),expires=(now()+timedelta(hours=1)).isoformat())
    data=dict(action="replan",revision=4,site="WH-07",reason="Counted again",evidence=proof)
    proof["permission"] = "unknown"
    assert c.post(url,headers=h,json=data).status_code == 422
    proof["permission"] = "ACCESS-7"
    proof["source"] = "r-1"
    assert c.post(url,headers=h,json=data).status_code == 422
    proof["source"] = "R-2"
    cleared = c.post(url,headers=h,json=data).json()
    assert cleared["warnings"] == [] and not cleared["incident"]["approved"]
    assert cleared["incident"]["allocation"]["WH-07"] == 55


def test_client_tokens_cannot_read_workspaces_or_other_schedules(api,monkeypatch):
    import jwt
    from backend.app.config import get_settings
    c, url, h, _ = api
    c.post(url, headers=h, json=dict(action="incident",revision=1)).raise_for_status()
    cfg = get_settings()
    claims = jwt.decode(h["Authorization"].split()[1],cfg.jwt_secret_key,algorithms=["HS256"])
    claims["client_scope"] = "Client A"
    token = jwt.encode(claims,cfg.jwt_secret_key,algorithm="HS256")
    scoped = {"Authorization": "Bearer "+token}
    assert c.get(url,headers=scoped).status_code == 403
    assert c.post(url,headers=scoped,json=dict(action="approve",revision=2)).status_code == 403
    assert c.get(url+"/schedule",headers=scoped,params={"owner":"Client B"}).status_code == 403
    assert c.get(url+"/schedule",headers=scoped).json()["owner"] == "Client A"
    monkeypatch.setenv("ENABLE_DEMO_AUTH","false")
    assert c.get(url,headers=h).status_code == 403
    assert c.get(url+"/schedule",headers=scoped).status_code == 403


def test_network_value_comes_from_inventory_lines():
    drill = load_drill(bundled=True)
    summary = drill.summary()
    assert sum(site["value"] for site in summary["sites"]) == 7324000
    for site in summary["sites"]:
        lines = summary["exercise"]["opening_stock"] if site["id"] == drill.fire_site else site["inventory"]
        assert sum(row["units"]*row["unit_cost"] for row in lines) == site["value"]


def test_order_book_requires_whole_baskets_and_prices_the_actual_assignments(api):
    c, url, h, _ = api
    book = c.get(url, headers=h).json()["book"]
    first, last = book["orders"][0], book["orders"][-1]
    book["orders"] = [first, last, {**first, "id": "blocked", "items": [
        dict(sku="PH-07", owner="Other business", units=1)]}]
    book["rates"]["WH-05"] = dict(transport=1, handling_per_unit=2)
    assert c.post("/api/warehouse/runs", json={"book": book}, headers=h).status_code == 403
    token = c.post("/api/warehouse/demo-owner", headers=h).json()["token"]
    h = {"Authorization": "Bearer " + token}
    run = c.post("/api/warehouse/runs", json={"book": book}, headers=h).json()
    assert run["exercise"]["demand"] == 3
    new = "/api/warehouse/runs/" + run["id"]
    case = c.post(new, json=dict(action="incident", revision=1), headers=h).json()["incident"]
    assert case["assignments"] == {first["id"]: "WH-05", last["id"]: "WH-05"}
    f = case["finances"]["deadline"]
    assert f["recovery"] == 10 and f["delayed"] == first["revenue"]
    assert f["net"] == 360 + 530 - 210 - 310 + 55 + 10 - 10
    assert case["uncovered"] == 1 and f["service"]["urgent"] == 1
    book["orders"].append(first)
    assert c.post("/api/warehouse/runs", json={"book": book}, headers=h).status_code == 422


def test_plan_change_preserves_delivered_ids_and_blocks_duplicate_receipts(api):
    c, url, h, _ = api
    def command(action, revision, **fields):
        res = c.post(url, json=dict(action=action, revision=revision, **fields), headers=h)
        assert res.status_code == 200, res.text[:120]
        return res.json()
    plan = command("incident", 1)["incident"]
    balanced = command("replan", 2, reason="Review costs", policy="balanced")["incident"]
    assert balanced["policy"] == "balanced" and balanced["finances"]["balanced"]["net"] != plan["finances"]["deadline"]["net"]
    command("approve", 3)
    done = command("complete", 4, site="WH-05", receipt="POD-27")["fulfilled"]
    assert len(done) == 75
    revised = command("replan", 5, hazard="flood", reason="Gate blocked")
    assert done.items() <= revised["incident"]["assignments"].items()
    assert revised["incident"]["allocation"]["WH-05"] == 75
    assert not revised["incident"]["approved"]
    command("approve", 6)


def test_restricted_staff_cannot_open_internal_data(api):
    c, url, h, auth = api
    for scope in ("WH-05", "audit"):
        endpoint = url+"/preview-role?scope="+scope
        assert c.post(endpoint, headers=auth("OBSERVER")).status_code == 403
        token = c.post(endpoint, headers=h).json()["token"]
        signed = {"Authorization": "Bearer "+token}
        response = c.get(url+"/restricted", headers=signed)
        assert response.status_code == 200
        assert "rates" not in response.text and "WH-01" not in response.text
        assert c.get(url, headers=signed).status_code == 403
        assert c.get(url+"/schedule?owner=Client%20A", headers=signed).status_code == 403
        assert c.post(url, headers=signed, json=dict(action="incident", revision=1)).status_code == 403


def template_rows(c, url, h, rev):
    import csv
    import io
    res = c.get(url + "/inventory-template", headers=h, params={"revision": rev})
    res.raise_for_status()
    return list(csv.reader(io.StringIO(res.json()["csv"])))


def encode_rows(rows):
    import csv
    import io
    buf = io.StringIO()
    csv.writer(buf).writerows(rows)
    return buf.getvalue()


def test_network_count_replans_preserving_delivery_and_data_boundaries(api, monkeypatch):
    from types import SimpleNamespace
    from backend.app.warehouse import intelligence
    c, url, h, auth = api

    def send(action, rev, **kw):
        response = c.post(url, headers=h, json=dict(action=action, revision=rev, **kw))
        assert response.status_code == 200, response.text[:300]
        return response.json()

    send("incident", 1)
    send("approve", 2)
    done = send("complete", 3, site="WH-07", receipt="DEL-1")
    rows = template_rows(c, url, h, 4)
    rows[1][4] = "80"
    rows[1][7] = "PRIVATE-CSV"
    seen = []

    async def model(cfg, schema, prompt, deadline):
        payload = json.loads(prompt[-1][1])
        seen.append(payload)
        key = "balanced" if "balanced" in payload["choices"] else "reserves"
        assert "inventory" in payload["evidence_by_action"][key]
        return {"action": key, "evidence": "inventory"}, "controlled", ""

    monkeypatch.setattr(intelligence, "get_settings", lambda: SimpleNamespace(llm_provider="ollama"))
    monkeypatch.setattr(intelligence, "predict", model)
    body = dict(action="import", revision=4, csv=encode_rows(rows), request_id="file-1")
    assert c.post(url, headers=auth("OBSERVER"), json=body).status_code == 403
    assert c.get(url + "/inventory-template?revision=4", headers=auth("OBSERVER")).status_code == 403
    updated = send("import", 4, csv=body["csv"], request_id="file-1")
    assert len(seen) == 2 and all(p["facts"]["inventory"]["eligible_limits"][0] == 70 for p in seen)
    assert not any(s in str(seen) for s in ("PRIVATE-CSV", "Client A", "PH-07"))
    assert updated["revision"] == 6 and not updated["tasks"] and not updated["drafts"]
    assert updated["fulfilled"] == done["fulfilled"]
    assert updated["stock"] == done["stock"]
    plan = updated["incident"]
    assert plan["version"] == 2 and not plan["approved"]
    assert plan["allocation"] == {"WH-01": 70, "WH-05": 75, "WH-07": 55}
    assert plan["finances"]["balanced"]["count"] == 200
    assert plan["policy"] == "balanced" and plan["uncovered"] == 100
    assert c.post(url, headers=h, json=body).status_code == 409
    assert c.post(url, headers=h, json={**body, "revision": 6}).status_code == 409
    assert c.post(url, headers=h, json=dict(action="complete", revision=6, site="WH-01", receipt="DEL-2")).status_code == 422
    monkeypatch.setattr(intelligence, "get_settings", lambda: SimpleNamespace(llm_provider="mock"))
    send("approve", 6)
    assert send("complete", 7, site="WH-01", receipt="DEL-2")["completed"]["WH-01"] == 70


def test_network_atomic_rejection_and_future_incident(api):
    from copy import deepcopy
    c, url, h, _ = api
    before = c.get(url, headers=h).json()
    rows = template_rows(c, url, h, 1)
    rows[1][4] = "50"
    def upload(records, revision=1):
        return c.post(url, headers=h, json=dict(revision=revision, action="import", csv=encode_rows(records)))
    for column, bad in enumerate(["WH-04", "other", "invalid", "different", "201", "-1", "500",
                                  rows[1][7], "2000-01-01T00:00:00Z"]):
        broken = deepcopy(rows)
        broken[2][column] = bad
        assert upload(broken).status_code == 422
    assert upload(rows+[rows[1]]).status_code == 422
    assert c.get(url, headers=h).json() == before
    saved = upload(rows).json()
    assert saved["incident"] is None
    assert upload(rows, 2).status_code == 422
    run = c.post(url, headers=h, json=dict(action="incident", revision=2)).json()
    assert run["incident"]["allocation"]["WH-01"] == 40
    same = upload(template_rows(c,url,h,3), 3).json()
    assert same["incident"] == run["incident"]


def test_targeted_ledger_dispute_blocks_backup(api):
    c, url, h, _ = api
    c.post(url, headers=h, json=dict(action="incident", revision=1)).raise_for_status()
    rows = template_rows(c,url,h,2)
    target = dict(site=rows[1][0], lot=rows[1][1], observed=rows[1][8], reference=rows[1][7])
    assert c.post(url, headers=h, json=dict(action="import", revision=2, target=target, csv=SAMPLE)).status_code == 422
    csv = SAMPLE.replace("HDP-11", rows[1][2])
    held = c.post(url, headers=h, json=dict(action="import", revision=2, target=target, csv=csv)).json()
    assert held["incident"]["allocation"][target["site"]] == 0 and held["warnings"]
    assert held["inventory_update"]["disputed"]
    assert held["incident"]["version"] == 2


def test_inventory_rebalances_the_same_orders_across_available_backups(api):
    c, url, h, _ = api
    book = c.get(url, headers=h).json()["book"]
    book["orders"] = book["orders"][:120]
    token = c.post("/api/warehouse/demo-owner", headers=h).json()["token"]
    h = {"Authorization": "Bearer " + token}
    run = c.post("/api/warehouse/runs", json={"book": book}, headers=h).json()
    url = "/api/warehouse/runs/" + run["id"]
    plan = c.post(url, headers=h, json=dict(action="incident", revision=1)).json()["incident"]
    assert plan["allocation"] == {"WH-01": 90, "WH-05": 30, "WH-07": 0}
    c.post(url, headers=h, json=dict(action="approve", revision=2)).raise_for_status()
    rows = template_rows(c, url, h, 3)
    rows[1][4] = "30"
    result = c.post(url, headers=h, json=dict(action="import", revision=3, csv=encode_rows(rows[:2]))).json()
    revised = result["incident"]
    assert not revised["approved"] and not revised["uncovered"]
    assert revised["allocation"] == {"WH-01": 20, "WH-05": 75, "WH-07": 25}
    assert set(revised["assignments"]) == set(plan["assignments"])
    assert revised["finances"]["deadline"]["recovery"] != plan["finances"]["deadline"]["recovery"]


def test_interrupted_inventory_replan_stops_old_work_until_retry(api, monkeypatch):
    c, url, h, _ = api
    c.post(url, headers=h, json=dict(action="incident", revision=1)).raise_for_status()
    c.post(url, headers=h, json=dict(action="approve", revision=2)).raise_for_status()
    sample = c.get(url + "/inventory-template?revision=3&example=true", headers=h).json()["csv"]

    async def interrupt(*args, **kwargs):
        raise ValueError("Replan interrupted")

    with monkeypatch.context() as patch:
        patch.setattr("backend.app.warehouse.workflow.choose", interrupt)
        response = c.post(url, headers=h, json=dict(action="import", revision=3, csv=sample))
        assert response.status_code == 422 and "interrupted" in response.text
    saved = c.get(url, headers=h).json()
    assert saved["revision"] == 4 and saved["incident"]["inventory_pending"]
    assert saved["incident"]["paused"] and not saved["incident"]["approved"]
    assert not saved["tasks"] and not saved["incident"]["assignments"]
    assert c.post(url, headers=h, json=dict(action="approve", revision=4)).status_code == 422
    retry = c.post(url, headers=h, json=dict(action="replan", revision=4, reason="Retry stock check")).json()
    assert retry["incident"]["uncovered"] == 125 and not retry["incident"]["approved"]
