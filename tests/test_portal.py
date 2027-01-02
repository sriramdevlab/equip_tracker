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
    chat = "/api/equipment-chat/"+path
    turn = dict(question="How much is left?",previous=["What is the rated life?"])
    def answer(client,messages,schema):
        assert "399.99 h" in messages[0]["content"]
        assert "pressure" not in messages[0]["content"]
        assert "rated life?" in messages[1]["content"]
        return {"content":json.dumps(dict(sources=["life"],answer="399.99 h remain."))}
    monkeypatch.setattr(reviews.ollama,"chat",answer)
    assert api.post(chat,json=turn).status_code==401
    assert api.post(chat,headers=finance,json=turn).status_code==403
    assert api.post("/api/equipment-chat/f/pump2",headers=customer,json=turn).status_code==404
    reply=api.post(chat,headers=customer,json=turn).json()
    assert reply["answer"]=="399.99 h remain." and reply["sources"][0]["topic"]=="life"
    assert api.post(chat,headers=customer,json=dict(turn,previous=["x"]*5)).status_code==422
    monkeypatch.setattr(reviews.ollama,"chat",lambda *args,**kwargs:{"content":'{"key":"life"}'})
    assert post("reviews/"+path,{})["source"].startswith("Axon AI Engine")
    asset=next(x for x in view(staff) if x["machine"]=="pump1")
    assert asset["reviews"][0]["body"]["remaining"]==399.99
    post("assignments/"+path,dict(financier=users["financier"],outcome="marketplace",revision=asset["lease"]["revision"]))
    assert view(customer)==[] and view(finance)[0]["outcome"]=="marketplace"
    assert api.post(chat,headers=customer,json=turn).status_code==404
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


