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

    monkeypatch.setattr(warehouse, "get_settings", lambda: SimpleNamespace(llm_provider="ollama"))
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
            return {"action": "balanced" if "balanced" in keys else keys[-1],
                    "evidence": self.options["evidence"]["enum"][0]}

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
    assert len(seen) == 7 and len(saved["timeline"][-1]["agents"]) == 7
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
    assert len(decisions) == 2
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
    assert len(decisions) == 2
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
