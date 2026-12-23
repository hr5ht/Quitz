# Trip tabs: open until a week after their last day, dated sensibly, named, and with categories that follow add, edit and undo.
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException

from app import db
from app.api.routes.splits import add_expense, create, edit_expense, get_budget, read, set_budget, undo
from app.core.config import IST, TRIP_SETTLE
from app.schemas import BudgetIn, ExpenseIn, MemberIn, SplitIn, TripIn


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
