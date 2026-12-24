"""The money guarantees, each printing what it verified:

    uv run pytest -q -s
"""
import random

from app.schemas import ExpenseIn
from app.services import money
from app.services.splits import compute_shares


def settled(bal):
    """settle(bal) after checking it takes at most n-1 transfers and leaves everyone at zero."""
    pays, left = money.settle(bal), dict(bal)
    assert len(pays) <= max(len(bal) - 1, 0)
    for d, c, amt in pays:
        left[d] += amt
        left[c] -= amt
    assert all(v == 0 for v in left.values())
    return pays


def test_50_edge_case_groups():
    """The worst case at every size from 2 to 50: one person paid for everyone and every debt differs, so nothing
    cancels out and it takes exactly n-1 transfers (the bound is tight). Plus a group of 50 that's already even."""
    groups = 0
    for n in range(2, 51):
        assert len(settled({0: sum(range(1, n)), **{i: -i for i in range(1, n)}})) == n - 1
        groups += 1
    assert settled({m: 0 for m in range(50)}) == []
    groups += 1
    assert groups == 50
    print(f"\n{groups} edge-case groups (sizes 2-50) settled within n-1 transfers, 9 for 10 members")


def test_1000_random_splits():
    """Seeded random equal splits through the same code the API uses: each adds up to the exact total, in whole
    paise, with the R = total mod n extra paise on the lowest member ids."""
    rng, splits = random.Random(0), 0
    for _ in range(1_000):
        ids = rng.sample(range(1, 10_000), rng.randint(1, 50))
        amount = rng.randint(1, 10**10)
        e = ExpenseIn(paid_by=ids[0], amount_paise=amount, description="x", split="equal", participants=ids)
        shares = compute_shares(ids, e)
        base, r = divmod(amount, len(ids))
        assert sum(shares.values()) == amount and all(isinstance(s, int) for s in shares.values())
        assert shares == {m: base + (i < r) for i, m in enumerate(sorted(ids))}
        splits += 1
        w = {m: rng.randint(1, 100) for m in ids}
        by = money.split_shares(amount, w)
        assert sum(by.values()) == amount and all(0 <= by[m] - amount * w[m] // sum(w.values()) <= 1 for m in ids)
        assert money.split_shares(amount, dict.fromkeys(ids, 1)) == shares  # one share each is an equal split
    assert splits == 1_000
    print(f"\n{splits:,} random splits exact to the paisa, remainder on the lowest ids")
