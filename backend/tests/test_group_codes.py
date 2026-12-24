# People are added to trips and groups by someone in them, as a friend or by email. No code or link gets anyone in.
import time

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from app import db
from app.api.routes import groups, splits
from app.api.routes.me import update_me
from app.core.security import enc
from app.schemas import (ClaimIn, CodeIn, GroupIn, GroupMemberIn, JoinIn, MemberIn, ProfileIn, RenameIn, SplitIn, TripIn,
                         UpiIn)
from app.services import friends
from app.services.groups import my_splits
from app.utils import now


@pytest.fixture
def con(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", str(tmp_path / "t.db"))
    monkeypatch.setattr(friends.mail, "send_email", lambda *a: None)
    db.init()
    return db.connect()


def user(con, n):
    return con.execute("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, 0) RETURNING *", (n, f"{n}@x.co", n)).fetchone()


def refused(fn):
    with pytest.raises(HTTPException) as e:
        fn()
    return e.value.status_code


def names(con, slug, u):
    return [m["name"] for m in splits.read(slug, user=u, con=con)["members"]]


def join(con, code, u):
    return splits.open_by_code(CodeIn(code=code), Request({"type": "http", "headers": [], "client": ("1.2.3.4", 1)}), user=u, con=con)


def test_trips_and_groups_have_no_code(con):
    a, b = (user(con, n) for n in "ab")
    slug = groups.create_group(GroupIn(name="Flat"), u=a, con=con)["slug"]
    assert splits.read(slug, user=a, con=con)["code"] is None
    con.execute("UPDATE splits SET code = 'K7M4QX' WHERE slug = ?", (slug,))  # one given out before this rule opens nothing now
    assert splits.read(slug, user=a, con=con)["code"] is None
    assert [refused(lambda: join(con, "K7M4QX", u)) for u in (None, b, a)] == [404] * 3
    assert names(con, slug, a) == ["a"]


def test_adding_people_to_a_trip_or_tab(con):
    a, b, stranger = (user(con, n) for n in "abs")
    t = splits.create(SplitIn(members=[MemberIn(name="a")], size=2, name="Goa"), user=None, con=con)
    add = lambda u, email: groups.add_group_member(t["slug"], GroupMemberIn(email=email), u=u, con=con)
    assert refused(lambda: add(stranger, "b@x.co")) == 403  # knowing the link isn't being in it
    splits.claim(t["slug"], ClaimIn(member_id=t["admin_id"]), None, u=a, con=con)
    add(a, "b@x.co")
    assert names(con, t["slug"], b) == ["a", "b"] and splits.read(t["slug"], user=b, con=con)["me"]  # it's on b's list already
    assert refused(lambda: add(a, "new@x.co")) == 400  # full


def test_only_the_admin_adds_people_to_a_trip_or_group(con):
    a, b = (user(con, n) for n in "ab")
    day = time.strftime("%Y-%m-%d", time.localtime(now()))
    trip = splits.create(SplitIn(members=[MemberIn(name="a")], name="Goa", trip=TripIn(starts_on=day, ends_on=day)), user=a, con=con)["slug"]
    for slug in (trip, groups.create_group(GroupIn(name="Flat"), u=a, con=con)["slug"]):
        add = lambda u, email: groups.add_group_member(slug, GroupMemberIn(email=email), u=u, con=con)
        add(a, "b@x.co")
        assert refused(lambda: add(b, "c@x.co")) == 403  # b is in it, but isn't the admin
        assert names(con, slug, a) == ["a", "b"]


def test_trip_is_for_its_members(con):
    a, b, stranger = (user(con, n) for n in "abs")
    a = con.execute("UPDATE users SET upi_id = ? WHERE id = 'a' RETURNING *", (enc("a@bank"),)).fetchone()
    day = time.strftime("%Y-%m-%d", time.localtime(now()))
    body = lambda *names: SplitIn(members=[MemberIn(name=n) for n in names], name="Goa", trip=TripIn(starts_on=day, ends_on=day))
    assert refused(lambda: splits.create(body("a"), user=None, con=con)) == 401
    assert refused(lambda: splits.create(body("a", "plain name"), user=a, con=con)) == 400
    t = splits.create(body("typed"), user=a, con=con)
    slug, me = t["slug"], t["admin_id"]
    seen = splits.read(slug, user=a, con=con)
    assert (seen["me"], seen["private"], seen["group"], seen["protected"]) == (me, True, False, False)
    assert [(m["name"], m["upi_id"]) for m in seen["members"]] == [("a", "a@bank")]  # both from the profile

    # the link alone: signed out is asked to sign in, someone else's account finds nothing
    tries = [lambda u: splits.read(slug, user=u, con=con), lambda u: splits.delete_split(slug, x_admin_token=None, user=u, con=con),
             lambda u: splits.get_budget(slug, me, x_member_token=None, user=u, con=con),
             lambda u: splits.qr(slug, to=me, amount=100, user=u, con=con)]
    assert [[refused(lambda: t(u)) for t in tries] for u in (None, stranger)] == [[401] * 4, [404] * 4]
    # typed names, passwords and UPI IDs are for quick tabs: not even its own members' requests get this far
    for fn in (lambda: splits.set_upi(slug, me, UpiIn(upi_id="s@bank"), x_admin_token=None, x_member_token=None, con=con),
               lambda: splits.add_member(slug, JoinIn(name="x"), x_member_token=None, con=con),
               lambda: splits.rename_member(slug, me, RenameIn(name="x"), x_admin_token=None, x_member_token=None, con=con)):
        assert refused(fn) == 401
    assert refused(lambda: splits.claim(slug, ClaimIn(member_id=me), None, u=stranger, con=con)) == 404

    assert seen["code"] is None
    groups.add_group_member(slug, GroupMemberIn(email="b@x.co"), u=a, con=con)
    assert names(con, slug, b) == ["a", "b"]
    update_me(ProfileIn(upi_id="new@bank"), u=b, con=con)
    assert [m["upi_id"] for m in splits.read(slug, user=a, con=con)["members"]] == ["a@bank", "new@bank"]
    theirs = splits.read(slug, user=b, con=con)["me"]
    assert refused(lambda: splits.get_budget(slug, theirs, x_member_token=None, user=a, con=con)) == 403  # not even the owner
    assert refused(lambda: splits.delete_split(slug, x_admin_token=None, user=b, con=con)) == 403
    assert refused(lambda: splits.remove_member(slug, me, x_admin_token=None, user=b, con=con)) == 403

    assert [t["slug"] for t in my_splits(con, b, False)] == [slug] and my_splits(con, b, True) == []  # a trip, not a group
    groups.leave_group(slug, u=b, con=con)
    assert refused(lambda: splits.read(slug, user=b, con=con)) == 404
    splits.delete_split(slug, x_admin_token=None, user=a, con=con)
    assert my_splits(con, a, False) == []