def test_lease_requests(api,monkeypatch):
    import base64
    password="test-only-password"
    api.post("/api/setup",json=dict(email="admin@test.in",password=password))
    admin=sign(api,"admin@test.in")
    def account(name,role):
        email=name+"@test.in"
        result=api.post("/api/organisations",headers=admin,json=dict(name=name,role=role,email=email,password=password))
        return result.json()["uid"],sign(api,email)
    c,customer=account("factory","customer")
    f,finance=account("lender","financier")
    _,other=account("stranger","customer")
    _,bank=account("other","financier")
    root="/api/applications"
    company=dict(legal_name="Factory Ltd",entity="Pvt. Ltd. / Public Ltd. / OPC",incorporated="2020-01-01",address="Chennai",
        signatory="Director",phone="9876543210",email="director@test.in",gstin="33ABCDE1234F1Z5",registration="U12345TN2020PLC123456")
    request=dict(company=company,equipment="CNC",model="ABC",supplier="Machine Co",quote_number="Q-1",
        quote_date="2025-01-01",price=250000,site="Chennai",consent=True)
    from backend import lease_documents as docs
    data=dict(customer=c,request=request,files={})
    pdf=base64.b64encode(b"%PDF-1.4\n%%EOF").decode()
    photo=base64.b64encode(b"\xff\xd8\xfftest\xff\xd9").decode()
    assert api.post(root,headers=other,json=data).status_code==403
    assert api.post(root,headers=customer,json=data).status_code==422
    def stage(kind,content=pdf,mime="application/pdf",user=customer):
        return api.post(root+"/uploads",headers=user,json=dict(kind=kind,customer=c,content=content,mime=mime))
    assert stage("quote",user=other).status_code==403
    assert stage("photo").status_code==422
    assert stage("quote","dGVzdA==").status_code==422
    assert stage("quote",photo,"image/jpeg").status_code==422
    for k,v in docs.checklist(company["entity"],docs.Options(),250000).items():
        if v:
            r=stage(k,photo,"image/jpeg") if k=="photo" else stage(k)
            assert r.is_success,r.text
            data["files"][k]=r.json()["ref"]
    assert api.post(root,headers=customer,json=dict(data,options={"used":True})).status_code==422
    assert api.post(root,headers=customer,json=dict(data,request=dict(request,price=20000001))).status_code==422
    assert api.post(root,headers=admin,json=data).status_code==422
    assert api.post(root,headers=customer,json=dict(data,files=dict(data["files"],pan=data["files"]["gst"]))).status_code==422
    item=api.post(root,headers=customer,json=data).json()
    path=root+"/"+item["id"]
    def act(user,action,expected=200,**kw):
        nonlocal item
        result=api.post(path+"/decision",headers=user,json=dict(action=action,revision=item["revision"],**kw))
        assert result.status_code==expected,result.text
        if expected==200:
            item=result.json()
    act(customer,"review",403)
    def mark(k,status="Approved",comment="",user=admin,expected=200,revision=None):
        nonlocal item
        result=api.post(path+"/files/"+k+"/review",headers=user,json=dict(
            revision=revision or item["revision"],status=status,comment=comment))
        assert result.status_code==expected,result.text
        if expected==200:
            item=result.json()
    initial=item["revision"]
    mark("pan",user=customer,expected=403)
    mark("pan",user=finance,expected=403)
    mark("pan",comment="Name matches")
    mark("gst",revision=initial,expected=409)
    mark("missing",expected=404)
    act(admin,"forward",409,financier=f)
    mark("quote","Changes needed",expected=422)
    mark("quote","Changes needed","Include GSTIN")
    act(admin,"return")
    mark("quote",expected=409)
    sent=dict(data,revision=item["revision"])
    assert api.post(path+"/resubmit",headers=admin,json=sent).status_code==403
    assert api.post(path+"/resubmit",headers=customer,json=sent).status_code==422
    data["files"]["quote"]=stage("quote").json()["ref"]
    item=api.post(path+"/resubmit",headers=customer,json=sent).json()
    assert list(item["reviews"])==["pan"]
    act(admin,"review")
    for k in data["files"]:
        if k!="pan":
            mark(k)
    act(admin,"forward",financier=f)
    for user in (other,bank):
        assert api.get(root,headers=user).json()==[]
        assert api.get(path+"/files/quote",headers=user).status_code==404
    assert api.get(path+"/files/quote",headers=finance).json()["content"]==pdf
    assert item["progress_stage"]=="NBFC_PENDING"
    def step(user,action,expected=200,**kw):
        nonlocal item
        result=api.post(path+"/onboarding",headers=user,json=dict(action=action,revision=item["revision"],**kw))
        assert result.status_code==expected,result.text
        if expected==200:
            item=result.json()
    step(customer,"sanction",403)
    step(admin,"sanction",409)
    step(admin,"sanction",reference="NB1",amount=250000,monthly=6500,months=36,limit=500000,
         deposit=50000,valid="2099-01-01",files={"sanction":pdf})
    assert item["progress_stage"]=="NBFC_APPROVED"
    act(customer,"accept",409)
    step(customer,"accept")
    step(admin,"dispatch",409)
    step(admin,"agreements",reference="E1",valid="2099-01-01",files={"mra":pdf,"schedule":pdf})
    step(admin,"payment",amount=50000,reference="receipt")
    event=dict(envelope="E1",event="provider1",status="completed",files={"signed_mra":pdf,"signed_schedule":pdf})
    hook=root+"/demo/"+item["id"]+"/signature-event"
    assert api.post(hook,json=event).status_code==403
    monkeypatch.setenv("AXON_SIGNING_WEBHOOK_TOKEN","test-only")
    for _ in range(2):
        assert api.post(hook,json=event,headers={"Authorization":"Bearer test-only"}).status_code==200
    item=api.get(root,headers=customer).json()[0]
    assert item["progress_stage"]=="PROCUREMENT"
    step(admin,"order",reference="po1",files={"po":pdf})
    step(admin,"dispatch",reference="truck1",files={"invoice":pdf})
    assert item["progress_stage"]=="DEPLOYMENT_IOT"
    api.post("/api/devices",headers=admin,json=dict(factory="p",machine="m",device_id="d",profile="cnc"))
    bind=dict(factory="p",machine="m",delivered=True,commissioned=True,files={"commissioning":pdf})
    step(admin,"commission",409,device="bad",**bind)
    step(admin,"commission",device="d",**bind)
    assert item["progress_stage"]=="ONBOARDED"
    assert item["history"][-1]["previous"]=="DEPLOYMENT_IOT"
    assert api.get(root,headers=customer).json()[0]["stage"]=="Lease activated"
    eligible=api.get(root+"/eligibility/"+c,headers=customer).json()
    assert eligible["mode"]=="repeat" and eligible["exposure"]==250000
    assert api.get(root+"/eligibility/"+c,headers=other).status_code==403
    for stage_name in ("NBFC_PENDING","DOCS_AI_CHECK"):
        again=dict(customer=c,request=request,files={k:stage(k).json()["ref"] for k in ("quote","spec")},
                   mode="repeat",source=eligible["source"],confirmed=True)
        res=api.post(root,headers=customer,json=again)
        assert res.status_code==200,res.text
        assert res.json()["progress_stage"]==stage_name
        assert res.json()["reuse_mra"]==item["id"]
        eligible=api.get(root+"/eligibility/"+c,headers=customer).json()
    from backend.onboarding import eligibility
    old=dict(item,credit_valid_until="2001-01-01")
    assert eligibility([old],c)[0]["mode"]=="refresh"
    from backend import applications, identity, onboarding
    from datetime import date
    assert eligibility([dict(item,credit_valid_until=date.today().isoformat())],c)[0]["mode"]=="repeat"
    applications.save(("demo","admin","admin"),old,"Lease activated")
    updated=dict(customer=c,request=request,mode="refresh",source=item["id"],confirmed=True,
                 files={k:stage(k).json()["ref"] for k in ("quote","spec","bank","returns","itr","audit")})
    assert api.post(root,headers=customer,json=updated).status_code==422
    updated["files"]["debt"]=stage("debt").json()["ref"]
    resp=api.post(root,headers=customer,json=updated)
    assert resp.status_code==200,resp.text
    item=resp.json()
    path=root+"/"+item["id"]
    for k in updated["files"]:
        mark(k)
    act(admin,"forward",financier=f)
    assert item["credit_valid_until"]>date.today().isoformat()
    assert item["progress_stage"]=="NBFC_PENDING"
    assert onboarding.due(date(2028,1,31),1)==date(2028,2,29)
    dealer_id,dealer=account("shop","dealer")
    assert api.get(root,headers=dealer).json()==[]
    identity.save_profile(c,identity.ManagedProfile(name="Factory",dealer=dealer_id),("demo","admin","admin"))
    stripped=api.get(root,headers=dealer).json()[0]
    assert set(stripped)=={"id","customer","equipment","model","stage","progress_stage","updated"}
    assert api.get(path+"/files/pan",headers=dealer).status_code==403



