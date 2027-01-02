"""Lease fulfilment. Actions operate on the current application under identity.lock."""
import calendar
import os
import smtplib
import ssl
import time
import uuid
from datetime import date, timedelta
from email.message import EmailMessage
from typing import Optional, Literal
from fastapi import HTTPException, Request as HttpRequest
from pydantic import BaseModel, ConfigDict, Field
from . import identity, store, portfolio, lease_documents as docs

STAGES = {
    "Submitted":"DOCS_AI_CHECK", "Company review":"DOCS_AI_CHECK",
    "Changes requested":"INTAKE_QUOTE", "NBFC review":"NBFC_PENDING",
    "Offer ready":"NBFC_APPROVED", "Offer accepted":"AGREEMENTS_PENDING",
    "Procurement":"PROCUREMENT", "Deployment":"DEPLOYMENT_IOT",
    "Lease activated":"ONBOARDED", "Declined":"DECLINED"
}
REFRESH = {"bank","returns","itr","audit","debt"}
EQUIPMENT = {"quote","spec","valuation"}
PDFS = {"sanction","mra","schedule","signed_mra","signed_schedule","invoice","po","commissioning"}
Slug = identity.Slug


def require(ok, message):
    if not ok:
        raise HTTPException(409, message)


def progress(item):
    return item.get("progress_stage", STAGES[item["stage"]])


def verify(item):
    today = date.today()
    item.update(credit_verified_at=today.isoformat(),credit_valid_until=(today+timedelta(days=365)).isoformat())


def pending(item):
    item.update(submitted_at=int(time.time()),reference="AX-"+item["id"][:10].upper(),
                target_date=(date.today()+timedelta(days=3)).isoformat())


def eligibility(items,customer,exclude=None):
    records=[x for x in items if x["customer"]==customer and x["id"]!=exclude and x["stage"]!="Declined"]
    active=[x for x in records if x["stage"] in ("NBFC review","Offer ready","Offer accepted","Procurement","Deployment","Lease activated")]
    exposure=sum(x.get("sanction",{}).get("amount",x["request"]["price"]) for x in active)
    verified=[x for x in active if x.get("credit_valid_until") and x.get("sanction")]
    result=dict(mode="full",exposure=exposure)
    if not verified:
        return result,None
    prior=max(verified,key=lambda x:(x["credit_verified_at"],x["revision"]))
    result.update(mode="repeat" if prior["credit_valid_until"]>=date.today().isoformat() else "refresh",
                  source=prior["id"],valid_until=prior["credit_valid_until"],company=prior["request"]["company"],options=prior["options"],
                  partner=prior["partner"],limit=prior["sanction"].get("limit",0))
    return result,prior


class Step(BaseModel):
    model_config=ConfigDict(extra="forbid",str_strip_whitespace=True,allow_inf_nan=False)
    revision: Slug
    action: Literal["sanction","accept","decline","agreements","signed","payment","order","dispatch","commission","notify"]
    amount: float = Field(default=0,ge=0,le=1e12)
    limit: float = Field(default=0,ge=0,le=1e12)
    months: int = Field(default=60,ge=1,le=360)
    monthly: float = Field(default=0,ge=0,le=1e12)
    deposit: float = Field(default=0,ge=0,le=1e12)
    advance: float = Field(default=0,ge=0,le=1e12)
    valid: Optional[date] = None
    reference: str = Field(default="",max_length=150)
    files: dict[str,str] = Field(default_factory=dict,max_length=2)
    factory: Optional[Slug] = None
    machine: Optional[Slug] = None
    device: Optional[Slug] = None
    delivered: bool = False
    commissioned: bool = False


def attach(a,item,values,kinds):
    require(set(values)==set(kinds) and set(kinds)<=PDFS,"Attach the indicated PDF files")
    for kind,content in values.items():
        docs.validate(docs.Upload(customer=item["customer"],kind="quote",mime=docs.PDF,content=content))
    refs={}
    for kind,content in values.items():
        ref=uuid.uuid4().hex
        store.put(a[0],identity.ORG,ref,"application_file",dict(content=content,mime=docs.PDF),"pdf")
        refs[kind]=ref
    item.setdefault("records",{}).update(refs)
    return refs


def notify(t,item):
    # Only send a generic reminder to the registered organisation address.
    host=os.getenv("AXON_SMTP_HOST")
    sender=os.getenv("AXON_SMTP_FROM")
    recipient=(identity.latest(t,"organisation",item["customer"]) or {}).get("email")
    item["notice"]=dict(at=int(time.time()),portal="Available",email="Not configured")
    if not host or not sender or not recipient:
        return
    try:
        msg=EmailMessage()
        msg["From"],msg["To"],msg["Subject"]=sender,recipient,"Axon lease decision available"
        msg.set_content("Sign in to Axon and open Lease requests to review your decision. Reference "+item["reference"])
        with smtplib.SMTP_SSL(host,int(os.getenv("AXON_SMTP_PORT","465")),timeout=5,context=ssl.create_default_context()) as client:
            if os.getenv("AXON_SMTP_USER"):
                client.login(os.environ["AXON_SMTP_USER"],os.getenv("AXON_SMTP_PASSWORD",""))
            client.send_message(msg)
        item["notice"]["email"]="Accepted by mail server"
    except (OSError,ValueError,smtplib.SMTPException):
        item["notice"]["email"]="Delivery failed"


def due(start,months):
    year,month=divmod(start.year*12+start.month-1+months,12)
    return date(year,month+1,min(start.day,calendar.monthrange(year,month+1)[1]))


