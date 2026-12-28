import json
from copy import deepcopy

import pytest

from backend import analytics, runtime, store


@pytest.fixture
def series(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "url", None)
    monkeypatch.setattr(store, "db", str(tmp_path / "series.db"))
    store.init_sqlite()
    key = ("demo", "plant", "machine")
    rows = []
    for i in range(5300):
        ts = 10000 + i * 5 + (100 if i > 700 else 0)
        sample = dict(timestamp=ts, state="idle" if i % 1600 == 100 else "running",
                      metrics={"v": 8, "other": i})
        rows.append((*key, "telemetry", str(i), ts, json.dumps(sample)))
    with store.connection() as db:
        db.executemany("insert into monitoring values(?,?,?,?,?,?,?)", rows)
    return key


RULE = dict(name="Bearing", metric="v", threshold=5, duration=1100,
            used=3, rated=1000, factor=2, warn=10, since=13000)


def compare(key, rules, sensors=None, start=None):
    full = runtime.filter_channels(store.samples(*key), sensors)
    expected = analytics.analyse(full, deepcopy(rules), {})
    lease = sum(max(0, b["timestamp"] - max(a["timestamp"], start))
                for a, b in zip(full, full[1:]) if a["state"] == "running"
                and b["timestamp"]-a["timestamp"] <= 20) if start is not None else 0
    tail, totals = runtime.window(*key, rules, sensors, start)
    assert 240 <= len(tail) < 850
    assert tail[-240:] == full[-240:]
    actual = analytics.analyse(tail, deepcopy(rules), {}, totals, start)
    assert actual == expected
    assert totals["lease"] == lease


def test_lifetime_totals_survive_refresh_and_config_changes(series):
    for _ in range(2):
        compare(series, [RULE], start=13622)
        compare(series, [])
    compare(series, [RULE], {"other"}, 18030)
    compare(series, [{**RULE, "factor": 3}], start=25000)
    with store.connection() as db:
        assert db.execute("select count(*) from runtime_prefix").fetchone()[0] == 2


def test_late_samples_and_tail_changes(series):
    compare(series, [RULE])
    store.put(*series, "telemetry", dict(timestamp=15002, state="idle", metrics={}), "late", 15002)
    with store.connection() as db:
        assert db.execute("select count(*) from runtime_prefix").fetchone()[0] == 0
    compare(series, [RULE])
    store.put(*series, "telemetry", dict(timestamp=36700, state="running", metrics={"v": 2}), "new", 36700)
    compare(series, [RULE])
    with store.connection() as db:
        db.execute("delete from monitoring where ts>35000")
    compare(series, [RULE])


def test_metadata_ties_are_stable(series):
    for machine in ["b", "a"]:
        store.put("demo", "plant", machine, "device", {}, "registration", 101)
    assert [r["machine"] for r in store.records("demo","device")] == ["a","b"]


def test_concurrent_requests_fit_the_same_window_once(monkeypatch):
    import time
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    fits = []
    ready = Barrier(2)

    class Model:
        def fit(self, data):
            fits.append(data)
            time.sleep(.05)
            return self

        def predict(self, data):
            return [1]

    monkeypatch.setattr(analytics, "IsolationForest", lambda **kw: Model())
    rows = tuple((i, 10) for i in range(40))

    def request():
        ready.wait(timeout=5)
        return analytics.unusual(rows)

    analytics._fit.cache_clear()
    try:
        with ThreadPoolExecutor(2) as pool:
            jobs = [pool.submit(request) for _ in range(2)]
            assert [j.result() for j in jobs] == [False, False]
        assert len(fits) == 1
        analytics.unusual(rows + ((40, 10),))
        assert len(fits) == 2
    finally:
        analytics._fit.cache_clear()
