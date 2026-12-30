from backend.machine_summary import summary, clean_reply


def test_report():
    data = dict(machine="Haas VF2-001", state="running", run=270137, idle=0,
                utilization=100, lease_seconds=0, metrics={"rpm":4000},
                alerts=["Unusual sensor pattern"], components=[
                    dict(name="Bearing", left=1234, projected_hours=None)])
    text = summary(data)
    assert "75 h 2 min" in text and "100%" in text and "1,234.0 equivalent hours" in text
    assert "lease" not in text and "seconds" not in text and "unconfirmed" in text
    data.update(state="offline", components=[], metrics={}, alerts=[], run=0)
    text = summary(data)
    assert "No sensor readings" in text and "No component" in text and "%" not in text


def test_brand():
    assert clean_reply("Ollama qwen3:0.6b", "qwen3:0.6b") == "Axon AI Engine Axon AI Engine"


def test_default_report_calls_engine_and_keeps_component_values(monkeypatch):
    import json
    from backend import main, ollama
    from backend.machine_summary import DEFAULT
    data = dict(machine="VF2", state="running", run=270137, idle=0, utilization=100,
                metrics={"rpm":4000}, lease_seconds=0, history=[], alerts=[],
                components=[dict(name="Bearing", left=80, projected_hours=60)])
    monkeypatch.setattr(main.store, "read", lambda *args: [{"body":{}}])
    monkeypatch.setattr(main.store, "archived", lambda *args: False)
    monkeypatch.setattr(main, "overview", lambda *args: data.copy())
    def chat(client, messages, schema):
        assert "75 h 2 min" in messages[1]["content"] and "lease_seconds" not in messages[1]["content"]
        return {"content": json.dumps(dict(overview="Running at 400:00 RPM. The machine is active.",
            alert_analysis="No current alerts.", next_steps="Review the bearing trend."))}
    monkeypatch.setattr(ollama, "chat", chat)
    def ask():
        return main.ask("f","m",main.Question(question=DEFAULT),("demo","id","admin"))["answer"]
    text = ask()
    assert "400:00" not in text and "The machine is active." in text and "Review the bearing trend." in text
    assert "60.0 operating hours" in text
    data["alerts"] = ["Unusual sensor pattern"]
    text = ask()
    assert "No current alerts" not in text and "Unusual sensor pattern" in text and "Sensor readings" in text
    monkeypatch.setattr(ollama, "chat", lambda *a, **kw: {"content":"{"})
    assert ask().startswith("Recorded data only.")
