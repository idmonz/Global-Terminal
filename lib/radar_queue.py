"""Frozen event membership with ranked keyset traversal, scoped to the local owner."""
from __future__ import annotations

import json
import re
import secrets
import sqlite3
import time

from .orbit_data import digest
from .radar_lifecycle import OBSERVE,REPLAY,REVISION,RadarError

SCHEMA = """
CREATE TABLE IF NOT EXISTS radar_unread(
 owner TEXT NOT NULL,event TEXT NOT NULL,PRIMARY KEY(owner,event));
CREATE TABLE IF NOT EXISTS radar_page(
 owner TEXT NOT NULL,id TEXT NOT NULL,query TEXT NOT NULL,created INTEGER NOT NULL,
 total INTEGER NOT NULL,PRIMARY KEY(owner,id));
CREATE TABLE IF NOT EXISTS radar_page_row(
 owner TEXT NOT NULL,page TEXT NOT NULL,rank INTEGER NOT NULL,event TEXT NOT NULL,
 pinned INTEGER NOT NULL,seen INTEGER NOT NULL,PRIMARY KEY(owner,page,rank)) WITHOUT ROWID;
"""

ACK = """ LEFT JOIN radar_ack a ON a.owner=e.owner AND a.event=e.id
 AND NOT EXISTS(SELECT 1 FROM radar_unread u WHERE u.owner=a.owner AND u.event=a.event) """
ORDER = """ COALESCE(i.pinned,0) DESC,
 CASE e.kind WHEN 'BLOCKED_DATA' THEN 0 WHEN 'CONFIRMED' THEN 1 ELSE 2 END,
 e.t DESC,e.id ASC """
ORIGIN = """ FROM radar_event e LEFT JOIN radar_attention i ON e.owner=i.owner AND e.id=i.event """+ACK
MODE = """COALESCE(json_extract(CAST(e.body AS TEXT),'$.run_mode'),
 CASE WHEN e.kind IN ('SUPERSEDES','RETRACT') THEN 'REVISION_RESEARCH' ELSE 'REPLAY' END)"""
IMPORTANCE = """CASE WHEN i.pinned=1 THEN 'pinned' WHEN e.kind='BLOCKED_DATA' THEN 'gap'
 WHEN e.kind='CONFIRMED' THEN 'confirmed' ELSE 'change' END"""


def _item(r):
    item=json.loads(r["body"])
    item.setdefault("run_mode",REVISION if item.get("supersedes") else REPLAY)
    why="Pinned" if r["pinned"] else "New local observation after cutoff" if item["run_mode"]==OBSERVE else "Research history"
    return dict(item,seq=r["seq"],read=bool(r["seen"]),pinned=bool(r["pinned"]),whyNow=why)


def attention(db, owner, limit=100):
    rows=db.execute(
      """SELECT e.body,e.seq,i.pinned,0 AS seen,count(*) OVER() AS total""" + ORIGIN +
      """ WHERE e.owner=? AND i.snooze_until<=? AND a.event IS NULL ORDER BY """ + ORDER + " LIMIT ?",
      (owner,int(time.time()),limit)).fetchall()
    return [_item(r) for r in rows],rows[0]["total"] if rows else 0


