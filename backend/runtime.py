"""Exact SQLite interval totals up to (but excluding) a recent telemetry window."""
import json
from contextlib import contextmanager

from . import analytics, store

WHERE = "tenant=? and factory=? and machine=? and kind='telemetry'"


def filter_channels(samples, channels):
    if channels is not None:
        for sample in samples:
            sample["metrics"] = {k: v for k, v in sample["metrics"].items() if k in channels}
    return samples


@contextmanager
def transaction(con, write):
    con.execute("begin immediate" if write else "begin")
    try:
        yield
    finally:
        con.rollback()


def window(t, f, m, rules, channels, start):
    if store.url:
        return filter_channels(store.samples(t, f, m), channels), analytics.initial(rules)

    with store.reader() as con:
        # Databases created with the legacy schema can still be read.
        if not con.execute("select 1 from sqlite_master where name='runtime_prefix'").fetchone():
            return filter_channels(store.samples(t, f, m), channels), analytics.initial(rules)
        key = (t, f, m)
        slot = (*key, int(start is not None))
        signature = json.dumps([rules, sorted(channels) if channels is not None else None, start],
                               sort_keys=True)
        write = False
        while True:
            # A read snapshot pairs the prefix with its tail. When advancing it,
            # recheck under the writer lock so backfills cannot race the update.
            with transaction(con, write):
                saved = con.execute(
                    """select boundary,totals from runtime_prefix where tenant=? and factory=?
                       and machine=? and leased=? and signature=?""", (*slot, signature)
                ).fetchone()
                boundary, totals = (saved[0], json.loads(saved[1])) if saved else (0, analytics.initial(rules))
                oldest = con.execute(
                    f"select ts from monitoring where {WHERE} order by ts desc limit 1 offset 239", key
                ).fetchone()
                target = oldest[0] if oldest else 0
                if target and rules:
                    latest = con.execute(f"select max(ts) from monitoring where {WHERE}", key).fetchone()[0]
                    target = con.execute(
                        f"select max(ts) from monitoring where {WHERE} and ts<=?",
                        (*key, min(target, latest - 3600)),
                    ).fetchone()[0] or 0
                if target <= boundary + 300:
                    tail = con.execute(
                        f"select body from monitoring where {WHERE} and ts>=? order by ts,id",
                        (*key, boundary),
                    )
                    return filter_channels([json.loads(r[0]) for r in tail], channels), totals
                if not write:
                    write = True
                    continue

                # Bound cold-start write locks. Keep the final sample for the
                # next pass so an interval crossing a batch is never lost.
                chunk = con.execute(
                    f"""select ts,body from monitoring where {WHERE} and ts>=? and ts<=?
                        order by ts,id limit 2049""", (*key, boundary, target)
                ).fetchall()
                if not chunk or chunk[-1][0] == boundary:
                    # More than a batch of duplicate timestamps. Replay the
                    # tail rather than splitting a timestamp across checkpoints.
                    tail = con.execute(
                        f"select body from monitoring where {WHERE} and ts>=? order by ts,id",
                        (*key, boundary),
                    )
                    return filter_channels([json.loads(r[0]) for r in tail], channels), totals
                end = chunk[-1][0]
                while len(chunk)>1 and chunk[-2][0]==end:
                    chunk.pop()
                batch = filter_channels([json.loads(r[1]) for r in chunk], channels)
                analytics.accumulate(batch, rules, totals, start)
                con.execute("insert or replace into runtime_prefix values (?,?,?,?,?,?,?)",
                            (*slot, signature, end, json.dumps(totals)))
                con.commit()
                write = False
