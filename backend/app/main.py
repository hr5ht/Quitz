import os

from fastapi import FastAPI
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from . import db
from .api.routes import auth, cron, friends, groups, me, pages, splits
from .core.config import ACCOUNTS, AUTH_LIMIT, CREATE_LIMIT, STATIC, WRITE_LIMIT
from .core.rate_limit import client_ip, limited_by_ip, rate_limited

if os.environ.get("VERCEL_ENV") != "preview":  # a branch's preview must not update the live database
    db.init()  # one quick look in production, where the build has already updated it
app = FastAPI(docs_url=None, redoc_url=None)
# Accounts are the app's only: on the website their pages go home, but for the link in a password reset email. With
# ACCOUNTS off, their API answers 503 too, and quick tabs are all that's left.
ACCOUNT_PAGES = ("/login", "/profile", "/friends", "/activity", "/dashboard",
                 "/static/login.html", "/static/profile.html", "/static/friends.html", "/static/activity.html")
ACCOUNT_API = ("/auth/", "/api/me", "/api/friends", "/api/groups", "/api/tabs")
app.mount("/static", StaticFiles(directory=STATIC), name="static")
for module in (pages, auth, me, friends, groups, splits, cron):
    app.include_router(module.router)


@app.middleware("http")
async def security_headers(request, call_next):
    ip, path = client_ip(request), request.url.path
    reset = path == "/login" and ("token" in request.query_params or "error" in request.query_params)  # error: the link is too old
    if path in ACCOUNT_PAGES and not (ACCOUNTS and reset):
        resp = RedirectResponse("/")
    elif not ACCOUNTS and (path.startswith(ACCOUNT_API) or path.endswith("/claim")):
        resp = JSONResponse({"detail": "Accounts are switched off for now. Quick tabs still work."}, status_code=503)
    elif request.method != "GET" and path.startswith(("/api/", "/auth/")):
        creating = request.method == "POST" and path in ("/api/splits", "/api/demo")
        kind, limit = ("auth", AUTH_LIMIT) if path.startswith("/auth/") else ("create", CREATE_LIMIT) if creating else ("write", WRITE_LIMIT)
        # Sign-ins and new tabs are counted in the database, across every server. Other writes only in this one's memory
        if rate_limited((kind, ip), *limit) if kind == "write" else await run_in_threadpool(limited_by_ip, kind, ip, *limit):
            resp = JSONResponse({"detail": "Too many requests. Wait a bit and try again."}, status_code=429)
        else:
            resp = await call_next(request)
    else:
        resp = await call_next(request)
    resp.headers.update({
        "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
        + ("; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com" if path == "/" else ""),  # Turnstile, for join codes
        "X-Frame-Options": "DENY",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Strict-Transport-Security": "max-age=31536000",
    })
    # Pages and scripts revalidate every load (a cheap 304 when unchanged): a cached old common.js next to a
    # new split.js threw on picking a name and left "Who are you?" stuck.
    resp.headers.setdefault("Cache-Control", "no-cache")
    if request.url.path != "/":  # only the landing page is indexable
        resp.headers["X-Robots-Tag"] = "noindex"
    return resp
