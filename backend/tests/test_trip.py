# Trip tabs: open until a week after their last day, dated sensibly, named, and with categories that follow add, edit and undo.
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException

from app import db
from app.api.routes.splits import add_expense, add_member, create, edit_expense, enter, get_budget, read, rename_member, set_budget, undo
from app.core.config import IST, TRIP_SETTLE
from app.schemas import BudgetIn, EnterIn, ExpenseIn, JoinIn, MemberIn, RenameIn, SplitIn, TripIn


@pytest.fixture
def con(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", str(tmp_path / "t.db"))
    db.init()
    return db.connect()


def trip(start=0, days=3, name="Goa"):
    today = datetime.now(IST).date()
    return SplitIn(members=[MemberIn(name="A"), MemberIn(name="B")], name=name,
                   trip=TripIn(starts_on=today + timedelta(days=start), ends_on=today + timedelta(days=start + days - 1)))


def refused(con, body):
    with pytest.raises(HTTPException) as e:
        create(body, con=con)
    return e.value.detail


def test_trip_lifetime_and_rules(con):
    t = create(trip(days=3), con=con)
    data = read(t["slug"], user=None, con=con)
    end = datetime.now(IST).date() + timedelta(days=2)
    midnight_after = datetime.combine(end + timedelta(days=1), datetime.min.time(), IST).timestamp()
    assert data["expires_at"] == midnight_after + TRIP_SETTLE  # a week after the last day ends, India time
    assert data["trip"] == {"starts_on": str(datetime.now(IST).date()), "ends_on": str(end)}
    assert data["name"] == "Goa"

    db.init()  # a restart renames old tabs to Quick Tab, but never a trip
    assert read(t["slug"], user=None, con=con)["name"] == "Goa"

    assert "ends before" in refused(con, SplitIn(members=[MemberIn(name="A")], name="X", trip=TripIn(
        starts_on=end, ends_on=end - timedelta(days=1))))
    assert "60 days" in refused(con, trip(days=61))
    assert "next year" in refused(con, trip(start=400))
    assert "more than a week ago" in refused(con, trip(start=-12, days=3))
    assert "name" in refused(con, trip(name="Quick Tab"))
    create(trip(start=-8, days=3), con=con)  # ended 6 days ago: still a day to settle
    create(trip(days=60), con=con)
    print("\ntrip tab: open until a week after its last day; bad dates, overlong, long-past and unnamed trips refused")


def test_categories_follow_add_edit_and_undo(con):
    t = create(trip(), con=con)
    a, b = t["admin_id"], t["admin_id"] + 1
    eid = add_expense(t["slug"], ExpenseIn(paid_by=a, amount_paise=1000, description="Villa", split="equal", participants=[a, b],
                                           category="stay"), x_member_token=None, user=None, con=con)["id"]
    pay = add_expense(t["slug"], ExpenseIn(paid_by=b, amount_paise=500, description="B paid A · Cash", split="exact", shares={a: 500},
                                           kind="payment", category="food"), x_member_token=None, user=None, con=con)["id"]
    cat = lambda: {e["id"]: e["category"] for e in read(t["slug"], user=None, con=con)["expenses"]}
    assert cat() == {eid: "stay", pay: None}  # payments never get one

    edit_expense(t["slug"], eid, ExpenseIn(paid_by=a, amount_paise=1000, description="Villa", split="equal", participants=[a, b],
                                           category="food", version=1), x_member_token=None, user=None, con=con)
    assert cat()[eid] == "food"
    last = read(t["slug"], user=None, con=con)["activity"][0]["id"]
    undo(t["slug"], last, x_member_token=None, user=None, con=con)
    assert cat()[eid] == "stay"

    quick = create(SplitIn(members=[MemberIn(name="A")]), con=con)  # a quick tab ignores categories
    q = add_expense(quick["slug"], ExpenseIn(paid_by=quick["admin_id"], amount_paise=100, description="Tea", split="equal",
                                             participants=[quick["admin_id"]], category="food"), x_member_token=None, user=None, con=con)
    assert read(quick["slug"], user=None, con=con)["expenses"][0]["category"] is None and q["id"]
    print("categories: kept on add, changed on edit, restored by undo; payments and quick tabs have none")


def test_split_by_shares(con):
    """3 nights and 2 nights of a room: exact to the paisa, opens for editing the same way, and undo brings the shares back."""
    t = create(trip(), con=con)
    a, b = t["admin_id"], t["admin_id"] + 1
    body = lambda w, **k: ExpenseIn(paid_by=a, amount_paise=100001, description="Room", split="shares", weights=w, **k)
    eid = add_expense(t["slug"], body({a: 3, b: 2}), x_member_token=None, user=None, con=con)["id"]
    saved = lambda: {k: read(t["slug"], user=None, con=con)["expenses"][0][k] for k in ("shares", "weights")}
    first = {"shares": {a: 60001, b: 40000}, "weights": {a: 3, b: 2}}
    assert saved() == first
    edit_expense(t["slug"], eid, ExpenseIn(paid_by=a, amount_paise=100001, description="Room", split="equal", participants=[a, b],
                                           version=1), x_member_token=None, user=None, con=con)
    assert saved() == {"shares": {a: 50001, b: 50000}, "weights": {}}
    undo(t["slug"], read(t["slug"], user=None, con=con)["activity"][0]["id"], x_member_token=None, user=None, con=con)
    assert saved() == first
    for bad in ({}, {a: 0}, {a: 1, 999999: 1}):  # nobody, nobody again, not in this tab
        with pytest.raises(HTTPException) as e:
            add_expense(t["slug"], body(bad), x_member_token=None, user=None, con=con)
        assert e.value.status_code == 400
    print("shares: 3 and 2 nights split 60001/40000 paise, kept on edit and undo; no shares or strangers refused")


def test_offline_expense_sent_twice_is_saved_once(con):
    t = create(trip(), con=con)
    con.execute("UPDATE splits SET created_at = created_at - 5000 WHERE slug = ?", (t["slug"],))
    con.commit()
    born = read(t["slug"], user=None, con=con)["created_at"]
    send = lambda cid, at, slug=t["slug"], who=t["admin_id"]: add_expense(slug, ExpenseIn(
        paid_by=who, amount_paise=1000, description="Chai", split="equal", participants=[who], client_id=cid, added_at=at),
        x_member_token=None, user=None, con=con)["id"]
    first = send("phone-1-abc", born + 100)
    assert send("phone-1-abc", born + 100) == first and send("phone-2-abc", born + 9**9) != first
    send("phone-3-abc", 5)
    data = read(t["slug"], user=None, con=con)
    at = {e["client_id"]: e["created_at"] for e in data["expenses"]}
    assert len(at) == 3 and at["phone-1-abc"] == born + 100  # the time it was added, not sent
    assert at["phone-3-abc"] == born and at["phone-2-abc"] <= born + 5010  # wrong clocks: kept between the tab opening and now
    assert sum(a["action"] == "added" for a in data["activity"]) == 3  # the second send isn't logged either
    other = create(trip(), con=con)
    assert send("phone-1-abc", None, other["slug"], other["admin_id"]) != first  # ids are per tab
    print("offline: sent twice, saved and logged once, at the time it was added; wrong clocks clamped")


def test_budget_is_yours_on_every_device(con):
    body = trip()
    body.admin_password = "pass1234"
    t = create(body, con=con)
    a, b, tok = t["admin_id"], t["admin_id"] + 1, t["admin_token"]
    assert get_budget(t["slug"], a, x_member_token=tok, con=con) == {"budget_paise": None}  # never asked
    set_budget(t["slug"], a, BudgetIn(budget_paise=1500000), x_member_token=tok, con=con)
    assert get_budget(t["slug"], a, x_member_token=tok, con=con) == {"budget_paise": 1500000}  # any device with your session
    for call in (lambda: get_budget(t["slug"], b, x_member_token=tok, con=con),  # someone else's: no
                 lambda: get_budget(t["slug"], a, x_member_token=None, con=con),  # no session: no
                 lambda: set_budget(t["slug"], b, BudgetIn(budget_paise=1), x_member_token=tok, con=con)):
        with pytest.raises(HTTPException) as e:
            call()
        assert e.value.status_code == 401
    assert "budget" not in str(read(t["slug"], user=None, con=con))  # never in what everyone sees
    quick = create(SplitIn(members=[MemberIn(name="A")]), con=con)
    with pytest.raises(HTTPException) as e:
        get_budget(quick["slug"], quick["admin_id"], x_member_token=None, con=con)
    assert e.value.status_code == 400
    print("budget: saved on your member, read back with your session only, never shown to the tab, trips only")


def test_you_change_your_name_and_the_admin_anyones(con):
    t = create(SplitIn(members=[MemberIn(name="Asha")], admin_password="pass1"), con=con)
    asha = read(t["slug"], user=None, con=con)["members"][0]["id"]
    ravi = add_member(t["slug"], JoinIn(name="Ravi", password="pass2"), x_member_token=None, con=con)

    def rename(member_id, name, member=None, admin=None):
        return rename_member(t["slug"], member_id, RenameIn(name=name), x_admin_token=admin, x_member_token=member, con=con)
    rename(ravi["id"], " Ravi K ", member=ravi["token"])
    rename(ravi["id"], "ravi k", admin=t["admin_token"])  # your own name in other letters isn't taken
    data = read(t["slug"], user=None, con=con)
    assert [m["name"] for m in data["members"]] == ["Asha", "ravi k"]
    assert (data["activity"][0]["action"], data["activity"][0]["details"]["name"]) == ("member_renamed", "Ravi K → ravi k")
    assert enter(t["slug"], ravi["id"], EnterIn(password="pass2"), con=con)["token"] == ravi["token"]  # still signed in
    # someone else's; nobody's session; taken; blank
    for args, code in (((asha, "X", ravi["token"]), 403), ((asha, "X"), 403), ((ravi["id"], "ASHA", ravi["token"]), 400), ((ravi["id"], "  ", ravi["token"]), 400)):
        with pytest.raises(HTTPException) as e:
            rename(*args)
        assert e.value.status_code == code
