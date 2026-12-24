import os
import time
from collections import defaultdict, deque

from .. import db
from ..utils import now


# shortcut: counted in each server's memory, so only good for slowing a flood of writes; anything guessable uses limited()
HITS = defaultdict(deque)


def rate_limited(key, limit, window):
    if len(HITS) > 10000:
        HITS.clear()
    hits, t = HITS[key], time.monotonic()
    while hits and hits[0] <= t - window:
        hits.popleft()
    if len(hits) >= limit:
        return True
    hits.append(t)
    return False


def client_ip(request):
    # Behind Vercel the socket peer is Vercel's proxy; it sets x-real-ip to the visitor's address.
    return (os.environ.get("VERCEL") and request.headers.get("x-real-ip")) or (request.client.host if request.client else "?")


def limited(con, key, limit, window):
    """rate_limited() for limits that must hold across serverless instances."""
    t = now()
    hits = con.execute(
        "INSERT INTO rate_limits (key, window_start, hits) VALUES (?, ?, 1) ON CONFLICT (key) DO UPDATE SET "
        "hits = CASE WHEN rate_limits.window_start <= ? THEN 1 ELSE rate_limits.hits + 1 END, "
        "window_start = CASE WHEN rate_limits.window_start <= ? THEN ? ELSE rate_limits.window_start END RETURNING hits",
        (key, t, t - window, t - window, t)).fetchone()["hits"]
    con.commit()
    return hits > limit


def limited_by_ip(kind, ip, limit, window):
    """limited() for the middleware, which has no connection of its own."""
    con = db.connect()
    try:
        return limited(con, f"{kind}:{ip}", limit, window)
    finally:
        con.close()


def peek(con, key, window):
    """How many hits limited() has counted for key in its current window, without adding one."""
    r = con.execute("SELECT window_start, hits FROM rate_limits WHERE key = ?", (key,)).fetchone()
    return r["hits"] if r and r["window_start"] > now() - window else 0
