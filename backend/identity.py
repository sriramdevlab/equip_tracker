"""Login, tenant membership and organisation profiles."""
import hashlib
import os
import secrets
import threading
import time
from typing import Annotated, Literal
import httpx
from fastapi import APIRouter, Depends, Header, HTTPException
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


class Organisation(Profile, Login):
    role: Literal["customer", "financier"]


def latest(t, kind, uid):
    rows = store.read(t, kind, ORG, uid, 1)
    return rows[0]["body"] if rows else None


def profiles(t):
    result = {}
    for row in store.read(t, "organisation", ORG):
        result.setdefault(row["machine"], row["body"])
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
    store.put(t, ORG, uid, "credential", dict(role=role, salt=salt, digest=derive(data.password, salt)), "login")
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


def identity(x_tenant: Slug = Header(default="demo"), authorization: str = Header(default="")):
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
    if role not in ("admin","customer","financier"):
        raise HTTPException(403)
    return x_tenant, uid, role


def admin(a=Depends(identity)):
    if a[2] != "admin":
        raise HTTPException(403)
    return a


@router.post("/organisations")
def onboard(data: Organisation, a=Depends(admin)):
    with lock:
        uid = create_user(a[0], data, data.role)
        record = dict(data.model_dump(exclude={"password"}), uid=uid)
        store.put(a[0], ORG, uid, "organisation", record, str(time.time_ns()))
    return record


@router.post("/organisations/{uid}")
def update(uid: Slug, data: Profile, a=Depends(admin)):
    old = latest(a[0], "organisation", uid)
    if not old:
        raise HTTPException(404)
    record = {**old, **data.model_dump()}
    store.put(a[0], ORG, uid, "organisation", record, str(time.time_ns()))
    return record
