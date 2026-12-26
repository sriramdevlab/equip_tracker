"""Tenant-scoped, bounded diagnostics. No raw credentials or invalid payloads."""
from collections import deque
from threading import Event, Lock
import secrets
import time
from fastapi import HTTPException
from . import store

events = deque(maxlen=1000)
pending = {}
mutex = Lock()
PREFIX = "axon-diagnostics/v1/"


def record(topic, device, reason, sample=None, qos=None):
    parts=topic.split("/")
    if len(parts)!=6 or parts[:2]!=["industrial","v1"]:
        return
    with mutex:
        events.append(dict(tenant=parts[2],topic=topic,device_id=device,received=time.time(),
                           reason=reason,sample=sample,qos=qos))


def inspect(tenant, device_id, connected):
    with mutex:
        rows=[r for r in reversed(events) if r["tenant"]==tenant and
              (not device_id or r["device_id"]==device_id)]
    now=time.time()
    devices=[]
    for row in store.devices(tenant):
        d=row["body"]
        if device_id and d["device_id"]!=device_id:
            continue
        topic=f'industrial/v1/{tenant}/{d["factory"]}/{d["machine"]}/telemetry'
        arrivals=[r for r in rows if r["topic"]==topic and r["device_id"]==d["device_id"] and not r["reason"]]
        last=arrivals[0]["received"] if arrivals else None
        devices.append(dict(**d,topic=topic,last=last,live=bool(last and now-last<20)))
    return dict(connected=connected,devices=devices,events=rows[:100],now=now)


def echo(topic,payload):
    with mutex:
        waiter=pending.get(topic)
        if waiter and payload==b"ping":
            waiter.set()


def probe(tenant,broker):
    if not broker.is_connected():
        raise HTTPException(503,"MQTT subscriber disconnected")
    topic=PREFIX+tenant+"/"+secrets.token_hex(12)
    waiter=Event()
    with mutex:
        if any(t.startswith(PREFIX+tenant+"/") for t in pending):
            raise HTTPException(429,"A test is already running")
        pending[topic]=waiter
    try:
        start=time.monotonic()
        result=broker.publish(topic,b"ping",qos=1,retain=False)
        if result.rc or not waiter.wait(5):
            raise HTTPException(504,"No echo. Check broker permissions for axon-diagnostics/v1.")
        return {"milliseconds":round((time.monotonic()-start)*1000,1)}
    finally:
        with mutex:
            pending.pop(topic,None)
