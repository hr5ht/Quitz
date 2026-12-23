from fastapi import FastAPI
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from . import db
from .api.routes import auth, cron, friends, groups, me, pages, splits
from .core.config import ACCOUNTS, AUTH_LIMIT, CREATE_LIMIT, STATIC, WRITE_LIMIT
from .core.rate_limit import client_ip, rate_limited

db.init()  # runs once per cold start on Vercel
app = FastAPI(docs_url=None, redoc_url=None)
# With accounts off, their pages go home and their API answers 503; quick tabs are all that's left.
ACCOUNT_PAGES = ("/login", "/profile", "/friends", "/activity", "/dashboard",
                 "/static/login.html", "/static/profile.html", "/static/friends.html", "/static/activity.html")
ACCOUNT_API = ("/auth/", "/api/me", "/api/friends", "/api/groups", "/api/tabs")
app.mount("/static", StaticFiles(directory=STATIC), name="static")
for module in (pages, auth, me, friends, groups, splits, cron):
    app.include_router(module.router)


@app.middleware("http")
async def security_headers(request, call_next):
    ip, path = client_ip(request), request.url.path
    if not ACCOUNTS and path in ACCOUNT_PAGES:
        resp = RedirectResponse("/")
    elif not ACCOUNTS and (path.startswith(ACCOUNT_API) or path.endswith("/claim")):
        resp = JSONResponse({"detail": "Accounts are switched off for now. Quick tabs still work."}, status_code=503)
    elif request.method != "GET" and path.startswith(("/api/", "/auth/")):
        creating = request.method == "POST" and path in ("/api/splits", "/api/demo")
        kind, limit = ("auth", AUTH_LIMIT) if path.startswith("/auth/") else ("create", CREATE_LIMIT) if creating else ("write", WRITE_LIMIT)
        if rate_limited((kind, ip), *limit):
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
