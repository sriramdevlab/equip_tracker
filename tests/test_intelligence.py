import json
import time

import pytest
from fastapi.testclient import TestClient

from backend import intelligence as lab
from backend.main import app, store, ingest
from simulator import run


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "url", None)
    monkeypatch.setattr(store, "db", str(tmp_path / "twin.db"))
    with store.connection() as db:
        db.execute(
            "create table monitoring(tenant,factory,machine,kind,id,ts,body,primary key(tenant,factory,machine,kind,id))"
        )
    c = TestClient(app)
    assert c.get("/api/intelligence/profiles").status_code == 401
    assert c.post("/api/intelligence/assess", json={}).status_code == 401
    credentials = dict(email="lab@example.test", password="test-only-login")
    assert c.post("/api/setup", json=credentials).is_success
    c.headers["Authorization"] = (
        "Bearer " + c.post("/api/login", json=credentials).json()["token"]
    )
    return c


def test_life_scenario(api):
    path = "/api/intelligence/assess"
    base = dict(scenario="normal", asof=1700000000, replacement=100000)
    normal = api.post(path, json=base).json()
    assert normal["observed"] == 600
    assert normal["parts"][0]["projected"] == 5400
    assert normal["days"] == 675
    assert normal["value"] == pytest.approx(19800)
    heavy = api.post(path, json={**base, "scenario": "heavy"}).json()
    severe = api.post(path, json={**base, "scenario": "degraded"}).json()
    assert severe["anomaly"] and severe["parts"][0]["rate"] == pytest.approx(2.1)
    assert severe["days"] < heavy["days"] < normal["days"]
    assert severe["parts"][1]["exposure"] == 1
    assert api.post(path, json={**base, "daily": 16}).json()["days"] == 337.5
    assert api.post(path, json={"daily": 25}).status_code == 422
    assert not store.read("demo", "telemetry")


def test_versioned_profiles_and_manual(api, monkeypatch):
    path = "/api/intelligence/profiles"
    p = api.get(path).json()[0]["profile"]
    assert api.post(path, json=p).status_code == 409
    p.update(key="press", unit="cycles")
    assert api.post(path, json=p).json()["version"] == 1
    p["components"][0]["used"] = 20000
    assert api.post(path, json=p).json()["version"] == 2
    for version, days in ((1, 54), (2, 0)):
        result = api.post(
            "/api/intelligence/assess",
            json=dict(key="press", version=version, daily=100, scenario="normal"),
        )
        assert result.json()["days"] == days
    p["components"][0]["metric"] = "missing"
    assert api.post(path, json=p).status_code == 422
    monkeypatch.setattr(lab.ollama, "chat", lambda *a, **kw: {"content": "[1,1]"})
    evidence = api.post(
        "/api/intelligence/extract", json={"text": "Load 40 kN\nSpeed 10 rpm"}
    ).json()
    assert evidence["evidence"] == ["Speed 10 rpm"]


def test_registered_feed(api, monkeypatch):
    monkeypatch.setattr(run, "kind", "haas-vf2")
    monkeypatch.setenv("SCENARIO", "degraded")
    now = int(time.time())
    name, sample = run.sample(1, now)
    req = dict(scenario="mqtt", factory="lab", machine=name)
    path = "/api/intelligence/assess"
    assert api.post(path, json=req).status_code == 404
    assert api.post(
        "/api/devices",
        json=dict(
            factory="lab",
            machine=name,
            profile=sample["machine_type"],
            device_id=sample["device_id"],
        ),
    ).is_success
    topic = f"industrial/v1/demo/lab/{name}/telemetry"
    for age in range(100, 0, -5):
        ingest(topic, json.dumps(run.sample(1, now - age)[1]))
    assert api.post(path, json=req).json()["parts"][0]["rate"] == pytest.approx(2.1)
    sample["metrics"].pop("power_kw")
    ingest(topic, json.dumps(sample))
    assert api.post(path, json=req).status_code == 422
    assert api.post(path, json={**req, "machine": "unknown"}).status_code == 404


def test_censoring_and_sales():
    from backend.evidence import survival, comparable_sales

    cohort = [
        lab.Lifetime(age=a, failed=f)
        for a, f in [(3, True), (7, False), (8, True), (10, False), (10, True)]
    ]
    # Earlier failures excluded. One censor before the first observed failure.
    outcome = survival(cohort, 5, 9)
    assert outcome["count"] == 4 and outcome["events"] == 2
    assert outcome["through"] == pytest.approx(2 / 3)
    assert outcome["median_left"] == 5
    assert survival(cohort, 5, 11) is None
    sales = [
        lab.Sale(remaining_fraction=f, price_inr=v)
        for f, v in [(0.2, 100), (0.25, 140), (0.4, 160), (0.9, 400)]
    ]
    assert comparable_sales(sales, 0.3)["median"] == 140
    assert comparable_sales(sales, 0.8) is None


def test_answer_keeps_exposure_even_when_model_only_selects_life(api, monkeypatch):
    monkeypatch.setattr(lab.ollama, "chat", lambda *a, **kw: {"content": '["life"]'})
    result = api.post(
        "/api/intelligence/assess",
        json={"scenario": "degraded", "question": "What wears first and why?"},
    ).json()["answer"]
    assert result["source"] == "Axon AI Engine"
    assert result["answer"].count("Spindle bearing") == 1
    assert "above 5 mm/s for 100%" in result["answer"]
    assert "2.10×" in result["answer"]
