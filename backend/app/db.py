import hashlib
import os
import sqlite3

from .core import config

# Postgres (Neon) when DATABASE_URL is set, as on Vercel; a local SQLite file otherwise (dev and tests).
DATABASE_URL = os.environ.get("DATABASE_URL")
DB_PATH = os.environ.get("QUITZ_DB", "quitz.db")

# Same SQL for both databases; only the auto-increment key differs ({pk}).
# Money and times are BIGINT: paise can pass 2^31 in Postgres.
SCHEMA = """
CREATE TABLE IF NOT EXISTS splits (
    id {pk},
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    admin_pw_hash TEXT NOT NULL,
    admin_member_id INTEGER,  -- the creator, always a member of the group
    last_activity_at BIGINT NOT NULL,  -- unused since the lifetime became fixed, kept so existing databases match
    expires_at BIGINT NOT NULL,  -- end of the open phase, then read-only for a day, then deleted
    created_at BIGINT NOT NULL,
    capacity INTEGER,  -- most members allowed, the headcount given at creation. NULL is the default 50
    owner_user_id TEXT,  -- set: private to its signed-in members. With ends_on a trip, without a group, which never expires
    starts_on TEXT,  -- trips: first and last day, YYYY-MM-DD. ends_on set means it's a trip
    ends_on TEXT
);
CREATE TABLE IF NOT EXISTS members (
    id {pk},
    split_id INTEGER NOT NULL REFERENCES splits(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    upi_id TEXT,
    pw_hash TEXT,  -- password protected splits only, set by the member the first time they pick their name
    user_id TEXT,  -- groups: the account this member is
    invite_email TEXT,  -- groups: added by email, linked to their account once they accept the friend request
    budget_paise INTEGER  -- trips: this member's own budget, NULL until asked, 0 when skipped. Only they read it
);
CREATE TABLE IF NOT EXISTS expenses (
    id {pk},
    split_id INTEGER NOT NULL REFERENCES splits(id) ON DELETE CASCADE,
    -- Members are only deleted with their split, or once no live expense uses them, so cascading is safe.
    -- Postgres needs it: it checks these links mid-way through a split's cascade, before shares are gone.
    paid_by INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    description TEXT NOT NULL,
    -- payment = a settle-up: paid_by hands money to the one member in shares
    kind TEXT NOT NULL DEFAULT 'expense' CHECK (kind IN ('expense', 'payment')),
    category TEXT,  -- trips: stay, travel, food, activities, shopping or other. NULL counts as other
    client_id TEXT,  -- the phone's own id for it, so sending it twice saves it once
    version INTEGER NOT NULL DEFAULT 1,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS shares (
    expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    share_paise BIGINT NOT NULL CHECK (share_paise >= 0),
    weight INTEGER,  -- split by shares: how many this member has, so it opens for editing the same way. NULL otherwise
    PRIMARY KEY (expense_id, member_id)
);
CREATE TABLE IF NOT EXISTS activity (
    id {pk},
    split_id INTEGER NOT NULL REFERENCES splits(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    expense_id INTEGER,
    details TEXT NOT NULL,
    created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (  -- our side of an account: Neon Auth owns the email login and password
    id TEXT PRIMARY KEY,  -- Neon Auth's user id, the token's sub
    email TEXT UNIQUE NOT NULL,  -- lowercase
    name TEXT NOT NULL,
    upi_id TEXT,  -- encrypted, like members.upi_id
    created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS friends (
    id {pk},
    from_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_email TEXT NOT NULL,  -- lets you ask someone with no account yet
    to_user TEXT REFERENCES users(id) ON DELETE CASCADE,  -- set once to_email has an account
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
    created_at BIGINT NOT NULL,
    UNIQUE (from_user, to_email)
);
CREATE TABLE IF NOT EXISTS rate_limits (  -- shared across serverless instances, unlike HITS
    key TEXT PRIMARY KEY,
    window_start BIGINT NOT NULL,
    hits INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stats (
    key TEXT PRIMARY KEY,  -- splits, demos: how many were ever created, since splits delete themselves
    value BIGINT NOT NULL
);
"""
# Columns added after launch, for databases created before them.
NEW_COLUMNS = {"splits": [("capacity", "INTEGER"), ("owner_user_id", "TEXT"), ("starts_on", "TEXT"), ("ends_on", "TEXT"), ("code", "TEXT"), ("code_off", "INTEGER")],
           "expenses": [("category", "TEXT"), ("client_id", "TEXT")], "shares": [("weight", "INTEGER")], "members": [("pw_hash", "TEXT"), ("user_id", "TEXT"), ("invite_email", "TEXT"), ("budget_paise", "INTEGER")]}


