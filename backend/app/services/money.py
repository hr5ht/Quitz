"""Money math. All amounts are integer paise, never floats."""


def split_equal(amount, member_ids):
    """Split amount across members; leftover paise go to the first members in order."""
    base, extra = divmod(amount, len(member_ids))
    return {m: base + (1 if i < extra else 0) for i, m in enumerate(member_ids)}


def split_shares(amount, weights):
    """Split amount by {member: whole shares}, e.g. nights stayed; leftover paise go to the first members in id order,
    so one share each is exactly split_equal()."""
    total = sum(weights.values())
    shares = {m: amount * weights[m] // total for m in sorted(weights)}
    extra = amount - sum(shares.values())  # always fewer paise than members
    return {m: s + (i < extra) for i, (m, s) in enumerate(shares.items())}


def balances(members, expenses):
    """members: [id]; expenses: [(paid_by, amount, {member_id: share})]. + is owed money."""
    bal = {m: 0 for m in members}
    for paid_by, amount, shares in expenses:
        bal[paid_by] += amount
        for m, s in shares.items():
            bal[m] -= s
    return bal


def settle(bal):
    """Simplify debts: exact matches first (one payment clears two people), then the
    largest debtor pays the largest creditor. At most n-1 payments.
    ponytail: the true minimum is NP-hard (subset sums); this is the standard heuristic."""
    owed = {n: b for n, b in bal.items() if b > 0}
    owing = {n: -b for n, b in bal.items() if b < 0}
    payments = []
    for d, amt in list(owing.items()):
        c = next((c for c, due in owed.items() if due == amt), None)
        if c is not None:
            payments.append((d, c, amt))
            del owing[d], owed[c]
    creditors = sorted([(b, n) for n, b in owed.items()], reverse=True)
    debtors = sorted([(b, n) for n, b in owing.items()], reverse=True)
    i, j = 0, 0
    while i < len(debtors) and j < len(creditors):
        owe, d = debtors[i]
        due, c = creditors[j]
        amt = min(owe, due)
        payments.append((d, c, amt))
        debtors[i] = (owe - amt, d)
        creditors[j] = (due - amt, c)
        if debtors[i][0] == 0:
            i += 1
        if creditors[j][0] == 0:
            j += 1
    return payments
