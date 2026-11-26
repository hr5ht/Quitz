import os
import re
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request as UrlRequest, build_opener

from ..core import config


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None  # hand Neon's redirect back to the browser instead of following it


def neon_call(method, path, body, headers):
    try:
        r = build_opener(NoRedirect).open(UrlRequest(f"{config.NEON_AUTH}/{path}", data=body or None, headers=headers, method=method), timeout=15)
    except HTTPError as e:
        r = e  # a 4xx from Neon is an answer for the browser, like "wrong password"
    return r.getcode(), r.headers, r.read()


def own_cookie(cookie):
    """Neon's session cookie, as this site's own: browsers (Safari above all) block third-party ones."""
    cookie = re.sub(r";\s*path=[^;]*", "; Path=/auth", re.sub(r";\s*domain=[^;]*", "", cookie, flags=re.I), flags=re.I)
    if not os.environ.get("VERCEL"):  # local development is plain http, where browsers refuse secure cookies
        cookie = re.sub(r";\s*(secure|partitioned)\b", "", cookie.removeprefix("__Secure-"), flags=re.I)
        cookie = re.sub(r"samesite=none", "SameSite=Lax", cookie, flags=re.I)
    return cookie


def neon_cookies(header):
    """What own_cookie changed for local development, put back for Neon."""
    if os.environ.get("VERCEL"):
        return header
    return "; ".join(f"__Secure-{c.strip()}" for c in header.split(";"))
