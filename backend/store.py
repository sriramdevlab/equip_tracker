import json, os, sqlite3, time, uuid
import httpx

url=os.getenv("SUPABASE_URL")
db=os.getenv("DB_PATH","monitor.db")
if url:
    key=os.environ["SUPABASE_SERVICE_KEY"]
    api=httpx.Client(base_url=url+"/rest/v1/",headers={"apikey":key,"Authorization":"Bearer "+key})
else:
    with sqlite3.connect(db) as con:
        con.executescript("""create table if not exists monitoring(
        tenant text,factory text,machine text,kind text,id text,ts integer,body text,
        primary key(tenant,factory,machine,kind,id));
        create index if not exists monitor_time on monitoring(tenant,factory,machine,kind,ts desc);""")

def put(tenant,factory,machine,kind,body,id=None,ts=None):
    row=dict(tenant=tenant,factory=factory,machine=machine,kind=kind,id=id or uuid.uuid4().hex,
             ts=ts or int(time.time()),body=body)
    if url:
        api.post("monitoring",json=row,headers={"Prefer":"resolution=ignore-duplicates"}).raise_for_status()
    else:
        row["body"]=json.dumps(body)
        with sqlite3.connect(db) as con:
            con.execute("insert or ignore into monitoring values(?,?,?,?,?,?,?)",tuple(row.values()))

def read(tenant,kind,factory=None,machine=None,limit=720,offset=0):
    where=dict(tenant=tenant,kind=kind)
    if factory: where["factory"]=factory
    if machine: where["machine"]=machine
    if url:
        return api.get("monitoring",params={**{k:"eq."+v for k,v in where.items()},
            "order":"ts.desc,id.desc","limit":limit,"offset":offset}).raise_for_status().json()
    with sqlite3.connect(db) as con:
        con.row_factory=sqlite3.Row
        return [dict(r,body=json.loads(r["body"])) for r in con.execute(
            "select * from monitoring where "+" and ".join(k+"=?" for k in where)+
            " order by ts desc,id desc limit ? offset ?",[*where.values(),limit,offset])]
