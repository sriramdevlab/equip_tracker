"""One quoted machine per application. Store private files separately from list responses."""
from contextlib import closing
import time
import uuid
from datetime import date
from typing import Optional, Literal, Annotated
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from . import identity, store, portfolio, onboarding as flow, lease_documents as docs

router = APIRouter(prefix="/api/applications")
ORG = identity.ORG
Slug = identity.Slug


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class Company(Input):
    legal_name: str = Field(min_length=2, max_length=150)
    entity: str = Field(min_length=2, max_length=80)
    gstin: str = Field(default="", pattern=r"^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9])?$")
    registration: str = Field(default="", pattern=r"^([A-Z0-9-]{3,30})?$")
    incorporated: date
    address: str = Field(min_length=5, max_length=400)
    signatory: str = Field(min_length=2, max_length=100)
    phone: str = Field(pattern=r"^\+?[0-9]{10,15}$")
    email: str = Field(pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$", max_length=254)


class Request(Input):
    company: Company
    equipment: str = Field(min_length=2, max_length=120)
    model: str = Field(min_length=1, max_length=120)
    supplier: str = Field(min_length=2, max_length=150)
    quote_number: str = Field(min_length=1, max_length=80)
    quote_date: date
    price: float = Field(gt=0, le=1e12)
    site: str = Field(min_length=3, max_length=300)
    consent: Literal[True]


class Submission(Input):
    customer: Slug
    request: Request
    mode: Literal["full","repeat","refresh"] = "full"
    source: Optional[Slug] = None
    confirmed: bool = False
    options: docs.Options = Field(default_factory=docs.Options)
    files: dict[Slug, Annotated[str, Field(pattern=r"^[a-f0-9]{32}$")]] = Field(default_factory=dict, max_length=80)
    revision: str = ""


class Terms(Input):
    monthly: float = Field(gt=0, le=1e12)
    deposit: float = Field(ge=0, le=1e12)
    refund: float = Field(gt=0, le=1e12)
    conditions: str = Field(min_length=10, max_length=1500)


class FileReview(Input):
    revision: Slug
    status: Literal["Approved", "Changes needed", "Pending"]
    comment: str = Field(default="", max_length=600)


class Decision(Input):
    revision: Slug
    action: Slug
    note: str = Field(default="", max_length=600)
    financier: Optional[Slug] = None
    terms: Optional[Terms] = None
    factory: Optional[Slug] = None
    machine: Optional[Slug] = None


def authorized(a, item):
    _, uid, role = a
    return role == "admin" or (role in ("customer", "financier") and item.get(role) == uid)


def load(a, key):
    item = identity.latest(a[0], "application", key)
    if not item or not authorized(a, item):
        raise HTTPException(404, "Application unavailable")
    return item


def save(a, item, stage, note=""):
    before = flow.progress(item) if item.get("stage") else "INTAKE_QUOTE"
    item["progress_stage"] = flow.STAGES[stage]
    item["stage"] = stage
    item["revision"] = str(time.time_ns())
    item["history"].append(dict(stage=stage, role=a[2], actor=a[1], at=int(time.time()), note=note,
        previous=before, progress_stage=item["progress_stage"],revision=item["revision"],
        documents={**item["files"],**item.get("records",{})}))
    store.put(a[0], ORG, item["id"], "application", item, item["revision"])
    return item


def latest_items(t):
    seen = set()
    for row in store.records(t, "application", ORG):
        if row["machine"] not in seen:
            seen.add(row["machine"])
            yield row["body"]


@router.get("")
def listing(a=Depends(identity.identity)):
    if a[2] == "developer":
        raise HTTPException(403)
    if a[2]=="dealer":
        customers=identity.dealer_customers(a[0],a[1])
        return [dict(id=x["id"],customer=customers[x["customer"]]["name"],equipment=x["request"]["equipment"],
                     model=x["request"]["model"],stage=x["stage"],progress_stage=flow.progress(x),
                     updated=x["history"][-1]["at"]) for x in latest_items(a[0]) if x["customer"] in customers]
    return [dict(item,progress_stage=flow.progress(item)) for item in latest_items(a[0]) if authorized(a, item)]


@router.get("/eligibility/{customer}")
def eligibility(customer: Slug,a=Depends(identity.identity)):
    if a[2]!="admin" and not (a[2]=="customer" and customer==a[1]):
        raise HTTPException(403)
    return flow.eligibility(latest_items(a[0]),customer)[0]


@router.post("/{key}/onboarding")
def onboarding(key: Slug, data: flow.Step,a=Depends(identity.identity)):
    with identity.lock:
        item=load(a,key)
        flow.require(data.revision==item["revision"],"Request updated. Refresh before continuing.")
        stage,note=flow.advance(a,item,data,latest_items(a[0]))
        return save(a,item,stage,note)


def submit(data, a, item):
    t, uid, role = a
    if role not in ("admin", "customer") or (role == "customer" and uid != data.customer):
        raise HTTPException(403)
    if (identity.latest(t, "organisation", data.customer) or {}).get("role") != "customer":
        raise HTTPException(422, "Choose a customer account")
    if item["customer"] != data.customer or item.get("revision", "") != data.revision or item.get("stage") not in (None, "Changes requested"):
        raise HTTPException(409, "This application can no longer be edited")
    if max(data.request.company.incorporated, data.request.quote_date) > date.today():
        raise HTTPException(422, "Dates cannot be in the future")
    previous = item["files"].copy()
    reviews = item.get("reviews", {})
    for key, review in reviews.items():
        if review["status"] == "Changes needed" and data.files.get(key) == previous.get(key):
            raise HTTPException(422, "Remove or replace each file marked for changes")
    fast=False
    if data.mode!="full":
        info,prior=flow.eligibility(latest_items(t),data.customer,item["id"])
        flow.require(prior and info["mode"]==data.mode and data.source==prior["id"] and data.confirmed,
                     "Refresh eligibility and confirm the signatory and business details")
        flow.require(data.request.company.model_dump(mode="json")==info["company"] and
                     data.options.model_dump()==prior["options"] and data.request.price<=20000000 and
                     not (data.options.high or data.options.used or data.options.collateral),
                     "Use full review for changes or special equipment")
        allowed=flow.EQUIPMENT | (flow.REFRESH if data.mode=="refresh" else set())
        flow.require(all(k.split("-")[0] in allowed for k in data.files),"Only attach the requested documents")
        inherited={k:v for k,v in prior["files"].items() if k.split("-")[0] not in allowed}
        item["files"].update(inherited)
        data.files.update(inherited)
        reviews.update({k:v for k,v in prior.get("reviews",{}).items() if k in inherited})
        previous.update(inherited)
        item.update(mode=data.mode,source=prior["id"],confirmed_at=int(time.time()),
                    exposure=dict(existing=info["exposure"],delta=data.request.price,
                                  total=info["exposure"]+data.request.price,limit=info["limit"]))
        if data.mode=="repeat":
            item.update(credit_verified_at=prior["credit_verified_at"],credit_valid_until=prior["credit_valid_until"])
            fast=(not item.get("revision") and item["exposure"]["total"]<=info["limit"]
                  and identity.enabled(t,prior["financier"],"financier"))
            if fast:
                item.update(financier=prior["financier"],partner=prior["partner"])
                flow.pending(item)
        if prior.get("mra_until","")>=date.today().isoformat() and prior.get("records",{}).get("signed_mra"):
            item.update(reuse_mra=prior["id"],mra_until=prior["mra_until"],records={"signed_mra":prior["records"]["signed_mra"]})
    elif item.get("mode"):
        for k in ("reuse_mra","mra_until","records","credit_verified_at","credit_valid_until","mode","source","exposure"):
            item.pop(k,None)
    pending = docs.attach(a, data, item, ORG)
    item["reviews"] = {k:v for k,v in reviews.items() if previous.get(k) == item["files"].get(k)}
    item.update(request=data.request.model_dump(mode="json"), verification={"kyc":"Pending", "mca":"Pending"})
    if fast:
        item["verification"]=prior["verification"]
    result = save(a, item, "NBFC review" if fast else "Submitted",
                  "Repeat request within verified exposure limit" if fast else "")
    discard(a, data.customer, pending)
    return result


def discard(a, customer, refs):
    with closing(docs.drafts()) as db, db:
        db.executemany("DELETE FROM drafts WHERE owner=? AND ref=?",
                       [(docs.owner(a,customer),ref) for ref in refs])


@router.get("/checklist")
def checklist(a=Depends(identity.identity)):
    if a[2] not in ("customer", "admin", "financier"):
        raise HTTPException(403)
    return dict(slots=docs.SLOTS, entities=docs.ENTITIES, sections=docs.SECTIONS)


@router.post("/uploads")
def upload(data: docs.Upload, a=Depends(identity.identity)):
    if a[2] != "admin" and not (a[2] == "customer" and a[1] == data.customer):
        raise HTTPException(403)
    if (identity.latest(a[0], "organisation", data.customer) or {}).get("role") != "customer":
        raise HTTPException(422, "Select a customer")
    return docs.stage(data, a)


@router.post("/uploads/{customer}/{ref}/remove")
def remove(customer: Slug, ref: Slug, a=Depends(identity.identity)):
    with identity.lock:
        discard(a, customer, [ref])
    return {"removed":True}


@router.post("")
def create(data: Submission, a=Depends(identity.identity)):
    with identity.lock:
        return submit(data, a, dict(id=uuid.uuid4().hex, customer=data.customer, history=[], files={}))


@router.post("/{key}/resubmit")
def resubmit(key: Slug, data: Submission, a=Depends(identity.identity)):
    if a[2] != "customer":
        raise HTTPException(403, "Only the applicant can edit and resubmit documents")
    with identity.lock:
        return submit(data, a, load(a, key))


@router.get("/{key}/files/{kind}")
def document(key: Slug, kind: Slug, a=Depends(identity.identity)):
    item=load(a,key)
    ref = item["files"].get(kind) or item.get("records",{}).get(kind)
    if not ref:
        raise HTTPException(404)
    return identity.latest(a[0], "application_file", ref)


@router.post("/{key}/files/{kind}/review")
def review_file(key: Slug, kind: Slug, data: FileReview, a=Depends(identity.identity)):
    if a[2] != "admin":
        raise HTTPException(403)
    with identity.lock:
        item = load(a, key)
        if data.revision != item["revision"] or item["stage"] not in ("Submitted", "Company review"):
            raise HTTPException(409, "Review is no longer current. Refresh the request.")
        if kind not in item["files"]:
            raise HTTPException(404, "Document unavailable")
        if data.status == "Changes needed" and not data.comment:
            raise HTTPException(422, "Describe what the customer should correct")

        item.setdefault("reviews", {})[kind] = dict(status=data.status, comment=data.comment,
                                                    actor=a[1], at=int(time.time()))
        if item["stage"]=="Submitted":
            return save(a,item,"Company review","Manual review started")
        item["revision"] = str(time.time_ns())
        store.put(a[0], ORG, key, "application", item, item["revision"])
        return item


@router.post("/{key}/decision")
def decide(key: Slug, data: Decision, a=Depends(identity.identity)):
    t, uid, role = a
    with identity.lock:
        item = load(a, key)
        if data.revision != item["revision"]:
            raise HTTPException(409, "Application changed. Refresh before continuing.")
        stage = item["stage"]
        action = data.action
        if role == "admin" and stage == "Submitted" and action == "review":
            return save(a, item, "Company review", data.note)
        if role == "admin" and stage == "Company review" and action == "forward":
            if not item["files"] or any(item.get("reviews", {}).get(k, {}).get("status") != "Approved"
                                        for k in item["files"]):
                raise HTTPException(409, "Approve every submitted document before forwarding")
            partner = identity.latest(t, "organisation", data.financier) if data.financier else None
            if not partner or partner["role"] != "financier" or not identity.enabled(t, data.financier, "financier"):
                raise HTTPException(422, "Choose an active NBFC")
            item.update(financier=data.financier, partner=partner["name"], verification={
                "kyc":"Manually reviewed", "mca":"Manually reviewed" if item["request"]["company"]["registration"] else "No ID supplied"})
            if item.get("reuse_mra"):
                source=identity.latest(t,"application",item["reuse_mra"])
                if not source or source.get("financier")!=data.financier:
                    item.pop("reuse_mra",None)
                    item.get("records",{}).pop("signed_mra",None)
            if item.get("mode")!="repeat":
                flow.verify(item)
            else:
                flow.require(item["credit_valid_until"]>=date.today().isoformat(),"Credit expired. Return for full review.")
            flow.pending(item)
            return save(a, item, "NBFC review", data.note)
        if (role, stage) in (("admin","Company review"), ("admin","NBFC review"), ("financier","NBFC review")) and action in ("return", "reject"):
            if action == "return" and role == "admin" and not data.note and any(
                    r["status"] == "Changes needed" for r in item.get("reviews", {}).values()):
                data.note = "Replace the flagged documents using the reviewer comments below."
            if not data.note:
                raise HTTPException(422, "Explain the decision to the customer")
            if action == "return":
                item.pop("financier", None)
                item.pop("partner", None)
            return save(a, item, "Changes requested" if action == "return" else "Declined", data.note)
        if item.get("sanction"):
            raise HTTPException(409,"Use the sanction and commissioning workflow")
        if role == "customer" and stage == "Offer ready" and action in ("accept","decline"):
            return save(a, item, "Offer accepted" if action == "accept" else "Declined", data.note)
        if role == "admin" and stage == "Offer accepted" and action == "activate" and data.factory and data.machine:
            lease = portfolio.current(t, data.factory, data.machine, "lease")
            if (lease.get("outcome") != "leased" or lease.get("years") != 5 or
                    any(item[k] != lease.get(k) for k in ("customer","financier"))):
                raise HTTPException(409, "Assign a five-year lease to this customer and NBFC first")
            link = dict(factory=data.factory, machine=data.machine, start=lease["start"], due=lease["due"])
            if any(other.get("lease") == link for other in latest_items(t)):
                raise HTTPException(409, "Lease already linked")
            item["lease"] = link
            return save(a, item, "Lease activated", data.note)
        raise HTTPException(403, "Action unavailable at this stage")


@router.post("/{tenant}/{key}/signature-event")
def signature_event(tenant: Slug, key: Slug, data: flow.SignatureEvent, request: flow.HttpRequest):
    """Authenticated provider adapter. Completion requires the executed PDFs."""
    flow.authorize_event(request)
    with identity.lock:
        item=identity.latest(tenant,"application",key)
        flow.require(item and item.get("envelope")==data.envelope,"Unknown signing envelope")
        if data.event in item.get("signature_events",[]):
            return {"received":True}
        flow.require(item["stage"]=="Offer accepted" and item.get("signature")!="Signed","Signing closed")
        a=(tenant,"signing-service","admin")
        if data.status=="completed":
            step=flow.Step(revision=item["revision"],action="signed",reference=data.event,files=data.files)
            stage,note=flow.advance(a,item,step,())
        else:
            item["signature"]=data.status
            stage,note=item["stage"],"Signing provider reported "+data.status
        item.setdefault("signature_events",[]).append(data.event)
        save((tenant,"signing-service","provider"),item,stage,note)
        return {"received":True}
