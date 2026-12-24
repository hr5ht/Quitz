from typing import Optional

import jwt
from fastapi import Depends, Header, HTTPException

from .. import db
from ..core import config
from ..utils import now


def current_user(authorization: Optional[str] = Header(None), con=Depends(db.get_db)):
    """The signed-in user, from a Neon Auth token. Their row is made the first time we see them."""
    if not config.ACCOUNTS:
        raise HTTPException(503, "Accounts are switched off for now. Quick tabs still work.")
    if not config.JWKS:
        raise HTTPException(503, "Sign in isn't set up yet.")
    token = (authorization or "").removeprefix("Bearer ")
    try:
        claims = jwt.decode(token, config.JWKS.get_signing_key_from_jwt(token).key, algorithms=["EdDSA"], issuer=config.NEON_ORIGIN,
                            audience=config.NEON_ORIGIN, options={"require": ["exp", "sub", "iss", "aud"]})
    except jwt.PyJWTError:
        raise HTTPException(401, "Sign in again.")
    # Invites, friend requests and saved places all go by email, so an address nobody has proved is theirs is worth nothing.
    if not (claims.get("emailVerified") or claims.get("email_verified")):
        raise HTTPException(403, "Confirm your email first: sign out, sign in again and type the code we send you.")
    u = con.execute("SELECT * FROM users WHERE id = ?", (claims["sub"],)).fetchone()
    if not u:
        email = claims["email"].lower()
        # Neon keeps emails unique, so a row with this email and another id is left from an account deleted there.
        con.execute("DELETE FROM users WHERE email = ?", (email,))
        name = (claims.get("name") or email.split("@")[0])[:40]
        u = con.execute("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?) RETURNING *",
                        (claims["sub"], email, name, now())).fetchone()
        con.execute("UPDATE friends SET to_user = ? WHERE to_email = ? AND to_user IS NULL", (u["id"], email))  # invites waiting
        con.commit()
    return u


def maybe_user(authorization: Optional[str] = Header(None), con=Depends(db.get_db)):
    """The signed-in user when the request carries a token, else None. Only trips and groups need one."""
    return current_user(authorization, con) if authorization and config.ACCOUNTS else None
