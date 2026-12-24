# Home, Friends and Activity on an account: who you settle with, what each friend owes you, and changes from tabs too.
import pytest

from app import db
from app.api.routes.friends import list_friends
from app.api.routes.me import my_activity
from app.api.routes.splits import add_expense, claim, create, unclaim
from app.core.security import dec, enc
from app.schemas import ClaimIn, ExpenseIn, MemberIn, SplitIn
from app.services.groups import my_splits


@pytest.fixture
def con(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", str(tmp_path / "t.db"))
    db.init()
    return db.connect()


def test_claim_brings_your_upi_id(con):
    a = con.execute("INSERT INTO users (id, email, name, upi_id, created_at) VALUES ('a', 'a@x.co', 'A', ?, 0) RETURNING *", (enc("a@bank"),)).fetchone()
    b = con.execute("INSERT INTO users (id, email, name, created_at) VALUES ('b', 'b@x.co', 'B', 0) RETURNING *").fetchone()
    slug = create(SplitIn(members=[MemberIn(name="A"), MemberIn(name="B", upi_id="b@tab")], name="T"), user=None, con=con)["slug"]
    for u, m in zip((a, b), con.execute("SELECT id FROM members ORDER BY id").fetchall()):
        claim(slug, ClaimIn(member_id=m["id"]), None, u=u, con=con)
    assert [dec(r["upi_id"]) for r in con.execute("SELECT upi_id FROM members ORDER BY id")] == ["a@bank", "b@tab"]  # none on the account: the tab's stays


def test_taking_a_tab_off_your_list_keeps_it_for_others(con):
    a, b = [con.execute("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, 0) RETURNING *", (n, f"{n}@x.co", n)).fetchone() for n in "ab"]
    slug = create(SplitIn(members=[MemberIn(name="A"), MemberIn(name="B")], name="T"), user=None, con=con)["slug"]
    for u, m in zip((a, b), con.execute("SELECT id FROM members ORDER BY id").fetchall()):
        claim(slug, ClaimIn(member_id=m["id"]), None, u=u, con=con)
    assert [my_splits(con, u, False)[0]["admin"] for u in (a, b)] == [True, False]  # only the one who opened it may delete it
    unclaim(slug, u=b, con=con)
    assert my_splits(con, b, False) == [] and my_splits(con, a, False)[0]["members"] == ["A", "B"]


def test_account_lists(con):
    a, b = [con.execute("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, 0) RETURNING *", (n, f"{n}@x.co", n)).fetchone() for n in "ab"]
    con.execute("INSERT INTO friends (from_user, to_email, to_user, status, created_at) VALUES ('a', 'b@x.co', 'b', 'accepted', 0)")
    for paid, amount in ((0, 9000), (1, 1500)):  # b owes a 3000 in one tab, a owes b 500 in the other
        slug = create(SplitIn(members=[MemberIn(name=n) for n in ("A", "B", "C")], name="T"), user=None, con=con)["slug"]
        ids = [r["id"] for r in con.execute("SELECT m.id FROM members m JOIN splits s ON s.id = m.split_id WHERE s.slug = ? ORDER BY m.id", (slug,))]
        for u, m in ((a, ids[0]), (b, ids[1])):
            claim(slug, ClaimIn(member_id=m), None, u=u, con=con)
        # paid by someone else than the one adding it
        add_expense(slug, ExpenseIn(paid_by=ids[paid], amount_paise=amount, description="x", split="equal", participants=ids), None, user=a, con=con)
    assert sorted((p["name"], p["amount"]) for t in my_splits(con, a, False) for p in t["people"]) == [("B", -500), ("B", 3000), ("C", 3000)]
    assert [f["balance"] for f in list_friends(u=a, con=con)["friends"]] == [2500]
    assert [f["balance"] for f in list_friends(u=b, con=con)["friends"]] == [-2500]
    feed = my_activity(u=a, con=con)
    assert [(r["action"], r["kind"], r["details"].get("by")) for r in feed if r["action"] == "added"] == [("added", "expense", "a")] * 2
