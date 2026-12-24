from fastapi import HTTPException

from ..core.config import GRACE, INVITE_LIMIT, MAX_MEMBERS, SITE
from ..core.rate_limit import limited
from ..core.security import admin_token
from ..utils import now
from . import email as mail
from .friends import request_friend
from .money import settle
from .splits import load_split, member_ids, money_of


def friend_user(con, u, friend_id):
    """The account behind one of your accepted friends."""
    f = con.execute("SELECT * FROM friends WHERE id = ? AND status = 'accepted' AND (from_user = ? OR to_user = ?)",
                    (friend_id, u["id"], u["id"])).fetchone()
    if not f:
        raise HTTPException(404, "Friend not found")
    return con.execute("SELECT * FROM users WHERE id = ?", (f["to_user"] if f["from_user"] == u["id"] else f["from_user"],)).fetchone()


def add_user_member(con, split_id, user):
    # The UPI ID is copied encrypted as it is; saving your profile updates it in every group.
    new = con.execute("INSERT INTO members (split_id, name, upi_id, user_id) VALUES (?, ?, ?, ?) "
                      "ON CONFLICT (split_id, user_id) DO NOTHING RETURNING id", (split_id, user["name"], user["upi_id"], user["id"])).fetchone()
    if not new:  # two people added them at the same moment
        raise HTTPException(400, f"{user['name']} is already in it")
    return new["id"]


def add_to_group(con, sid, u, friend_id=None, email=None):
    """One of your friends, or anyone by email. An email with an account joins straight away; anyone else
    gets an invite email and a place in the group now, so expenses can include them, which becomes theirs
    when they sign up and say yes."""
    if len(member_ids(con, sid)) >= MAX_MEMBERS:
        raise HTTPException(400, f"A group holds {MAX_MEMBERS} people at most")
    if email:
        email = email.strip().lower()
        if con.execute("SELECT 1 FROM members m JOIN users x ON x.id = m.user_id WHERE m.split_id = ? AND x.email = ?",
                       (sid, email)).fetchone() or con.execute(
                "SELECT 1 FROM members WHERE split_id = ? AND invite_email = ?", (sid, email)).fetchone():
            raise HTTPException(400, f"{email} is already in it")
        other = con.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not other:  # not on quitz yet: the invite email goes with the friend request
            request_friend(con, u, email)  # your own email, rate limits and the email are handled there
            name = email.split("@")[0][:40]
            new = con.execute("INSERT INTO members (split_id, name, invite_email) VALUES (?, ?, ?) "
                              "ON CONFLICT (split_id, invite_email) DO NOTHING RETURNING id", (sid, name, email)).fetchone()
            if not new:
                raise HTTPException(400, f"{email} is already in it")
            return new["id"], name
        if other["id"] == u["id"]:
            raise HTTPException(400, "That's your own email.")
        group = con.execute("SELECT name FROM splits WHERE id = ?", (sid,)).fetchone()["name"]
        mid = add_user_member(con, sid, other)
        if not limited(con, f"invite:{u['id']}:{email}", *INVITE_LIMIT):
            mail.send_email(email, f"{u['name']} added you to {group} on quitz",
                       f"{u['name']} ({u['email']}) added you to {group} on quitz.\n\nOpen it in the quitz app. Get it at {SITE}")
        return mid, other["name"]
    other = friend_user(con, u, friend_id)
    if con.execute("SELECT id FROM members WHERE split_id = ? AND user_id = ?", (sid, other["id"])).fetchone():
        raise HTTPException(400, f"{other['name']} is already in it")
    return add_user_member(con, sid, other), other["name"]


def group_of(con, slug, u, ended_ok=False):
    s = load_split(con, slug, ended_ok=ended_ok, user=u)
    if not s["owner_user_id"] or s["ends_on"]:
        raise HTTPException(404, "Group not found")
    return s


def balances_by_user(con, u):
    """What you settle with each person who has an account, over every tab, trip and group you share. + they pay you."""
    out, mine = {}, {r["id"]: r["me"] for r in con.execute(
        "SELECT s.id, m.id AS me FROM splits s JOIN members m ON m.split_id = s.id WHERE m.user_id = ? AND s.expires_at + ? > ?",
        (u["id"], GRACE, now()))}
    if not mine:
        return out
    users = {r["id"]: r["user_id"] for r in con.execute(f"SELECT id, user_id FROM members WHERE split_id IN ({','.join('?' * len(mine))})", list(mine))}
    for sid, (_, bal) in money_of(con, list(mine)).items():
        for d, c, amt in settle(bal):
            other = users[c if d == mine[sid] else d]
            if mine[sid] in (d, c) and other:
                out[other] = out.get(other, 0) + (-amt if d == mine[sid] else amt)
    return out


def my_splits(con, u, groups):
    """Your groups, or your tabs (the ones you're tied to), newest first, with what was spent, where you stand and with whom."""
    rows = con.execute("SELECT s.id, s.slug, s.name, s.created_at, s.expires_at, s.ends_on, s.admin_member_id, m.id AS me, m.pw_hash, "
                       "(SELECT MAX(created_at) FROM activity WHERE split_id = s.id) AS last FROM splits s "
                       "JOIN members m ON m.split_id = s.id WHERE m.user_id = ? AND (s.owner_user_id IS NOT NULL AND s.ends_on IS NULL) = ? "
                       "AND s.expires_at + ? > ? ORDER BY s.created_at DESC", (u["id"], groups, GRACE, now())).fetchall()
    if not rows:
        return []
    ids, names, out = [g["id"] for g in rows], {}, []
    for r in con.execute(f"SELECT id, split_id, name FROM members WHERE split_id IN ({','.join('?' * len(ids))}) ORDER BY id", ids):
        names.setdefault(r["split_id"], {})[r["id"]] = r["name"]
    sums = money_of(con, ids)
    for g in rows:
        (spent, bal), who, me = sums[g["id"]], names[g["id"]], g["me"]
        row = {"slug": g["slug"], "name": g["name"], "ended": g["expires_at"] < now(), "spent": spent, "balance": bal.get(me, 0),
               "updated_at": g["last"] or g["created_at"], "members": list(who.values()), "trip": bool(g["ends_on"]), "admin": me == g["admin_member_id"],
               "people": [{"name": who[c if d == me else d], "amount": -amt if d == me else amt} for d, c, amt in settle(bal) if me in (d, c)]}
        if not groups:  # a tab knows you by its own session, so a new device gets that from your account
            token = g["pw_hash"] and admin_token(g["id"], g["pw_hash"])
            row.update(expires_at=g["expires_at"], me=me, token=token, admin_token=token if me == g["admin_member_id"] else None)
        out.append(row)
    return out
