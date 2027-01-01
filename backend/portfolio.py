"""Equipment configuration, assignment ledger and role-specific portfolio views."""
from datetime import date
from typing import Literal, Optional, Dict
import time
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict
from . import store
from .identity import dealer_customers, Slug, identity, admin, profiles, lock, latest

router = APIRouter(prefix="/api")


class Asset(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    label: str = Field(default="", max_length=100)
    make: str = Field(default="",max_length=100)
    model: str = Field(default="",max_length=100)
    serial: str = Field(default="", max_length=100)
    rated: Optional[float] = Field(default=None, gt=0)
    initial: float = Field(default=0, ge=0)
    sensors: Optional[Dict[Slug,Optional[float]]] = Field(default=None,max_length=64)


class Lease(BaseModel):
    customer: Optional[Slug] = None
    financier: Optional[Slug] = None
    start: Optional[date] = None
    daily: Optional[float] = Field(default=None,ge=0,le=24)
    years: int = Field(default=5,ge=1,le=30)
    outcome: Literal["available","leased","bought_back","marketplace","sold"] = "available"
    revision: str = ""


def current(t,f,m,kind):
    rows=store.read(t,kind,f,m,1)
    return rows[0]["body"] if rows else {}


def record(t,f,m,kind,body,actor):
    if not store.read(t,"device",f,m,1):
        raise HTTPException(404)
    revision=str(time.time_ns())
    store.put(t,f,m,kind,dict(body,actor=actor,revision=revision),revision)
    return {"ok":True}


@router.post("/assets/{f}/{m}")
def configure(f:Slug,m:Slug,data:Asset,a=Depends(admin)):
    if store.archived(a[0],f,m): raise HTTPException(409,"Restore equipment first")
    return record(a[0],f,m,"asset",data.model_dump(),a[1])


def anniversary(start,years):
    try:
        return start.replace(year=start.year+years)
    except ValueError:
        return start.replace(year=start.year+years,day=28)


@router.post("/assignments/{f}/{m}")
def assign(f:Slug,m:Slug,data:Lease,a=Depends(admin)):
    t,uid,_=a
    with lock:
        old=current(t,f,m,"lease")
        if old.get("outcome")=="archived": raise HTTPException(409,"Restore equipment first")
        if old.get("revision","")!=data.revision:
            raise HTTPException(409,"Assignment changed. Refresh to review.")
        for role in ("customer","financier"):
            user=getattr(data,role)
            if user and (latest(t,"organisation",user) or {}).get("role")!=role:
                raise HTTPException(422,"Invalid "+role)
        if data.customer:
            if not data.start or data.start>date.today() or data.outcome!="leased":
                raise HTTPException(422,"A current lease needs a customer and a start date on or before today")
        elif data.outcome=="leased":
            raise HTTPException(422,"Choose a customer first")
        if data.outcome in ("bought_back","sold") and data.financier:
            raise HTTPException(422,"Release financing access before closing the asset")
        if data.outcome in ("marketplace","bought_back") and old.get("outcome") not in ("leased",data.outcome):
            raise HTTPException(422,"Record an active lease before its buyback decision")
        if data.outcome=="sold" and old.get("outcome") not in ("marketplace","sold"):
            raise HTTPException(422,"Move the asset to marketplace review first")
        body=data.model_dump(mode="json")
        if data.customer:
            body["due"]=anniversary(data.start,data.years).isoformat()
        else:
            body.update(start=None,due=None,daily=None)
        return record(t,f,m,"lease",body,uid)


def life(asset,run,lease):
    total=asset.get("initial",0)+run/3600
    rated=asset.get("rated")
    left=max(0,rated-total) if rated else None
    days=(date.fromisoformat(lease["due"])-date.today()).days if lease.get("due") else -1
    daily=lease.get("daily")
    forecast=None
    if days>=0 and daily is not None and left is not None:
        forecast=round(max(0,left-days*daily),2)
    return dict(at_buyback=forecast,daily=daily,hours=round(total,2),remaining=round(left,2) if rated else None,
                percent=round(100*left/rated,2) if rated else None)


def demo_devices(t, uid):
    # A fixed set of simulated registrations. Never opt in newly added equipment.
    scope = (latest(t, "demo_scope", uid) or {}).get("devices", {})
    for row in store.devices(t):
        f, m = row["factory"], row["machine"]
        allowed = scope.get(f + "/" + m)
        if not allowed or allowed["device_id"] != row["body"]["device_id"]:
            continue
        asset = current(t, f, m, "asset")
        if asset.get("serial") != "DEMO-" + m.upper() or allowed["profile"] != row["body"]["profile"]:
            continue
        yield row, allowed


def demo_portfolio(t, uid, overview):
    assets = []
    for row, allowed in demo_devices(t, uid):
        d = row["body"]
        info = overview(t, d)
        # Only show sensor keys defined for the simulated equipment profile.
        from .main import profiles as sensor_profiles
        metrics = {k: v for k, v in info["metrics"].items()
                   if k in sensor_profiles.get(d["profile"], {}) and type(v) in (float, int)}
        assets.append(dict(factory=row["factory"], machine=row["machine"], label=row["machine"],
                           profile=d["profile"], make=allowed["make"], model=allowed["model"],
                           serial="DEMO-" + row["machine"].upper(), state=info["state"],
                           health=info["health"], run=info["run"], idle=info["idle"],
                           hours=round(info["run"]/3600, 2), metrics=metrics,
                           last_seen=info["history"][-1]["timestamp"] if info["history"] else None))
    return dict(role="demo", assets=assets, organisations=[], discoveries=[], archived=[])


def portfolio(t,uid,role,overview):
    if role == "demo":
        return demo_portfolio(t, uid, overview)
    customers = dealer_customers(t,uid) if role=="dealer" else {}
    staff=role in ("admin","developer")
    registered=set()
    assets=[]
    removed=[]
    for d in store.records(t,"device"):
        f,m=d["factory"],d["machine"]
        registered.add((f,m))
        lease=current(t,f,m,"lease")
        if lease.get("outcome")=="archived":
            if role=="admin":
                removed.append(dict(factory=f,machine=m,profile=d["body"]["profile"],revision=lease["revision"]))
            continue
        if role=="dealer":
            if lease.get("customer") not in customers:
                continue
        elif not staff and lease.get(role)!=uid:
            continue
        asset=current(t,f,m,"asset")
        for field in ("make","model","serial"):
            asset.setdefault(field,d["body"].get(field,""))
        info=overview(t,d["body"],lease.get("start"))
        item=dict(factory=f,machine=m,profile=d["body"]["profile"],label=asset.get("label") or m,
            make=asset["make"],model=asset["model"],idle=info["idle"],run=info["run"],serial=asset.get("serial"),state=info["state"],health=info["health"],
            lease_hours=round(info["lease_seconds"]/3600,2) if lease.get("start") else None,
            start=lease.get("start"),due=lease.get("due"),outcome=lease.get("outcome","available"),
            last_seen=info["history"][-1]["timestamp"] if info["history"] else None,
            **life(asset,info["run"],lease))
        if role=="dealer":
            item["lease"]={"customer":lease["customer"]}
        if staff:
            item.update(config=asset,lease=lease,metrics=info["metrics"],limits=info["limits"],
                missing=info["missing"],history=store.read(t,"lease",f,m,100),
                reviews=store.read(t,"assessment",f,m,12))
        assets.append(item)
    discoveries=[]
    if role=="admin":
        discoveries=[dict(**r["body"],first_seen=r["ts"]) for r in store.records(t,"discovery")
                     if (r["factory"],r["machine"]) not in registered]
    return dict(discoveries=discoveries,archived=removed,role=role,organisation=latest(t,"organisation",uid),assets=assets,
                organisations=list(profiles(t).values()) if staff else list(customers.values()))


class ArchiveChange(BaseModel):
    archived: bool
    revision: str = ""


@router.post("/archive/{f}/{m}")
def archive(f:Slug,m:Slug,data:ArchiveChange,a=Depends(admin)):
    with lock:
        old=current(a[0],f,m,"lease")
        if old.get("revision","")!=data.revision or data.archived==(old.get("outcome")=="archived"):
            raise HTTPException(409,"Equipment status changed. Refresh and try again.")
        return record(a[0],f,m,"lease",dict(outcome="archived" if data.archived else "available",
                      customer=None,financier=None,start=None,due=None),a[1])
