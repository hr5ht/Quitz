import hashlib
import json
from collections import defaultdict
from typing import Optional

import qrcode
import qrcode.image.svg
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import JSONResponse, Response

from ... import db
from datetime import datetime, timedelta

from ...core.config import CODE_LIMIT, CODE_SURGE, DEMO, GRACE, IST, LOGIN_LIMIT, MAX_MEMBERS, SITE, TRIP_MAX_DAYS, TURNSTILE_SITE_KEY
from ...core.rate_limit import client_ip, limited, peek
from ...core.security import admin_token, check_password, dec, enc, hash_password
from ...schemas import BudgetIn, ClaimIn, CodeIn, CodeOnIn, EnterIn, ExpenseIn, JoinIn, LoginIn, MemberIn, RenameIn, SplitIn, UpiIn
from ...services import money, turnstile
from ...services import email as mail
from ...services.splits import (compute_shares, new_code, count, create_split, get_expense, sweep_demos, group_member, load_split, log, member_auth,
                                member_ids, members_only, require_admin, require_member, set_deleted, snapshot, trip_expiry, unique_name, upi_link,
                                weights_of, write_shares)
from ...utils import now
from ..deps import current_user, maybe_user

router = APIRouter()


@router.post("/api/splits/{slug}/claim")
def claim(slug: str, body: ClaimIn, x_member_token: Optional[str] = Header(None), u=Depends(current_user), con=Depends(db.get_db)):
    """Ties who you are in a tab to your account, so it's on your list on every device. It takes what acting as them
    takes: nothing in a tab without passwords, their session in a protected one."""
    s = load_split(con, slug, ended_ok=True, user=u)
    if members_only(s):  # a group or trip knows you from your account already
        return {"ok": True}
    m = con.execute("SELECT * FROM members WHERE id = ? AND split_id = ?", (body.member_id, s["id"])).fetchone()
    if not m:
        raise HTTPException(404, "Member not found")
    protected, who = member_auth(con, s, x_member_token)
    if protected and who != m["id"]:
        raise HTTPException(403, "Enter your password first")
    if m["user_id"] and m["user_id"] != u["id"]:
        raise HTTPException(409, "Someone else's account has that name in this tab")
    con.execute("UPDATE members SET user_id = NULL WHERE split_id = ? AND user_id = ?", (s["id"], u["id"]))  # one of you per tab
    con.execute("UPDATE members SET user_id = ?, upi_id = COALESCE(?, upi_id) WHERE id = ?", (u["id"], u["upi_id"], m["id"]))  # the UPI ID on your account, if any
    con.commit()
    return {"ok": True}


@router.delete("/api/splits/{slug}/claim")
def unclaim(slug: str, u=Depends(current_user), con=Depends(db.get_db)):
    """Takes a tab off your account's list. The tab, and your name and expenses in it, stay for everyone else."""
    s = load_split(con, slug, ended_ok=True, user=u)
    if members_only(s):
        raise HTTPException(400, "Leave it instead")
    con.execute("UPDATE members SET user_id = NULL WHERE split_id = ? AND user_id = ?", (s["id"], u["id"]))
    con.commit()
    return {"ok": True}


def category_of(s, kind, category):
    """Only a trip's expenses have a category. Payments never do."""
    return category if s["ends_on"] and kind == "expense" else None


