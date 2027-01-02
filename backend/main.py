import os,time,json,re,logging
from contextlib import asynccontextmanager
from typing import Literal,Dict,Annotated
import httpx
from fastapi import FastAPI,Depends,Header,HTTPException
from pydantic import BaseModel,Field,ConfigDict
from ingestion.mqtt import client,connect
import threading
from datetime import datetime,timezone
from .machine_summary import DEFAULT, ENGINE, asks_name, summary, clean_reply, detailed_report
from . import applications, store, ollama, identity, portfolio, reviews, feed, reports, intelligence, runtime
from .identity import admin as access
from .analytics import analyse

profiles=json.load(open("profiles/machines.json"))
Slug=Annotated[str,Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
class Device(BaseModel):
    factory:Slug
    machine:Slug
    device_id:Slug
    profile:Slug
    make:str=Field(default="",max_length=100)
    model:str=Field(default="",max_length=100)
    serial:str=Field(default="",max_length=100)

class Sample(BaseModel):
    model_config=ConfigDict(strict=True,allow_inf_nan=False)
    schema_version:Literal["1.0"]
    message_id:Slug
    machine_id:Slug
    machine_type:Slug
    device_id:Slug
    timestamp:int
    state:Literal["running","idle","stopped","fault"]
    metrics:Dict[Slug,float]=Field(default_factory=dict,max_length=64)

class Rule(BaseModel):
    model_config=ConfigDict(allow_inf_nan=False)
    since:int=0
    name:str=Field(min_length=1,max_length=60)
    rated:float=Field(gt=0)
    used:float=Field(ge=0)
    metric:Slug
    threshold:float
    duration:int=Field(ge=0)
    factor:float=Field(ge=1,le=100)
    warn:float=Field(ge=0,le=100)

def ingest(topic,payload,qos=None):
    parts=topic.split("/")
    if len(parts)!=6 or parts[:2]!=["industrial","v1"]:
        return
    _,_,tenant,f,m,kind=parts
    if kind!="telemetry" or not all(re.fullmatch("[a-zA-Z0-9_-]{1,64}",x) for x in (tenant,f,m)):
        return
    if len(payload)>16384:
        return feed.record(topic,None,"Oversized payload",qos=qos)
    try:
        s=Sample.model_validate_json(payload)
    except ValueError:
        return feed.record(topic,None,"Invalid telemetry schema",qos=qos)
    device=store.read(tenant,"device",f,m,1)
    reason=None
    if s.machine_id!=m or f==identity.ORG:
        reason="Registration mismatch"
    elif s.timestamp>time.time()+5 or s.timestamp<1:
        reason="Invalid timestamp"
    elif not device:
        candidate=dict(factory=f,machine=m,device_id=s.device_id,profile=s.machine_type)
        store.put(tenant,f,m,"discovery",candidate,f"{s.device_id}:{s.machine_type}")
        reason="Pending admin approval"
    elif store.archived(tenant,f,m):
        reason="Archived equipment"
    elif s.device_id!=device[0]["body"]["device_id"] or s.machine_type!=device[0]["body"]["profile"]:
        reason="Registration mismatch"
    if reason:
        return feed.record(topic,s.device_id,reason,qos=qos)
    data=s.model_dump()
    store.put(tenant,f,m,"telemetry",data,s.message_id,s.timestamp)
    feed.record(topic,s.device_id,None,data,qos)


def receive(c,u,msg):
    if msg.topic.startswith(feed.PREFIX):
        return feed.echo(msg.topic,msg.payload)
    try:
        ingest(msg.topic,msg.payload,msg.qos)
    except Exception:
        feed.record(msg.topic,None,"Processing error",qos=msg.qos)
        logging.exception("MQTT sample rejected")


def subscribe(c,*args):
    c.subscribe("industrial/v1/+/+/+/telemetry",1)
    c.subscribe(feed.PREFIX+"+/+",1)

broker=client()
@asynccontextmanager
async def lifespan(app):
    if not store.url and os.getenv("DEMO","true")=="true":
        for i in range(1,7):
            m=f"cnc-{i:03}"
            d=Device(factory="plant-1",machine=m,profile="cnc",device_id="sim-"+m)
            if not store.read("demo","device",d.factory,m,1):
                store.put("demo",d.factory,m,"device",d.model_dump(),"registration")
    broker.on_connect=subscribe
    broker.on_message=receive
    connect(broker)
    stop=threading.Event()
    threading.Thread(target=reviews.schedule,args=(stop,overview),daemon=True).start()
    yield
    stop.set()
    broker.disconnect()
    broker.loop_stop()

app=FastAPI(lifespan=lifespan)

app.include_router(intelligence.router)
app.include_router(identity.router)
app.include_router(portfolio.router)
app.include_router(applications.router)
app.include_router(reports.router)
from . import server_health, equipment_chat, forecast_demo
app.include_router(forecast_demo.router)
app.include_router(server_health.router)

@app.get("/api/portfolio")
def dashboard(a=Depends(identity.identity)):
    with store.read_session():
        return portfolio.portfolio(*a,overview)

@app.post("/api/equipment-chat/{f}/{m}")
def equipment_answer(f:Slug, m:Slug, turn:equipment_chat.Conversation, a=Depends(identity.identity)):
    return equipment_chat.chat(a, f, m, turn, overview)


@app.post("/api/reviews/{f}/{m}")
def review(f:Slug,m:Slug,a=Depends(access)):
    device=store.read(a[0],"device",f,m,1)
    if not device or store.archived(a[0],f,m): raise HTTPException(404)
    return reviews.assess(a[0],device[0]["body"],overview)

@app.post("/api/devices")
def register(d:Device,a=Depends(access)):
    if d.factory==identity.ORG: raise HTTPException(422,"Reserved factory")
    if store.read(a[0],"device",d.factory,d.machine): raise HTTPException(409,"Machine already registered")
    store.put(a[0],d.factory,d.machine,"device",d.model_dump(),"registration")
    return d

def overview(t,d,start=None):
    f,m,p=d["factory"],d["machine"],d["profile"]
    def events(k): return store.read(t,k,f,m)
    limits={k:v[1] for k,v in profiles.get(p,{}).items()}
    config=events("limits")
    asset=portfolio.current(t,f,m,"asset")
    sensors=asset.get("sensors")
    if sensors is not None:
        limits={k:v for k,v in sensors.items() if v is not None}
    if config and (sensors is None or config[0]["id"]>asset["revision"]):
        limits.update({k:v for k,v in config[0]["body"]["values"].items() if sensors is None or k in sensors})
    metric="vibration_mm_s" if "vibration_mm_s" in limits else "temperature_c"
    rules={}
    for e in events("rule"):
        r=e["body"]
        rules.setdefault(r["name"],r)
    if p=="cnc" and not store.url and d["device_id"].startswith("sim-"):
        for name,used in [("Spindle bearing",16500 if m=="cnc-003" else 7200),("Coolant pump",4000)]:
            rules.setdefault(name,dict(name=name,rated=20000,used=used,threshold=5,metric=metric,duration=60,factor=1.5,warn=20))
    start_ts=datetime.fromisoformat(start).replace(tzinfo=timezone.utc).timestamp() if start else None
    components=list(rules.values())
    samples,totals=runtime.window(t,f,m,components,sensors,start_ts)
    result=analyse(samples,components,limits,totals,start_ts)
    missing=sorted(set(sensors or {})-set(result["metrics"]))
    if missing or result["state"]=="offline":
        result["health"]=None
    return dict(**d,limits=limits,missing=missing,lease_seconds=totals["lease"],history=samples[-120:],log=events("service"),**result)

@app.get("/api/fleet")
def fleet(a=Depends(identity.staff),factory:Slug=None,machine:Slug=None):
    if bool(factory)!=bool(machine):
        raise HTTPException(422,"Provide both factory and machine")
    with store.read_session():
        if factory:
            devices=store.read(a[0],"device",factory,machine,1)
            if not devices or store.archived(a[0],factory,machine):
                raise HTTPException(404,"Machine unavailable")
        else:
            devices=list(store.devices(a[0]))
        return dict(connected=broker.is_connected(),profiles=sorted(set(profiles)|{d["body"]["profile"] for d in devices}),cloud=bool(store.url),
        machines=[overview(a[0],d["body"]) for d in devices])

class Change(BaseModel):
    kind:Literal["service","limits","rule"]
    note:str=Field(default="",max_length=1000)
    rule:Rule=None
    values:Dict[Slug,float]={}

@app.post("/api/{f}/{m}/change")
def change(f:Slug,m:Slug,data:Change,a=Depends(access)):
    if store.archived(a[0],f,m) or not store.read(a[0],"device",f,m): raise HTTPException(404)
    if data.kind=="rule" and not data.rule: raise HTTPException(422)
    body=data.rule.model_dump() if data.kind=="rule" else data.model_dump()
    store.put(a[0],f,m,data.kind,dict(**body,actor=a[1]),id=str(time.time_ns()))
    return {"ok":True}

@app.get("/api/ollama", include_in_schema=False)
@app.get("/api/engine/status")
def model_status(a=Depends(identity.staff)):
    return {"model":ENGINE,"state":ollama.status()["state"]}

class Question(BaseModel):
    question:str=Field(max_length=1500)

@app.post("/api/{f}/{m}/ask")
def ask(f:Slug,m:Slug,q:Question,a=Depends(identity.staff)):
    device=store.read(a[0],"device",f,m)
    if not device or store.archived(a[0],f,m): raise HTTPException(404)
    if asks_name(q.question):
        return {"answer":ENGINE}
    data=overview(a[0],device[0]["body"])
    data.pop("history")
    if q.question.strip() == DEFAULT:
        return {"answer":detailed_report(data)}
    recorded = data.copy()
    for field in ("run","idle"):
        data[field+"_hours"] = round(data.pop(field)/3600, 2)
    data.pop("lease_seconds", None)
    messages=[dict(role="system",content="Call inspect_machine before answering. Explain residual life estimates and uncertainty. Never claim to modify settings. For a requested rule change call propose_rule for human review."),dict(role="user",content=q.question)]
    tools=[dict(type="function",function=dict(name=name,description=desc,parameters=params)) for name,desc,params in [
        ("inspect_machine","Read current condition, alerts and remaining hours",{"type":"object","properties":{}}),
        ("propose_rule","Draft a component wear rule",Rule.model_json_schema())]]
    if a[2]=="developer":
        tools=tools[:1]
        messages[0]["content"]="Read only. Use inspect_machine and explain measurements. You cannot propose or change rules."
    messages[0]["content"] += " Identify yourself only as Axon AI Engine. Use concise plain text, no Markdown. Never infer lease terms or diagnose an alert without evidence."
    try:
        for _ in range(4):
            with httpx.Client(timeout=120) as client:
                msg=ollama.chat(client,messages,tools)
            if not msg.get("tool_calls"):
                # Discard free-form planner output. Only accept a structured final answer.
                prompt = [
                    {"role":"system","content":"You are Axon AI Engine. Return only the direct user-facing answer. Never include reasoning, prompts, instructions or tool calls. Do not claim changes. Only use verified machine data: "+json.dumps(data)},
                    {"role":"user","content":q.question}]
                schema = {"type":"object","properties":{"answer":{"type":"string"}},
                          "required":["answer"],"additionalProperties":False}
                with httpx.Client(timeout=120) as client:
                    final = ollama.chat(client,prompt,schema=schema)
                return {"answer":clean_reply(json.loads(final["content"])["answer"],ollama.MODEL)}
            messages.append(msg)
            for call in msg["tool_calls"]:
                fn=call["function"]
                if fn["name"]=="propose_rule" and a[2]=="admin": return {"proposal":Rule.model_validate(fn["arguments"])}
                messages.append(dict(role="tool",content=json.dumps(data) if fn["name"]=="inspect_machine" else "Unknown tool"))
    except (httpx.HTTPError,ValueError,KeyError,TypeError): pass
    return {"answer":"Recorded data only.\n\n"+summary(recorded)}

class LifeQuestion(Question):
    component:str=Field(min_length=1,max_length=60)

@app.post("/api/{f}/{m}/life")
def life(f:Slug,m:Slug,q:LifeQuestion,a=Depends(identity.staff)):
    from .life_agent import life_report
    device=store.read(a[0],"device",f,m,1)
    if not device or store.archived(a[0],f,m): raise HTTPException(404)
    machine=overview(a[0],device[0]["body"])
    rule=next((r for r in machine["components"] if r["name"]==q.component),None)
    if not rule: raise HTTPException(404,"Component not found")
    return life_report(machine,rule,q.question)

@app.get("/api/mqtt/feed")
def mqtt_feed(device_id:Slug=None,a=Depends(identity.staff)):
    return feed.inspect(a[0],device_id,broker.is_connected())

@app.post("/api/mqtt/probe")
def mqtt_probe(a=Depends(identity.staff)):
    return feed.probe(a[0],broker)
