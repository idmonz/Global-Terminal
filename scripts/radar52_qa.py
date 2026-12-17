"""Isolated guest-only browser QA. One temporary database for the process lifetime."""
import argparse
import tempfile
from pathlib import Path

import uvicorn
from fastapi import FastAPI

from backend.api.radar import attach


def qa_app(path: Path, *, ict=False):
    app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None)
    attach(app,path,None,None,qa52=True,ict=ict)
    return app


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ict",action="store_true",help="Use the timing oracle, not the baseline fixture.")
    args=parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="gt-next52-qa-") as root:
        uvicorn.run(qa_app(Path(root)/"fixture.db",ict=args.ict),
                    host="127.0.0.1",port=8052,access_log=False,proxy_headers=False)
