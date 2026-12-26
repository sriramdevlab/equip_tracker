"""Scheduled condition snapshots. Model selection is limited to supported evidence."""
import json
import logging
import os
import time
import httpx
from . import store, ollama
from .portfolio import current, life

INTERVAL=max(60,int(os.getenv("REVIEW_INTERVAL_SECONDS","3600")))


def assess(t,device,overview):
    f,m=device["factory"],device["machine"]
    info=overview(t,device)
    asset=current(t,f,m,"asset")
    lease=current(t,f,m,"lease")
    snapshot=life(asset,info["run"],lease)
    facts={}
    if snapshot["remaining"] is None:
        facts["rating"]="Set the rated machine hours and opening meter to estimate residual life."
    else:
        facts["life"]=f'{snapshot["remaining"]:,} rated hours remain ({snapshot["percent"]}%).'
    if info["state"]=="offline":
        facts["offline"]="Offline. Verify the meter and recent activity before relying on recorded hours."
    if info["missing"]:
        facts["coverage"]="Missing readings for "+", ".join(info["missing"])+". Check sensor availability."
    if not info["metrics"]:
        facts["health"]="Condition cannot be scored without current sensor data."
    if info["alerts"]:
        facts["inspection"]="Review alerts before remarketing. "+", ".join(info["alerts"])
    parts=[dict(name=r["name"],percent=r["percent"],projected_hours=r["projected_hours"]) for r in info["components"]]
    if parts:
        weak=min(parts,key=lambda r:r["percent"])
        facts["component"]=f'Lowest component estimate is {weak["name"]} at {weak["percent"]}%.'
    if snapshot["at_buyback"] is not None:
        facts["forecast"]=f'Expected life at buyback is {snapshot["at_buyback"]:,} h assuming {lease["daily"]} hours per calendar day.'
    if lease.get("due"):
        facts["buyback"]="Review the service history and meter before buyback on "+lease["due"]+"."
    if lease.get("outcome")=="marketplace":
        facts["resale"]="Verify ownership, meter and inspection records before listing."
    source="Rules"
    priority=next((k for k in ["coverage","offline","inspection","rating"] if k in facts),next(iter(facts)))
    if len(facts)>1:
        try:
            with httpx.Client(timeout=60) as client:
                response=ollama.chat(client,[{"role":"user","content":
                    "Select the most important equipment inspection issue. Return its key. "+json.dumps(facts)}],
                    schema={"type":"object","properties":{"key":{"type":"string","enum":list(facts)}},"required":["key"]})
                selected=json.loads(response["content"])["key"]
                if selected in facts:
                    priority=selected
                    source="Ollama · "+ollama.MODEL
        except (httpx.HTTPError,ValueError,TypeError,KeyError):
            pass
    snapshot.update(source=source,priority=facts[priority],facts=list(facts.values()),components=parts,
                    health=info["health"],state=info["state"],due=lease.get("due"))
    store.put(t,f,m,"assessment",snapshot,id=str(time.time_ns()))
    return snapshot


def schedule(stop,overview):
    while not stop.is_set():
        try:
            tenants={"demo"}
            if store.url:
                tenants={r["tenant"] for r in store.api.get("memberships",params={"select":"tenant","role":"eq.admin"}).raise_for_status().json()}
            for t in tenants:
                for d in store.read(t,"device"):
                    if stop.is_set():
                        return
                    last=store.read(t,"assessment",d["factory"],d["machine"],1)
                    if not last or time.time()-last[0]["ts"]>=INTERVAL:
                        try:
                            assess(t,d["body"],overview)
                        except Exception:
                            logging.exception("Condition review failed for %s",d["machine"])
        except Exception:
            logging.exception("Review scheduler failed")
        stop.wait(min(60,INTERVAL))
