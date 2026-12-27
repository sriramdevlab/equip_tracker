"""Conditional component survival and comparable sales for reviewed profiles."""

from collections import Counter
from statistics import median


def survival(history, used, horizon):
    """Kaplan-Meier conditional survival from used to horizon in equivalent units."""
    observed = [record for record in history if record.age > used]
    if not observed or max(r.age for r in observed) < horizon:
        return None
    failures = Counter(r.age for r in observed if r.failed)
    total = Counter(r.age for r in observed)
    at_risk = len(observed)
    probability = 1.0
    median_left = None
    through = 1.0
    for age in sorted(total):
        probability *= 1 - failures[age] / at_risk
        if age <= horizon:
            through = probability
        if probability <= 0.5 and median_left is None:
            median_left = age - used
        at_risk -= total[age]
    return dict(
        count=len(observed),
        events=sum(failures.values()),
        through=through,
        median_left=median_left,
    )


def comparable_sales(records, fraction):
    """Use only sales within ten percentage points of projected condition."""
    values = [
        r.price_inr
        for r in records
        if abs(r.remaining_fraction - fraction) <= 0.10000001
    ]
    if len(values) < 3:
        return None
    return dict(
        count=len(values), low=min(values), high=max(values), median=median(values)
    )
