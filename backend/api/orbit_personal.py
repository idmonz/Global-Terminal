"""CAS-protected, local drafts and confirmed SIM position snapshots."""

import csv
import io
import json
import re

from backend.api.orbit_research import key, plain
from lib.orbit_ast import checked, evaluator
from lib.orbit_data import CRYPTO, DURATIONS, canonical, digest, epoch
from lib.research_workspace_db import new_id, utc_now
from lib.setup_radar import RadarError, one


def entries(s, kind):
    return [
        json.loads(row[0])
        for row in s.db.execute(
            "SELECT body FROM orbit_personal WHERE owner=? AND kind=? ORDER BY rowid DESC", (s.owner, kind)
        )
    ]


def get(s, kind, k):
    return one(
        s.db,
        "SELECT body FROM orbit_personal WHERE owner=? AND kind=? AND key=?",
        (s.owner, kind, key(k, kind + r"_[0-9a-f]{12}")),
    )


def check_cas(s, kind, p):
    n = p["expected"]
    if type(n) != int or not 0 <= n < 2**31:
        raise RadarError("invalid_revision")
    if p["key"] is None:
        if n:
            raise RadarError("conflict", 409)
        if len(entries(s, kind)) >= (16 if kind == "draft" else 8):
            raise RadarError("personal_quota", 409)
        return None
    item = get(s, kind, p["key"])
    if n != item["n"]:
        raise RadarError("conflict", 409)
    return item


def draft(s, p, prior):
    spec = p["spec"]
    if type(spec) != dict or len(canonical(spec)) > 12000 or not isinstance(spec.get("strategy_id"), str):
        raise RadarError("invalid_draft")
    strategy = spec["strategy_id"]
    plain(strategy, 64, optional=True)
    if p["base"] is not None:
        base = s.spec(p["base"])
        if base["strategy_id"] != strategy:
            raise RadarError("base_mismatch", 409)
    if prior and (prior["base"] != p["base"] or prior["strategy"] != strategy):
        raise RadarError("draft_identity_changed", 409)
    try:
        checked(spec)
        error = ""
    except (ValueError, TypeError, KeyError, RecursionError) as exc:
        message = str(exc)
        error = message if re.fullmatch(r"[a-z0-9_.\[\]]{1,120}", message) else "invalid_strategy"
    return {
        "strategy": strategy,
        "base": p["base"],
        "spec": spec,
        "valid": not error,
        "error": error,
        "dirty": digest(spec) != p["base"],
    }


def decimal_text(value, line):
    if not re.fullmatch(r"(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,8})?", value) or not any(
        c in "123456789" for c in value
    ):
        raise RadarError(f"invalid_decimal_row_{line}")
    return value


def preview(s, name, raw):
    if type(name) != str or not re.fullmatch(r"[a-zA-Z0-9가-힣][a-zA-Z0-9가-힣 _-]{0,47}", name):
        raise RadarError("invalid_name")
    plain(raw, 2048)
    try:
        rows = list(csv.reader(io.StringIO(raw, newline=""), strict=True))
    except csv.Error as exc:
        raise RadarError("invalid_csv") from exc
    if not 2 <= len(rows) <= 4 or rows[0] != ["symbol", "quantity", "cost", "acquired"]:
        raise RadarError("invalid_csv_header_or_count")
    holdings = []
    seen = set()
    for i, row in enumerate(rows[1:], 2):
        if len(row) != 4:
            raise RadarError(f"invalid_columns_row_{i}")
        symbol, q, cost, acquired = (value.strip() for value in row)
        if symbol not in CRYPTO:
            raise RadarError("BLOCKED_UNSUPPORTED")
        if symbol in seen:
            raise RadarError(f"duplicate_symbol_row_{i}")
        seen.add(symbol)
        if acquired:
            try:
                if (
                    not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", acquired)
                    or not 0 <= epoch(acquired) <= s.store.end
                ):
                    raise ValueError
            except (ValueError, OverflowError, OSError) as exc:
                raise RadarError(f"invalid_time_row_{i}") from exc
        holdings.append(
            {
                "symbol": symbol,
                "quantity": decimal_text(q, i),
                "cost": decimal_text(cost, i) if cost else "",
                "acquired": acquired,
                "instrument": "SIM:spot:" + symbol,
            }
        )
    # Export only type-checked values. No text column, name, raw input, formulas or URLs.
    safe_csv = "symbol,quantity,cost,acquired\n" + "".join(
        ",".join(item[k] for k in rows[0]) + "\n" for item in holdings
    )
    book = {
        "name": name,
        "csv": safe_csv,
        "holdings": holdings,
        "currency": "USDT",
        "source": "manual/CSV SIM snapshot",
    }
    return {"book": book, "hash": digest([s.owner, book])}


def value(data, book, t):
    from lib.orbit_exposure import exposure

    try:
        metrics = exposure(data, t, book["holdings"])
    except (ValueError, KeyError, IndexError) as exc:
        raise RadarError("portfolio_mark_gap") from exc
    return {**metrics, "portfolio": book["key"], "n": book["n"], "updated": book["updated"]}


def overlay(s, version, revision, t):
    spec = s.spec(version)
    s.timestamp(t)
    data = s.snapshot(version, revision)
    e = evaluator(spec, data)
    if spec["schema_version"] != "3.1.0":
        return {"events": [], "status": "NOT_AVAILABLE"}
    events = []
    for at in range(e.start, t + 1, DURATIONS[spec["cadence"]]):
        s.check()
        tick = e.step(at)
        selected = [
            n
            for n in tick["nodes"]
            if n["type"] in ("structure", "edge", "within", "sequence") and n["state"] == "TRUE"
        ]
        if selected:
            h = digest(tick)
            kinds={leaf["id"]:leaf.get("indicator") for leaf in tick["trace"]}
            events.extend(
                {"t": at, "node": n["id"], "label": kinds.get(n["id"]) or n["type"], "hash": h} for n in selected
            )
        if len(events) > 16000:
            raise RadarError("overlay_limit", 413)
    return {"events": events, "dataset": data["provenance"]["dataset_hash"], "until": t}


def personal(s, action, p):
    if action == "overlay":
        return overlay(s, **p)
    if action == "valueBook":
        return value(s.store.data, get(s, "book", p["key"]), s.timestamp(p["t"]))
    if action == "previewBook":
        return preview(s, p["name"], p["csv"])
    kind = "draft" if action.endswith("Draft") else "book"
    prior = check_cas(s, kind, p)
    if action in ("discardDraft", "deleteBook"):
        if prior is None:
            raise RadarError("not_found", 404)
        s.db.execute(
            "DELETE FROM orbit_personal WHERE owner=? AND kind=? AND key=? AND n=?",
            (s.owner, kind, p["key"], p["expected"]),
        )
        return {"deleted": True}
    if kind == "draft":
        body = draft(s, p, prior)
    else:
        proposed = preview(s, p["name"], p["csv"])
        if proposed["hash"] != p["confirm"]:
            raise RadarError("preview_required", 409)
        body = proposed["book"]
    k = prior["key"] if prior else new_id(kind)
    n = p["expected"] + 1
    result = {**body, "key": k, "n": n, "updated": utc_now()}
    if prior:
        if not s.db.execute(
            "UPDATE orbit_personal SET n=?,body=? WHERE owner=? AND kind=? AND key=? AND n=?",
            (n, canonical(result), s.owner, kind, k, n - 1),
        ).rowcount:
            raise RadarError("conflict", 409)
    else:
        s.db.execute("INSERT INTO orbit_personal VALUES(?,?,?,?,?)", (s.owner, kind, k, n, canonical(result)))
    return result
