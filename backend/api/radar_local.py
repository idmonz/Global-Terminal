"""Start an isolated guest-only research server, or attach local test auth in a test process."""

from pathlib import Path

import uvicorn
from fastapi.responses import Response

from backend.api import app as api


def local_app(db: Path, *, test_accounts=False):
    paths = {"/api/account/radar"}
    if test_accounts:
        api.reset_identity_runtime_for_tests(db)
        paths.update(
            {
                "/api/account/local-session",
                "/api/account/signout",
                "/api/account/session",
                "/api/account/preferences/investor-profile-v1",
                "/api/account/preferences/research-versions-v1",
            }
        )
    app = api.create_app(radar_path=db, radar_accounts=test_accounts)

    @app.middleware("http")
    async def local_only(request, call_next):
        if request.url.path not in paths:
            return Response(status_code=404)
        return await call_next(request)

    return app


if __name__ == "__main__":
    path = Path("review_workspace/orbit-next-local/research.db").resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    uvicorn.run(local_app(path), host="127.0.0.1", port=8000, access_log=False)
