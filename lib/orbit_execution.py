"""ExecutionSpec 2.0, bounded synthetic long/flat calculations. No network or broker."""
from __future__ import annotations

from copy import deepcopy

from .orbit_ast import checked,engine_id,evaluator
from .orbit_data import DURATIONS,digest
from .orbit_revision import _verified
from .orbit_simulator import BPS,LIMITS,LOTS,USDT,_Account,_metrics,_money

SIMULATOR="orbit/sim-close-trigger-v2"
RISK={"stop_bps":9999,"take_bps":100000}
MIN_SAMPLE=10


def execution_spec(spec,settings):
    """Validate without storing defaults in a strategy, or mutating the caller's inputs."""
    if (type(settings)!=dict or set(settings)!=set(LIMITS)|{"risk","exit_spec"}
        or any(type(settings[k])!=int or not lo<=settings[k]<=hi for k,(lo,hi) in LIMITS.items())):
        raise ValueError("invalid_experiment_settings")
    risk=settings["risk"]
    if (type(risk)!=dict or set(risk)!=set(RISK)|{"hold","invalidate"}
        or any(type(risk[k])!=int or not 0<=risk[k]<=maximum for k,maximum in RISK.items())
        or any(type(risk[k])!=bool for k in ("hold","invalidate"))):
        raise ValueError("invalid_risk_policy")
    exit_spec=settings["exit_spec"]
    if exit_spec is None and not any(risk.values()):
        raise ValueError("missing_exit_policy")
    if exit_spec is not None:
        if type(exit_spec)!=dict or any(exit_spec.get(k)!=spec[k] for k in ("schema_version","symbol","cadence")):
            raise ValueError("incompatible_exit")
        checked(exit_spec)
    isolated = spec["schema_version"] == "3.2.0"
    return {
        **({"precedence": "stop, take, hold, exit, invalidation", "risk_scope": "independent"} if isolated else {}),
        "schema_version":"execution-2.1.0" if isolated else "execution-2.0.0","mode":"SIM","position":"single_long_flat",
        "timing":"next complete open","conflict":"exit first; no same-bar reentry",
        "gaps":"unfilled; do not replace with a later price","triggers":"CLOSE_TRIGGER",
        "rounding":"floor lots, ceil fee, adverse tick","tick":"0.01","lot":"0.000001",
        "mark":"complete close","risk":deepcopy(risk),
        **{k:settings[k] for k in ("fraction_bps","slippage_bps","fee_bps","hold_bars")}
    }


def _summary(rows,ledger,initial):
    m=_metrics(rows,ledger,initial)
    closed=[int(order["realized_atoms"]) for order in ledger if order["status"]=="FILLED" and order["side"]=="SELL"]
    gains=sum(max(x,0) for x in closed)
    losses=sum(max(-x,0) for x in closed)
    sufficient=len(closed)>=MIN_SAMPLE
    m.update(
        benchmark_nav=rows[-1]["benchmark"],
        conflicts=sum(row["conflict"] for row in rows),
        blocked=sum(row["blocked"] for row in rows),
        low_sample=not sufficient,
        win_rate_pct=100*sum(x>0 for x in closed)/len(closed) if sufficient else None,
        profit_factor=gains/losses if sufficient and losses else None,
        gross_wins=_money(gains), gross_losses=_money(losses)
    )
    return m


def _exit(account,risk,price,entry_ticks,t,truth,exit_state):
    if exit_state=="TRUE":
        return "EXIT_AST"
    if risk["invalidate"] and truth=="FALSE":
        return "INVALIDATION"
    if risk["stop_bps"] and price*BPS <= entry_ticks*(BPS-risk["stop_bps"]):
        return "STOP_CLOSE_TRIGGER"
    if risk["take_bps"] and price*BPS >= entry_ticks*(BPS+risk["take_bps"]):
        return "TAKE_CLOSE_TRIGGER"
    if risk["hold"] and t>=account.exit_due:
        return "FIXED_HOLD"
    return None


def _candidate(t,step,trigger,account,entry_hash,exit_hash):
    return {"time":t,"open_time":t,"bar_time":t+step,"available_at":None,"trigger":trigger,
            "side":"SELL" if account.lots else "BUY","status":"UNFILLED","reason":"END_OF_SAMPLE",
            "quantity":0,"price":None,"fee":0,"slippage":0,"cash":_money(account.cash),
            "position":account.lots/LOTS,"realized":0,"trace_hash":entry_hash,"exit_trace_hash":exit_hash}


