import time
import pytest
from fastapi.testclient import TestClient
from backend.main import app, store, ingest
from backend import reviews
import json


@pytest.fixture
def api(tmp_path,monkeypatch):
    monkeypatch.setattr(store,"url",None)
    monkeypatch.setattr(store,"db",str(tmp_path/"test.db"))
    with store.sqlite3.connect(store.db) as conn:
        conn.execute("create table monitoring(tenant,factory,machine,kind,id,ts,body,primary key(tenant,factory,machine,kind,id))")
    return TestClient(app)


def sign(api,email):
    response=api.post("/api/login",json={"email":email,"password":"test-only-password"})
    assert response.is_success, response.text
    return {"Authorization":"Bearer "+response.json()["token"]}


def test_role_lifecycle(api,monkeypatch):
    admin=dict(email="admin@example.test",password="test-only-password")
    assert api.get("/api/portfolio").status_code==401
    assert api.post("/api/setup",json=admin).is_success
    assert api.post("/api/setup",json=admin).status_code==409
    staff=sign(api,admin["email"])
    def post(path,body):
        response=api.post("/api/"+path,json=body,headers=staff)
        assert response.is_success,response.text
        return response.json()
    def view(headers):
        response=api.get("/api/portfolio",headers=headers)
        assert response.is_success,response.text
        return response.json()["assets"]
    users={}
    for role in ("customer","financier"):
        email=role+"@example.test"
        user=post("organisations",dict(name=role,email=email,password=admin["password"],role=role))
        assert "password" not in user
        users[role]=user["uid"]
        auth=sign(api,email)
        assert view(auth)==[]
        assert api.get("/api/fleet",headers=auth).status_code==403
        assert api.get("/api/mqtt/feed",headers=auth).status_code==403
        assert api.post("/api/mqtt/probe",headers=auth).status_code==403
        assert api.post("/api/organisations",headers=auth,json={}).status_code==403
    customer=sign(api,"customer@example.test")
    finance=sign(api,"financier@example.test")
    changes=dict(name="New name",phone="123",contact="Manager",address="Chennai")
    assert api.post("/api/profile",headers=finance,json=changes).status_code==403
    assert api.post("/api/profile",headers=customer,json=dict(changes,role="admin")).status_code==422
    assert api.post("/api/organisations/"+users["financier"],headers=customer,json=changes).status_code==403
    updated=api.post("/api/profile",headers=customer,json=changes).json()
    assert updated["role"]=="customer" and updated["uid"]==users["customer"]
    assert updated["email"]=="customer@example.test"
    assert api.get("/api/portfolio",headers=customer).json()["organisation"]["name"]=="New name"
    assert api.get("/api/portfolio",headers=finance).json()["organisation"]["name"]=="financier"
    post("devices",dict(factory="f",machine="pump1",profile="water_pump",device_id="p"))
    post("devices",dict(factory="f",machine="pump2",profile="water_pump",device_id="p2"))
    path="f/pump1"
    for seconds in [20,10,0]:
        ingest("industrial/v1/demo/f/pump1/telemetry",json.dumps(dict(schema_version="1.0",machine_id="pump1",
              machine_type="water_pump",device_id="p",timestamp=int(time.time())-seconds,
              message_id=str(seconds),state="running",metrics={"pressure":5})))
    post("assets/"+path,dict(initial=100,rated=500,sensors={"pressure":8,"temp":65}))
    post("assignments/"+path,dict(**users,start="2024-02-29",outcome="leased"))
    for role in [customer,finance]:
        assets=view(role)
        assert len(assets)==1 and assets[0]["machine"]=="pump1"
        assert assets[0]["due"]=="2029-02-28" and assets[0]["health"] is None
        assert assets[0]["hours"]==100.01 and assets[0]["remaining"]==399.99
        assert "lease" not in assets[0] and "metrics" not in assets[0]
        for endpoint in ["assignments/f/pump1","assets/f/pump1","f/pump1/change","f/pump1/life","f/pump1/ask","reviews/f/pump1"]:
            assert api.post("/api/"+endpoint,headers=role,json={}).status_code==403
    post("assets/"+path,dict(initial=100,rated=500,sensors={"pressure":8}))
    assert view(customer)[0]["health"]==100
    monkeypatch.setattr(reviews.ollama,"chat",lambda *args,**kwargs:{"content":'{"key":"life"}'})
    assert post("reviews/"+path,{})["source"].startswith("Ollama")
    asset=next(x for x in view(staff) if x["machine"]=="pump1")
    assert asset["reviews"][0]["body"]["remaining"]==399.99
    post("assignments/"+path,dict(financier=users["financier"],outcome="marketplace",revision=asset["lease"]["revision"]))
    assert view(customer)==[] and view(finance)[0]["outcome"]=="marketplace"
    assert api.post("/api/assignments/"+path,headers=staff,json={}).status_code==409
    asset=next(x for x in view(staff) if x["machine"]=="pump1")
    post("assignments/"+path,dict(outcome="sold",revision=asset["lease"]["revision"]))
    assert not view(finance)
    api.post("/api/logout",headers=staff)
    assert api.get("/api/portfolio",headers=staff).status_code==401