@router.post("/api/splits")
def create(body: SplitIn, user=Depends(maybe_user), con=Depends(db.get_db)):
    """A quick tab, for anyone. A trip belongs to an account, and only its members' accounts open it."""
    if body.website:
        raise HTTPException(400, "Bad request")
    if body.admin_password:
        raise HTTPException(400, "Tabs don't have passwords any more. Turn off Password protect and try again.")
    names = [m.name.strip().lower() for m in body.members]
    if len(set(names)) != len(names):
        raise HTTPException(400, "Member names must be unique")
    if body.size and body.size < len(body.members):
        raise HTTPException(400, "More names than people")
    if trip := body.trip:
        if not user:
            raise HTTPException(401, "Trips need an account. Make one in the quitz app, or open a quick tab.")
        if len(body.members) > 1:
            raise HTTPException(400, "Add people to a trip from your friends or by email")
        today = datetime.now(IST).date()
        if trip.ends_on < trip.starts_on:
            raise HTTPException(400, "The trip ends before it starts")
        if (trip.ends_on - trip.starts_on).days >= TRIP_MAX_DAYS:
            raise HTTPException(400, f"A trip can be up to {TRIP_MAX_DAYS} days long")
        if trip.starts_on > today + timedelta(days=365):
            raise HTTPException(400, "Pick dates within the next year")
        if trip_expiry(trip) <= now():
            raise HTTPException(400, "That trip ended more than a week ago, so its tab would already be closed")
        if not body.name.strip() or body.name.strip() == "Quick Tab":
            raise HTTPException(400, "Give the trip a name")
        body.name = body.name.strip()
    slug, token, sid, admin_id = create_split(con, body)
    if trip:
        con.execute("UPDATE members SET user_id = ?, name = ?, upi_id = ? WHERE id = ?", (user["id"], user["name"], user["upi_id"], admin_id))
        con.execute("UPDATE splits SET owner_user_id = ? WHERE id = ?", (user["id"], sid))
    count(con, "splits")
    con.commit()
    return {"slug": slug, "admin_token": token, "admin_id": admin_id}


@router.post("/api/demo")
def demo(con=Depends(db.get_db)):
    """A fresh, filled-in split for someone who just wants to look around. Same lifetime as any split.
    Guest ends up owing, so the Pay flow is there to try."""
    # @quitz isn't a real UPI handle, so a demo Pay can never reach a real account.
    body = SplitIn(members=[
        MemberIn(name="Guest", upi_id="guest@quitz"), MemberIn(name="Riya", upi_id="riya@quitz"),
        MemberIn(name="Kabir", upi_id="kabir@quitz"), MemberIn(name="Aman", upi_id="aman@quitz")])
    sweep_demos(con)
    slug, token, sid, _ = create_split(con, body, DEMO)
    count(con, "demos")
    con.commit()
    everyone = me, riya, kabir, aman = member_ids(con, sid)
    for e in [
        ExpenseIn(paid_by=riya, amount_paise=1200000, description="Villa, 2 nights", split="equal", participants=list(everyone)),
        ExpenseIn(paid_by=me, amount_paise=320000, description="Dinner at the shack", split="equal", participants=list(everyone)),
        ExpenseIn(paid_by=kabir, amount_paise=180000, description="Scooter rentals", split="equal", participants=[me, kabir, aman]),
        ExpenseIn(paid_by=aman, amount_paise=600000, description="Scuba diving", split="exact", shares={riya: 300000, aman: 300000}),
        ExpenseIn(paid_by=aman, amount_paise=100000, description="Aman paid Riya · Cash", split="exact", shares={riya: 100000}, kind="payment"),
    ]:
        add_expense(slug, e, x_member_token=None, user=None, con=con)
    return {"slug": slug, "admin_token": token, "admin_id": me}


@router.post("/api/splits/{slug}/admin-login")
def admin_login(slug: str, body: LoginIn, con=Depends(db.get_db)):
    s = load_split(con, slug)
    if limited(con, f"login:{slug}", *LOGIN_LIMIT):
        raise HTTPException(429, "Too many attempts. Try again in 15 minutes.")
    if not s["admin_pw_hash"] or not check_password(body.password, s["admin_pw_hash"]):
        raise HTTPException(401, "Wrong password")
    return {"admin_token": admin_token(s["id"], s["admin_pw_hash"])}


