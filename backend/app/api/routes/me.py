import json

from fastapi import APIRouter, Depends, HTTPException

from ... import db
from ...core.security import dec, enc
from ...schemas import ProfileIn
from ..deps import current_user

router = APIRouter()


def profile(u):
    return {"email": u["email"], "name": u["name"], "upi_id": dec(u["upi_id"])}


@router.get("/api/me")
def get_me(u=Depends(current_user)):
    return profile(u)


@router.patch("/api/me")
def update_me(body: ProfileIn, u=Depends(current_user), con=Depends(db.get_db)):
    name = (body.name or u["name"]).strip()
    if not name:
        raise HTTPException(400, "Enter your name")
    upi = enc(body.upi_id) if "upi_id" in body.model_fields_set else u["upi_id"]
    u = con.execute("UPDATE users SET name = ?, upi_id = ? WHERE id = ? RETURNING *", (name, upi, u["id"])).fetchone()
    con.execute("UPDATE members SET name = ?, upi_id = ? WHERE user_id = ?", (name, upi, u["id"]))  # you, in every group
    con.commit()
    return profile(u)


@router.delete("/api/me")
def delete_me(u=Depends(current_user), con=Depends(db.get_db)):
    # Your groups go to their longest-standing member, or away with you if nobody else has an account in them.
    for g in con.execute("SELECT id FROM splits WHERE owner_user_id = ?", (u["id"],)).fetchall():
        heir = con.execute("SELECT id, user_id FROM members WHERE split_id = ? AND user_id IS NOT NULL AND user_id != ? ORDER BY id LIMIT 1",
                           (g["id"], u["id"])).fetchone()
        if heir:
            con.execute("UPDATE splits SET owner_user_id = ?, admin_member_id = ? WHERE id = ?", (heir["user_id"], heir["id"], g["id"]))
        else:
            con.execute("DELETE FROM splits WHERE id = ?", (g["id"],))
    # Your rows stay so everyone else's balances still add up, but they're no longer you.
    con.execute("UPDATE members SET user_id = NULL, name = 'Deleted user', upi_id = NULL WHERE user_id = ?", (u["id"],))
    con.execute("DELETE FROM users WHERE id = ?", (u["id"],))
    con.commit()
    return {"ok": True}


@router.get("/api/me/activity")
def my_activity(u=Depends(current_user), con=Depends(db.get_db)):
    """The latest changes across every tab and group you're in."""
    rows = con.execute(
        "SELECT a.id, a.action, a.expense_id, a.details, a.created_at, s.slug, s.name AS group_name, e.kind, e.category FROM activity a "
        "JOIN splits s ON s.id = a.split_id JOIN members m ON m.split_id = s.id LEFT JOIN expenses e ON e.id = a.expense_id "
        "WHERE m.user_id = ? ORDER BY a.id DESC LIMIT 50", (u["id"],)).fetchall()
    return [{**dict(r), "details": json.loads(r["details"])} for r in rows]
