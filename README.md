# quitz

A bill-splitting app for India: open a tab, share one link, add what everyone paid, and quitz works out the fewest payments and opens your UPI app with the amount filled in. The rule it is built around: **the money always adds up to the paisa.**

Python · FastAPI · PostgreSQL · uv · Docker · Expo (React Native)

Live: https://quitz.tech · Android app: [download the APK](https://github.com/hr5ht/Quitz/releases/latest)

## Screenshots

![The quitz landing page: Split it. Settle it. Call it quits., next to a sample receipt](docs/screenshots/web-landing.png)

| App: your tabs | App: a tab | App: new tab | App: summary image |
|---|---|---|---|
| <img src="docs/screenshots/app-home.png" width="180" alt="The app's home screen with a saved tab"> | <img src="docs/screenshots/app-tab.png" width="180" alt="A tab in the app: what you get back and who pays you"> | <img src="docs/screenshots/app-new.png" width="180" alt="Opening a new tab in the app"> | <img src="docs/screenshots/app-summary.png" width="180" alt="The summary image, a receipt of who pays whom"> |

> **Disclaimer:** the website in `frontend/` and the Expo app in `mobile/` are AI-generated and exist only to show the backend working. The project is the backend in `backend/`: the API, the database design and the money math.

## What it does

There are two kinds of split:

- **Tabs** need no account. Whoever opens one shares the link, and anyone with it can join, add expenses and settle up. A tab is open for 48 hours, read-only for 24 more so people can check the summary, then deleted.
- **Groups** are for people who split again and again (a flat, a team, a family). They belong to signed-in accounts, are private to their members, and never expire. Members are added from your friends or by email; someone without an account gets an invite and a place that becomes theirs when they sign up.

How the main problems are solved:

- **No rounding drift.** Every amount is stored and computed as whole integer paise (`BIGINT`), never floats. An equal split gives everyone `total // n` and the first `total % n` members, in id order, one paisa more, so shares always sum exactly to the total.
- **Fewest payments.** Balances are netted per member, then settled greedily: exact matches first (one payment clears two people), then the largest debtor pays the largest creditor. That takes at most N−1 transfers for N members, against up to N(N−1)/2 if every pair settled separately. The true minimum is NP-hard, so this is a bound, not an optimum.
- **Unguessable links.** A tab's URL carries a 128-bit random slug. Groups answer `404` to anyone who isn't a member, so a route can't leak one.
- **Optional passwords.** A tab can be password protected: the creator sets the admin password and each member picks their own the first time they choose their name. Passwords are hashed with scrypt (n=2¹⁴, r=8, p=1, 16-byte salt), and sessions are HMAC tokens tied to the hash, so changing a password logs old sessions out.
- **UPI IDs encrypted at rest** with Fernet, and hidden once a tab has ended. A UPI ID can only be changed by its member or the admin, so nobody can swap in their own and collect someone else's payments.
- **Safe concurrent edits.** Each expense has a version number; an edit only applies if nobody changed it since the client loaded it, otherwise it gets `409`. Every change is logged, and the latest change to an expense can be undone.
- **Rate limits** on creating tabs, writes, password guesses, sign-ins and friend requests. Limits that must hold across serverless instances are kept in Postgres.
- **Staged expiry.** Every tab route checks the expiry against the database row, and a daily cron job deletes what has passed its read-only day.

