from decimal import Decimal
from dataclasses import replace
import pytest

from lib.orbit_derivatives import Observation, FixtureGrant, ProviderCapability


def test_grant_never_expands_static_registry():
    cap = ProviderCapability()
    g = FixtureGrant(20, frozenset(["display", "commercial"]))
    assert g.require(cap, "display", 19)["owner_status"] == "fixture_only"
    for grant, source, purpose, now in [
        (g, cap, "display", 20), (g, cap, "commercial", 1),
        (replace(g, revoked=True), cap, "display", 2), (g, cap, "access", 2),
        (g, replace(cap, source="venue"), "display", 2),
    ]:
        with pytest.raises(PermissionError):
            grant.require(source, purpose, now)


def test_derivative_observation_has_no_implicit_conversion_or_future():
    x = Observation("OI", Decimal("3"), 2, 3, 4)
    assert x.read(3) is None and x.read(4) == ("OI", "contracts", Decimal(3))
    assert replace(x, status="OUTAGE").read(9) is None
    f = replace(x, kind="PREDICTED", interval_s=28800, payment=8)
    assert f.read(5)[0] == "PREDICTED"
    for row in (replace(x, multiplier_btc=None), replace(x, value=Decimal(-1)),
                replace(f, kind="REALIZED"), replace(f, receipt=6)):
        with pytest.raises(ValueError):
            row.read(4)
    with pytest.raises(PermissionError):
        replace(x, source="external").read(8)
