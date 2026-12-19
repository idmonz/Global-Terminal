"""Opt-in local extension. No routes registered on the production app."""

import asyncio
import hashlib
import hmac
import json
import re
import secrets
import sqlite3
import threading
from pathlib import Path

from fastapi import HTTPException, Request
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

from backend.api import orbit_research
from lib.identity_tenancy import LocalRateLimiter
from lib.orbit_ast import checked
from lib.orbit_strategy import KEY
from lib.setup_radar import RadarError, SetupRadar, checked_version

GUEST = "gt_radar_guest"
FIELDS = {
    "validate": {"spec"},
    "publish": {"version"},
    "replay": {"version", "until"},
    "history": {"strategy", "before"},
    "open": set(),
    "list": {"before"},
    "activate": {"version", "cooldown", "replace"},
    "disable": {"id"},
    "observe": {"version", "cooldown", "after", "ttl"},
    "lifecycle": {"id", "generation", "op"},
    "inbox": {"events", "op"},
    "attentionPage":{"filters","cursor","limit"},
    "scanMode": {"bars", "until", "policy"},
    "scan": {"bars", "until"},
    "ack": {"event"},
    "trace": {"id", "t", "revision"},
    "export": {"table", "after"},
    "erase": {"confirm"},
    "eraseWorkspace": {"confirm"},
}


FIELDS.update(orbit_research.FIELDS)
FIELDS["quant54"]={"op","params"}
FIELDS["history53"]={"op","params"}


def parse(raw):
    def unique(items):
        d = dict(items)
        if len(d) != len(items):
            raise ValueError
        return d

    def invalid(value):
        raise ValueError("Nonfinite input")

    body = json.loads(raw, object_pairs_hook=unique, parse_constant=invalid)
    action = body.get("action") if isinstance(body, dict) else None
    if not isinstance(action, str) or action not in FIELDS or set(body) != FIELDS[action] | {"action"}:
        raise RadarError("invalid_fields")
    for key in ["id", "replace", "event"]:
        if key in body and not (key == "replace" and body[key] is None):
            value = body[key]
            if not isinstance(value, str) or not re.fullmatch(
                "[0-9a-f]{64}" if key == "event" else "setup_[0-9a-f]{12}", value
            ):
                raise RadarError("invalid_identifier")
    return body


def dispatch(store, owner, body, registered, cancel):
    action = body["action"]
    if action == "quant54":
        from .orbit_quant_api import quant
        return quant(store, owner, body["op"], body["params"], cancel)
    if action == "history53":
        from .orbit_history_api import history
        return history(store,owner,body["op"],body["params"],cancel)
    if action in orbit_research.FIELDS:
        return orbit_research.dispatch(store, owner, body, cancel)
    if action == "lifecycle":
        return store.lifecycle(owner, body["id"], body["generation"], body["op"])
    if action == "attentionPage":
        return store.page(owner, body["cursor"],body["limit"],body["filters"],cancel=cancel)
    if action == "inbox":
        return store.inbox(owner, body["events"], body["op"])
    if action == "scanMode":
        if body["policy"] not in ("REPLAY", "LOCAL_OBSERVATION"):
            raise RadarError("invalid_mode")
        return store.scan(owner, body["bars"], until=body["until"], policy=body["policy"], cancel=cancel)
    if action == "validate":
        try:
            return checked(body["spec"])
        except ValueError as err:
            if re.fullmatch(r"root[.a-z_0-9\[\]]{1,256}", str(err)):
                raise RadarError(str(err)) from err
            raise
    if action == "publish":
        return store.publish(owner, body["version"])
    if action == "replay":
        return store.replay(owner, body["version"], body["until"])
    if action == "history":
        return store.history(owner, body["strategy"], body["before"])
    if action == "list":
        return store.overview(owner, body["before"])
    if action == "trace":
        t, r = body["t"], body["revision"]
        if type(t) != int or not store.start <= t <= store.end or type(r) != int or not 1 <= r <= 99999:
            raise RadarError("invalid_trace")
        return store.evidence(owner, body["id"], t, r)
    if action == "scan":
        return store.scan(owner, body["bars"], until=body["until"], cancel=cancel)
    if action in ("activate", "observe"):
        spec = checked_version(body["version"])
        if (
            spec["schema_version"] == "1.0.0"
            and registered is not None
            and body["version"] not in registered()
        ):
            raise RadarError("not_published", 403)
        if action == "observe":
            return store.observe(owner, body["version"], body["cooldown"], body["after"], body["ttl"])
        return store.activate(owner, body["version"], body["cooldown"], body["replace"])
    if action == "disable":
        return store.disable(owner, body["id"])
    if action == "ack":
        store.acknowledge(owner, body["event"])
        return {"read": True}
    if action == "export":
        return store.export_page(owner, body["table"], body["after"])
    if action == "erase" and body["confirm"] == "ERASE_LOCAL_RADAR":
        store.erase(owner, extra=orbit_research.guard_erase)
        return {"erased": True}
    if action == "eraseWorkspace" and body["confirm"] == "ERASE_LOCAL_RESEARCH":
        store.erase(owner, extra=orbit_research.erase)
        return {"erased": True}
    raise RadarError("invalid_command")