def tables(con):
    """Everything from before migrations were numbered. Changes nothing in a database that already has it."""
    for statement in SCHEMA.format(pk="SERIAL PRIMARY KEY" if DATABASE_URL else "INTEGER PRIMARY KEY").split(";"):
        if statement.strip():
            con.execute(statement)
    for table, cols in NEW_COLUMNS.items():
        have = [d[0] for d in con.execute(f"SELECT * FROM {table} LIMIT 0").description]
        for col, kind in cols:
            if col not in have:
                con.execute(f"ALTER TABLE {table} ADD COLUMN {col} {kind}")
    for index in ("INDEX IF NOT EXISTS members_user ON members (user_id)", "UNIQUE INDEX IF NOT EXISTS splits_code ON splits (code)",
                  "UNIQUE INDEX IF NOT EXISTS expenses_client ON expenses (split_id, client_id)"):
        con.execute(f"CREATE {index}")


def one_place_each(con):
    """One account, or one invited email, has one place in a split. A second place from before becomes a plain name."""
    for col in ("user_id", "invite_email"):
        con.execute(f"UPDATE members SET {col} = NULL WHERE {col} IS NOT NULL AND EXISTS (SELECT 1 FROM members o "
                    f"WHERE o.split_id = members.split_id AND o.{col} = members.{col} AND o.id < members.id)")
        con.execute(f"CREATE UNIQUE INDEX members_one_{col} ON members (split_id, {col})")  # finds a split's members too


def lookups(con):
    for name, on in (("activity_split", "activity (split_id)"), ("activity_expense", "activity (expense_id)"),
                     ("shares_member", "shares (member_id)"), ("expenses_payer", "expenses (paid_by)")):
        con.execute(f"CREATE INDEX {name} ON {on}")


def trip_owners(con):
    """Trips are private to their members' accounts: one opened by someone with an account is theirs. The open trip stays as it is."""
    for s in con.execute("SELECT s.id, s.slug, m.user_id FROM splits s JOIN members m ON m.id = s.admin_member_id "
                         "WHERE s.ends_on IS NOT NULL AND s.owner_user_id IS NULL AND m.user_id IS NOT NULL").fetchall():
        if hashlib.sha256(s["slug"].encode()).hexdigest() != config.OPEN_TRIP:
            con.execute("UPDATE splits SET owner_user_id = ? WHERE id = ?", (s["user_id"], s["id"]))


# Each runs once per database, in this order. Add new ones at the end; never change or remove one that has shipped.
MIGRATIONS = [tables, one_place_each, lookups, trip_owners]


class PgConnection:
    """Just enough of sqlite3.Connection over psycopg: ? placeholders and rows readable by column name."""

    def __init__(self, con):
        self.con = con

    def execute(self, sql, params=()):
        return self.con.execute(sql.replace("?", "%s"), params)

    def executemany(self, sql, rows):
        self.con.cursor().executemany(sql.replace("?", "%s"), rows)

    def commit(self):
        self.con.commit()

    def close(self):
        self.con.close()


def connect():
    if DATABASE_URL:
        import psycopg
        from psycopg.rows import dict_row
        return PgConnection(psycopg.connect(DATABASE_URL, row_factory=dict_row))
    # One connection per request, but FastAPI may open it on one worker thread and use it on another.
    con = sqlite3.connect(DB_PATH, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    return con


def init():
    """Brings the database up to date. Vercel's build runs it before a deploy goes live, so one that fails stops the
    deploy; at startup there's normally nothing left to do. All or nothing, and one server at a time."""
    con = connect()
    try:
        if DATABASE_URL:
            con.execute("SELECT pg_advisory_xact_lock(7317)")
        con.execute("CREATE TABLE IF NOT EXISTS migrations (n INTEGER PRIMARY KEY)")
        done = con.execute("SELECT COALESCE(MAX(n), 0) AS n FROM migrations").fetchone()["n"]
        for n, migrate in enumerate(MIGRATIONS[done:], done + 1):
            migrate(con)
            con.execute("INSERT INTO migrations (n) VALUES (?)", (n,))
        con.commit()
    finally:
        con.close()


def get_db():
    # Handlers commit explicitly so writes land before the response is sent.
    con = connect()
    try:
        yield con
    finally:
        con.close()


if __name__ == "__main__":  # the build step: only a production deploy may touch the live database
    if DATABASE_URL and os.environ.get("VERCEL_ENV") == "production":
        init()
        print("Database is up to date")