@router.get("/api/splits/{slug}")
def read(slug: str, have: Optional[str] = None, user=Depends(maybe_user), con=Depends(db.get_db)):
    """have: the version the page already shows. Unchanged since, the answer is just that."""
    s = load_split(con, slug, ended_ok=True, user=user)
    s = {**s, "code": code_of(con, s)}
    ended = s["expires_at"] < now()
    # Nobody pays through an ended split, so its UPI IDs stop being shown.
    rows = con.execute("SELECT * FROM members WHERE split_id = ? ORDER BY id", (s["id"],)).fetchall()
    # Every change to an expense is logged, so the newest entry and these rows say whether anything is different.
    last = con.execute("SELECT MAX(id) AS id FROM activity WHERE split_id = ?", (s["id"],)).fetchone()["id"]
    me = group_member(con, s, user)
    version = hashlib.sha256(json.dumps([dict(s), [dict(r) for r in rows], last, ended, me]).encode()).hexdigest()[:16]
    if have == version:
        return {"same": True}
    members = [{"id": r["id"], "name": r["name"], "upi_id": None if ended else dec(r["upi_id"]),
                "has_password": r["pw_hash"] is not None,
                "account": r["user_id"] is not None, "invited": r["invite_email"] is not None} for r in rows]  # groups
    protected = any(m["has_password"] for m in members if m["id"] == s["admin_member_id"])
    # Every share in the split in one query, not one query per expense.
    shares, weights = defaultdict(dict), defaultdict(dict)
    for r in con.execute("SELECT sh.expense_id, sh.member_id, sh.share_paise, sh.weight FROM shares sh "
                         "JOIN expenses e ON e.id = sh.expense_id WHERE e.split_id = ?", (s["id"],)):
        shares[r["expense_id"]][r["member_id"]] = r["share_paise"]
        if r["weight"]:
            weights[r["expense_id"]][r["member_id"]] = r["weight"]
    expenses = []
    for e in con.execute("SELECT * FROM expenses WHERE split_id = ? ORDER BY created_at DESC, id DESC", (s["id"],)):
        expenses.append({**{k: e[k] for k in ("id", "paid_by", "amount_paise", "description", "kind", "category", "version", "created_at", "client_id")},
                         "deleted": bool(e["deleted"]), "shares": shares[e["id"]],
                         "weights": weights[e["id"]]})  # empty unless split by shares
    live = [(e["paid_by"], e["amount_paise"], e["shares"]) for e in expenses if not e["deleted"]]
    bal = money.balances([m["id"] for m in members], live)
    activity = [{**dict(r), "details": json.loads(r["details"])} for r in con.execute(
        "SELECT id, action, expense_id, details, created_at FROM activity WHERE split_id = ? ORDER BY id DESC LIMIT 50", (s["id"],))]
    return {
        "version": version,
        "name": s["name"],
        "created_at": s["created_at"],
        "expires_at": s["expires_at"],
        "deletes_at": s["expires_at"] + GRACE,
        "ended": ended,
        "admin_id": s["admin_member_id"],
        "protected": protected,
        # Splits from before per-member passwords: the admin still unlocks with the admin password.
        "admin_login": not protected and bool(s["admin_pw_hash"]),
        "open_admin": not s["admin_pw_hash"] and (members_only(s) or not s["ends_on"]),
        "capacity": s["capacity"] or MAX_MEMBERS,  # no passwords: picking the admin's name makes you the admin
        "members": members,
        "expenses": expenses,
        "balances": bal,
        "settlement": [{"from": d, "to": c, "amount_paise": a} for d, c, a in money.settle(bal)],
        "activity": activity,
        "group": bool(s["owner_user_id"]) and not s["ends_on"],
        "private": members_only(s),  # a group or trip only its members' accounts can open
        "trip": {"starts_on": s["starts_on"], "ends_on": s["ends_on"]} if s["ends_on"] else None,
        "me": me,  # who your account is here
        "code": s["code"],
        "code_on": not s["code_off"],
    }


def code_of(con, s):
    """A quick tab's join code. Tabs from before codes get one the first time they're read. People are added to trips and groups, so those have none."""
    if not quick(s) or s["name"] == DEMO:
        return None
    if not s["code"]:
        s = {**s, "code": new_code(con)}
        con.execute("UPDATE splits SET code = ? WHERE id = ?", (s["code"], s["id"]))
        con.commit()
    return s["code"]


def quick(s):
    return not s["owner_user_id"] and not s["ends_on"]


