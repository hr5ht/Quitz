from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from ...core import config
from ...core.rate_limit import client_ip
from ...services import neon
from ...services.neon import neon_cookies, own_cookie

router = APIRouter()


@router.api_route("/auth/{path:path}", methods=["GET", "POST"])
async def auth_proxy(path: str, request: Request):
    """Forwards to Neon Auth, so the session cookie stays on this site."""
    if path not in config.AUTH_ROUTES:
        raise HTTPException(404)
    if not config.NEON_AUTH:
        raise HTTPException(503, "Sign in isn't set up yet.")
    headers = {k: request.headers[k] for k in ("content-type", "cookie", "origin", "user-agent") if k in request.headers}
    headers["x-forwarded-for"] = client_ip(request)
    if "cookie" in headers:
        headers["cookie"] = neon_cookies(headers["cookie"])
    try:
        status, got, body = await run_in_threadpool(neon.neon_call, request.method, path, await request.body(), headers)
    except OSError:  # includes a dropped connection or a timeout
        raise HTTPException(502, "Sign in is unavailable right now. Try again in a minute.")
    resp = Response(body, status, media_type=got.get("content-type"), headers={"Cache-Control": "no-store"})
    for cookie in got.get_all("set-cookie") or []:
        resp.headers.append("set-cookie", own_cookie(cookie))
    return resp
