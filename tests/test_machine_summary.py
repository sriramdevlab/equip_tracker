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