def test_private_server_health(api, monkeypatch, tmp_path):
    from backend import identity
    import os
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("AXON_OPERATOR_TENANT", "demo")
    directory = tmp_path / ".axon-status"
    directory.mkdir()
    path = directory / "ai.json"
    path.write_text(json.dumps(dict(cpu=3, cores=8, ram=2, ramTotal=23, disk=12,
        diskTotal=57, available=43, swap=0, temp=44, rx=2, tx=1, uptime=500,
        secondary=dict(total=223, used=6, available=217), services=[True, False], private="hidden")))
    url = "/api/server-health"
    assert api.get(url).status_code == 401
    try:
        for role in ("admin", "developer", "customer", "financier"):
            app.dependency_overrides[identity.identity] = lambda: ("demo", "uid", role)
            r = api.get(url)
            if role in ("customer","financier"):
                assert r.status_code == 403
            else:
                assert r.json()[2]["sample"]["cores"] == 8 and "hidden" not in r.text
                assert r.json()[2]["sample"]["secondary"]["available"] == 217
                assert r.json()[1]["sample"] is None
        app.dependency_overrides[identity.identity] = lambda: ("demo","uid","developer")
        sample = json.loads(path.read_text())
        gpu = dict(model="GTX", state="suspended", driver="nouveau", total=4096)
        for usage in (None, 0, 75, 101):
            path.write_text(json.dumps(dict(sample, gpu=dict(gpu, usage=usage))))
            result = api.get(url).json()[2]["sample"]["gpu"]
            if usage == 101:
                assert result is None
            else:
                assert result["usage"] == usage and result["used"] is None
        os.utime(path,(1,1))
        assert api.get(url).json()[2]["sample"] is None
        path.write_text("bad")
        assert api.get(url).json()[2]["age"] is None
        app.dependency_overrides[identity.identity] = lambda: ("other","uid","admin")
        assert api.get(url).status_code == 403
    finally:
        app.dependency_overrides.pop(identity.identity, None)


