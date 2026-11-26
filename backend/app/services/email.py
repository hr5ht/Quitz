import json
import os
from urllib.request import Request as UrlRequest, urlopen


def send_email(to, subject, text):
    """Best effort: a failed email never fails the request, the in-app request is still there.
    Sends nothing until RESEND_API_KEY and EMAIL_FROM are set."""
    key, sender = os.environ.get("RESEND_API_KEY"), os.environ.get("EMAIL_FROM")
    if not key or not sender:
        return
    try:
        urlopen(UrlRequest("https://api.resend.com/emails", method="POST",
                           data=json.dumps({"from": sender, "to": to, "subject": subject, "text": text}).encode(),
                           headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "EvenUp"}), timeout=5)
    except OSError as e:
        print("Email failed:", type(e).__name__)
