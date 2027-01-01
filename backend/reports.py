"""Calendar reporting from observed machine intervals."""
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException
from . import store
from .identity import identity, dealer_customers
from .portfolio import current, demo_devices

router=APIRouter(prefix="/api/reports")
IST=timezone(timedelta(hours=5, minutes=30))


def bounds(month):
    try:
        start=datetime.strptime(month,"%Y-%m").replace(tzinfo=IST)
        end=(start+timedelta(days=32)).replace(day=1)
    except (ValueError,OverflowError):
        raise HTTPException(422,"Use YYYY-MM")
    return int(start.timestamp()),int(end.timestamp())


def summarize(readings,start,end):
    times={"running":0,"idle":0,"stopped":0,"fault":0}
    days={}
    newer=None
    for row in readings:
        t=row["ts"]
        if t>=end:
            newer=t
            continue
        if t<start-20:
            break
        if newer is not None and 0<newer-t<=20:
            left,right=max(t,start),min(newer,end)
            state=row["body"]["state"]
            while left<right:
                day=(left+19800)//86400
                stop=min(right,(day+1)*86400-19800)
                bucket=days.setdefault(str(datetime.fromtimestamp(left,IST).day),dict.fromkeys(times,0))
                bucket[state]+=stop-left
                times[state]+=stop-left
                left=stop
        newer=t
    return dict(**times,days=days)


@router.get("/monthly")
def monthly(month:str,a=Depends(identity)):
    start,end=bounds(month)
    t,uid,role=a
    customers=dealer_customers(t,uid) if role=="dealer" else {}
    results={}
    devices = (row for row, _ in demo_devices(t, uid)) if role == "demo" else store.devices(t)
    for device in devices:
        f,m=device["factory"],device["machine"]
        lease=current(t,f,m,"lease")
        lower=start
        if role in ("customer","financier","dealer"):
            if role=="dealer":
                if lease.get("customer") not in customers:
                    continue
            elif lease.get(role)!=uid:
                continue
            if lease.get("start"):
                lower=max(start,int(datetime.fromisoformat(lease["start"]).replace(tzinfo=timezone.utc).timestamp()))
        results[f+"/"+m]=summarize(store.month_readings(t,f,m,lower,end),lower,end)
    return results