def test_training_dashboard(api, monkeypatch, tmp_path):
    from backend import identity
    import os
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("AXON_OPERATOR_TENANT", "demo")
    path = tmp_path/".axon-status"/"ai.json"
    path.parent.mkdir()
    data=dict(cpu=3, cores=8, ram=2, ramTotal=23, disk=12,diskTotal=57,
              available=43, swap=0, temp=44, rx=2, tx=1, uptime=500,
              services=[True, True],private="hidden",
              training=dict(state="inactive",due=None,continuous=True,stress=12,queues=[["future-v1","Future queue",2,100,"10.24432/C5VW3R"]],roadmap=[4,2,2],extra=[[0,None,None,None]]*3+[[1,4.25,8,5.1]],rows=[[1,"2",1798679450,33.74,24.62]]))
    path.write_text(json.dumps(data))
    url="/api/training"
    assert api.get(url).status_code==401
    try:
        for role in ["customer","financier","developer","admin"]:
            app.dependency_overrides[identity.identity]=lambda: ("demo","uid",role)
            res=api.get(url)
            if role in ("customer","financier"):
                assert res.status_code==403
                continue
            assert "hidden" not in res.text
            assert res.json()["queues"][0][:4] == ["future-v1","Future queue",2,100]
            assert res.json()["roadmap"] == [4,2,2]
            assert res.json()["stress"]==12 and res.json()["continuous"] and res.json()["extra"][3][1]==4.25
            review=dict(run=res.json()["runs"][0]["id"], approved=True)
            assert api.post(url+"/review",json=review).status_code==(200 if role=="admin" else 403)
        assert api.get(url).json()["runs"][0]["approved"]
        os.utime(path,(1,1))
        assert api.get(url).json()["cpu"] is None
        assert api.post(url+"/review",json=review).status_code==409
        path.write_text("{}")
        assert api.get(url).status_code==503
        app.dependency_overrides[identity.identity]=lambda: ("other","uid","admin")
        assert api.get(url).status_code==403
    finally:
        app.dependency_overrides.pop(identity.identity,None)


def test_demo_scope_and_read_only(api):
    from backend import identity
    login=identity.Login(email="demo@example.test",password="test-only-password")
    uid=identity.create_user("demo",login,"demo")
    headers=sign(api,login.email)
    for machine in ("sample","private"):
        store.put("demo","plant",machine,"device",dict(factory="plant",machine=machine,
                  profile="cnc",device_id="internal-"+machine),"registration")
        store.put("demo","plant",machine,"asset",dict(serial="DEMO-"+machine.upper(),label="secret"))
    assert api.get("/api/portfolio",headers=headers).json()["assets"]==[]
    store.put("demo",identity.ORG,uid,"demo_scope",dict(devices={
        "plant/sample":dict(device_id="internal-sample",profile="cnc",make="Example",model="Mill")}))
    res=api.get("/api/portfolio",headers=headers)
    assert [a["machine"] for a in res.json()["assets"]]==["sample"]
    assert all(s not in res.text for s in ("internal","secret","private","lease"))
    assert list(api.get("/api/reports/monthly?month=2026-12",headers=headers).json())==["plant/sample"]
    for route in ("users","server-health","training","fleet"):
        assert api.get("/api/"+route,headers=headers).status_code==403
    for route in ("assets/plant/sample","profile","devices","applications"):
        assert api.post("/api/"+route,json={},headers=headers).status_code==403
    store.put("demo",identity.ORG,uid,"account_status",dict(active=False))
    assert api.get("/api/portfolio",headers=headers).status_code==403


