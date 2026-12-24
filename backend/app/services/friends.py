from fastapi import HTTPException

from ..core.config import FRIEND_LIMIT, INVITE_LIMIT, SITE
from ..core.rate_limit import limited
from ..utils import now
from . import email as mail


def request_friend(con, u, email):
    """The answer never says whether the email has an account: same response, same steps, same email."""
    email = email.strip().lower()
    if email == u["email"]:
        raise HTTPException(400, "That's your own email.")
    if limited(con, f"friends:{u['id']}", *FRIEND_LIMIT):
        raise HTTPException(429, "That's a lot of friend requests for one day. Try again tomorrow.")
    other = con.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
    theirs = other and con.execute("SELECT id FROM friends WHERE from_user = ? AND to_user = ?", (other["id"], u["id"])).fetchone()
    new = None
    if theirs:  # they already asked, so this is a yes
        con.execute("UPDATE friends SET status = 'accepted' WHERE id = ?", (theirs["id"],))
        link_invites(con, u, other["id"])
    else:
        new = con.execute(
            "INSERT INTO friends (from_user, to_email, to_user, created_at) VALUES (?, ?, ?, ?) "
            "ON CONFLICT (from_user, to_email) DO NOTHING RETURNING id",
            (u["id"], email, other and other["id"], now())).fetchone()
    con.commit()
    if new and not limited(con, f"invite:{u['id']}:{email}", *INVITE_LIMIT):
        mail.send_email(email, f"{u['name']} wants to split bills with you on quitz",
                   f"{u['name']} ({u['email']}) added you as a friend on quitz.\n\nSee the request under Friends in the quitz app. Get it at {SITE}\n\n"
                   "If you don't know them, you can ignore this email.")
    return {"ok": True}


def link_invites(con, u, inviter_id):
    """Saying yes to someone links you to the places they saved for your email in their groups."""
    con.execute("UPDATE members SET user_id = ?, name = ?, upi_id = ?, invite_email = NULL "
                "WHERE invite_email = ? AND user_id IS NULL AND split_id IN (SELECT split_id FROM members WHERE user_id = ?) "
                "AND split_id NOT IN (SELECT split_id FROM members WHERE user_id = ?)",
                (u["id"], u["name"], u["upi_id"], u["email"], inviter_id, u["id"]))


def answer_friend(con, friend_id, u, status):
    f = con.execute("UPDATE friends SET status = ? WHERE id = ? AND to_user = ? AND status = 'pending' RETURNING from_user",
                    (status, friend_id, u["id"])).fetchone()
    if not f:
        raise HTTPException(404, "Request not found")
    if status == "accepted":
        link_invites(con, u, f["from_user"])
    con.commit()
    return {"ok": True}
