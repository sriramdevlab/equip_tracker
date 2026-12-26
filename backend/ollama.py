import os
import httpx

URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
MODEL = os.getenv("OLLAMA_MODEL", "llama3.2")


def status():
    try:
        response = httpx.get(URL + "/api/tags", timeout=3).raise_for_status()
        models = {item["name"] for item in response.json()["models"]}
        ready = MODEL in models or MODEL + ":latest" in models
        state = "ready" if ready else "model missing"
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        state = "offline"
    return {"model": MODEL, "state": state}


def chat(client, messages, tools=None, schema=None):
    payload = dict(model=MODEL, stream=False, messages=messages,
                   options=dict(temperature=0, num_ctx=4096, num_predict=350))
    if MODEL.startswith("qwen3"):
        payload["think"] = False
    if schema:
        payload["format"] = schema
    if tools:
        payload["tools"] = tools
    return client.post(URL+"/api/chat", json=payload).raise_for_status().json()["message"]
