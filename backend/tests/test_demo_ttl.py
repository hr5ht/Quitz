# Demos vanish after DEMO_TTL: unreadable, then deleted by the sweep. Ordinary tabs are untouched.
from fastapi import HTTPException

from app import db
from app.core.config import DEMO, DEMO_TTL
from app.schemas import MemberIn, SplitIn
from app.services.splits import create_split, load_split, sweep_demos


def test_old_demo_is_gone(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", str(tmp_path / "t.db"))
    db.init()
    con = db.connect()
    body = SplitIn(members=[MemberIn(name="A"), MemberIn(name="B")])
    demo, *_ = create_split(con, body, DEMO)
    tab, *_ = create_split(con, body)
    con.execute("UPDATE splits SET created_at = created_at - ?", (DEMO_TTL + 1,))
    try:
        load_split(con, demo)
        assert False, "old demo should 404"
    except HTTPException as e:
        assert e.status_code == 404
    fresh, *_ = create_split(con, body, DEMO)  # someone's demo still in use, e.g. three people sharing it
    assert sweep_demos(con) == 1  # only the old demo goes
    assert load_split(con, fresh)["slug"] == fresh
    assert load_split(con, tab)["slug"] == tab
