from fastapi import APIRouter, Depends, HTTPException

from ... import db
from ...schemas import FriendIn
from ...services.friends import answer_friend, request_friend
from ...services.groups import balances_by_user
from ..deps import current_user

router = APIRouter()


@router.post("/api/friends")
def add_friend(body: FriendIn, u=Depends(current_user), con=Depends(db.get_db)):
    return request_friend(con, u, body.email)


@router.get("/api/friends")
def list_friends(u=Depends(current_user), con=Depends(db.get_db)):
    rows = con.execute(
        "SELECT f.*, a.name AS from_name, a.email AS from_email, b.name AS to_name FROM friends f "
        "JOIN users a ON a.id = f.from_user LEFT JOIN users b ON b.id = f.to_user "
        "WHERE f.from_user = ? OR f.to_user = ? ORDER BY f.id DESC", (u["id"], u["id"])).fetchall()
    out, owed = {"friends": [], "requests": [], "sent": []}, balances_by_user(con, u)
    for f in rows:
        mine = f["from_user"] == u["id"]
        them = {"id": f["id"], "name": f["to_name"], "email": f["to_email"]} if mine else {"id": f["id"], "name": f["from_name"], "email": f["from_email"]}
        if f["status"] == "accepted":
            out["friends"].append({**them, "balance": owed.get(f["to_user"] if mine else f["from_user"], 0)})
        elif mine:  # a decline stays "sent": the sender is never told, and sees no name before a yes
            out["sent"].append({"id": f["id"], "email": f["to_email"]})
        elif f["status"] == "pending":
            out["requests"].append(them)
    return out


@router.post("/api/friends/{friend_id}/accept")
def accept_friend(friend_id: int, u=Depends(current_user), con=Depends(db.get_db)):
    return answer_friend(con, friend_id, u, "accepted")


@router.post("/api/friends/{friend_id}/decline")
def decline_friend(friend_id: int, u=Depends(current_user), con=Depends(db.get_db)):
    return answer_friend(con, friend_id, u, "declined")


@router.delete("/api/friends/{friend_id}")
def remove_friend(friend_id: int, u=Depends(current_user), con=Depends(db.get_db)):
    """Remove a friend, or cancel a request you sent."""
    if not con.execute("DELETE FROM friends WHERE id = ? AND (from_user = ? OR (to_user = ? AND status = 'accepted'))",
                       (friend_id, u["id"], u["id"])).rowcount:
        raise HTTPException(404, "Friend not found")
    con.commit()
    return {"ok": True}
