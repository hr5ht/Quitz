import hashlib
import hmac
import json
import secrets
from datetime import datetime, time, timedelta
from urllib.parse import quote, urlencode

from fastapi import HTTPException

from ..core import config
from ..core.config import CODE_ALPHABET, DEMO, DEMO_TTL, GRACE, IST, TRIP_SETTLE, TTL
from ..core.security import admin_token, enc, hash_password
from ..utils import now
from . import money


def group_member(con, s, user):
    """Your account's member id in a split, or None."""
    m = user and con.execute("SELECT id FROM members WHERE split_id = ? AND user_id = ?", (s["id"], user["id"])).fetchone()
    return m["id"] if m else None


def is_old_demo(s):
    return s["name"] == DEMO and not s["owner_user_id"] and s["created_at"] + DEMO_TTL < now()


def sweep_demos(con):
    """Deletes demos older than DEMO_TTL. Run on each new demo and by the daily cleanup."""
    return con.execute("DELETE FROM splits WHERE name = ? AND owner_user_id IS NULL AND created_at < ?",
                       (DEMO, now() - DEMO_TTL)).rowcount


def members_only(s):
    """Groups and trips, but for the one trip from before (OPEN_TRIP)."""
    return bool(s["owner_user_id"] or s["ends_on"]) and hashlib.sha256(s["slug"].encode()).hexdigest() != config.OPEN_TRIP


def load_split(con, slug, ended_ok=False, user=None):
    s = con.execute("SELECT * FROM splits WHERE slug = ?", (slug,)).fetchone()
    if not s or s["expires_at"] + GRACE < now() or is_old_demo(s):
        raise HTTPException(404, "Tab not found or expired")
    # Groups and trips are private. Only a route that passes the signed-in user can reach one, and only
    # as a member, so a route that forgets about them refuses instead of leaking one.
    if members_only(s) and not user:  # 401, not 404: a phone whose sign in lapsed keeps its copy and unsent expenses
        raise HTTPException(401, "This is for its members only. Sign in to the quitz app to open it.")
    if members_only(s) and not group_member(con, s, user):
        raise HTTPException(404, "Tab not found or expired")
    if not ended_ok and s["expires_at"] < now():
        raise HTTPException(410, "This tab is closed, so it can't be changed. Open a new one for new expenses.")
    return s


def require_admin(s, token, user=None):
    if s["owner_user_id"]:  # a group's or trip's admin is its owner, never "whoever picked the name"
        if not user or user["id"] != s["owner_user_id"]:
            raise HTTPException(403, "Only its owner can do that")
        return
    if s["ends_on"]:  # the open trip has no owner to ask, so nobody with its link can delete it, remove people or swap a UPI ID
        raise HTTPException(403, "That's switched off in this trip, to keep it safe")
    if not s["admin_pw_hash"]:  # a split without passwords: whoever picked the admin's name is the admin
        return
    if not token or not hmac.compare_digest(token, admin_token(s["id"], s["admin_pw_hash"])):
        raise HTTPException(403, "Admin password required")


def member_auth(con, s, token):
    """(protected, member_id). A split is password protected when its admin has a member password.
    member_id is whoever the token belongs to, or None."""
    rows = con.execute("SELECT id, pw_hash FROM members WHERE split_id = ? AND pw_hash IS NOT NULL", (s["id"],)).fetchall()
    who = next((r["id"] for r in rows if token and hmac.compare_digest(token, admin_token(s["id"], r["pw_hash"]))), None)
    return any(r["id"] == s["admin_member_id"] for r in rows), who


def require_member(con, s, token):
    """Changes to a protected split need a member's session, from their password."""
    protected, who = member_auth(con, s, token)
    if protected and who is None:
        raise HTTPException(401, "Enter your password again: tap your name at the top.")


def unique_name(con, split_id, name, but=0):  # but: the member being renamed, whose own name isn't taken
    if name.strip().lower() in [r["name"].strip().lower() for r in con.execute("SELECT name FROM members WHERE split_id = ? AND id != ?", (split_id, but))]:
        raise HTTPException(400, "Someone in this tab already has that name." if but else "That name is already in this tab. Pick it from the list instead.")


def count(con, key):
    con.execute("INSERT INTO stats (key, value) VALUES (?, 1) ON CONFLICT (key) DO UPDATE SET value = stats.value + 1", (key,))


def member_ids(con, split_id):
    return [r["id"] for r in con.execute("SELECT id FROM members WHERE split_id = ? ORDER BY id", (split_id,))]


def weights_of(e):
    return {m: w for m, w in e.weights.items() if w} if e.split == "shares" else {}


def compute_shares(members, e):
    if e.paid_by not in members:
        raise HTTPException(400, "Payer is not a member")
    if e.split == "equal":
        ids = sorted(set(e.participants))
        if not ids or not set(ids) <= set(members):
            raise HTTPException(400, "Pick at least one valid member to split between")
        return money.split_equal(e.amount_paise, ids)
    if e.split == "shares":
        weights = weights_of(e)
        if not weights or not set(weights) <= set(members):
            raise HTTPException(400, "Give at least one member a share")
        return money.split_shares(e.amount_paise, weights)
    shares = {m: s for m, s in e.shares.items() if s}
    if not shares or not set(shares) <= set(members) or any(s < 0 for s in shares.values()):
        raise HTTPException(400, "Invalid shares")
    if sum(shares.values()) != e.amount_paise:
        raise HTTPException(400, "Shares must add up to the total")
    return shares


