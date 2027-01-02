"""Read-only MetroPT-3 replay. Private numeric weights only, no executable model files."""
import gzip
import json
from functools import lru_cache
from pathlib import Path

import numpy as np
from fastapi import APIRouter, Depends, HTTPException

from . import identity

router = APIRouter()
BUNDLE = Path.home() / ".axon-status" / "metro-demo-v1.json.gz"


@lru_cache(maxsize=1)
def bundle():
    with gzip.open(BUNDLE, "rt") as stream:
        return json.load(stream)


def predict(history, model):
    # The final input is the forecast origin. Match the GPU training transform.
    values = np.asarray(history, dtype=float)
    if values.shape != (31, 5) or not np.isfinite(values).all():
        raise ValueError("Incomplete history")
    x = values[[-1, -2, -3, -6, -11, -16, -31]].ravel()
    x = ((x - model["center"]) / model["scale"]).astype(np.float32)
    weights = model["weights"]
    for i in (0, 2, 4):
        x = np.einsum("ij,j->i", np.asarray(weights[i], dtype=np.float32), x) + np.asarray(weights[i+1], dtype=np.float32)
        if i < 4:
            x = np.maximum(0, x)
    result = x * model["std"] + model["mean"]
    if not np.isfinite(result).all():
        raise ValueError("Invalid prediction")
    return result.round(3).tolist()


@router.get("/api/forecast-demo")
def forecast(slot: int = 0, minutes: int = 15, reveal: bool = False, a=Depends(identity.identity)):
    if a[2] not in ("demo", "admin"):
        raise HTTPException(403)
    try:
        data = bundle()
        if minutes not in (5, 15, 30) or not 0 <= slot < len(data["slots"]):
            raise HTTPException(422, "Choose a listed time and forecast horizon")
        origin = data["slots"][slot]
        model = data["models"][str(minutes)]
        history = data["series"][origin-30:origin+1]
        result = dict(date=data["date"], slots=data["slots"], slot=slot, minutes=minutes,
                      history=[row[:3] for row in history], prediction=predict(history, model),
                      metrics=model["backtest"], training=model["report"]["train"])
        result["currentFloored"] = result["prediction"][2] < 0
        if result["currentFloored"]:
            result["prediction"][2] = 0.0
        if reveal:
            result["observed"] = [row[:3] for row in data["series"][origin+1:origin+minutes+1]]
        return result
    except (OSError, KeyError, ValueError, TypeError, IndexError, EOFError):
        raise HTTPException(503, "Compressor replay is unavailable. Check the private demo bundle.")
