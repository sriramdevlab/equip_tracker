"""Only expose validated host metrics to staff on the configured operator tenant."""
import os
import time
from typing import Optional
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from . import identity

router = APIRouter()
HOSTS = {
    "axon": ("Portal", "MQTT", "Tunnel", "Deployment timer"),
    "simulator": ("Simulator", "Deployment timer"),
    "ai": ("SSH", "Shadow inference"),
}


class Snapshot(BaseModel):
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
                sample = Snapshot.model_validate_json(stream.read(2049))
            if len(sample.services) == len(labels):
                item.update(age=age, sample=sample.model_dump() if age < 20 else None)
        except (OSError, ValidationError):
            pass
        result.append(item)
    return result
