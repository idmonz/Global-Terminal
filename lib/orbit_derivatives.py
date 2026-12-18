"""Offline derivative observation contract. No transport or strategy activation."""

from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from .orbit_provider import ProviderCapability, ProviderRightsRegistry


@dataclass(frozen=True)
class Observation:
    kind: Literal["OI", "OI_DELTA", "PREDICTED", "REALIZED"]
    value: Decimal | None
    event: int
    receipt: int
    available: int
    instrument: str = "SIM:perpetual:BTCUSDT"
    multiplier_btc: Decimal = Decimal("0.001")
    interval_s: int | None = None
    payment: int | None = None
    source: str = "synthetic-derivatives-v1"
    status: str = "OK"

    def read(self, cutoff: int):
        if self.instrument != "SIM:perpetual:BTCUSDT" or self.source != "synthetic-derivatives-v1":
            raise PermissionError("BLOCKED_RIGHTS")
        if (any(type(t) is not int or t < 0 for t in [cutoff, self.event, self.receipt, self.available])
                or not self.event <= self.receipt <= self.available
                or not isinstance(self.multiplier_btc, Decimal)
                or not self.multiplier_btc.is_finite() or self.multiplier_btc <= 0):
            raise ValueError("invalid_contract")
        if self.status not in {"OK", "LATE", "MISSING", "OUTAGE"}:
            raise ValueError("invalid_status")
        if self.available > cutoff or self.status in {"MISSING", "OUTAGE"}:
            return None
        if not isinstance(self.value, Decimal) or not self.value.is_finite():
            raise ValueError("invalid_value")
        if self.kind in ("OI", "OI_DELTA"):
            if self.interval_s is not None or self.payment is not None or (
                    self.kind == "OI" and self.value < 0):
                raise ValueError("invalid_oi")
            return self.kind, "contracts", self.value
        if (self.kind not in ("PREDICTED", "REALIZED") or type(self.interval_s) is not int
                or self.interval_s <= 0 or type(self.payment) is not int
                or (self.kind == "PREDICTED") != (self.payment > self.event)):
            raise ValueError("invalid_funding")
        return self.kind, "ratio_per_interval", self.value


@dataclass(frozen=True)
class FixtureGrant:
    """Server fixture only. Can narrow the static registry but never expand it."""

    expires: int
    purposes: frozenset[str]
    revoked: bool = False

    def require(self, source: ProviderCapability, purpose: str, now: int):
        if self.revoked or type(now) is not int or not 0 <= now < self.expires or purpose not in self.purposes:
            raise PermissionError("BLOCKED_RIGHTS")
        return ProviderRightsRegistry().require(source, [purpose])
