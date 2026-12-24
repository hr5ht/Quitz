# What holds across servers and at the same moment: the one open trip, unproved emails, limits, one place each, and cheap re-reads.
import hashlib
import sqlite3
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app import db
from app.api import deps
from app.api.routes import groups, splits
from app.core import config
from app.core.security import hash_password
from app.schemas import BudgetIn, ExpenseIn, GroupIn, GroupMemberIn, JoinIn, LoginIn, MemberIn, SplitIn, UpiIn
from app.services.groups import my_splits


@pytest.fixture
def con(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", str(tmp_path / "t.db"))
    db.init()
    return db.connect()


def user(con, n):
    return con.execute("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, 0) RETURNING *", (n, f"{n}@x.co", n)).fetchone()


def refused(fn):
    with pytest.raises(HTTPException) as e:
        fn()
    return e.value.status_code


def test_the_open_trip_stays_open_and_safe(con, monkeypatch):
    t = splits.create(SplitIn(members=[MemberIn(name="A"), MemberIn(name="B")]), user=None, con=con)
    slug, a = t["slug"], t["admin_id"]
    con.execute("UPDATE splits SET name = 'Old trip', ends_on = '2027-01-11', starts_on = '2027-01-08'")  # from before trips were private
    con.commit()
    assert refused(lambda: splits.read(slug, user=None, con=con)) == 401  # any other old trip
    monkeypatch.setattr(config, "OPEN_TRIP", hashlib.sha256(slug.encode()).hexdigest())
    before = [tuple(r) for r in con.execute("SELECT * FROM splits")]
    db.init()
    seen = splits.read(slug, user=None, con=con)  # no account, just the link
    assert (seen["private"], seen["open_admin"], len(seen["members"])) == (False, False, 2)
    who = dict(x_member_token=None, user=None, con=con)
    splits.add_expense(slug, ExpenseIn(paid_by=a, amount_paise=100, description="Tea", split="equal", participants=[a, a + 1]), **who)
    splits.set_budget(slug, a, BudgetIn(budget_paise=5), **who)
    splits.add_member(slug, JoinIn(name="C"), x_member_token=None, con=con)
    upi = lambda v: splits.set_upi(slug, a, UpiIn(upi_id=v), x_admin_token=None, x_member_token=None, con=con)
    upi("a@bank")  # your first one
    for fn in (lambda: upi("thief@bank"), lambda: splits.remove_member(slug, a + 1, x_admin_token=None, user=None, con=con),
               lambda: splits.delete_split(slug, x_admin_token=None, user=None, con=con)):
        assert refused(fn) == 403
    assert [tuple(r) for r in con.execute("SELECT * FROM splits")] == before  # its row was never written


def test_the_update_gives_old_trips_an_owner_but_not_the_open_one(con, monkeypatch):
    user(con, "u1")
    slugs = [splits.create(SplitIn(members=[MemberIn(name="A")]), user=None, con=con)["slug"] for _ in range(2)]
    con.execute("UPDATE splits SET ends_on = '2027-01-11', starts_on = '2027-01-08'")
    con.execute("UPDATE members SET user_id = 'u1'")
    monkeypatch.setattr(config, "OPEN_TRIP", hashlib.sha256(slugs[0].encode()).hexdigest())
    db.trip_owners(con)
    assert [r["owner_user_id"] for r in con.execute("SELECT owner_user_id FROM splits ORDER BY id")] == [None, "u1"]


def test_an_email_counts_once_it_is_proved(con, monkeypatch):
    claims = {"sub": "a", "email": "Friend@x.co", "name": "A"}
    monkeypatch.setattr(config, "ACCOUNTS", True)
    monkeypatch.setattr(config, "JWKS", SimpleNamespace(get_signing_key_from_jwt=lambda t: SimpleNamespace(key="k")))
    monkeypatch.setattr(deps.jwt, "decode", lambda *a, **k: claims)
    for unproved in ({}, {"emailVerified": False}):
        claims.update(unproved)
        assert refused(lambda: deps.current_user("Bearer x", con)) == 403
    assert not con.execute("SELECT 1 FROM users").fetchone()  # so no invite or saved place can reach them
    claims["emailVerified"] = True
    assert deps.current_user("Bearer x", con)["email"] == "friend@x.co"


def test_password_guesses_are_counted_in_the_database(con):
    slug = splits.create(SplitIn(members=[MemberIn(name="A")]), user=None, con=con)["slug"]
    con.execute("UPDATE splits SET admin_pw_hash = ? WHERE slug = ?", (hash_password("right"), slug))  # from when tabs could have one
    con.commit()
    guess = lambda c: refused(lambda: splits.admin_login(slug, LoginIn(password="wrong"), con=c))
    assert [guess(db.connect()) for _ in range(config.LOGIN_LIMIT[0] + 1)] == [401] * config.LOGIN_LIMIT[0] + [429]


def test_one_place_each_even_in_the_same_moment(con):
    a, b = user(con, "a"), user(con, "b")
    slug = groups.create_group(GroupIn(name="Flat"), u=a, con=con)["slug"]
    sid = con.execute("SELECT id FROM splits").fetchone()["id"]
    groups.add_user_member(con, sid, b)
    assert refused(lambda: groups.add_user_member(con, sid, b)) == 400  # as when both taps passed the check
    with pytest.raises(sqlite3.IntegrityError):
        con.execute("INSERT INTO members (split_id, name, user_id) VALUES (?, 'b', 'b')", (sid,))
    con.commit()
    # a database that already has a second place: it becomes a plain name, and keeps its expenses
    con.execute("DROP INDEX members_one_user_id")
    con.execute("DROP INDEX members_one_invite_email")
    con.execute("INSERT INTO members (split_id, name, user_id) VALUES (?, 'b again', 'b')", (sid,))
    db.one_place_each(con)
    assert [(m["name"], m["account"]) for m in splits.read(slug, user=a, con=con)["members"]] == [("a", True), ("b", True), ("b again", False)]


def test_rereading_costs_little_and_misses_nothing(con):
    a, b = user(con, "a"), user(con, "b")
    slug = groups.create_group(GroupIn(name="Flat"), u=a, con=con)["slug"]
    seen = splits.read(slug, user=a, con=con)
    same = lambda: splits.read(slug, have=seen["version"], user=a, con=con) == {"same": True}
    me = seen["me"]
    assert same()
    add = lambda: splits.add_expense(slug, ExpenseIn(paid_by=me, amount_paise=100, description="Tea", split="equal", participants=[me]), None, user=a, con=con)["id"]
    steps = [lambda: add(), lambda: splits.edit_expense(slug, 1, ExpenseIn(paid_by=me, amount_paise=300, description="Tea", split="equal", participants=[me], version=1), None, user=a, con=con),
             lambda: splits.delete_expense(slug, 1, None, user=a, con=con), lambda: groups.add_group_member(slug, GroupMemberIn(email="b@x.co"), u=a, con=con),
             lambda: splits.delete_split(slug, None, user=a, con=con)]
    for step in steps:
        step()
        assert not same()
        seen = splits.read(slug, user=a, con=con)
        assert same()
    assert splits.read(slug, have=seen["version"], user=b, con=con)["me"] != me  # someone else's copy isn't yours


def test_home_takes_the_same_few_queries_however_many_splits(con):
    a = user(con, "a")
    count = lambda: (con.set_trace_callback(lambda q: seen.append(q)), my_splits(con, a, True), con.set_trace_callback(None))
    used = []
    for n in (1, 8):
        while con.execute("SELECT COUNT(*) AS n FROM splits").fetchone()["n"] < n:
            groups.create_group(GroupIn(name="Flat"), u=a, con=con)
        seen = []
        count()
        used.append(len(seen))
    assert used[0] == used[1] <= 4
