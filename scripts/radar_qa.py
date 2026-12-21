"""Loopback browser tests only. Accept only an ephemeral workspace created by the test runner."""

import os
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

import uvicorn

from backend.api.radar_local import local_app

if __name__ == "__main__":
    root = Path(sys.argv[1]).resolve(strict=True)
    if root.parent != Path(tempfile.gettempdir()).resolve() or not root.name.startswith("gt-c3-qa-"):
        raise ValueError("Use the isolated QA runner")
    with patch.dict(os.environ, {"GLOBAL_TERMINAL_LOCAL_AUTH_ENABLED": "true"}):
        import threading

        server = uvicorn.Server(
            uvicorn.Config(
                local_app(root / "fixture.db", test_accounts=True),
                host="127.0.0.1",
                port=8000,
                access_log=False,
            )
        )

        def shutdown():
            sys.stdin.readline()
            server.should_exit = True

        threading.Thread(target=shutdown, daemon=True).start()
        server.run()