@router.post("/api/code")
def open_by_code(body: CodeIn, request: Request, user=Depends(maybe_user), con=Depends(db.get_db)):
    """A quick tab's join code gives back its link.
    Every try counts against the IP; a wrong one (or a run of them across the site) means the bot check from then on, so guessing 6 characters goes nowhere."""
    ip = client_ip(request)
    if limited(con, f"code:{ip}", *CODE_LIMIT) or (user and limited(con, f"code:{user['id']}", *CODE_LIMIT)):
        raise HTTPException(429, "Too many tries. Wait 10 minutes and try again.")
    suspicious = peek(con, f"codemiss:{ip}", CODE_LIMIT[1]) or peek(con, "codemiss", CODE_SURGE[1]) >= CODE_SURGE[0]
    # Signed in, tries are counted per account too, and the app has no way to show the check
    if TURNSTILE_SITE_KEY and suspicious and not user and not turnstile.human(body.check, ip):
        return JSONResponse({"detail": "Confirm you're a person to keep going", "challenge": TURNSTILE_SITE_KEY}, status_code=428)
    code = "".join(ch for ch in body.code.upper() if ch.isalnum())
    s = con.execute("SELECT * FROM splits WHERE code = ?", (code,)).fetchone() if len(code) == 6 else None
    if not s or not quick(s) or s["code_off"] or s["expires_at"] + GRACE < now():
        limited(con, f"codemiss:{ip}", 10**9, CODE_LIMIT[1])  # counted, never limited here
        limited(con, "codemiss", 10**9, CODE_SURGE[1])
        raise HTTPException(404, "No open tab has that code. Check it and try again.")
    return {"slug": s["slug"]}


@router.put("/api/splits/{slug}/code")
def set_code_on(slug: str, body: CodeOnIn, x_admin_token: Optional[str] = Header(None), user=Depends(maybe_user),
                con=Depends(db.get_db)):
    """The admin can stop people joining with the code; the link still works."""
    s = load_split(con, slug, user=user)
    require_admin(s, x_admin_token, user)
    con.execute("UPDATE splits SET code_off = ? WHERE id = ?", (0 if body.on else 1, s["id"]))
    con.commit()
    return {"code_on": body.on}


@router.get("/api/splits/{slug}/qr")
def qr(slug: str, to: int, amount: int, user=Depends(maybe_user), con=Depends(db.get_db)):
    """UPI QR for paying a member of this split. Only encodes this split's own UPI IDs."""
    s = load_split(con, slug, user=user)
    m = con.execute("SELECT * FROM members WHERE id = ? AND split_id = ?", (to, s["id"])).fetchone()
    if not m or not m["upi_id"] or not 0 < amount <= 10**10:
        raise HTTPException(404, "No UPI ID for this member")
    img = qrcode.make(upi_link(dec(m["upi_id"]), m["name"], amount, s["name"]),
                      image_factory=qrcode.image.svg.SvgPathImage, border=2)
    return Response(img.to_string(encoding="unicode"), media_type="image/svg+xml",
                    headers={"Cache-Control": "private, max-age=300"})


@router.post("/api/splits/{slug}/expenses")
def add_expense(slug: str, body: ExpenseIn, x_member_token: Optional[str] = Header(None), user=Depends(maybe_user),
                con=Depends(db.get_db)):
    s = load_split(con, slug, user=user)
    require_member(con, s, x_member_token)
    shares = compute_shares(member_ids(con, s["id"]), body)
    if body.kind == "payment" and (len(shares) != 1 or body.paid_by in shares):
        raise HTTPException(400, "A payment goes from one member to one other member")
    if s["owner_user_id"] and body.kind == "payment" and group_member(con, s, user) not in (body.paid_by, *shares):
        raise HTTPException(403, "Only the person paying or being paid can record a payment")
    t = now()
    added = min(t, max(s["created_at"], body.added_at or t))  # a phone's clock can be wrong: never before the tab or in the future
    new = con.execute(
        "INSERT INTO expenses (split_id, paid_by, amount_paise, description, kind, category, created_at, updated_at, client_id) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (split_id, client_id) DO NOTHING RETURNING id",
        (s["id"], body.paid_by, body.amount_paise, body.description, body.kind, category_of(s, body.kind, body.category), added, t,
         body.client_id),
    ).fetchone()
    if not new:  # sent before, but the phone never got the reply
        return {"id": con.execute("SELECT id FROM expenses WHERE split_id = ? AND client_id = ?", (s["id"], body.client_id)).fetchone()["id"]}
    eid = new["id"]
    write_shares(con, eid, shares, weights_of(body))
    log(con, s["id"], "added", eid, {"description": body.description, "amount_paise": body.amount_paise}, user)
    con.commit()
    return {"id": eid}