def _where(owner, filters, now, end):
    if type(filters)!=dict or set(filters)-{"mode","read","symbol","strategy","status","importance","from","until"}:
        raise RadarError("invalid_filters")
    mode=filters.get("mode",OBSERVE)
    read=filters.get("read","unread" if mode==OBSERVE else "all")
    start=filters.get("from",0)
    until=filters.get("until",end)
    if (mode not in (OBSERVE,REPLAY,REVISION,"AUDIT") or read not in ("all","read","unread")
        or type(start)!=int or type(until)!=int or not 0<=start<=until<=end):
        raise RadarError("invalid_filters")
    where=["e.owner=?","e.t BETWEEN ? AND ?"]
    args=[owner,start,until]
    if mode==OBSERVE:
        where.append("i.snooze_until<=?")
        args.append(now)
    elif mode!="AUDIT":
        where.append(MODE+"=?")
        args.append(mode)
    if read!="all":
        where.append("a.event IS NOT NULL" if read=="read" else "a.event IS NULL")
    for key,expression in (
        ("strategy","json_extract(CAST(e.body AS TEXT),'$.strategy')"),
        ("symbol","json_extract(CAST(e.body AS TEXT),'$.symbol')"),
        ("status","e.kind"),("importance",IMPORTANCE)):
        if key in filters:
            value=filters[key]
            if (type(value)!=str or not re.fullmatch("[A-Za-z0-9_-]{1,32}",value)
                or (key=="importance" and value not in ("pinned","confirmed","gap","change"))):
                raise RadarError("invalid_filters")
            where.append(expression+"=?")
            args.append(value)
    return " AND ".join(where),args


def _freeze(db,owner,now,query,where,args):
    # Only retain event identifiers and mutable flags. The event facts stay in the immutable ledger.
    for i,row in enumerate(db.execute("SELECT id,created FROM radar_page WHERE owner=? ORDER BY rowid DESC",
                                     (owner,)).fetchall()):
        if i>=7 or now-row[1]>=1200:
            db.execute("DELETE FROM radar_page_row WHERE owner=? AND page=?",(owner,row[0]))
            db.execute("DELETE FROM radar_page WHERE owner=? AND id=?",(owner,row[0]))
    page=secrets.token_hex(16)
    db.execute("""INSERT INTO radar_page_row(owner,page,rank,event,pinned,seen)
        SELECT e.owner,?,ROW_NUMBER() OVER(ORDER BY """ + ORDER +
        "),e.id,COALESCE(i.pinned,0),a.event IS NOT NULL"+ORIGIN+" WHERE "+where,[page,*args])
    total=db.execute("SELECT changes()").fetchone()[0]
    db.execute("INSERT INTO radar_page VALUES(?,?,?,?,?)",(owner,page,query,now,total))
    return page,total


def event_page(db,owner,cursor,limit,filters,end,cancel):
    if type(limit)!=int or not 1<=limit<=100:
        raise RadarError("invalid_page")
    now=int(time.time())
    where,args=_where(owner,filters,now,end)
    query=digest(filters)
    rank=0
    if cancel and cancel():
        raise RadarError("cancelled",409)
    try:
        if cancel:
            db.set_progress_handler(cancel,1000)
        if cursor is None:
            db.execute("BEGIN IMMEDIATE")
            page,total=_freeze(db,owner,now,query,where,args)
        else:
            db.execute("BEGIN")
            if type(cursor)!=str or not re.fullmatch("[a-f0-9]{32}:[1-9][0-9]{0,8}",cursor):
                raise RadarError("invalid_cursor")
            page,start=cursor.split(":")
            rank=int(start)
            found=db.execute("SELECT total FROM radar_page WHERE owner=? AND id=? AND query=? AND created>?",
                             (owner,page,query,now-1200)).fetchone()
            if not found or rank>=found[0]:
                raise RadarError("stale_cursor",409)
            total=found[0]
        rows=db.execute("""SELECT e.body,e.seq,r.pinned,r.seen,r.rank
            FROM radar_page_row r JOIN radar_event e ON e.owner=r.owner AND e.id=r.event
            WHERE r.owner=? AND r.page=? AND r.rank>? ORDER BY r.rank LIMIT ?""",
            (owner,page,rank,limit)).fetchall()
        if cancel and cancel():
            raise RadarError("cancelled",409)
        return {"snapshot":page,"count":total,"items":[_item(r) for r in rows],
                "next":f"{page}:{rows[-1]['rank']}" if rows and rows[-1]["rank"]<total else None}
    except sqlite3.OperationalError as err:
        if getattr(err,"sqlite_errorcode",None)==sqlite3.SQLITE_INTERRUPT:
            raise RadarError("cancelled",409) from err
        raise
    finally:
        db.set_progress_handler(None,0)
