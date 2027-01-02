"""Document rules shared by the application API and its checklist."""
import base64
import json
import os
import sqlite3
import time
import uuid
from contextlib import closing
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from . import store

ENTITIES = ["Sole Proprietorship", "Partnership Firm", "LLP", "Pvt. Ltd. / Public Ltd. / OPC"]
SECTIONS = ["Identity & business registration", "Constitutional documents",
            "Financial health, cash flow & debt", "Equipment & lease details", "High-ticket / secured lease"]
LIMIT = 10 * 1024**2
PDF = "application/pdf"
IMAGES = ["image/jpeg", "image/png"]
ALL = [PDF, *IMAGES]


class Options(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    msme: bool = False
    high: bool = False
    collateral: bool = False
    debt: bool = False
    used: bool = False


def slot(section, key, label, hint="", required=True, types=ALL, entities="0123", show=""):
    return dict(section=section, key=key, label=label, hint=hint, required=required,
                types=types, entities=entities, show=show)


SLOTS = [
    slot(0,"pan","Promoter / partner / director PAN card"),
    slot(0,"address","Promoter / partner / director address proof","Aadhaar, passport, voter ID or driving licence"),
    slot(0,"photo","Recent passport-size photograph",types=IMAGES),
    slot(0,"business_pan","Business PAN card",entities="123"),
    slot(0,"udyam","Udyam registration certificate","Required for MSME classification",required="msme"),
    slot(0,"gst","GST registration certificate"),
    slot(0,"premises","Business address proof","Utility bill, property tax receipt or registered rent / lease agreement"),
    slot(1,"trade","Shop & Establishment / trade licence",entities="0"),
    slot(1,"deed","Partnership deed",entities="1"),
    slot(1,"authority","Letter of authority",entities="1"),
    slot(1,"registration","Firm registration certificate",required=False,entities="1"),
    slot(1,"incorporation","Certificate of incorporation",entities="23"),
    slot(1,"agreement","LLP agreement",entities="2"),
    slot(1,"partners","Designated partners list",entities="2"),
    slot(1,"resolution","Resolution / letter of authority",entities="2"),
    slot(1,"constitution","MoA & AoA",entities="3"),
    slot(1,"board","Board resolution / letter of authority",entities="3"),
    slot(1,"directors","Directors & shareholding pattern",entities="3"),
    slot(1,"shop","Shop & Establishment licence",required=False,entities="123"),
    slot(2,"bank","Bank statements","Last 6–12 months for all operative accounts. Original e-PDF preferred.",types=[PDF]),
    slot(2,"returns","GST returns","Last 12 months of GSTR-3B / GSTR-1",types=[PDF]),
    slot(2,"itr","Income tax returns (ITR)","Last 2–3 years with computation of income",types=[PDF]),
    slot(2,"audit","Audited balance sheet & P&L statement","Last 2–3 years, CA-certified",types=[PDF]),
    slot(2,"debt","Existing debt / lease statements","Sanction letters, repayment schedules or statements of account",required="debt"),
    slot(3,"quote","Proforma invoice / supplier quotation","Include the supplier GSTIN",types=[PDF]),
    slot(3,"spec","Machinery specification sheet","Make, model, capacity and year",types=[PDF]),
    slot(3,"valuation","Valuation report",show="used"),
    slot(4,"project","Detailed project report (DPR) & CMA data",show="high"),
    slot(4,"worth","CA-certified promoter net worth statement",show="high"),
    slot(4,"collateral","Collateral documents","Property title / sale deed, property tax receipt and 12–15 year encumbrance certificate",required="collateral",show="high"),
]
BY_KEY = {s["key"]:s for s in SLOTS}


def checklist(entity, options, price):
    if entity not in ENTITIES:
        raise HTTPException(422, "Select a business type")
    flags = options.model_dump()
    flags["high"] |= price > 20000000 or flags["collateral"]
    index = str(ENTITIES.index(entity))
    return {s["key"]: flags.get(s["required"], s["required"]) for s in SLOTS
            if index in s["entities"] and flags.get(s["show"], True)}


class Upload(BaseModel):
    customer: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    kind: str
    mime: str
    content: str


def validate(data):
    if data.mime not in BY_KEY.get(data.kind, {}).get("types", []):
        raise HTTPException(422, "Unsupported file type")
    if len(data.content) > 4*((LIMIT+2)//3):
        raise HTTPException(422, "Maximum file size is 10 MB")
    try:
        raw = base64.b64decode(data.content, validate=True)
    except ValueError:
        raise HTTPException(422, "Invalid file encoding")
    valid = {PDF: raw.startswith(b"%PDF-") and b"%%EOF" in raw[-1024:],
             "image/jpeg": raw.startswith(b"\xff\xd8\xff") and raw.endswith(b"\xff\xd9"),
             "image/png": raw.startswith(b"\x89PNG\r\n\x1a\n") and raw.endswith(b"IEND\xaeB`\x82")}
    if len(raw) > LIMIT or not valid[data.mime]:
        raise HTTPException(422, "Check the file format and 10 MB limit")
    return raw


def drafts():
    path = str(store.db)+".uploads"
    os.close(os.open(path, os.O_CREAT | os.O_WRONLY, 0o600))
    db = sqlite3.connect(path, timeout=10)
    db.execute("PRAGMA secure_delete=ON")
    db.execute("CREATE TABLE IF NOT EXISTS drafts (ref TEXT PRIMARY KEY, owner TEXT, kind TEXT, mime TEXT, created INTEGER, content BLOB)")
    with db:
        db.execute("DELETE FROM drafts WHERE created < ?", (time.time()-86400,))
    return db


def owner(a, customer):
    return json.dumps([*a, customer])


def stage(data, a):
    raw = validate(data)
    ref = uuid.uuid4().hex
    with closing(drafts()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        who = owner(a, data.customer)
        if db.execute("SELECT count(*) FROM drafts WHERE owner=?", (who,)).fetchone()[0] >= 80:
            raise HTTPException(429, "Too many pending uploads. Remove unused files or retry tomorrow.")
        db.execute("INSERT INTO drafts VALUES (?,?,?,?,?,?)", (ref,who,data.kind,data.mime,time.time(),raw))
    return {"ref":ref}


def attach(a, data, item, org):
    rules = checklist(data.request.company.entity, data.options, data.request.price)
    if data.mode=="refresh":
        rules["debt"]=True
    keys = {k.split("-",1)[0] for k in data.files}
    missing = [BY_KEY[k]["label"] for k,v in rules.items() if v and k not in keys]
    if missing or keys - rules.keys() or len(set(data.files.values())) != len(data.files):
        raise HTTPException(422, "Missing documents: "+", ".join(missing) if missing else "Check selected documents")
    who = owner(a,data.customer)
    with closing(drafts()) as db, db:
        pending = {}
        for key,ref in data.files.items():
            if item["files"].get(key) == ref:
                continue
            kind = key.split("-",1)[0]
            if not db.execute("SELECT 1 FROM drafts WHERE ref=? AND owner=? AND kind=?", (ref,who,kind)).fetchone():
                raise HTTPException(422, "Re-upload "+BY_KEY[kind]["label"]+" (expired or unavailable)")
            pending[key] = ref
        for ref in pending.values():
            row = db.execute("SELECT mime,content FROM drafts WHERE ref=? AND owner=?", (ref,who)).fetchone()
            if not row:
                raise HTTPException(422, "Upload expired. Please reattach the document.")
            mime,raw = row
            store.put(a[0], org, ref, "application_file",
                      dict(content=base64.b64encode(raw).decode(),mime=mime), "file")
        item["files"] = data.files.copy()
        item["options"] = data.options.model_dump()
    return list(pending.values())
