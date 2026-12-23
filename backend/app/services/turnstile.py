import json
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from ..core.config import TURNSTILE_SECRET

VERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify"


def human(token, ip):
    """Cloudflare's answer to whether a Turnstile token is real, fresh and unused. No token, or no answer: no."""
    if not token:
        return False
    try:
        with urlopen(Request(VERIFY, data=urlencode({"secret": TURNSTILE_SECRET, "response": token, "remoteip": ip}).encode()), timeout=10) as r:
            return json.load(r).get("success") is True
    except (OSError, ValueError):
        return False
