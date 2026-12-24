# Join codes: every quick tab gets one; a try counts against the IP, a wrong one brings the bot check, the admin can switch it off.
import pytest
from fastapi import HTTPException
from starlette.requests import Request

from app import db
from app.api.routes import splits as routes
from app.core.config import CODE_ALPHABET, CODE_LIMIT
from app.schemas import CodeIn, CodeOnIn, MemberIn, SplitIn


@pytest.fixture
def con(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", str(tmp_path / "t.db"))
    db.init()
    return db.connect()


def ask(con, code, ip="1.2.3.4", check=None):
    req = Request({"type": "http", "headers": [], "client": (ip, 1)})
    try:
        r = routes.open_by_code(CodeIn(code=code, check=check), req, user=None, con=con)
    except HTTPException as e:
        return e.status_code
    return r.status_code if hasattr(r, "status_code") else r["slug"]


def test_codes_open_tabs_and_guessing_goes_nowhere(con, monkeypatch):
    t = routes.create(SplitIn(members=[MemberIn(name="A")]), user=None, con=con)
    code = routes.read(t["slug"], user=None, con=con)["code"]
    assert len(code) == 6 and set(code) <= set(CODE_ALPHABET)
    assert ask(con, f"{code[:3].lower()} {code[3:]}") == t["slug"]  # typed loosely: lowercase, with a space
    assert ask(con, "ZZZZZZ" if code != "ZZZZZZ" else "YYYYYY", ip="5.5.5.5") == 404

    monkeypatch.setattr(routes, "TURNSTILE_SITE_KEY", "site-key")  # the bot check is set up
    assert ask(con, code, ip="5.5.5.5") == 428  # missed once: now that IP has to pass the check
    monkeypatch.setattr(routes.turnstile, "human", lambda token, ip: token == "ok")
    assert ask(con, code, ip="5.5.5.5", check="forged") == 428
    assert ask(con, code, ip="5.5.5.5", check="ok") == t["slug"]
    assert ask(con, code, ip="9.9.9.9") == t["slug"]  # someone who never missed: no check

    routes.set_code_on(t["slug"], CodeOnIn(on=False), x_admin_token=t["admin_token"], user=None, con=con)
    assert ask(con, code, ip="7.7.7.7") == 404  # switched off: the same answer as a wrong code
    routes.set_code_on(t["slug"], CodeOnIn(on=True), x_admin_token=t["admin_token"], user=None, con=con)

    for _ in range(CODE_LIMIT[0]):
        ask(con, code, ip="8.8.8.8")
    assert ask(con, code, ip="8.8.8.8") == 429  # every try counts, right or wrong
    assert routes.read(routes.demo(con=con)["slug"], user=None, con=con)["code"] is None  # demos have none
    print("\njoin codes: loose typing works; a miss brings the bot check; off looks like wrong; 20 tries per IP per 15 minutes")