def advance(a,item,s,items):
    t,uid,role=a
    stage=item["stage"]
    action=s.action
    if role=="customer" and stage=="Offer ready" and action in ("accept","decline"):
        if action=="decline":
            return "Declined","Customer declined the sanction"
        require(item["sanction"]["valid"]>=date.today().isoformat(),"Sanction expired. Ask for renewed terms.")
        return "Offer accepted","Customer accepted the commercial terms"
    if role!="admin":
        raise HTTPException(403)
    if action=="sanction" and (stage=="NBFC review" or
            (stage=="Offer ready" and item.get("sanction",{}).get("valid","")<date.today().isoformat())):
        require(s.amount>0 and s.monthly>0 and s.reference and s.valid and s.valid>=date.today(),"Enter valid sanction terms and lender reference")
        require(not s.limit or s.limit>=s.amount,"Credit limit cannot be below the approved amount")
        attach(a,item,s.files,["sanction"])
        item.setdefault("reference","AX-"+item["id"][:10].upper())
        if not item.get("credit_verified_at"):
            verify(item)
        item["sanction"]=s.model_dump(mode="json",include={"reference","amount","monthly","months","valid","deposit","advance","limit"})
        item.pop("terms",None)
        item["payment"]="Pending" if s.deposit+s.advance else "Not required"
        notify(t,item)
        return "Offer ready","Sanction uploaded and customer notified in Axon"
    if action=="notify" and stage=="Offer ready" and item.get("sanction"):
        require(time.time()-item["notice"]["at"]>=60,"Wait one minute before sending another reminder")
        notify(t,item)
        return stage,"Customer reminder requested"
    if stage=="Offer accepted" and item.get("sanction"):
        records=item.get("records",{})
        reuse=bool(item.get("reuse_mra") and item.get("mra_until","")>=date.today().isoformat())
        if action=="agreements":
            require("schedule" not in records and s.reference,"Enter the signing envelope or agreement reference")
            if not reuse:
                require(s.valid and s.valid>=date.today(),"Enter the MRA validity date")
                item["mra_until"]=s.valid.isoformat()
                item.pop("reuse_mra",None)
            attach(a,item,s.files,["schedule"] if reuse else ["mra","schedule"])
            item.update(envelope=s.reference,signature="Awaiting signatures")
            return stage,"Agreements available for external signature"
        if action=="signed":
            require("schedule" in records and item.get("signature")!="Signed" and s.reference,"Record the signed agreement reference")
            attach(a,item,s.files,["signed_schedule"] if item.get("reuse_mra") else ["signed_mra","signed_schedule"])
            item.update(signature="Signed",signature_reference=s.reference)
        elif action=="payment":
            total=item["sanction"]["deposit"]+item["sanction"]["advance"]
            require(item["payment"]=="Pending" and s.reference and s.amount==round(total,2),"Confirm the full deposit and advance with a receipt reference")
            item.update(payment="Received",receipt=s.reference)
        else:
            raise HTTPException(409,"Complete agreements and payment first")
        complete=item.get("signature")=="Signed" and item["payment"]!="Pending"
        return ("Procurement" if complete else stage),("Signed documents verified" if action=="signed" else "Deposit and advance confirmed")
    if stage=="Procurement" and action=="order":
        require(s.reference and not item.get("po"),"Record a new purchase order")
        attach(a,item,s.files,["po"])
        item["po"]=s.reference
        return stage,"Purchase order issued"
    if stage=="Procurement" and action=="dispatch":
        require(item.get("po") and s.reference,"Record the PO and dispatch tracking reference")
        attach(a,item,s.files,["invoice"])
        item.update(tracking=s.reference,monitoring="PENDING_DEPLOYMENT")
        return "Deployment","Invoice received and equipment dispatched"
    if stage=="Deployment" and action=="commission":
        f,m=s.factory,s.machine
        require(f and m and s.device and s.commissioned and s.delivered,"Confirm delivery, commissioning and device binding")
        device=portfolio.current(t,f,m,"device")
        require(device.get("device_id")==s.device,"Device ID does not match the registered equipment")
        lease=portfolio.current(t,f,m,"lease")
        require(lease.get("outcome","available")=="available" or lease.get("application_id")==item["id"],"Select available equipment")
        require(not any(x["id"]!=item["id"] and x.get("lease",{}).get("device_id")==s.device for x in items),"Device already bound to another lease")
        start=date.today()
        months=item["sanction"]["months"]
        link=dict(factory=f,machine=m,device_id=s.device,application_id=item["id"],start=start.isoformat(),due=due(start,months).isoformat())
        attach(a,item,s.files,["commissioning"])
        portfolio.record(t,f,m,"lease",dict(link,customer=item["customer"],financier=item["financier"],months=months,years=months/12,outcome="leased"),uid)
        item.update(lease=link,monitoring="Linked")
        return "Lease activated","Delivery and commissioning confirmed. Device linked."
    raise HTTPException(409,"Action unavailable at this stage")


class SignatureEvent(BaseModel):
    envelope: str = Field(min_length=1,max_length=150)
    event: Slug
    status: Literal["sent","viewed","declined","completed"]
    files: dict[str,str] = Field(default_factory=dict,max_length=2)


def authorize_event(request):
    import secrets
    expected=os.getenv("AXON_SIGNING_WEBHOOK_TOKEN")
    if not expected or not secrets.compare_digest(request.headers.get("authorization","").encode(),
                                                  ("Bearer "+expected).encode()):
        raise HTTPException(403)
