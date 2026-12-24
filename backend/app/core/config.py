import os
from datetime import timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

import jwt
from cryptography.fernet import Fernet


# A split is open for TTL from creation (fixed, use doesn't extend it), then read-only for GRACE
# so people can download the summary, then deleted.
TTL = 48 * 3600
GRACE = 24 * 3600
DEMO = "Quick Tab (demo)"
DEMO_TTL = 8 * 3600  # demos are gone from the database after 8 hours
# A trip tab is open until TRIP_SETTLE after its last day (in India time), then read-only for GRACE, then deleted.
TRIP_SETTLE = 7 * 86400
TRIP_MAX_DAYS = 60
# Trips are private to their members' accounts, except one from before that rule. It still opens from its link, until it
# closes on 19 January 2027; delete this after that. A SHA-256 of its 128-bit slug, so this file doesn't give the link away.
OPEN_TRIP = "3f6a922efc366b6f9321a380e87506950ce93a298738735537977f05caa7f232"
IST = timezone(timedelta(hours=5, minutes=30))
BACKEND_DIR = Path(__file__).resolve().parents[2]
# Vercel only bundles backend/, so its build step copies ../frontend into backend/frontend.
STATIC = next((p for p in (BACKEND_DIR / "frontend", BACKEND_DIR.parent / "frontend") if p.is_dir()), BACKEND_DIR.parent / "frontend")
UPI_RE = r"^[a-zA-Z0-9._-]{1,256}@[a-zA-Z]{2,64}$"
# (limit, window seconds) per client IP
CREATE_LIMIT = (10, 3600)
WRITE_LIMIT = (60, 60)
MAX_MEMBERS = 50
LOGIN_LIMIT = (10, 900)  # per split or member, so guessing the admin password is slow from any number of IPs
AUTH_LIMIT = (20, 900)  # sign-ins, sign-ups and reset emails per IP. Neon Auth has its own limits behind this
FRIEND_LIMIT = (20, 24 * 3600)  # friend requests per user
INVITE_LIMIT = (1, 7 * 24 * 3600)  # emails from one person to one address, so cancel-and-resend can't pester anyone
EMAIL_RE = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
SITE = "https://quitz.tech"
# Accounts (sign in, profile, friends, groups) are switched off unless ACCOUNTS=1: only quick tabs work without it.
ACCOUNTS = os.environ.get("ACCOUNTS") == "1"
# Join codes: 6 characters to read out across a table. No 0/O, 1/I/L or U, so nothing looks or sounds alike
CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"
CODE_LIMIT = (10, 600)  # code tries per IP, 10 every 10 minutes. After a wrong one, that IP gets the bot check for the rest of the window
CODE_SURGE = (200, 3600)  # wrong codes across the whole site; past this, everyone gets the bot check
# Cloudflare Turnstile, the bot check. Unset (local): the limits above still apply, just no check
TURNSTILE_SITE_KEY = os.environ.get("TURNSTILE_SITE_KEY", "")
TURNSTILE_SECRET = os.environ.get("TURNSTILE_SECRET_KEY", "")
FOREVER = 4102444800  # 1 Jan 2100: a group's expires_at, so groups never close or get cleaned up

# Neon Auth owns sign-up, passwords and sessions. This is its Auth URL, from the Neon Console.
NEON_AUTH = os.environ.get("NEON_AUTH_BASE_URL", "").strip("\"' ").rstrip("/")  # stray quotes would stop every page loading
NEON_ORIGIN = "{0.scheme}://{0.netloc}".format(urlsplit(NEON_AUTH))
JWKS = jwt.PyJWKClient(f"{NEON_AUTH}/.well-known/jwks.json") if NEON_AUTH else None
# The only Neon Auth routes this site forwards, so its admin routes stay out of reach.
AUTH_ROUTES = {"sign-up/email", "sign-in/email", "sign-out", "token", "request-password-reset", "reset-password", "delete-user",
               "email-otp/verify-email", "send-verification-email"}

# UPI IDs are encrypted at rest. Set UPI_KEY in production (Fernet.generate_key()).
if not os.environ.get("UPI_KEY"):
    print("WARNING: UPI_KEY not set, using an insecure dev key")
FERNET = Fernet(os.environ.get("UPI_KEY", "ZGV2LWtleS1kby1ub3QtdXNlLWluLXByb2R1Y3Rpb24="))

# Signs admin session tokens. Set SECRET_KEY in production.
if not os.environ.get("SECRET_KEY"):
    print("WARNING: SECRET_KEY not set, using an insecure dev key")
SECRET_KEY = os.environ.get("SECRET_KEY", "dev-secret-do-not-use-in-production").encode()
