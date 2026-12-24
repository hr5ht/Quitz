from datetime import date
from typing import Annotated, Dict, List, Literal, Optional

from pydantic import BaseModel, Field

from .core.config import EMAIL_RE, MAX_MEMBERS, UPI_RE


class MemberIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    upi_id: Optional[str] = Field(default=None, pattern=UPI_RE)


class TripIn(BaseModel):
    starts_on: date
    ends_on: date


class SplitIn(BaseModel):
    members: List[MemberIn] = Field(min_length=1, max_length=MAX_MEMBERS)  # the creator (admin) first, the rest join from the link
    size: Optional[int] = Field(default=None, ge=1, le=MAX_MEMBERS)  # headcount: the split never holds more people
    # Set: password protected, the admin uses this and everyone else creates their own.
    # Unset: no passwords at all, and whoever picks the admin's name is the admin.
    admin_password: Optional[str] = Field(default=None, min_length=4, max_length=100)
    name: str = Field(default="Quick Tab", min_length=1, max_length=40)
    website: str = ""  # honeypot, humans never see it
    trip: Optional[TripIn] = None  # set: a trip tab, named and open until a week after its last day


class JoinIn(MemberIn):
    password: Optional[str] = Field(default=None, min_length=4, max_length=100)  # protected splits


class EnterIn(BaseModel):
    password: str = Field(default="", max_length=100)


class LoginIn(BaseModel):
    password: str = Field(max_length=100)


class ExpenseIn(BaseModel):
    paid_by: int
    amount_paise: int = Field(gt=0, le=10**10)
    description: str = Field(min_length=1, max_length=100)
    split: Literal["equal", "exact", "shares"]
    participants: List[int] = []  # equal
    shares: Dict[int, int] = {}  # exact: member_id -> paise
    weights: Dict[int, Annotated[int, Field(ge=0, le=100)]] = {}  # shares: member_id -> how many, e.g. nights stayed
    version: Optional[int] = None  # required on edit
    # Made on the phone, so an expense sent twice (no reply the first time) is saved once
    client_id: Optional[str] = Field(default=None, min_length=8, max_length=64)
    added_at: Optional[int] = None  # added offline and sent later: when it was really added, unix seconds
    kind: Literal["expense", "payment"] = "expense"  # set on create only
    category: Optional[Literal["stay", "travel", "food", "activities", "shopping", "other"]] = None  # trips only


class ProfileIn(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=40)
    upi_id: Optional[str] = Field(default=None, pattern=UPI_RE)  # null clears it


class FriendIn(BaseModel):
    email: str = Field(max_length=254, pattern=EMAIL_RE)


Email = Annotated[str, Field(max_length=254, pattern=EMAIL_RE)]


class GroupIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    friend_ids: List[int] = Field(default=[], max_length=MAX_MEMBERS - 1)  # ids from /api/friends
    emails: List[Email] = Field(default=[], max_length=MAX_MEMBERS - 1)  # anyone else


class GroupMemberIn(BaseModel):  # one or the other
    friend_id: Optional[int] = None
    email: Optional[Email] = None


class RenameIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)


class OwnerIn(BaseModel):
    member_id: int


class ClaimIn(BaseModel):
    member_id: int


class CodeIn(BaseModel):
    code: str = Field(max_length=20)
    check: Optional[str] = Field(default=None, max_length=4096)  # the Turnstile token, when asked for one


class CodeOnIn(BaseModel):
    on: bool


class BudgetIn(BaseModel):
    budget_paise: int = Field(ge=0, le=10**10)  # 0: no budget


class UpiIn(BaseModel):
    upi_id: Optional[str] = Field(default=None, pattern=UPI_RE)
