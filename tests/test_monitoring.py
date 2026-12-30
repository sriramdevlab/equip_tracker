import json,time
import pytest
from fastapi.testclient import TestClient
from backend.analytics import analyse
from backend.main import ingest,app,store
from simulator.run import sample

def test_wear():
    samples=[dict(timestamp=i,state="running",metrics={"v":8}) for i in (1,11,21,101,111)]
    samples[-2]["state"]="idle"
    rule=dict(name="A",used=0,rated=1,metric="v",threshold=5,duration=10,factor=2,warn=100)
    result=analyse(samples,[rule],{})
    assert result["run"]==20 and result["idle"]==10
    assert result["utilization"]==67
    assert rule["left"]==pytest.approx(1-30/3600)
    assert result["alerts"]==["A life low"]
    rule["since"]=100
    assert analyse(samples,[rule],{})["components"][0]["left"]==1

def test_device(tmp_path,monkeypatch):
    monkeypatch.setattr(store,"url",None)
    monkeypatch.setattr(store,"db",str(tmp_path/"test.db"))
    with store.sqlite3.connect(store.db) as c:
        c.execute("create table monitoring(tenant,factory,machine,kind,id,ts,body,primary key(tenant,factory,machine,kind,id))")
    client=TestClient(app)
    credentials=dict(email="admin@example.test",password="test-admin-login")
    assert client.post("/api/setup",json=credentials).is_success
    token=client.post("/api/login",json=credentials).json()["token"]
    client.headers.update({"Authorization":"Bearer "+token})
    name,data=sample(1,int(time.time()))
    path=f"industrial/v1/demo/f/{name}/telemetry"
    assert client.get("/api/fleet",headers={"X-Tenant":"other"}).status_code==403
    ingest(path,json.dumps(dict(data,machine_id="wrong")))
    ingest(path,json.dumps(dict(data,timestamp=0)))
    assert not store.read("demo","discovery")
    for _ in range(2): ingest(path,json.dumps(data))
    assert not store.read("demo","telemetry")
    assert not store.read("demo","device")
    candidate,=client.get("/api/portfolio").json()["discoveries"]
    assert candidate.pop("first_seen")>0
    assert candidate==dict(machine=name,factory="f",device_id=data["device_id"],profile=data["machine_type"])
    assert client.post("/api/devices",json=candidate).is_success
    assert not client.get("/api/portfolio").json()["discoveries"]
    assert not store.read("demo","telemetry")
    ingest(path,json.dumps(dict(data,device_id="wrong")))
    assert not store.read("demo","telemetry")
    for _ in range(2): ingest(path,json.dumps(data))
    assert len(store.read("demo","telemetry"))==1
    route=f"/api/f/{name}/change"
    rule=dict(name="Test",rated=10,used=9,metric="temperature_c",threshold=40,duration=5,factor=2,warn=20)
    assert client.post(route,json=dict(kind="rule",rule=rule)).is_success
    assert client.post(route,json=dict(kind="rule",rule=dict(rule,rated=0))).status_code==422
    machine=client.get("/api/fleet").json()["machines"][0]
    motor=dict(factory="f",machine="motor-001",profile="motor",device_id="sim-motor-001")
    assert client.post("/api/devices",json=motor).is_success
    focused=client.get("/api/fleet?factory=f&machine=motor-001").json()
    assert [m["machine"] for m in focused["machines"]]==["motor-001"]
    assert client.get("/api/fleet?factory=other&machine=motor-001").status_code==404
    assert client.get("/api/fleet?machine=motor-001").status_code==422
    assert machine["components"][0]["left"]==1
    assert machine["state"]==data["state"]

def test_projection_and_agent(monkeypatch):
    from backend.life_agent import life_report
    now=int(time.time())
    samples=[dict(timestamp=now-i,state="running",metrics={"v":8}) for i in range(80,-1,-5)]
    rule=dict(name="Bearing",used=0,rated=100,metric="v",threshold=5,duration=20,factor=2,warn=20)
    machine=analyse(samples,[rule],{})
    machine["machine"]="cnc-001"
    assert rule["wear_rate"]==pytest.approx(1.75)
    assert rule["projected_hours"]==pytest.approx(rule["left"]/1.75)
    assert "60 of 80" in life_report(machine,rule,"")["answer"]
    calls=[]
    def post(self,url,json):
        import httpx
        calls.append(json)
        msg={"content":'["wear","projection"]'}
        return httpx.Response(200,request=httpx.Request("POST",url),json={"message":msg})
    monkeypatch.setattr("httpx.Client.post",post)
    assert life_report(machine,rule,"Explain")["source"]=="Axon AI Engine"
    assert "Bearing" in calls[-1]["messages"][0]["content"]
    assert calls[-1]["format"]["type"]=="array"
    analyse(samples[:4],[rule],{})
    assert rule["projected_hours"] is None
