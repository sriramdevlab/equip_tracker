"""Read-only integration check with the running demo and local Ollama."""
import time
import httpx

with httpx.Client(base_url="http://127.0.0.1:5173/api/", timeout=260) as client:
    for _ in range(90):
        status = client.get("ollama").raise_for_status().json()
        if status["state"] == "ready":
            break
        time.sleep(3)
    print(status, flush=True)
    assert status["state"] == "ready"
    path = "plant-1/cnc-003/"
    for route, body in [
        ("life", {"component":"Spindle bearing", "question":"Explain why the bearing wears faster. Use two short sentences."}),
        ("ask", {"question":"Summarize the current CNC-003 alerts in two sentences."}),
    ]:
        result = client.post(path+route, json=body).raise_for_status().json()
        print(route, result, flush=True)
        assert result.get("source") == "Ollama" or result.get("answer","").startswith("Ollama · ")