@router.put("/api/splits/{slug}/expenses/{expense_id}")
def edit_expense(slug: str, expense_id: int, body: ExpenseIn, x_member_token: Optional[str] = Header(None),
                 user=Depends(maybe_user), con=Depends(db.get_db)):
    s = load_split(con, slug, user=user)
    require_member(con, s, x_member_token)
    e = get_expense(con, s["id"], expense_id)
    prev = snapshot(con, e)
    shares = compute_shares(member_ids(con, s["id"]), body)
    # Optimistic lock: only update if nobody changed it since the client loaded it.
    cur = con.execute(
        "UPDATE expenses SET paid_by = ?, amount_paise = ?, description = ?, category = ?, version = version + 1, updated_at = ? "
        "WHERE id = ? AND version = ? AND deleted = 0",
        (body.paid_by, body.amount_paise, body.description, category_of(s, e["kind"], body.category), now(), expense_id, body.version),
    )
    if cur.rowcount == 0:
        raise HTTPException(409, "This expense changed since you opened it. Reload and try again.")
    write_shares(con, expense_id, shares, weights_of(body))
    log(con, s["id"], "edited", expense_id,
        {"description": body.description, "amount_paise": body.amount_paise, "prev": prev}, user)
    con.commit()
    return {"ok": True}


@router.delete("/api/splits/{slug}/expenses/{expense_id}")
def delete_expense(slug: str, expense_id: int, x_member_token: Optional[str] = Header(None), user=Depends(maybe_user),
                   con=Depends(db.get_db)):
    s = load_split(con, slug, user=user)
    require_member(con, s, x_member_token)
    set_deleted(con, s["id"], get_expense(con, s["id"], expense_id), True, user)
    con.commit()
    return {"ok": True}


@router.post("/api/splits/{slug}/activity/{activity_id}/undo")
def undo(slug: str, activity_id: int, x_member_token: Optional[str] = Header(None), user=Depends(maybe_user),
         con=Depends(db.get_db)):
    """Undo the latest change to an expense. The undo is itself logged, so it can be undone too."""
    s = load_split(con, slug, user=user)
    require_member(con, s, x_member_token)
    a = con.execute("SELECT * FROM activity WHERE id = ? AND split_id = ?", (activity_id, s["id"])).fetchone()
    if not a or a["expense_id"] is None:
        raise HTTPException(404, "Nothing to undo")
    latest = con.execute("SELECT MAX(id) AS latest FROM activity WHERE expense_id = ?", (a["expense_id"],)).fetchone()["latest"]
    if latest != a["id"]:
        raise HTTPException(409, "Only the latest change to an expense can be undone. Reload and try again.")
    e = get_expense(con, s["id"], a["expense_id"])
    if a["action"] in ("added", "restored"):
        set_deleted(con, s["id"], e, True, user)
    elif a["action"] == "deleted":
        set_deleted(con, s["id"], e, False, user)
    elif a["action"] == "edited":
        prev = json.loads(a["details"])["prev"]
        shares = {int(m): p for m, p in prev["shares"].items()}
        if not {prev["paid_by"], *shares} <= set(member_ids(con, s["id"])):
            raise HTTPException(409, "Can't undo: a member in that version was removed")
        current = snapshot(con, e)
        con.execute(
            "UPDATE expenses SET paid_by = ?, amount_paise = ?, description = ?, category = ?, version = version + 1, updated_at = ? WHERE id = ?",
            (prev["paid_by"], prev["amount_paise"], prev["description"], prev.get("category"), now(), e["id"]),
        )
        write_shares(con, e["id"], shares, {int(m): w for m, w in prev.get("weights", {}).items()})
        log(con, s["id"], "edited", e["id"],
            {"description": prev["description"], "amount_paise": prev["amount_paise"], "prev": current}, user)
    con.commit()
    return {"ok": True}


