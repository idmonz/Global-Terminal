"""Isolated, stateless loopback-only fixture evaluator. No account, hosted or trading dependencies."""
import json

from fastapi import FastAPI, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from lib.orbit_data import read_dataset
from lib.orbit_strategy import run_request

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
data = read_dataset()


@app.post("/research")
async def research(request: Request):
    if (not request.client or request.client.host != "127.0.0.1"
            or request.headers.get("host") != "127.0.0.1:8372"
            or "origin" in request.headers or request.headers.get("content-type") != "application/json"):
        raise HTTPException(403)
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw)+len(chunk) > 16384:
            raise HTTPException(413)
        raw.extend(chunk)
    try:
        return await run_in_threadpool(run_request, json.loads(raw), data)
    except (RecursionError, UnicodeError, OverflowError, json.JSONDecodeError):
        raise HTTPException(422, "Invalid JSON") from None
    except ValueError as exc:
        raise HTTPException(422, str(exc) if str(exc).startswith(("parameters:", "trigger:", "bias:", "version:")) else "Invalid spec, version, history or cutoff") from None