Sign-in uses [Neon Auth](https://neon.com/docs/auth/overview). The backend proxies it so the session cookie stays on this site, and verifies its EdDSA tokens itself.

## Installation

### With Docker (one command)

Needs [Docker](https://www.docker.com/). From the repo root:

```bash
docker compose up --build
```

This starts two containers:

- **db**: PostgreSQL 17 on `localhost:5432` (user, password and database all `quitz`), with its data in a Docker volume.
- **api**: the backend and website on http://localhost:8000. It waits for Postgres to be ready, then creates its tables.

No `.env` is needed for tabs. To turn on sign-in and email, add a `.env` at the repo root (see [Configuration](#configuration)); Compose reads it if it's there.

```bash
docker compose up --build -d     # same, in the background
docker compose stop              # stop, keep everything
docker compose down -v           # remove the containers and wipe the database
```

### For development (app on your machine)

Needs [uv](https://docs.astral.sh/uv/), which installs Python 3.12 and the exact package versions from `backend/uv.lock`.

```bash
cd backend
uv sync                                       # creates .venv with app + dev dependencies
uv run uvicorn app.main:app --reload          # SQLite in backend/quitz.db, no setup
```

To use Postgres instead, start only the database and point the app at it:

```bash
docker compose up -d db
cd backend
DATABASE_URL=postgresql://quitz:quitz@localhost:5432/quitz uv run uvicorn app.main:app --reload
```

The api container and a local `uvicorn` both use port 8000, so run one at a time. Other commands, from `backend/`:

```bash
uv run pytest -q -s            # the money tests, with what each one verified
uv run --env-file ../.env ...  # run anything with your .env loaded
uv add <package>               # add a dependency
```

### Mobile app

The Expo app in `mobile/` talks to the same API. It uses the live site unless `EXPO_PUBLIC_API_URL` says otherwise:

```bash
cd mobile
npm install
EXPO_PUBLIC_API_URL=http://<your-computer's-LAN-IP>:8000 npx expo start
```

A phone can't reach `localhost` on your computer, so use its LAN address.

To build the Android APK yourself (needs JDK 17 and the Android SDK; the build talks to quitz.tech):

```bash
cd mobile
npx expo prebuild -p android
cd android && ./gradlew assembleRelease    # app/build/outputs/apk/release/app-release.apk
```

Ready-made APKs are on the [Releases](https://github.com/hr5ht/Quitz/releases) page.

### Configuration

All optional for local use. The app warns and uses insecure dev keys when the secrets are missing.

| Variable | What it does |
|---|---|
| `DATABASE_URL` | Postgres connection string. Unset: SQLite at `QUITZ_DB` (default `quitz.db`) |
| `SECRET_KEY` | Signs tab sessions. Set it in production |
| `UPI_KEY` | Fernet key for UPI IDs (`Fernet.generate_key()`). Set it in production, and never change it: old IDs can't be read with a new key |
| `ACCOUNTS` | `1` switches accounts on. Unset: only quick tabs work |
| `NEON_AUTH_BASE_URL` | Neon Auth URL from the Neon Console. Turn on "Verify at Sign-up" with verification codes there: accounts with an unconfirmed email are refused. Unset: sign-in, trips and groups are off |
| `RESEND_API_KEY`, `EMAIL_FROM` | Friend and group emails via Resend. Unset: no emails are sent |
| `CRON_SECRET` | Guards `/cron/cleanup`. Vercel Cron sends it |

### Deployment

Runs on Vercel (`sin1`) with a Neon Postgres database. The Vercel project's Root Directory is `backend`, and the build step in `backend/pyproject.toml` copies `frontend/` into it so the deployed app can serve it. `backend/vercel.json` also schedules the daily cleanup. The same build step then brings the database up to date: numbered steps in `backend/app/db.py`, each run once, and only for production deploys. If one fails, the deploy stops and the old version stays up. The server checks again when it starts, so local databases update themselves.

## Tests

`backend/tests/test_money.py` checks the money math, and GitHub Actions runs it on every push to `main` and every pull request (`.github/workflows/tests.yml`). Each test prints what it verified:

- **50 edge-case groups (sizes 2–50)** settle within N−1 transfers, 9 for 10 members. At every size it uses the worst case, where one person paid for everyone and no two debts cancel, which needs exactly N−1, so the bound is tight. The 50th group is already even and needs none.
- **1,000 seeded random splits**, run through the same code the API uses, each add up to the exact total in whole paise, with the `total mod n` extra paise on the lowest member ids.

```bash
cd backend && uv run pytest -q -s
```

## Project structure

```
.
├── backend/
│   ├── app/
│   │   ├── main.py              the app: middleware (security headers, rate limits), routers, /static
│   │   ├── db.py                Postgres or SQLite, the schema, get_db()
│   │   ├── schemas.py           Pydantic request models
│   │   ├── utils.py             now()
│   │   ├── core/
│   │   │   ├── config.py        settings, limits, TTLs, env vars (Neon Auth, keys)
│   │   │   ├── security.py      scrypt, HMAC tokens, Fernet (enc, dec)
│   │   │   └── rate_limit.py    in-memory and database rate limits, client_ip
│   │   ├── services/            business logic
│   │   │   ├── money.py         split_equal, balances, settle
│   │   │   ├── splits.py        loading tabs, permissions, shares, the activity log, the demo sweep
│   │   │   ├── groups.py        group membership and invites
│   │   │   ├── friends.py       friend requests
│   │   │   ├── neon.py          Neon Auth proxy helpers
│   │   │   └── email.py         Resend
│   │   └── api/
│   │       ├── deps.py          current_user, maybe_user
│   │       └── routes/
│   │           ├── pages.py     the website's HTML pages
│   │           ├── auth.py      /auth/*: the Neon Auth proxy
│   │           ├── me.py        /api/me: profile, activity, delete account
│   │           ├── friends.py   /api/friends
│   │           ├── groups.py    /api/groups, /api/tabs
│   │           ├── splits.py    tabs, expenses, settling, the demo
│   │           └── cron.py      /cron/cleanup
│   ├── tests/
│   │   ├── test_money.py        the settlement and paise guarantees
│   │   └── test_demo_ttl.py     demos vanish after DEMO_TTL, ordinary tabs stay
│   ├── Dockerfile               uv, locked deps
│   ├── pyproject.toml
│   ├── uv.lock
│   ├── .python-version
│   ├── vercel.json
│   └── .vercelignore
├── frontend/                    the website (AI-generated, plain HTML, CSS and JS), served by the backend
│   │                            (copied into backend/ during the Vercel build)
│   ├── *.html, *.js             the pages and their scripts: index + home.js (landing), new, split,
│   │                            login, profile, friends, activity
│   ├── common.js                shared helpers (money is integer paise)
│   ├── auth.js                  sign-in through the /auth proxy
│   ├── shell.js                 the bottom bar and sheets
│   ├── people.js                the "Add people" popup
│   ├── theme.js                 moves data saved under the old name
│   ├── *.css                    app.css, landing.css, tab.css
│   ├── *.svg                    logos and icons
│   └── fonts/
├── mobile/                      the Expo app (AI-generated)
│   ├── src/
│   │   ├── app/                 screens (Expo Router): (tabs)/ home and profile, g/[slug] a tab,
│   │   │                        new, login, friends, activity
│   │   ├── components/          ui, sheets, people, who
│   │   └── lib/                 api, auth, theme
│   ├── assets/                  icon, splash, fonts
│   ├── app.json, eas.json       Expo and EAS build config
│   └── package.json
├── docs/screenshots/            the pictures in this README
├── .github/workflows/tests.yml  runs the tests with uv on every push and pull request
├── compose.yaml                 db and api: the one-command setup
├── .dockerignore
└── .gitignore
```

Requests flow one way: `api/routes/` call `services/`, which use `db` and `core/`. `core/` imports none of the layers above it.