def risk_decision(account, policy, mark, basis, when):
    """Only inputs needed by the close policy can veto its evaluation."""
    if not account.lots:
        return "OFF", "FLAT"
    if mark is None:
        return "UNKNOWN", "NO_USABLE_CLOSE"
    if not basis and (policy["stop_bps"] or policy["take_bps"]):
        return "UNKNOWN", "NO_ENTRY_PRICE"
    if policy["stop_bps"] and mark*BPS <= basis*(BPS-policy["stop_bps"]):
        return "TRUE", "STOP_CLOSE_TRIGGER"
    if policy["take_bps"] and mark*BPS >= basis*(BPS+policy["take_bps"]):
        return "TRUE", "TAKE_CLOSE_TRIGGER"
    if policy["hold"] and when >= account.exit_due:
        return "TRUE", "FIXED_HOLD"
    return "FALSE", "NO_TRIGGER"


def simulate31(spec,data,until,settings,cancel):
    stream=stream_execution(spec,data,until,settings,cancel)
    try:
        while True:
            next(stream)
    except StopIteration as done:
        return done.value


def stream_execution(spec,data,until,settings,cancel):
    """Yield each canonical decision once. Exhaustion returns the exact normal ledger."""
    execution=execution_spec(spec,settings)
    def check():
        if cancel and cancel():
            raise ValueError("cancelled")
    check()
    source=_verified(data)
    engine=evaluator(spec,data)
    exit_engine=evaluator(settings["exit_spec"],data) if settings["exit_spec"] is not None else None
    step=DURATIONS[spec["cadence"]]
    split=settings["split"]
    if type(until)!=int or until%step or not engine.start<=split<until<=engine.limit:
        raise ValueError("invalid_experiment_range")
    isolated=execution["schema_version"]=="execution-2.1.0"
    policy={
        "simulator":"orbit/sim-independent-close-v2.1" if isolated else SIMULATOR,"engine":engine_id(spec),"version":engine.version,
        "execution":execution,"execution_hash":digest(execution),
        "exit_version":exit_engine.version if exit_engine else None,
        "dataset":source,"symbol":spec["symbol"],"venue":"SIM","product":"spot",
        "mode":"REVISION_RESEARCH" if "revision" in data else "REPLAY",
        "known_at":data.get("revision",{}).get("known_at",until),
        "start":engine.start,"until":until,"calendar":"UTC 24x7","cadence":spec["cadence"],
        "quote":"USDT","tick":"0.01","lot":"0.000001","settings":deepcopy(settings),
        "timing":"next complete open after close decision; close triggers only",
        "benchmark":"gross spot price index, initial capital at first evaluated close; no costs",
        "minimum_trades":MIN_SAMPLE,
    }
    account=_Account(settings["cash"]*USDT)
    peak=account.cash
    series=engine.bars[spec["cadence"]]
    curve,ledger,trades,hashes,exit_hashes=[],[],[],[],[]
    armed=True
    warmed=False
    warmup=0
    entry_ticks=0
    base_mark=None
    pending=opened=None
    for t in range(engine.start,until+1,step):
        check()
        bar=series.get(t)
        mark=bar.close if bar and bar.available_at<=t else None
        if t==engine.start:
            base_mark=mark
        exited=False
        if pending is not None:
            account.fill(pending,bar,settings,step)
            if pending["status"]=="FILLED":
                pending["available_at"]=bar.available_at
                pending["reason"]=pending["trigger"]
                if pending["side"]=="BUY":
                    opened=pending
                    entry_ticks=(account.basis-int(pending["fee_atoms"]))//account.lots
                else:
                    exited=True
                    trades.append({
                        "entry":opened["time"],"exit":pending["time"],
                        "entry_open":opened["open_time"],"exit_open":pending["open_time"],
                        "entry_price":opened["price"],"exit_price":pending["price"],
                        "quantity":pending["quantity"],"pnl":pending["realized"],
                        "fees":_money(int(opened["fee_atoms"])+int(pending["fee_atoms"])),
                        "reason":pending["trigger"],"trace_hash":pending["trace_hash"],
                    })
                    opened=None
            pending=None
        decision=engine.step(t)
        other=exit_engine.step(t) if exit_engine else None
        if isolated and opened and opened.get("zone_id") and other:
            root=settings["exit_spec"]["root"]
            if root.get("kind")=="INVALIDATED" and root["type"]=="structure" and other["state"]=="TRUE":
                if not any(z["zone_id"]==opened["zone_id"] for z in other["trace"][0]["actual"]["matches"]):
                    other=dict(other,state="FALSE",position_filter=opened["zone_id"])
        hashes.append(digest(decision))
        exit_hashes.append(digest(other) if other else None)
        state=decision["state"]
        exit_state=other["state"] if other else "OFF"
        entry_blocked = mark is None or "UNKNOWN" in (state, exit_state)
        blocked = entry_blocked
        audit = {}
        if isolated:
            risk_state, reason = risk_decision(account, settings["risk"], mark, entry_ticks, t)
            if account.lots:
                blocked = mark is None
            audit = {
                "risk_state": risk_state, "risk_reason": reason,
                "entry_blocked": entry_blocked,
                "entry_reason": "NOT_READY" if entry_blocked else state,
                "exit_reason": "EXIT_INPUT_MISSING" if exit_state=="UNKNOWN" else exit_state,
                "eligibility": "NO_USABLE_CLOSE" if mark is None else "MARK_AVAILABLE",
                "position_id": opened["position_id"] if opened else None,
            }
        if not blocked:
            warmed=True
        if not warmed:
            warmup+=1
        signal=state=="TRUE" and armed and not entry_blocked
        if state!="UNKNOWN":
            # A held true across a missing exit input or a conflicting exit does not create a delayed entry.
            armed=state=="FALSE"
        conflict=signal and (exit_state=="TRUE" or exited)
        trigger=None
        if not blocked:
            if account.lots:
                if isolated:
                    if risk_state=="TRUE":
                        trigger=reason
                        conflict=exit_state=="TRUE"
                    elif exit_state=="TRUE":
                        trigger="EXIT_AST"
                    elif settings["risk"]["invalidate"] and state=="FALSE":
                        trigger="INVALIDATION"
                else:
                    trigger=_exit(account,settings["risk"],mark,entry_ticks,t,state,exit_state)
                conflict=conflict or bool(signal and trigger)
            elif signal and not conflict:
                trigger="SIGNAL"
        nav=unrealized=None
        if mark is not None:
            nav=account.cash+account.lots*mark
            unrealized=account.lots*mark-account.basis
            if nav!=settings["cash"]*USDT+account.realized+unrealized:
                raise ArithmeticError("ledger_mismatch")
            peak=max(peak,nav)
        curve.append({
            "time":t,"nav":_money(nav),"cash":_money(account.cash),"quantity":account.lots/LOTS,
            "drawdown":100*(peak-nav)/peak if nav is not None else None,
            "mark":mark/100 if mark is not None else None,
            "benchmark":settings["cash"]*mark/base_mark if mark is not None and base_mark else None,
            "realized":_money(account.realized),"unrealized":_money(unrealized),"state":state,"signal":signal,
            **audit, "exit_state":exit_state,"blocked":blocked,"conflict":conflict,"trigger":trigger,
        })
        if trigger:
            pending=_candidate(t,step,trigger,account,hashes[-1],exit_hashes[-1])
            if isolated:
                pid=opened["position_id"] if opened else digest([source,engine.version,policy["execution_hash"],t])
                captures=[v for v in decision.get("bindings",{}).values() if v["matched"]]
                binding=opened["binding"] if opened else captures[-1] if captures else None
                pending.update(binding=binding,zone_id=binding["zone_id"] if binding else None,
                               position_id=pid,decision_time=t,candidate_fill_time=t,
                               decision_available_at=max(t,data.get("revision",{}).get("known_at",t)),
                               risk_id=digest([pid,execution["risk"]]),policy_hash=policy["execution_hash"],
                               risk_state=risk_state,entry_state=state,exit_state=exit_state)
            ledger.append(pending)
        yield t,decision,hashes[-1],curve[-1]
    pivot=(split-engine.start)//step+1
    check()
    return dict(policy,id=digest(policy),trace_hash=digest(hashes),
                exit_trace_hash=digest(exit_hashes) if exit_engine else None,curve=curve,ledger=ledger,
                trades=trades,warmup=warmup,metrics=_summary(curve,ledger,settings["cash"]),
                split={"is":_summary(curve[:pivot],[o for o in ledger if o["bar_time"]<=split],settings["cash"]),
                       "oos":_summary(curve[pivot:],[o for o in ledger if o["bar_time"]>split],curve[pivot-1]["nav"])})
