import hmac
import os
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException

from ... import db
from ...core.config import GRACE, INVITE_LIMIT
from ...services.splits import sweep_demos
from ...utils import now

router = APIRouter()


@router.api_route("/cron/cleanup", methods=["GET", "POST"])
def cleanup(x_cron_secret: Optional[str] = Header(None), authorization: Optional[str] = Header(None),
            con=Depends(db.get_db)):
    # Vercel Cron calls this daily with GET and "Authorization: Bearer $CRON_SECRET".
    secret = os.environ.get("CRON_SECRET")
    given = x_cron_secret or (authorization or "").removeprefix("Bearer ")
    if not secret or not given or not hmac.compare_digest(secret, given):
        raise HTTPException(403)
    n = con.execute("DELETE FROM splits WHERE expires_at < ?", (now() - GRACE,)).rowcount + sweep_demos(con)
    con.execute("DELETE FROM rate_limits WHERE window_start < ?", (now() - INVITE_LIMIT[1],))
    con.commit()
    return {"deleted": n}
