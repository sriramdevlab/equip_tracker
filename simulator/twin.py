"""Deterministic, correlated five-second readings shared by the portal and MQTT."""

import json
import math
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def reference():
    return json.loads(Path("profiles/vf2.json").read_text())


def readings(sensors, scenario, timestamp):
    step = timestamp // 5
    load = 0.5 + 0.35 * math.sin(step / 7) + 0.15 * math.cos(step / 3)
    severity = {"normal": 0, "heavy": 0.57, "degraded": 1}[scenario]
    values = {}
    for i, sensor in enumerate(sensors):
        base = sensor["normal"]
        change = sensor["stress"] - base
        # Shared duty cycle plus a small independent ripple for each channel.
        signal = base + change * (severity + 0.24 * (load - 0.5))
        signal += abs(base) * 0.025 * math.sin(step / 2 + i)
        if sensor.get("maximum") is not None:
            signal = min(signal, sensor["maximum"])
        values[sensor["key"]] = round(signal, 3)
    return values
