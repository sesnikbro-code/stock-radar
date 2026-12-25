"""The US stock market's clock: trading days, holidays, early closes and the last finished session.
Standard library only, so the cloud can use it before the packages are installed (ci/need_scan.py).

Why it exists: GitHub starts scheduled runs hours late. A scan that started in the middle of the trading day took the
half-finished day as if it were closed, and a scan is worth running only once per finished session."""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache

SETTLE_MIN = 20     # minutes after the closing bell until the closing prices are final


def _nth(year: int, month: int, weekday: int, n: int) -> date:
    """The n-th given weekday of a month (n=-1: the last one). Monday = 0."""
    if n > 0:
        d = date(year, month, 1)
        return d + timedelta(days=(weekday - d.weekday()) % 7 + 7 * (n - 1))
    d = date(year + month // 12, month % 12 + 1, 1) - timedelta(days=1)
    return d - timedelta(days=(d.weekday() - weekday) % 7)


def _easter(y: int) -> date:
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    g = (b - (b + 8) // 25 + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    m = (32 + 2 * e + 2 * i - h - k) % 7
    n = (a + 11 * h + 22 * m) // 451
    mo, da = divmod(h + m - 7 * n + 114, 31)
    return date(y, mo, da + 1)


@lru_cache(maxsize=None)
def holidays(year: int) -> frozenset:
    """Full-day NYSE holidays. New Year's Day on a Saturday is not moved to Friday."""
    def obs(d: date) -> date:
        return d - timedelta(days=1) if d.weekday() == 5 else d + timedelta(days=1) if d.weekday() == 6 else d
    out = {_nth(year, 1, 0, 3), _nth(year, 2, 0, 3), _easter(year) - timedelta(days=2), _nth(year, 5, 0, -1),
           obs(date(year, 7, 4)), _nth(year, 9, 0, 1), _nth(year, 11, 3, 4), obs(date(year, 12, 25))}
    ny = date(year, 1, 1)
    if ny.weekday() != 5:
        out.add(obs(ny))
    if year >= 2022:
        out.add(obs(date(year, 6, 19)))
    return frozenset(out)


def is_trading_day(d: date) -> bool:
    return d.weekday() < 5 and d not in holidays(d.year)


def close_at(d: date) -> time:
    """Closing bell in New York: 13:00 on the day after Thanksgiving, Christmas Eve and July 3rd, else 16:00."""
    early = {_nth(d.year, 11, 3, 4) + timedelta(days=1), date(d.year, 12, 24), date(d.year, 7, 3)}
    return time(13, 0) if d in early else time(16, 0)


def to_ny(now: datetime) -> datetime:
    """New York wall-clock time (naive). Daylight saving: second Sunday of March to first Sunday of November, 2:00."""
    u = now.astimezone(timezone.utc).replace(tzinfo=None) if now.tzinfo else now
    start = datetime.combine(_nth(u.year, 3, 6, 2), time(7, 0))
    end = datetime.combine(_nth(u.year, 11, 6, 1), time(6, 0))
    return u - timedelta(hours=4 if start <= u < end else 5)


def prev_trading_day(d: date) -> date:
    d -= timedelta(days=1)
    while not is_trading_day(d):
        d -= timedelta(days=1)
    return d


def last_session(now: datetime | None = None, settle_min: int = SETTLE_MIN) -> date:
    """The last trading day whose closing prices are already final."""
    ny = to_ny(now or datetime.now(timezone.utc))
    d = ny.date()
    if is_trading_day(d) and ny >= datetime.combine(d, close_at(d)) + timedelta(minutes=settle_min):
        return d
    return prev_trading_day(d)


def is_open(now: datetime | None = None) -> bool:
    ny = to_ny(now or datetime.now(timezone.utc))
    return is_trading_day(ny.date()) and time(9, 30) <= ny.time() < close_at(ny.date())
