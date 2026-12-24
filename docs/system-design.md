# quitz: system design

How quitz works today, and the design it should grow into. For anyone working on the code.

## What it has to get right

1. **Money adds up to the paisa.** Amounts are whole paise, never decimals.
2. **Joining is quick.** A friend can open a quick tab from a link, without an account or the app.
3. **Only the right people see and change a split.** Who that is depends on the kind of split.
4. **It works with a bad signal.** Expenses added offline arrive later, once each.

## The system today

```mermaid
flowchart LR
  subgraph Clients
    W["Website<br/>plain HTML, CSS, JS"]
    M["App<br/>Expo, React Native"]
  end
  subgraph Vercel["Vercel (Singapore)"]
    A["FastAPI<br/>pages, API, sign-in proxy"]
    C["Daily cleanup, 03:00 UTC"]
  end
  P[("Postgres<br/>Neon")]
  N["Neon Auth<br/>passwords, sessions"]
  R["Resend<br/>emails"]
  T["Turnstile<br/>bot check"]
  U["UPI app"]
  W --> A
  M --> A
  C --> A
  A --> P
  A --> N
  A --> R
  A --> T
  M -. "payment link" .-> U
  W -. "payment link" .-> U
```

There is one backend, and both clients use the same API. quitz never touches money: it opens a UPI app with the amount filled in, and the payer then marks the payment as done.

## Three kinds of split

| | Quick tab | Trip | Group |
|---|---|---|---|
| For | One bill or evening | A journey with dates | A flat, couple or team |
| How people get in | Link, or a code in the app | Added by someone in it, as a friend or by email | Added by someone in it, as a friend or by email |
| Who can open it | Anyone with the link | Its members, signed in | Its members, signed in |
| Who you are | You pick your name on each phone | Your account | Your account |
| UPI IDs | Typed in the tab | From each person's profile | From each person's profile |
| Open for | 48 hours | Until 7 days after the last day | No end date |
| After that | Read-only for 1 day, then deleted | Read-only for 1 day, then deleted | Read-only for 1 day once its owner deletes it |
| Works offline | Yes | Yes | No |

A trip or group has no code and never shows its link, and the link alone opens nothing.

There is one exception: a single trip from before this rule still opens from its link, with a picked name, until it closes on 19 January 2027 (`OPEN_TRIP` in `config.py`). Trips can't be made while accounts are switched off, as they are on the live site today.

## Data

```mermaid
erDiagram
  USERS ||--o{ MEMBERS : "is"
  USERS ||--o{ FRIENDS : "asks"
  SPLITS ||--|{ MEMBERS : "has"
  SPLITS ||--o{ EXPENSES : "has"
  SPLITS ||--o{ ACTIVITY : "logs"
  MEMBERS ||--o{ EXPENSES : "paid"
  EXPENSES ||--|{ SHARES : "divided into"
  MEMBERS ||--o{ SHARES : "owes"
  SPLITS {
    text slug "128-bit random, in the link"
    text code "6 characters, quick tabs only"
    text owner_user_id "set means members only"
    text ends_on "set means trip"
    bigint expires_at
  }
  MEMBERS {
    text name
    text user_id "the account, if any"
    text invite_email "a place saved for someone"
    text upi_id "encrypted"
  }
  EXPENSES {
    bigint amount_paise
    text kind "expense or payment"
    text client_id "makes a second send harmless"
    int version "stops one edit overwriting another"
  }
  SHARES {
    bigint share_paise
    int weight
  }
```

Balances are never stored. They are worked out from the expenses on each read, so they can't drift from them. A payment is a row in `expenses`, from the payer to one person.

## How the main things work

### Opening a split

```mermaid
flowchart TD
  O["Open a split"] --> K{"Which kind?"}
  K -- "Trip or group" --> A{"Signed in?"}
  A -- No --> L["Asked to sign in"]
  A -- Yes --> G{"Is your account a member?"}
  G -- Yes --> IN["You're in"]
  G -- No --> X["Not found"]
  K -- "Quick tab" --> S{"Picked a name on this phone?"}
  S -- Yes --> IN
  S -- No --> Q["Which one is you?"]
  Q --> IN
```

### Adding an expense

```mermaid
sequenceDiagram
  participant P as Phone
  participant A as API
  participant D as Postgres
  P->>P: Give the expense its own client_id
  alt Signal
    P->>A: POST expense
    A->>A: Work out shares in paise
    A->>D: Save expense, shares and activity together
    A-->>P: Saved
  else No signal
    P->>P: Queue it and count it in the balances
    Note over P,A: Signal comes back
    P->>A: POST with the same client_id
    A->>D: Save it, or return the one already saved
  end
```

Other people see the change within 15 seconds, because every open screen asks that often. It sends the version it already has, and usually gets back only "same".

### Settling up

1. Add up each person's balance: what they paid minus their shares.
2. Match people who owe exactly what someone else is owed. One payment clears both.
3. Then the person who owes most pays the person owed most, until nobody owes anything.

This takes at most one payment fewer than there are people. The server, website and app each have a copy of this logic, and a test checks that all three give the same answer.

### Signing in

Neon Auth keeps the passwords. The API forwards sign-in requests to it so the session cookie belongs to quitz.tech. The client swaps that session for a short-lived token, and the API checks the token's signature on each request. It also refuses an account whose email isn't confirmed, because invites and saved places go by email.

## Where the design should go

The money logic, the offline queue and the single backend are sound and should stay. The database now holds its own rules (one place per account, indexes, numbered migrations). These parts should still change.

### 1. One answer to "what may this person do here?"

Trips and groups already follow the table below. Quick tabs still combine a link, a code, a picked name and a password, and each route does it in its own way. Replace that with one function that every route calls:

`access(split, request)` returns the member, their role (`viewer`, `member` or `admin`) and how sure we are of who they are (`account`, `password` or `picked`).

| Action | Quick tab | Trip and group |
|---|---|---|
| See it | Anyone with the link | Members |
| Add or edit an expense | Anyone who picked a name | Members |
| Change a UPI ID | The phone that set it | That person, in their profile (done) |
| Remove people, delete it | The phone that created it | The owner's account |

For quick tabs, "the phone that created it" needs a secret given to that phone at creation. Today a tab without a password has no such secret.

### 2. Say what kind a split is

Add a `kind` column with `quick`, `trip` or `group`. Today it is guessed from which other columns are empty.

### 3. Test what ships

Run the tests on Postgres, which is what production uses, and check the app's types and lint on every push.