@router.post("/api/splits/{slug}/members")
def add_member(slug: str, body: JoinIn, x_member_token: Optional[str] = Header(None), con=Depends(db.get_db)):
    """Anyone with the link can add themselves (or a friend), like anyone can add an expense.
    In a protected split, joining yourself means picking a password. A member adding a friend doesn't:
    the friend creates theirs when they first pick their name."""
    s = load_split(con, slug)
    unique_name(con, s["id"], body.name)
    # The headcount is a hard cap, for the admin too: someone has to be removed before anyone new comes in.
    cap = s["capacity"] or MAX_MEMBERS
    if len(member_ids(con, s["id"])) >= cap:
        raise HTTPException(400, f"This tab is full ({cap} people). The admin has to remove someone first.")
    protected, who = member_auth(con, s, x_member_token)
    pw_hash = None
    if protected and who is None:
        if not body.password:
            raise HTTPException(400, "Pick a password, at least 4 characters")
        pw_hash = hash_password(body.password)
    mid = con.execute("INSERT INTO members (split_id, name, upi_id, pw_hash) VALUES (?, ?, ?, ?) RETURNING id",
                      (s["id"], body.name, enc(body.upi_id), pw_hash)).fetchone()["id"]
    log(con, s["id"], "member_added", None, {"name": body.name})
    con.commit()
    return {"id": mid, "token": pw_hash and admin_token(s["id"], pw_hash)}


@router.post("/api/splits/{slug}/members/{member_id}/enter")
def enter(slug: str, member_id: int, body: EnterIn, con=Depends(db.get_db)):
    """Picking your name at "Who are you?" in a protected split: the first pick creates your password,
    later picks check it. Returns a session token."""
    s = load_split(con, slug)
    m = con.execute("SELECT * FROM members WHERE id = ? AND split_id = ?", (member_id, s["id"])).fetchone()
    if not m:
        raise HTTPException(404, "Member not found")
    if limited(con, f"login:{slug}:{member_id}", *LOGIN_LIMIT):
        raise HTTPException(429, "Too many attempts. Try again in 15 minutes.")
    if not member_auth(con, s, None)[0]:
        raise HTTPException(400, "This tab has no passwords")
    pw_hash = m["pw_hash"]
    if pw_hash and not check_password(body.password, pw_hash):
        raise HTTPException(401, "Wrong password")
    if not pw_hash:
        if len(body.password) < 4:
            raise HTTPException(400, "Pick a password, at least 4 characters")
        pw_hash = hash_password(body.password)
        con.execute("UPDATE members SET pw_hash = ? WHERE id = ?", (pw_hash, member_id))
        con.commit()
    token = admin_token(s["id"], pw_hash)
    return {"token": token, "admin_token": token if member_id == s["admin_member_id"] else None}


@router.put("/api/splits/{slug}/members/{member_id}/upi")
def set_upi(slug: str, member_id: int, body: UpiIn, x_admin_token: Optional[str] = Header(None),
            x_member_token: Optional[str] = Header(None), con=Depends(db.get_db)):
    """Members fill in their own UPI ID once. Changing an existing one needs the admin,
    otherwise anyone with the link could swap in their own ID and collect someone else's payments.
    In a protected split only that member (or the admin) can set it, any time."""
    s = load_split(con, slug)
    m = con.execute("SELECT * FROM members WHERE id = ? AND split_id = ?", (member_id, s["id"])).fetchone()
    if not m:
        raise HTTPException(404, "Member not found")
    protected, who = member_auth(con, s, x_member_token)
    if (who != member_id) if protected else m["upi_id"]:
        require_admin(s, x_admin_token)
    con.execute("UPDATE members SET upi_id = ? WHERE id = ?", (enc(body.upi_id), member_id))
    log(con, s["id"], "upi_set", None, {"name": m["name"]})
    con.commit()
    return {"ok": True}


@router.put("/api/splits/{slug}/members/{member_id}/name")
def rename_member(slug: str, member_id: int, body: RenameIn, x_admin_token: Optional[str] = Header(None),
                  x_member_token: Optional[str] = Header(None), con=Depends(db.get_db)):
    """You change your own name, the admin anyone's. In a group your name comes from your account instead."""
    s = load_split(con, slug)
    m = con.execute("SELECT * FROM members WHERE id = ? AND split_id = ?", (member_id, s["id"])).fetchone()
    if not m:
        raise HTTPException(404, "Member not found")
    protected, who = member_auth(con, s, x_member_token)
    if protected and who != member_id:
        require_admin(s, x_admin_token)
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "Type a name")
    unique_name(con, s["id"], name, but=member_id)
    con.execute("UPDATE members SET name = ? WHERE id = ?", (name, member_id))
    log(con, s["id"], "member_renamed", None, {"name": f"{m['name']} → {name}"})
    con.commit()
    return {"ok": True}


