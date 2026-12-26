import time
from sklearn.ensemble import IsolationForest

def analyse(samples,rules,limits):
    run=idle=0
    usage=[r["used"] for r in rules]
    recent=[[0,0] for _ in rules]
    cutoff=samples[-1]["timestamp"]-3600 if samples else 0
    timers=[0]*len(rules)
    for a,b in zip(samples,samples[1:]):
        dt=b["timestamp"]-a["timestamp"]
        if dt>20 or a["state"]!="running":
            timers=[0]*len(rules)
            if dt<=20 and a["state"]=="idle": idle+=dt
            continue
        run+=dt
        for i,r in enumerate(rules):
            if a["timestamp"]<r.get("since",0): continue
            high=r["metric"] in a["metrics"] and a["metrics"][r["metric"]]>r["threshold"]
            prev=timers[i]
            timers[i]=prev+dt if high else 0
            extra=max(0,timers[i]-max(prev,r["duration"]))
            if a["timestamp"]>=cutoff and r["metric"] in a["metrics"]:
                recent[i][0]+=dt
                recent[i][1]+=extra
            usage[i]+=(dt+extra*(r["factor"]-1))/3600
    alerts=[]
    for r,u,(observed,accelerated) in zip(rules,usage,recent):
        r["left"]=max(0,r["rated"]-u)
        r["percent"]=round(100*r["left"]/r["rated"],2)
        r["observed_seconds"]=observed
        r["accelerated_seconds"]=accelerated
        rate=1+(r["factor"]-1)*accelerated/observed if observed>=60 else None
        r["wear_rate"]=rate
        r["projected_hours"]=r["left"]/rate if rate is not None else None
        if r["percent"]<=r["warn"]: alerts.append(r["name"]+" life low")
    latest=samples[-1] if samples else {}
    metrics=latest.get("metrics",{})
    for k,v in metrics.items():
        if k in limits and v>limits[k]: alerts.append(k+" above limit")
    keys=sorted(metrics)
    rows=[[s["metrics"][k] for k in keys] for s in samples[-240:] if keys and all(k in s["metrics"] for k in keys) and s["state"]==latest["state"]]
    if len(rows)>=40:
        model=IsolationForest(n_estimators=24,random_state=4,contamination=.03).fit(rows[:-1])
        if model.predict(rows[-1:])[0]<0: alerts.append("Unusual sensor pattern")
    online=time.time()-latest.get("timestamp",0)<20
    if not online:
        for r in rules:
            r["projected_hours"]=None
            r["wear_rate"]=None
    return dict(state=latest["state"] if online else "offline",metrics=metrics,run=run,idle=idle,
        utilization=round(100*run/max(1,run+idle)),alerts=alerts,
        health=max(0,100-18*len(alerts)) if metrics else None,components=rules)