def test_dealer_scope_and_reassignment(api):
    password="test-only-password"
    api.post("/api/setup",json=dict(email="admin@example.test",password=password)).raise_for_status()
    admin=sign(api,"admin@example.test")
    def create(name,role,dealer=None):
        return api.post("/api/organisations",headers=admin,json=dict(
            name=name,email=name+"@example.test",role=role,dealer=dealer,password=password))
    d1,d2=[create(n,"dealer").json()["uid"] for n in ("east","west")]
    c1,c2=[create(n,"customer",d).json()["uid"] for n,d in (("alpha",d1),("beta",d2))]
    assert create("bad","customer",c1).status_code==422
    for name,uid in (("a",c1),("b",c2)):
        api.post("/api/devices",headers=admin,json=dict(factory="f",machine=name,device_id=name,profile="cnc")).raise_for_status()
        api.post("/api/assignments/f/"+name,headers=admin,json=dict(customer=uid,start="2026-01-01",outcome="leased")).raise_for_status()
    east=sign(api,"east@example.test")
    west=sign(api,"west@example.test")
    alpha=sign(api,"alpha@example.test")
    def portfolio(h):
        return api.get("/api/portfolio",headers=h).json()
    def monthly(h):
        return set(api.get("/api/reports/monthly?month=2026-05",headers=h).json())
    assert monthly(east)==monthly(alpha)=={"f/a"}
    assert monthly(west)=={"f/b"}
    assert [x["uid"] for x in portfolio(east)["organisations"]]==[c1]
    assert portfolio(east)["assets"][0]["lease"]=={"customer":c1}
    assert not portfolio(alpha)["organisations"]
    assert api.get("/api/users",headers=east).status_code==403
    assert api.post("/api/profile",headers=alpha,json=dict(name="A",dealer=d2)).status_code==422
    path="/api/organisations/"+c1
    for h in (east,west,alpha):
        assert api.post(path,headers=h,json=dict(name="A",dealer=d2)).status_code==403
    api.post(path,headers=admin,json=dict(name="A",dealer=d2)).raise_for_status()
    assert not portfolio(east)["assets"] and not monthly(east)
    assert monthly(west)=={"f/a","f/b"} and monthly(alpha)=={"f/a"}
    assert len(portfolio(west)["assets"])==2 and len(portfolio(alpha)["assets"])==1

def test_document_rules():
    from backend import lease_documents as d
    for entity,total in zip(d.ENTITIES,[12,14,16,16]):
        rules=d.checklist(entity,d.Options(),20000000)
        assert sum(rules.values())==total
        assert ("business_pan" in rules)==(entity!=d.ENTITIES[0])
        assert "project" not in rules and "valuation" not in rules
        assert not rules["udyam"] and not rules["debt"]
        high=d.checklist(entity,d.Options(high=True),1)
        assert high["project"] and high["worth"] and not high["collateral"]
        all_flags=d.checklist(entity,d.Options(collateral=True,debt=True,used=True,msme=True),1)
        assert all(all_flags[k] for k in ("project","worth","collateral","debt","valuation","udyam"))


def test_upload_expiry_and_limits(api, monkeypatch):
    from backend import lease_documents as d
    from contextlib import closing
    from fastapi import HTTPException
    import base64
    a = ("demo", "abc", "customer")
    raw = b"%PDF-1.4\n%%EOF"
    upload = d.Upload(kind="bank", customer="abc", mime=d.PDF, content=base64.b64encode(raw).decode())
    monkeypatch.setattr(d, "LIMIT", len(raw)-1)
    with pytest.raises(HTTPException):
        d.validate(upload)
    monkeypatch.setattr(d, "LIMIT", len(raw))
    ref = d.stage(upload,a)["ref"]
    with closing(d.drafts()) as db, db:
        assert db.execute("SELECT count(*) FROM drafts WHERE ref=?", (ref,)).fetchone()[0] == 1
        db.execute("UPDATE drafts SET created=0")
    with closing(d.drafts()) as db:
        assert db.execute("SELECT count(*) FROM drafts").fetchone()[0] == 0
