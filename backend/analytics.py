import time
from functools import lru_cache
from itertools import islice
from threading import Lock
from sklearn.ensemble import IsolationForest

# lru_cache allows parallel misses. Coalesce identical sensor windows when
# Portfolio and Monitoring refresh together, retaining parallelism for others.
_fit_locks = [Lock() for _ in range(64)]


def unusual(rows):
    with _fit_locks[hash(rows) % len(_fit_locks)]:
        return _fit(rows)


@lru_cache(maxsize=128)
def _fit(rows):
    model = IsolationForest(n_estimators=24, random_state=4, contamination=.03).fit(rows[:-1])
    return model.predict(rows[-1:])[0] < 0


def initial(rules):
    return dict(run=0, idle=0, lease=0, usage=[r["used"] for r in rules],
                timers=[0]*len(rules))


def accumulate(samples, rules, state, start=None, recent=None, cutoff=0):
    """Fold each interval exactly once, including timers spanning checkpoints."""
    usage, timers = state["usage"], state["timers"]
    run, idle = state["run"], state["idle"]
    for a,b in zip(samples,islice(samples,1,None)):
        dt=b["timestamp"]-a["timestamp"]
        if dt>20 or a["state"]!="running":
            timers=[0]*len(rules)
            if dt<=20 and a["state"]=="idle": idle+=dt
            continue
        run+=dt
        if start is not None:
            state["lease"] += max(0,b["timestamp"]-max(a["timestamp"],start))
        for i,r in enumerate(rules):
            if a["timestamp"]<r.get("since",0): continue
            high=r["metric"] in a["metrics"] and a["metrics"][r["metric"]]>r["threshold"]
            prev=timers[i]
            timers[i]=prev+dt if high else 0
            extra=max(0,timers[i]-max(prev,r["duration"]))
            if recent is not None and a["timestamp"]>=cutoff and r["metric"] in a["metrics"]:
                recent[i][0]+=dt
                recent[i][1]+=extra
            usage[i]+=(dt+extra*(r["factor"]-1))/3600
    state.update(run=run, idle=idle, timers=timers)


def analyse(samples,rules,limits,state=None,start=None):
    if state is None:
        state=initial(rules)
    recent=[[0,0] for _ in rules]
    cutoff=samples[-1]["timestamp"]-3600 if samples else 0
    accumulate(samples, rules, state, start, recent, cutoff)
    run, idle, usage = state["run"], state["idle"], state["usage"]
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
    if len(rows)>=40 and unusual(tuple(map(tuple,rows))):
        alerts.append("Unusual sensor pattern")
    online=time.time()-latest.get("timestamp",0)<20
    if not online:
        for r in rules:
            r["projected_hours"]=None
            r["wear_rate"]=None
    return dict(state=latest["state"] if online else "offline",metrics=metrics,run=run,idle=idle,
        utilization=round(100*run/max(1,run+idle)),alerts=alerts,
        health=max(0,100-18*len(alerts)) if metrics else None,components=rules)
