"""Only expose validated host metrics to staff on the configured operator tenant."""
import os
import time
from typing import Optional
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from . import identity

router = APIRouter()
HOSTS = {
    "axon": ("Portal", "MQTT", "Tunnel", "Deployment timer"),
    "simulator": ("Simulator", "Deployment timer"),
    "ai": ("SSH", "Shadow inference"),
}


class GPU(BaseModel):
    model_config = ConfigDict(strict=True, allow_inf_nan=False)
    model: str = Field(max_length=96)
    driver: str = Field(max_length=48)
    state: str = Field(max_length=32)
    total: float = Field(gt=0)
    used: Optional[float] = Field(default=None, ge=0)
    usage: Optional[float] = Field(default=None, ge=0, le=100)
    temp: Optional[float] = None


class SecondaryDisk(BaseModel):
    model_config = ConfigDict(strict=True, allow_inf_nan=False)
    total: float = Field(gt=0)
    used: float = Field(ge=0)
    available: float = Field(ge=0)


class Snapshot(BaseModel):
    secondary: Optional[SecondaryDisk] = None
    gpu: Optional[GPU] = None
    model_config = ConfigDict(strict=True, allow_inf_nan=False)
    cpu: float = Field(ge=0, le=100)
    cores: int = Field(gt=0)
    ram: float = Field(ge=0)
    ramTotal: float = Field(gt=0)
    disk: float = Field(ge=0)
    diskTotal: float = Field(gt=0)
    available: float = Field(ge=0)
    swap: float = Field(ge=0)
    temp: Optional[float]
    rx: float = Field(ge=0)
    tx: float = Field(ge=0)
    uptime: int = Field(ge=0)
    services: list[bool]

    @field_validator("gpu", "secondary", mode="wrap")
    @classmethod
    def optional_metric(cls, value, handler):
        try:
            return handler(value)
        except ValidationError:
            return None


@router.get("/api/server-health")
def health(response: Response, user=Depends(identity.staff)):
    tenant = os.getenv("AXON_OPERATOR_TENANT", "" if identity.store.url else "demo")
    if not tenant or user[0] != tenant:
        raise HTTPException(403)
    response.headers["Cache-Control"] = "no-store"
    result = []
    for name, labels in HOSTS.items():
        item = dict(name=name, labels=labels, age=None, sample=None)
        try:
            with (Path.home()/".axon-status"/(name+".json")).open("rb") as stream:
                age = max(0, int(time.time()-os.fstat(stream.fileno()).st_mtime))
                sample = Snapshot.model_validate_json(stream.read(16385))
            if len(sample.services) == len(labels):
                item.update(age=age, sample=sample.model_dump() if age < 20 else None)
        except (OSError, ValidationError):
            pass
        result.append(item)
    return result


class Review(BaseModel):
    run: str = Field(pattern=r"^[01]:[a-z0-9.-]{1,32}:[0-9]{10}$")
    approved: bool = Field(strict=True)


def training_snapshot(user):
    import json
    import re
    tenant = os.getenv("AXON_OPERATOR_TENANT", "" if identity.store.url else "demo")
    if not tenant or user[0] != tenant:
        raise HTTPException(403)
    try:
        with (Path.home()/".axon-status"/"ai.json").open("rb") as stream:
            stamp = int(os.fstat(stream.fileno()).st_mtime)
            raw = stream.read(16385)
        snapshot = Snapshot.model_validate_json(raw)
        data = json.loads(raw)["training"]
        if not isinstance(data["rows"], list) or len(data["rows"]) > 16:
            raise ValueError
        runs = []
        for family, version, ts, first, second in data["rows"]:
            if (type(family) != int or family not in (0,1) or type(ts) != int or
                    not 1e9 <= ts < 1e10 or not re.fullmatch(
                        r"2|4|8|16" if family else r"(history|original)-(4|8|16)-(0\.75|1\.0)",version)
                    or any(type(v) not in (int,float) or not 0 <= v <= (100 if family else 1e6)
                           for v in (first,second))):
                raise ValueError
            runs.append(dict(id=f"{family}:{version}:{ts}", family=family, version=version,
                             ts=ts, first=first, second=second))
        queues = data.get("queues", [])
        if not isinstance(queues, list) or len(queues) > 32:
            raise ValueError
        seen = set()
        for row in queues:
            if not isinstance(row, list) or len(row) != 5:
                raise ValueError
            key, label, done, total, doi = row
            if (not re.fullmatch(r"[a-z0-9-]{1,40}", key) or key in seen
                    or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 .(),/-]{0,95}", label)
                    or type(done) != int or type(total) != int or not 0 <= done <= total <= 1000000
                    or not total or (doi != "NASA Ames Milling" and not re.fullmatch(r"10\.[0-9]{4,9}/[A-Za-z0-9.-]{1,64}", doi))):
                raise ValueError
            seen.add(key)
        roadmap = data.get("roadmap")
        if roadmap is not None and (not isinstance(roadmap,list) or len(roadmap)!=3 or
                any(type(v)!=int or not 0<=v<=cap for v,cap in zip(roadmap,(124,210,720)))):
            raise ValueError
        stress = data.get("stress")
        if stress is not None and (type(stress) != int or not 0 <= stress <= 250):
            raise ValueError
        extra = data.get("extra", [])
        if not isinstance(extra,list) or len(extra) not in (0,4):
            raise ValueError
        for i,(count,score,leaf,secondary) in enumerate(extra):
            if type(count) != int or not 0 <= count <= 3:
                raise ValueError
            if count:
                if leaf not in (2,8,16) or any(type(v) not in (float,int) or
                        not 0 <= v <= (100 if i<3 else 1e6) for v in (score,secondary)):
                    raise ValueError
            elif any(v is not None for v in (score,leaf,secondary)):
                raise ValueError
        if data["state"] not in ("active","activating","inactive","failed","deactivating"):
            raise ValueError
        if data["due"] is not None and type(data["due"]) != int:
            raise ValueError
    except (OSError, ValueError, KeyError, TypeError):
        raise HTTPException(503, "Training telemetry unavailable")
    live = time.time()-stamp < 20
    return dict(stamp=stamp, runs=runs, queues=queues, roadmap=roadmap, stress=stress, extra=extra, continuous=data.get("continuous") is True, state=data["state"] if live else "offline",
                due=data["due"] if live else None, cpu=snapshot.cpu if live else None,
                gpu=snapshot.gpu if live else None)


@router.get("/api/training")
def training(response: Response, user=Depends(identity.staff)):
    response.headers["Cache-Control"] = "no-store"
    result = training_snapshot(user)
    reviews = {}
    for row in identity.store.read(user[0],"training_review",identity.ORG,"training",200):
        body = row["body"]
        reviews.setdefault(body["run"],body["approved"])
    for run in result["runs"]:
        run["approved"] = reviews.get(run["id"])
    return result


@router.post("/api/training/review")
def review_training(review: Review, user=Depends(identity.admin)):
    snapshot = training_snapshot(user)
    if snapshot["state"] == "offline" or not any(r["id"] == review.run for r in snapshot["runs"]):
        raise HTTPException(409,"Refresh the training results")
    identity.store.put(user[0],identity.ORG,"training","training_review",
                       dict(**review.model_dump(),actor=user[1]),id=str(time.time_ns()))
    return {"ok":True}
