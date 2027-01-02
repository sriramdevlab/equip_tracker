"""Login, tenant membership and organisation profiles."""
import hashlib
import os
import secrets
import threading
import time
from typing import Annotated, Literal, Optional
import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field, SecretStr
from . import store

router = APIRouter(prefix="/api")
Slug = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
lock = threading.RLock()
sessions = {}
ORG = "_axon"


class Login(BaseModel):
    email: str = Field(pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$", max_length=254)
    password: SecretStr = Field(min_length=10, max_length=128)


class Profile(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    contact: str = Field(default="", max_length=100)
    phone: str = Field(default="", max_length=30)
    address: str = Field(default="", max_length=300)


class ManagedProfile(Profile):
    dealer: Optional[Slug] = None


class Organisation(ManagedProfile, Login):
    role: Literal["customer", "financier", "dealer"]


def latest(t, kind, uid):
    rows = store.read(t, kind, ORG, uid, 1)
    return rows[0]["body"] if rows else None


def profiles(t):
    result = {}
    offset = 0
    while True:
        rows = store.read(t, "organisation", ORG, offset=offset)
        for row in rows:
            result.setdefault(row["machine"], row["body"])
        if len(rows) < 720:
            break
        offset += len(rows)
    return result


def derive(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.get_secret_value().encode(),
                               bytes.fromhex(salt), 600000).hex()


def local_id(email):
    return hashlib.sha256(email.lower().encode()).hexdigest()


def create_user(t, data, role):
    email = data.email.lower()
    if store.url:
        result = store.api.post(store.url+"/auth/v1/admin/users", json={
            "email": email, "password": data.password.get_secret_value(), "email_confirm": True})
        if not result.is_success:
            raise HTTPException(409, "Account creation failed. Check email and password.")
        uid = result.json()["id"]
        store.api.post("memberships", json={"tenant": t, "user_id": uid, "role": role}).raise_for_status()
        return uid
    uid = local_id(email)
    if latest(t, "credential", uid):
        raise HTTPException(409, "Email already registered")
    salt = secrets.token_hex(16)
    store.put(t, ORG, uid, "credential", dict(role=role, email=email, salt=salt, digest=derive(data.password, salt)), "login")
    return uid


@router.get("/setup")
def setup():
    return {"first": not store.url and not store.read("demo", "credential", limit=1)}


@router.post("/setup")
def bootstrap(data: Login):
    with lock:
        if not setup()["first"]:
            raise HTTPException(409, "Administrator already configured")
        create_user("demo", data, "admin")
    return {"ok": True}


@router.post("/login")
def login(data: Login):
    if store.url:
        raise HTTPException(403)
    uid = local_id(data.email)
    record = latest("demo", "credential", uid)
    if not record or not secrets.compare_digest(record["digest"], derive(data.password, record["salt"])):
        raise HTTPException(401, "Invalid login")
    if not enabled("demo",uid,record["role"]):
        raise HTTPException(403,"Account disabled")
    if record["role"]=="admin" and not record.get("email"):
        store.put("demo",ORG,uid,"login_email",{"email":data.email.lower()},"address")
    token = secrets.token_urlsafe(40)
    with lock:
        for key, (_, expiry) in list(sessions.items()):
            if expiry <= time.time():
                sessions.pop(key)
        sessions[token] = (uid, time.time()+43200)
    return {"token": token}


@router.post("/logout")
def logout(authorization: str = Header(default="")):
    with lock:
        sessions.pop(authorization.removeprefix("Bearer "), None)
    return {"ok": True}


def identity(request: Request, x_tenant: Slug = Header(default="demo"), authorization: str = Header(default="")):
    if not store.url:
        if x_tenant != "demo":
            raise HTTPException(403)
        uid, expiry = sessions.get(authorization.removeprefix("Bearer "), ("", 0))
        if expiry <= time.time():
            raise HTTPException(401)
        role = latest(x_tenant, "credential", uid)["role"]
    else:
        headers = {"apikey": os.environ["SUPABASE_ANON_KEY"], "Authorization": authorization}
        result = httpx.get(store.url+"/auth/v1/user", headers=headers)
        if not result.is_success:
            raise HTTPException(401)
        uid = result.json()["id"]
        rows = store.api.get("memberships", params={"tenant":"eq."+x_tenant,
                            "user_id":"eq."+uid}).raise_for_status().json()
        if not rows:
            raise HTTPException(403)
        role = rows[0].get("role")
    if not enabled(x_tenant,uid,role):
        raise HTTPException(403,"Account disabled")
    if role in ("demo", "dealer"):
        if ((role == "demo" and (store.url or x_tenant != "demo")) or request.method != "GET"
                or (request.url.path not in {"/api/portfolio", "/api/reports/monthly"}
                    and not (role == "demo" and request.url.path == "/api/forecast-demo")
                    and not (role == "dealer" and request.url.path == "/api/applications"))):
            raise HTTPException(403)
    elif role not in ("admin","customer","financier","developer"):
        raise HTTPException(403)
    return x_tenant, uid, role


def admin(a=Depends(identity)):
    if a[2] != "admin":
        raise HTTPException(403)
    return a


def check_dealer(t, role, dealer):
    if dealer is not None and (role != "customer" or
            (latest(t, "organisation", dealer) or {}).get("role") != "dealer"):
        raise HTTPException(422, "Choose a dealer in this organisation")


def dealer_customers(t, uid):
    if (latest(t, "organisation", uid) or {}).get("role") != "dealer":
        return {}
    return {k: v for k, v in profiles(t).items()
            if v.get("role") == "customer" and v.get("dealer") == uid}


@router.post("/organisations")
def onboard(data: Organisation, a=Depends(admin)):
    with lock:
        check_dealer(a[0], data.role, data.dealer)
        uid = create_user(a[0], data, data.role)
        record = dict(data.model_dump(exclude={"password"}), uid=uid)
        store.put(a[0], ORG, uid, "organisation", record, str(time.time_ns()))
    return record


@router.post("/organisations/{uid}")
def update(uid: Slug, data: ManagedProfile, a=Depends(admin)):
    with lock:
        return save_profile(uid, data, a)


def save_profile(uid, data, a):
    old = latest(a[0], "organisation", uid)
    if not old:
        raise HTTPException(404)
    fields = data.model_dump(exclude_unset=True)
    if "dealer" in fields:
        check_dealer(a[0], old["role"], fields["dealer"])
    record = {**old, **fields}
    store.put(a[0], ORG, uid, "organisation", record, str(time.time_ns()))
    return record


class CustomerProfile(Profile):
    model_config = {"extra": "forbid", "str_strip_whitespace": True}


@router.post("/profile")
def update_self(data: CustomerProfile, a=Depends(identity)):
    tenant, uid, role = a
    if role != "customer":
        raise HTTPException(403)
    with lock:
        return save_profile(uid, data, a)


def staff(a=Depends(identity)):
    if a[2] not in ("admin", "developer"):
        raise HTTPException(403)
    return a


@router.post("/developers")
def create_developer(data: Login, a=Depends(admin)):
    with lock:
        uid = create_user(a[0], data, "developer")
        account = dict(uid=uid, email=data.email.lower(), active=True)
        store.put(a[0], ORG, uid, "developer", account, str(time.time_ns()))
    return account


@router.get("/developers")
def developers(a=Depends(admin)):
    accounts = {}
    for row in store.read(a[0],"developer",ORG):
        accounts.setdefault(row["machine"], row["body"])
    return list(accounts.values())


class AccessChange(BaseModel):
    active: bool


@router.post("/developers/{uid}")
def developer_access(uid: Slug, data: AccessChange, a=Depends(admin)):
    with lock:
        account = latest(a[0],"developer",uid)
        if not account:
            raise HTTPException(404)
        account["active"] = data.active
        store.put(a[0],ORG,uid,"developer",account,str(time.time_ns()))
        if not data.active:
            for key,(user,_) in list(sessions.items()):
                if user == uid:
                    sessions.pop(key)
    return account


def enabled(t,uid,role):
    if role=="developer":
        return bool((latest(t,"developer",uid) or {}).get("active"))
    return (latest(t,"account_status",uid) or {}).get("active",True)


@router.get("/users")
def users(a=Depends(admin)):
    t=a[0]
    if store.url:
        records=store.api.get("memberships",params={"tenant":"eq."+t,"select":"user_id,role"}).raise_for_status().json()
        accounts=[(r["user_id"],r["role"],None) for r in records]
    else:
        accounts=[(r["machine"],r["body"]["role"],r["body"].get("email"))
                  for r in store.records(t,"credential",ORG)]
    companies=profiles(t)
    result=[]
    for uid,role,email in accounts:
        info=companies.get(uid) or latest(t,"developer",uid) or latest(t,"login_email",uid) or {}
        email=email or info.get("email")
        if not email and store.url:
            remote=store.api.get(store.url+"/auth/v1/admin/users/"+uid)
            if remote.is_success:
                email=remote.json().get("email")
        result.append(dict(uid=uid,role=role,email=email,name=info.get("name"),active=enabled(t,uid,role),self=uid==a[1]))
    return result


@router.post("/users/{uid}")
def account_status(uid:Slug,data:AccessChange,a=Depends(admin)):
    with lock:
        account=next((u for u in users(a) if u["uid"]==uid),None)
        if not account:
            raise HTTPException(404)
        if account["role"]=="admin" or account["self"]:
            raise HTTPException(403,"Administrator accounts are protected")
        if account["role"]=="developer":
            return developer_access(uid,data,a)
        store.put(a[0],ORG,uid,"account_status",dict(active=data.active,actor=a[1]),str(time.time_ns()))
        if not data.active:
            for key,(user,_) in list(sessions.items()):
                if user==uid:
                    sessions.pop(key)
        return {"active":data.active}
