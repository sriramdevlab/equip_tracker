import os,time,json,re,logging
from contextlib import asynccontextmanager
from typing import Literal,Dict,Annotated
import httpx
from fastapi import FastAPI,Depends,Header,HTTPException
from pydantic import BaseModel,Field,ConfigDict
from ingestion.mqtt import client,connect
from . import store, ollama
from .analytics import analyse

profiles=json.load(open("profiles/machines.json"))
Slug=Annotated[str,Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
class Device(BaseModel):
    factory:Slug
    machine:Slug
    device_id:Slug
    profile:Slug

class Sample(BaseModel):
    model_config=ConfigDict(strict=True,allow_inf_nan=False)
    schema_version:Literal["1.0"]
    message_id:Slug
    machine_id:Slug
    machine_type:Slug
    device_id:Slug
    timestamp:int
    state:Literal["running","idle","stopped","fault"]
    metrics:Dict[Slug,float]=Field(min_length=1,max_length=64)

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

def ingest(topic,payload):
    _,_,tenant,f,m,kind=topic.split("/")
    if kind!="telemetry" or not all(re.fullmatch("[a-zA-Z0-9_-]{1,64}",x) for x in (tenant,f,m)) or len(payload)>16384: return
    s=Sample.model_validate_json(payload)
    device=store.read(tenant,"device",f,m,1)
    if not device or s.machine_id!=m or s.timestamp>time.time()+5 or s.timestamp<1: return
    d=device[0]["body"]
    if s.device_id!=d["device_id"] or s.machine_type!=d["profile"]: return
    store.put(tenant,f,m,"telemetry",s.model_dump(),s.message_id,s.timestamp)

def receive(c,u,msg):
    try: ingest(msg.topic,msg.payload)
    except Exception: logging.exception("MQTT sample rejected")

broker=client()
@asynccontextmanager
async def lifespan(app):
    if not store.url and os.getenv("DEMO","true")=="true":
        for i in range(1,7):
            m=f"cnc-{i:03}"
            d=Device(factory="plant-1",machine=m,profile="cnc",device_id="sim-"+m)
            store.put("demo",d.factory,m,"device",d.model_dump(),"registration")
    broker.on_connect=lambda c,*args:c.subscribe("industrial/v1/+/+/+/telemetry",1)
    broker.on_message=receive
    connect(broker)
    yield
    broker.disconnect()
    broker.loop_stop()

app=FastAPI(lifespan=lifespan)

def access(x_tenant:Slug=Header(default="demo"),authorization:str=Header(default="")):
    if not store.url:
        if x_tenant!="demo": raise HTTPException(403)
        return "demo","local"
    headers={"apikey":os.environ["SUPABASE_ANON_KEY"],"Authorization":authorization}
    user=httpx.get(store.url+"/auth/v1/user",headers=headers)
    if not user.is_success: raise HTTPException(401)
    uid=user.json()["id"]
    if not store.api.get("memberships",params={"tenant":"eq."+x_tenant,"user_id":"eq."+uid}).raise_for_status().json():
        raise HTTPException(403)
    return x_tenant,uid

@app.post("/api/devices")
def register(d:Device,a=Depends(access)):
    if d.profile not in profiles: raise HTTPException(422,"Unknown profile")
    if store.read(a[0],"device",d.factory,d.machine): raise HTTPException(409,"Machine already registered")
    store.put(a[0],d.factory,d.machine,"device",d.model_dump(),"registration")
    return d

def overview(t,d):
    f,m,p=d["factory"],d["machine"],d["profile"]
    def events(k): return store.read(t,k,f,m)
    samples=[]
    while True:
        page=store.read(t,"telemetry",f,m,720,len(samples))
        samples.extend(r["body"] for r in page)
        if len(page)<720: break
    samples.reverse()
    limits={k:v[1] for k,v in profiles[p].items()}
    config=events("limits")
    if config: limits.update(config[0]["body"]["values"])
    metric="vibration_mm_s" if "vibration_mm_s" in limits else "temperature_c"
    rules={}
    for e in events("rule"):
        r=e["body"]
        rules.setdefault(r["name"],r)
    if p=="cnc" and not store.url and d["device_id"].startswith("sim-"):
        for name,used in [("Spindle bearing",16500 if m=="cnc-003" else 7200),("Coolant pump",4000)]:
            rules.setdefault(name,dict(name=name,rated=20000,used=used,threshold=5,metric=metric,duration=60,factor=1.5,warn=20))
    return dict(**d,limits=limits,history=samples[-120:],log=events("service"),**analyse(samples,list(rules.values()),limits))

@app.get("/api/fleet")
def fleet(a=Depends(access)):
    return dict(connected=broker.is_connected(),profiles=list(profiles),cloud=bool(store.url),
        machines=[overview(a[0],d["body"]) for d in store.read(a[0],"device")])

class Change(BaseModel):
    kind:Literal["service","limits","rule"]
    note:str=Field(default="",max_length=1000)
    rule:Rule=None
    values:Dict[Slug,float]={}

@app.post("/api/{f}/{m}/change")
def change(f:Slug,m:Slug,data:Change,a=Depends(access)):
    if not store.read(a[0],"device",f,m): raise HTTPException(404)
    if data.kind=="rule" and not data.rule: raise HTTPException(422)
    body=data.rule.model_dump() if data.kind=="rule" else data.model_dump()
    store.put(a[0],f,m,data.kind,dict(**body,actor=a[1]),id=str(time.time_ns()))
    return {"ok":True}

@app.get("/api/ollama")
def model_status(a=Depends(access)):
    return ollama.status()

class Question(BaseModel):
    question:str=Field(max_length=1500)

@app.post("/api/{f}/{m}/ask")
def ask(f:Slug,m:Slug,q:Question,a=Depends(access)):
    device=store.read(a[0],"device",f,m)
    if not device: raise HTTPException(404)
    data=overview(a[0],device[0]["body"])
    data.pop("history")
    messages=[dict(role="system",content="Call inspect_machine before answering. Explain residual life estimates and uncertainty. Never claim to modify settings. For a requested rule change call propose_rule for human review."),dict(role="user",content=q.question)]
    tools=[dict(type="function",function=dict(name=name,description=desc,parameters=params)) for name,desc,params in [
        ("inspect_machine","Read current condition, alerts and remaining hours",{"type":"object","properties":{}}),
        ("propose_rule","Draft a component wear rule",Rule.model_json_schema())]]
    try:
        for _ in range(4):
            with httpx.Client(timeout=120) as client:
                msg=ollama.chat(client,messages,tools)
            if not msg.get("tool_calls") and not any(m["role"]=="tool" for m in messages):
                messages.insert(1,dict(role="system",content="Verified machine snapshot. Use these facts only. "+json.dumps(data)))
                with httpx.Client(timeout=120) as client:
                    msg=ollama.chat(client,messages)
            messages.append(msg)
            if not msg.get("tool_calls"): return {"answer":"Ollama · "+ollama.MODEL+"\n"+msg["content"]}
            for call in msg["tool_calls"]:
                fn=call["function"]
                if fn["name"]=="propose_rule": return {"proposal":Rule.model_validate(fn["arguments"])}
                messages.append(dict(role="tool",content=json.dumps(data) if fn["name"]=="inspect_machine" else "Unknown tool"))
    except (httpx.HTTPError,ValueError,KeyError): pass
    return {"answer":"Local analysis · Ollama unavailable or tool call incomplete.\n"+str(data["health"])+" health score. "+", ".join(data["alerts"])+"\n"+"\n".join(f'{r["name"]}: {r["left"]:.1f} estimated hours left' for r in data["components"])}

class LifeQuestion(Question):
    component:str=Field(min_length=1,max_length=60)

@app.post("/api/{f}/{m}/life")
def life(f:Slug,m:Slug,q:LifeQuestion,a=Depends(access)):
    from .life_agent import life_report
    device=store.read(a[0],"device",f,m,1)
    if not device: raise HTTPException(404)
    machine=overview(a[0],device[0]["body"])
    rule=next((r for r in machine["components"] if r["name"]==q.component),None)
    if not rule: raise HTTPException(404,"Component not found")
    return life_report(machine,rule,q.question)