def own_trip_member(con, s, member_id, token, user):
    """A trip budget is personal: only that member's account reads or sets it, or their session in a protected trip.
    In the open trip, without passwords, picking your name is all there is to who you are, as for everything else in that tab."""
    if not s["ends_on"]:
        raise HTTPException(400, "Only trips have budgets")
    m = con.execute("SELECT * FROM members WHERE id = ? AND split_id = ?", (member_id, s["id"])).fetchone()
    if not m:
        raise HTTPException(404, "Member not found")
    if members_only(s) and m["user_id"] != user["id"]:
        raise HTTPException(403, "Only they can see their budget")
    protected, who = member_auth(con, s, token)
    if protected and who != member_id:
        raise HTTPException(401, "Enter your password again: tap your name at the top.")
    return m


@router.get("/api/splits/{slug}/members/{member_id}/budget")
def get_budget(slug: str, member_id: int, x_member_token: Optional[str] = Header(None), user=Depends(maybe_user),
               con=Depends(db.get_db)):
    s = load_split(con, slug, ended_ok=True, user=user)
    return {"budget_paise": own_trip_member(con, s, member_id, x_member_token, user)["budget_paise"]}


@router.put("/api/splits/{slug}/members/{member_id}/budget")
def set_budget(slug: str, member_id: int, body: BudgetIn, x_member_token: Optional[str] = Header(None), user=Depends(maybe_user),
               con=Depends(db.get_db)):
    s = load_split(con, slug, user=user)
    own_trip_member(con, s, member_id, x_member_token, user)
    con.execute("UPDATE members SET budget_paise = ? WHERE id = ?", (body.budget_paise, member_id))
    con.commit()
    return {"budget_paise": body.budget_paise}


@router.delete("/api/splits/{slug}/members/{member_id}")
def remove_member(slug: str, member_id: int, x_admin_token: Optional[str] = Header(None), user=Depends(maybe_user),
                  con=Depends(db.get_db)):
    s = load_split(con, slug, user=user)
    require_admin(s, x_admin_token, user)
    m = con.execute("SELECT * FROM members WHERE id = ? AND split_id = ?", (member_id, s["id"])).fetchone()
    if not m:
        raise HTTPException(404, "Member not found")
    if member_id == s["admin_member_id"]:
        raise HTTPException(400, "The admin can't be removed")
    used = "SELECT id FROM expenses WHERE (paid_by = ? OR id IN (SELECT expense_id FROM shares WHERE member_id = ?))"
    if con.execute(used + " AND deleted = 0", (member_id, member_id)).fetchone():
        raise HTTPException(400, f"{m['name']} is in some expenses. Edit or delete those first.")
    con.execute(f"DELETE FROM expenses WHERE id IN ({used} AND deleted = 1)", (member_id, member_id))
    con.execute("DELETE FROM members WHERE id = ?", (member_id,))
    log(con, s["id"], "member_removed", None, {"name": m["name"]}, user)
    con.commit()
    return {"ok": True}


@router.delete("/api/splits/{slug}")
def delete_split(slug: str, x_admin_token: Optional[str] = Header(None), user=Depends(maybe_user), con=Depends(db.get_db)):
    s = load_split(con, slug, ended_ok=True, user=user)
    require_admin(s, x_admin_token, user)
    if s["owner_user_id"] and not s["ends_on"]:  # a group goes read-only for a day, so its owner can restore it, then cleanup takes it
        if s["expires_at"] > now():
            con.execute("UPDATE splits SET expires_at = ? WHERE id = ?", (now() - 1, s["id"]))
            log(con, s["id"], "group_deleted", None, {"name": s["name"]}, user)
            con.commit()
            for r in con.execute("SELECT x.email FROM members m JOIN users x ON x.id = m.user_id WHERE m.split_id = ? AND x.id != ?",
                                 (s["id"], user["id"])).fetchall():
                mail.send_email(r["email"], f"{s['name']} was deleted on quitz",
                           f"{user['name']} deleted the group {s['name']} on quitz. You can still see it until tomorrow: {SITE}/g/{slug}")
        return {"ok": True}
    con.execute("DELETE FROM splits WHERE id = ?", (s["id"],))
    con.commit()
    return {"ok": True}