def test_buyback_forecast():
    from datetime import date,timedelta
    from backend.portfolio import life
    lease={"daily":8,"due":(date.today()+timedelta(days=100)).isoformat()}
    assert life({"rated":1000,"initial":100},36000,lease)["at_buyback"]==90
    assert life({},36000,lease)["at_buyback"] is None
    assert life({"rated":1000},36000,{})["at_buyback"] is None


def test_developer_permissions_and_feed(api):
    from backend import feed
    admin=dict(email="admin@example.test",password="test-only-password")
    assert api.post("/api/setup",json=admin).is_success
    staff=sign(api,admin["email"])
    account=api.post("/api/developers",headers=staff,json={**admin,"email":"dev@example.test"}).json()
    dev=sign(api,account["email"])
    for i in (1,2):
        d=dict(factory="lab",machine=f"unit{i}",profile="cnc",device_id=f"board{i}")
        assert api.post("/api/devices",headers=staff,json=d).is_success
        ingest(f'industrial/v1/demo/lab/unit{i}/telemetry', json.dumps(dict(
            schema_version="1.0",message_id="a",timestamp=int(time.time()),machine_id=d["machine"],
            machine_type="cnc",device_id=d["device_id"],state="running",metrics={"temp":42})),1)
    feed.record("industrial/v1/other/lab/unit1/telemetry","board1","not ours")
    assert len(api.get("/api/portfolio",headers=dev).json()["assets"])==2
    assert api.get("/api/fleet",headers=dev).is_success
    report=api.get("/api/mqtt/feed?device_id=board1",headers=dev).json()
    assert len(report["events"])==len(report["devices"])==1
    assert report["devices"][0]["live"]
    assert report["events"][0]["sample"]["metrics"]=={"temp":42}
    for route in ["devices","developers","organisations","profile","lab/unit1/change","assets/lab/unit1","assignments/lab/unit1","reviews/lab/unit1","organisations/"+account["uid"]]:
        assert api.post("/api/"+route,headers=dev,json={"name":"Forbidden"}).status_code==403
    assert api.get("/api/developers",headers=dev).status_code==403
    assert api.post("/api/developers/"+account["uid"],headers=staff,json={"active":False}).is_success
    assert api.get("/api/mqtt/feed",headers=dev).status_code==401


def test_month_boundaries():
    from backend.reports import summarize,bounds
    start,end=bounds("2024-02")
    assert end-start==29*86400
    def reading(ts,state):
        return {"ts":ts,"body":{"state":state}}
    result=summarize([reading(end+3,"idle"),reading(end-7,"running"),
        reading(start+86404,"stopped"),reading(start+86394,"idle"),
        reading(start+5,"fault"),reading(start-4,"running")],start,end)
    assert result["running"]==12 and result["idle"]==10
    assert result["days"]["1"]["idle"]==6
    assert result["days"]["2"]["idle"]==4
    assert result["days"]["29"]["running"]==7
    assert result["fault"]==0


def test_register_archive_and_user_list(api):
    account=dict(email="staff@example.test",password="test-only-password")
    api.post("/api/setup",json=account)
    headers=sign(api,account["email"])
    device=dict(factory="f",machine="m",device_id="test1",profile="motor",
                serial="SN123",make="TestCo",model="M1")
    assert api.post("/api/devices",headers=headers,json=device).is_success
    user=api.post("/api/organisations",headers=headers,json=dict(account,email="org@example.test",name="Example",role="customer")).json()
    partner=sign(api,user["email"])
    assert api.get("/api/users",headers=partner).status_code==403
    users=api.get("/api/users",headers=headers).json()
    assert {u["role"] for u in users}=={"admin","customer"}
    assert all("digest" not in u for u in users)
    assert api.post("/api/users/"+user["uid"],headers=headers,json={"active":False}).is_success
    assert api.get("/api/portfolio",headers=partner).status_code==401
    assert api.post("/api/users/"+user["uid"],headers=headers,json={"active":True}).is_success
    partner=sign(api,user["email"])
    assert api.post("/api/archive/f/m",headers=partner,json={"archived":True}).status_code==403
    assert api.get("/api/reports/monthly?month=2024-02",headers=partner).json()=={}
    assert api.post("/api/archive/f/m",headers=headers,json={"archived":True}).is_success
    listing=api.get("/api/portfolio",headers=headers).json()
    assert not listing["assets"] and not api.get("/api/fleet",headers=headers).json()["machines"]
    revision=listing["archived"][0]["revision"]
    assert api.post("/api/archive/f/m",headers=headers,json={"archived":False,"revision":revision}).is_success
    restored=api.get("/api/portfolio",headers=headers).json()["assets"][0]
    assert restored["serial"]=="SN123" and restored["model"]=="M1" and restored["make"]=="TestCo"
