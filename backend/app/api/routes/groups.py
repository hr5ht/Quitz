import secrets

from fastapi import APIRouter, Depends, HTTPException

from ... import db
from ...core.config import FOREVER
from ...schemas import GroupIn, GroupMemberIn, OwnerIn, RenameIn
from ...services.groups import add_to_group, add_user_member, friend_user, group_of, my_splits
from ...services.splits import group_member, load_split, log, member_ids, members_only, money_of, require_admin
from ...utils import now
from ..deps import current_user

router = APIRouter()


@router.post("/api/groups")
def create_group(body: GroupIn, u=Depends(current_user), con=Depends(db.get_db)):
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "Give the group a name")
    others = {o["id"]: o for o in (friend_user(con, u, i) for i in set(body.friend_ids))}
    slug, t = secrets.token_urlsafe(16), now()
    sid = con.execute("INSERT INTO splits (slug, name, admin_pw_hash, last_activity_at, expires_at, created_at, owner_user_id) "
                      "VALUES (?, ?, '', ?, ?, ?, ?) RETURNING id", (slug, name, t, FOREVER, t, u["id"])).fetchone()["id"]
    me = add_user_member(con, sid, u)
    for o in others.values():
        add_user_member(con, sid, o)
    con.execute("UPDATE splits SET admin_member_id = ? WHERE id = ?", (me, sid))
    log(con, sid, "created", None, {"name": name}, u)
    con.commit()
    for email in dict.fromkeys(e.strip().lower() for e in body.emails):
        if email != u["email"]:
            add_to_group(con, sid, u, email=email)
    con.commit()
    return {"slug": slug}


@router.get("/api/groups")
def list_groups(u=Depends(current_user), con=Depends(db.get_db)):
    return my_splits(con, u, True)


@router.get("/api/tabs")
def list_tabs(u=Depends(current_user), con=Depends(db.get_db)):
    return my_splits(con, u, False)


@router.post("/api/groups/{slug}/members")
def add_group_member(slug: str, body: GroupMemberIn, u=Depends(current_user), con=Depends(db.get_db)):
    """A trip's or group's admin brings in one of their friends, or anyone by email. In a quick tab, whoever is in it with their account."""
    s = load_split(con, slug, user=u)
    if not group_member(con, s, u):
        raise HTTPException(403, "Only someone in it can add people")
    if members_only(s) and s["owner_user_id"] != u["id"]:
        raise HTTPException(403, "Only the admin can add people")
    if s["capacity"] and len(member_ids(con, s["id"])) >= s["capacity"]:
        raise HTTPException(400, f"It's full ({s['capacity']} people)")
    if not body.friend_id and not body.email:
        raise HTTPException(400, "Pick a friend or enter an email")
    mid, name = add_to_group(con, s["id"], u, body.friend_id, body.email)
    log(con, s["id"], "member_added", None, {"name": name}, u)
    con.commit()
    return {"id": mid}


@router.patch("/api/groups/{slug}")
def rename_group(slug: str, body: RenameIn, u=Depends(current_user), con=Depends(db.get_db)):
    s = group_of(con, slug, u)
    require_admin(s, None, u)
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "Give the group a name")
    con.execute("UPDATE splits SET name = ? WHERE id = ?", (name, s["id"]))
    log(con, s["id"], "renamed", None, {"name": name}, u)
    con.commit()
    return {"ok": True}


@router.post("/api/groups/{slug}/owner")
def hand_over_group(slug: str, body: OwnerIn, u=Depends(current_user), con=Depends(db.get_db)):
    s = group_of(con, slug, u)
    require_admin(s, None, u)
    m = con.execute("SELECT * FROM members WHERE id = ? AND split_id = ? AND user_id IS NOT NULL", (body.member_id, s["id"])).fetchone()
    if not m:
        raise HTTPException(404, "Only someone with an account can own the group")
    con.execute("UPDATE splits SET owner_user_id = ?, admin_member_id = ? WHERE id = ?", (m["user_id"], m["id"], s["id"]))
    log(con, s["id"], "owner_changed", None, {"name": m["name"]}, u)
    con.commit()
    return {"ok": True}


@router.post("/api/groups/{slug}/leave")
def leave_group(slug: str, u=Depends(current_user), con=Depends(db.get_db)):
    """A group or a trip."""
    s = load_split(con, slug, user=u)
    me = group_member(con, s, u)
    if not me:
        raise HTTPException(404, "You're not in it")
    if money_of(con, [s["id"]])[s["id"]][1].get(me, 0):
        raise HTTPException(400, "Settle up first: you can leave once you owe nothing and are owed nothing.")
    if s["owner_user_id"] == u["id"]:  # it passes to its longest-standing member
        heir = con.execute("SELECT id, user_id FROM members WHERE split_id = ? AND user_id IS NOT NULL AND id != ? ORDER BY id LIMIT 1",
                           (s["id"], me)).fetchone()
        if not heir:
            raise HTTPException(400, "You're the only one here with an account. Delete it instead.")
        con.execute("UPDATE splits SET owner_user_id = ?, admin_member_id = ? WHERE id = ?", (heir["user_id"], heir["id"], s["id"]))
    if con.execute("SELECT 1 FROM expenses WHERE split_id = ? AND (paid_by = ? OR id IN (SELECT expense_id FROM shares WHERE member_id = ?))",
                   (s["id"], me, me)).fetchone():
        # Past expenses still need your name to add up, but the group is no longer yours to open.
        con.execute("UPDATE members SET user_id = NULL, upi_id = NULL WHERE id = ?", (me,))
    else:
        con.execute("DELETE FROM members WHERE id = ?", (me,))
    log(con, s["id"], "member_left", None, {"name": u["name"]}, u)
    con.commit()
    return {"ok": True}


@router.post("/api/groups/{slug}/restore")
def restore_group(slug: str, u=Depends(current_user), con=Depends(db.get_db)):
    """A deleted group stays readable for a day, and its owner can bring it back."""
    s = group_of(con, slug, u, ended_ok=True)
    require_admin(s, None, u)
    con.execute("UPDATE splits SET expires_at = ? WHERE id = ?", (FOREVER, s["id"]))
    log(con, s["id"], "group_restored", None, {"name": s["name"]}, u)
    con.commit()
    return {"ok": True}