def attach(app, path: Path, account_guard, preference_store, *, qa52=False, ict=False):
    data=None
    if qa52:
        if preference_store is not None or account_guard is not None:
            raise ValueError("guest_only_qa")
        if ict:
            from lib.orbit_ast import ict_dataset
            data=ict_dataset()
    elif ict:
        raise ValueError("qa_only")
    authorities={"127.0.0.1:8052"} if qa52 else {"127.0.0.1:8000", "testserver"}
    store = SetupRadar(path,data)
    orbit_research.initialize(store)
    rate = LocalRateLimiter()
    slots = threading.BoundedSemaphore(3)

    @app.post("/api/account/radar")
    async def radar(request: Request):
        from backend.api.app import SESSION_COOKIE, _same_origin, local_auth_enabled

        guest = None

        def response(data, status=200):
            return JSONResponse(data, status_code=status, headers={"Cache-Control": "no-store"})

        try:
            if (
                not request.client
                or request.client.host not in {"127.0.0.1", "testclient"}
                or request.url.netloc not in authorities
                or (qa52 and (request.headers.getlist("host")!=["127.0.0.1:8052"] or request.headers.getlist("origin")!=["http://127.0.0.1:8052"]))
                or not _same_origin(request)
                or request.headers.get("content-type") != "application/json"
                or request.headers.get("x-radar") != "manual"
            ):
                raise RadarError("local_only", 403)
            raw = bytearray()
            async for part in request.stream():
                if len(raw) + len(part) > 16384:
                    raise RadarError("too_large", 413)
                raw.extend(part)
            body = parse(raw)
            registered = None
            if request.cookies.get(SESSION_COOKIE):
                if preference_store is None or not local_auth_enabled():
                    raise RadarError("local_only", 403)
                ctx = account_guard(request)
                if ctx.get("identity_provider") != "process-local-test":
                    raise RadarError("local_only", 403)
                owner = "local/" + ctx["tenant_id"]

                def published():
                    current = preference_store.get(ctx, KEY)
                    return current["value"]["versions"] if current else []

                registered = published
            else:
                guest = request.cookies.get(GUEST, "")
                if not re.fullmatch("[0-9a-f]{64}", guest):
                    if body["action"] != "open":
                        raise RadarError("open_required", 401)
                    guest = secrets.token_hex(32)
                owner = "guest/" + hashlib.sha256(guest.encode()).hexdigest()
                nonce = hashlib.sha256(("csrf/" + guest).encode()).hexdigest()
                if body["action"] != "open" and not hmac.compare_digest(
                    nonce, request.headers.get("x-csrf-token", "")
                ):
                    raise RadarError("csrf", 403)
            if not rate.allow("local-global", limit=360, window_seconds=60) or not rate.allow(
                "radar:" + owner, limit=90, window_seconds=60
            ):
                raise RadarError("rate_limited", 429)
            if body["action"] == "open":
                result = response(
                    {"scope": "browser" if guest else "account", "csrf": nonce if guest else None}
                )
                if guest:
                    result.set_cookie(
                        GUEST, guest, httponly=True, samesite="strict", max_age=2592000, path="/"
                    )
                return result
            if not slots.acquire(blocking=False):
                raise RadarError("busy", 429)
            cancelled = threading.Event()

            def execute():
                try:
                    result=dispatch(store, owner, body, registered, cancelled.is_set)
                    if ict and body["action"]=="list":
                        result["qaFixture"]={"symbol":"BTCUSDT","series":store.data["instruments"]["BTCUSDT"]["series"]}
                    return result
                finally:
                    slots.release()

            task = asyncio.create_task(run_in_threadpool(execute))
            try:
                while not task.done():
                    await asyncio.wait([task], timeout=0.08)
                    if not task.done() and await request.is_disconnected():
                        cancelled.set()
                return response(task.result())
            finally:
                cancelled.set()
        except RadarError as exc:
            return response({"code": exc.code}, exc.status)
        except HTTPException as exc:
            return response({"code": "session_denied"}, exc.status_code)
        except (ValueError, TypeError, RecursionError, KeyError, OverflowError):
            return response({"code": "invalid_request"}, 422)
        except sqlite3.Error:
            return response({"code": "storage_unavailable"}, 503)
