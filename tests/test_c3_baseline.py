"""Independent closed form oracle. C2 counts and trace bytes captured before any strategy edits."""

from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal, localcontext

from lib.identity_tenancy import (
    PreferenceConflict,
    SQLiteTenantPreferenceAdapter,
    local_test_context,
)
from lib.orbit_data import digest, read_dataset
from lib.orbit_strategy import KEY, TEMPLATE, Evaluator, validate_spec


def test_v1_golden_complete_replay():
    data = read_dataset()
    rows = data["instruments"]["BTCUSDT"]["series"]

    def above(tf, count, n):
        if count < n * 3:
            return None
        prices = [Decimal(v[4]) for v in rows[tf][count - 3 * n : count]]
        with localcontext() as ctx:
            ctx.prec = 60
            alpha = Decimal(2) / (n + 1)
            decay = 1 - alpha
            seed = sum(prices[:n]) / n
            ema = seed * decay ** (2 * n) + sum(
                alpha * p * decay**i for i, p in enumerate(reversed(prices[n:]))
            )
            return prices[-1] > ema

    engine = Evaluator(TEMPLATE, data)
    result = engine.replay(engine.limit)
    assert len(result) == 1440
    for i, row in enumerate(result, 1):
        expected = "UNKNOWN"
        if i // 16 >= 25 and i >= 37:
            ok = above("4h", i // 16, 8) and above("15m", i, 12) and not above("15m", i - 1, 12)
            expected = "TRUE" if ok else "FALSE"
        assert row["state"] == expected
    assert Counter(x["state"] for x in result) == {"TRUE": 75, "FALSE": 966, "UNKNOWN": 399}
    assert digest(result) == "209077ac4c9f22d786f87439d19209b81ac20824429d2789f052e65cfec0b8dc"


def test_published_strategy_race(tmp_path):
    store = SQLiteTenantPreferenceAdapter(tmp_path / "prefs.db")
    context = local_test_context("analyst-a")
    store.get(context, KEY)

    def save(symbol):
        try:
            version = validate_spec({**TEMPLATE, "symbol": symbol})
            store.save(context, KEY, {"versions": [version]}, expected_version=0)
            return 1
        except PreferenceConflict:
            return 0

    with ThreadPoolExecutor(2) as pool:
        assert sum(pool.map(save, ["ETHUSDT", "BTCUSDT"])) == 1
    assert store.get(context, KEY)["version"] == 1
