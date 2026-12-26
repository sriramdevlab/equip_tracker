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
        assert api.post("/api/organisations",headers=auth,json={}).status_code==403
    customer=sign(api,"customer@example.test")
    finance=sign(api,"financier@example.test")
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
