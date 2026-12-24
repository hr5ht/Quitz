"""Without signal the website and the app work out balances themselves. Their sums must be the server's, to the paisa."""
import json
import random
import shutil
import subprocess
from pathlib import Path

import pytest

from app.services import money

ROOT = Path(__file__).resolve().parents[2]
RUN = """
const fs = require("fs"), file = process.argv[1], cases = JSON.parse(fs.readFileSync(0));
(async () => {
  const m = file.endsWith(".ts") ? await import(file) : new Function(fs.readFileSync(file) + ";return { splitShares, settle, withWaiting }")();
  console.log(JSON.stringify(cases.map(({ amount, ids, weights, balances, payer }) => [
    m.splitShares(amount, ids, weights), m.settle(balances).map((p) => [p.from, p.to, p.amount_paise]),
    m.withWaiting({ members: ids.map((id) => ({ id })), balances, settlement: [], expenses: [] }, [
      { client_id: "a", paid_by: payer, amount_paise: amount, split: "shares", weights },
      { client_id: "b", paid_by: payer, amount_paise: amount, split: "equal", participants: ids, error: "refused" }]).balances])));
})();
"""


@pytest.mark.parametrize("file", ["frontend/offline.js", "mobile/src/lib/waiting.ts"])
def test_offline_sums_match_the_server(file):
    node = shutil.which("node")
    if not node or (file.endswith(".ts") and "strip" not in subprocess.run([node, "-p", "process.features.typescript"], capture_output=True, text=True).stdout):
        pytest.skip("needs node (one that runs TypeScript, for the app)")
    rng, cases = random.Random(1), []
    for _ in range(500):
        ids = sorted(rng.sample(range(1, 999), rng.randint(2, 12)))
        bal = {m: rng.randint(-9, 9) * rng.choice([1, 100, 33333]) for m in ids}  # small steps, so exact matches and ties happen
        bal[ids[0]] -= sum(bal.values())
        weights = {m: rng.randint(0, 5) for m in ids} | {ids[-1]: 1}
        cases.append({"amount": rng.randint(1, 10**9), "ids": ids, "weights": weights, "balances": bal, "payer": rng.choice(ids)})
    out = subprocess.run([node, "-e", RUN, str(ROOT / file)], input=json.dumps(cases), capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    for c, (shares, pays, after) in zip(cases, json.loads(out.stdout), strict=True):
        expect = money.split_shares(c["amount"], {m: w for m, w in c["weights"].items() if w})
        assert {int(m): s for m, s in shares.items()} == expect
        assert [tuple(p) for p in pays] == money.settle(c["balances"])
        want = money.balances(c["ids"], [(c["payer"], c["amount"], expect)])  # the refused one counts for nothing
        assert {int(m): b for m, b in after.items()} == {m: want[m] + c["balances"][m] for m in c["ids"]}
    print(f"\n{file}: 500 random tabs split and settled exactly as the server does")


def test_keypad_sums():
    node, file = shutil.which("node"), str(ROOT / "mobile/src/lib/sum.ts")
    if not node or "strip" not in subprocess.run([node, "-p", "process.features.typescript"], capture_output=True, text=True).stdout:
        pytest.skip("needs a node that runs TypeScript")
    run = """import(process.argv[1]).then((m) => console.log(JSON.stringify([
      ["3840", "1200+80×2", "500−120÷4", "10÷3", "0.1+0.2", "5+", "−", "100−200", ""].map(m.sumPaise),
      ["12.345", "007", "1.5.5", "+5", "5+×2", "123456789", "1.00000", ".5", "100+007"].map((s) => [...s].reduce(m.pressKey, "")),
      ["Dinner", "cab to airport", "Hotel", "Amber Fort tickets", "Steak", "Restaurant bill", "Business"].map(m.guessCat)])))"""
    out = subprocess.run([node, "-e", run, file], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == [
        [384000, 136000, 47000, 333, 30, 500, 0, 0, 0],
        ["12.34", "7", "1.55", "5", "5×2", "12345678", "1.00", "0.5", "100+7"],
        ["food", "travel", "stay", "activities", "other", "food", "other"]]
