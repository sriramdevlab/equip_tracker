import json, os, sqlite3, time, uuid
from contextlib import closing, contextmanager, nullcontext
from contextvars import ContextVar
import httpx

url=os.getenv("SUPABASE_URL")
db=os.getenv("DB_PATH","monitor.db")
@contextmanager
def connection():
    # The SQLite transaction context alone does not close the file handle.
    with closing(sqlite3.connect(db, timeout=15)) as con, con:
        yield con

if url:
    key=os.environ["SUPABASE_SERVICE_KEY"]
    api=httpx.Client(base_url=url+"/rest/v1/",headers={"apikey":key,"Authorization":"Bearer "+key})


def init_sqlite():
    with connection() as con:
        con.execute("pragma journal_mode=WAL").fetchone()
        con.executescript("""create table if not exists monitoring(
        tenant text,factory text,machine text,kind text,id text,ts integer,body text,
        primary key(tenant,factory,machine,kind,id));
        create index if not exists monitor_time on monitoring(tenant,factory,machine,kind,ts desc);
        create index if not exists monitor_metadata on monitoring(tenant,kind,ts desc,id desc)
          where kind!='telemetry';
        create table if not exists runtime_prefix(
          tenant text, factory text, machine text, leased integer,
          signature text, boundary integer, totals text,
          primary key(tenant,factory,machine,leased));
        create trigger if not exists prefix_late after insert on monitoring
          when new.kind='telemetry' begin
          delete from runtime_prefix where tenant=new.tenant and factory=new.factory
            and machine=new.machine and boundary>=new.ts;
        end;
        create trigger if not exists prefix_delete after delete on monitoring
          when old.kind='telemetry' begin
          delete from runtime_prefix where tenant=old.tenant and factory=old.factory
            and machine=old.machine;
        end;
        create trigger if not exists prefix_update after update on monitoring
          when old.kind='telemetry' or new.kind='telemetry' begin
          delete from runtime_prefix where
            (tenant=old.tenant and factory=old.factory and machine=old.machine)
            or (tenant=new.tenant and factory=new.factory and machine=new.machine and boundary>=new.ts);
        end;""")

if not url:
    init_sqlite()


def put(tenant,factory,machine,kind,body,id=None,ts=None):
    row=dict(tenant=tenant,factory=factory,machine=machine,kind=kind,id=id or uuid.uuid4().hex,
             ts=ts or int(time.time()),body=body)
    if url:
        api.post("monitoring",json=row,headers={"Prefer":"resolution=ignore-duplicates"}).raise_for_status()
    else:
        row["body"]=json.dumps(body)
        with connection() as con:
            con.execute("insert or ignore into monitoring values(?,?,?,?,?,?,?)",tuple(row.values()))

_reader = ContextVar("reader", default=None)

@contextmanager
def read_session():
    """Reuse one SQLite connection for the many lookups in a single request."""
    if url:
        yield
        return
    with connection() as con:
        token = _reader.set(con)
        try:
            yield
        finally:
            _reader.reset(token)

def reader():
    return nullcontext(_reader.get()) if _reader.get() is not None else connection()

def samples(tenant, factory, machine):
    if url:
        return [row["body"] for row in records(tenant,"telemetry",factory,machine)][::-1]
    with reader() as con:
        return [json.loads(row[0]) for row in con.execute(
            """select body from monitoring where tenant=? and factory=? and machine=?
               and kind='telemetry' order by ts,id""", (tenant,factory,machine))]

def read(tenant,kind,factory=None,machine=None,limit=720,offset=0):
    where=dict(tenant=tenant,kind=kind)
    if factory: where["factory"]=factory
    if machine: where["machine"]=machine
    if url:
        return api.get("monitoring",params={**{k:"eq."+v for k,v in where.items()},
            "order":"ts.desc,id.desc","limit":limit,"offset":offset}).raise_for_status().json()
    metadata = kind != "telemetry" and not machine
    # Expose the partial-index predicate to SQLite. Registrations can share
    # both timestamp and ID, so preserve deterministic ordering across pages.
    extra = " and kind!='telemetry'" if metadata else ""
    order = "ts desc,id desc,factory,machine" if metadata else "ts desc,id desc"
    with reader() as con:
        con.row_factory=sqlite3.Row
        return [dict(r,body=json.loads(r["body"])) for r in con.execute(
            "select * from monitoring where "+" and ".join(k+"=?" for k in where)+
            extra + " order by " + order + " limit ? offset ?",[*where.values(),limit,offset])]


def records(tenant,kind,factory=None,machine=None):
    offset=0
    while True:
        rows=read(tenant,kind,factory,machine,720,offset)
        yield from rows
        if len(rows)<720:
            return
        offset+=len(rows)


def archived(t,f,m):
    rows=read(t,"lease",f,m,1)
    return bool(rows and rows[0]["body"].get("outcome")=="archived")


def devices(t):
    for row in records(t,"device"):
        if not archived(t,row["factory"],row["machine"]):
            yield row


def month_readings(tenant,factory,machine,start,end):
    """Read only the reporting window, including neighbours for boundary intervals."""
    if start>=end:
        return
    if url:
        offset=0
        while True:
            params={"tenant":"eq."+tenant,"factory":"eq."+factory,"machine":"eq."+machine,
                    "kind":"eq.telemetry","and":f"(ts.gte.{start-20},ts.lte.{end+20})",
                    "order":"ts.desc,id.desc","limit":720,"offset":offset,"select":"ts,body"}
            rows=api.get("monitoring",params=params).raise_for_status().json()
            yield from rows
            if len(rows)<720:
                return
            offset+=len(rows)
    else:
        with connection() as con:
            rows=con.execute("""select ts,json_extract(body,'$.state') from monitoring
                where tenant=? and factory=? and machine=? and kind='telemetry'
                and ts between ? and ? order by ts desc,id desc""",
                (tenant,factory,machine,start-20,end+20))
            for ts,state in rows:
                yield {"ts":ts,"body":{"state":state}}