def log(con, split_id, action, expense_id, details, user=None):
    if user:  # groups: a lasting ledger says who did what
        details = {**details, "by": user["name"]}
    con.execute(
        "INSERT INTO activity (split_id, action, expense_id, details, created_at) VALUES (?, ?, ?, ?, ?)",
        (split_id, action, expense_id, json.dumps(details), now()),
    )


def write_shares(con, expense_id, shares, weights):
    con.execute("DELETE FROM shares WHERE expense_id = ?", (expense_id,))
    con.executemany(
        "INSERT INTO shares (expense_id, member_id, share_paise, weight) VALUES (?, ?, ?, ?)",
        [(expense_id, m, s, weights.get(m)) for m, s in shares.items()],
    )


def snapshot(con, e):
    rows = con.execute("SELECT * FROM shares WHERE expense_id = ?", (e["id"],)).fetchall()
    return {"paid_by": e["paid_by"], "amount_paise": e["amount_paise"], "description": e["description"], "category": e["category"],
            "shares": {r["member_id"]: r["share_paise"] for r in rows},
            "weights": {r["member_id"]: r["weight"] for r in rows if r["weight"]}}


def get_expense(con, split_id, expense_id):
    e = con.execute("SELECT * FROM expenses WHERE id = ? AND split_id = ?", (expense_id, split_id)).fetchone()
    if not e:
        raise HTTPException(404, "Expense not found")
    return e


def trip_expiry(trip):
    """When a trip stops taking changes: TRIP_SETTLE after the end of its last day, India time."""
    last = datetime.combine(trip.ends_on + timedelta(days=1), time(), IST)
    return int(last.timestamp()) + TRIP_SETTLE


def new_code(con):
    """A join code no other tab has. 30^6 is about 730 million, so a clash is rare; the unique index catches the rest."""
    while True:
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if not con.execute("SELECT 1 FROM splits WHERE code = ?", (code,)).fetchone():
            return code


def create_split(con, body, name=None):
    name = name or body.name
    slug = secrets.token_urlsafe(16)  # 128-bit, unguessable
    pw_hash = hash_password(body.admin_password) if body.admin_password else ""
    t, trip = now(), body.trip
    sid = con.execute(
        "INSERT INTO splits (slug, name, admin_pw_hash, last_activity_at, expires_at, created_at, capacity, starts_on, ends_on) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
        (slug, name, pw_hash, t, trip_expiry(trip) if trip else t + TTL, t, body.size,
         trip and trip.starts_on.isoformat(), trip and trip.ends_on.isoformat()),
    ).fetchone()["id"]
    ids = [con.execute("INSERT INTO members (split_id, name, upi_id) VALUES (?, ?, ?) RETURNING id",
                       (sid, m.name, enc(m.upi_id))).fetchone()["id"] for m in body.members]
    if pw_hash:  # the admin password is also the admin's own member password
        con.execute("UPDATE members SET pw_hash = ? WHERE id = ?", (pw_hash, ids[0]))
    con.execute("UPDATE splits SET admin_member_id = ?, code = ? WHERE id = ?", (ids[0], None if trip or name == DEMO else new_code(con), sid))
    log(con, sid, "created", None, {"name": name})
    return slug, admin_token(sid, pw_hash), sid, ids[0]


def money_of(con, split_ids):
    """{split id: (spent, balances)} from live expenses, in two queries however many splits."""
    if not split_ids:
        return {}
    marks = ",".join("?" * len(split_ids))
    members, ex = {i: [] for i in split_ids}, {i: {} for i in split_ids}
    for m in con.execute(f"SELECT id, split_id FROM members WHERE split_id IN ({marks}) ORDER BY id", split_ids):
        members[m["split_id"]].append(m["id"])
    for r in con.execute("SELECT e.id, e.split_id, e.paid_by, e.amount_paise, e.kind, sh.member_id, sh.share_paise FROM expenses e "
                         f"JOIN shares sh ON sh.expense_id = e.id WHERE e.split_id IN ({marks}) AND e.deleted = 0", split_ids):
        ex[r["split_id"]].setdefault(r["id"], (r["paid_by"], r["amount_paise"], r["kind"], {}))[3][r["member_id"]] = r["share_paise"]
    return {i: (sum(a for _, a, kind, _ in ex[i].values() if kind == "expense"),
                money.balances(members[i], [(p, a, sh) for p, a, _, sh in ex[i].values()])) for i in split_ids}


def set_deleted(con, split_id, e, deleted, user=None):
    con.execute("UPDATE expenses SET deleted = ?, version = version + 1 WHERE id = ?", (int(deleted), e["id"]))
    log(con, split_id, "deleted" if deleted else "restored", e["id"],
        {"description": e["description"], "amount_paise": e["amount_paise"]}, user)


def upi_link(upi_id, name, amount_paise, note):
    # Same format as upiLink() in split.js. %20 not +, some UPI apps don't decode +.
    return "upi://pay?" + urlencode({
        "pa": upi_id, "pn": name, "am": f"{amount_paise // 100}.{amount_paise % 100:02d}", "cu": "INR", "tn": note[:50],
    }, safe="@", quote_via=quote)
