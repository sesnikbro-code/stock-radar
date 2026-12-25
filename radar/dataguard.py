"""Price data that cannot be right, fixed before anything is computed from it.

Free price feeds sometimes send one wrong number: an open or a low far away from every other price that day, or a
single close that jumps and comes straight back the next day. One such number can 'hit' a stop that the market never
reached (the paper portfolio sold BBD 31% below its entry on one) or create a breakout that never happened.
Real moves are kept: a gap down that stays down, or a crash that does not come back the next day, is left alone."""
from __future__ import annotations

import logging

import numpy as np
import pandas as pd

log = logging.getLogger("radar.dataguard")


def clean_price_glitches(panel: dict[str, pd.DataFrame], jump: float = 0.4, back: float = 0.15,
                         far: float = 0.25) -> tuple[dict[str, pd.DataFrame], dict]:
    """Returns the cleaned panel and how many prices were fixed, by kind.

    - a close that moved more than `jump` (40%) and was back within `back` (15%) of the day before on the next day:
      that whole day becomes a flat day at the previous close
    - an open more than `far` (25%) away from both the previous close and the same day's close: the open becomes the
      close of that day
    - a low (high) more than `far` below (above) the day's open, close and the previous close: it becomes the lower
      (higher) of the open and close"""
    if not panel or "Close" not in panel:
        return panel, {}
    C = panel["Close"].astype(float)
    O = panel.get("Open", C).astype(float).copy()
    H = panel.get("High", C).astype(float).copy()
    L = panel.get("Low", C).astype(float).copy()
    prev, nxt = C.shift(1), C.shift(-1)
    r1, r2 = C / prev - 1, nxt / prev - 1
    spike = ((r1.abs() > jump) & (r2.abs() <= back)).fillna(False)
    C = C.mask(spike, prev)
    O, H, L = O.mask(spike, prev), H.mask(spike, prev), L.mask(spike, prev)
    prev = C.shift(1)
    bad_open = (((O / prev - 1).abs() > far) & ((O / C - 1).abs() > far)).fillna(False)
    O = O.mask(bad_open, C)
    body_lo = np.fmin(np.fmin(O, C), prev.fillna(C))
    body_hi = np.fmax(np.fmax(O, C), prev.fillna(C))
    bad_low = (L < body_lo * (1 - far)).fillna(False)
    bad_high = (H > body_hi * (1 + far)).fillna(False)
    L = L.mask(bad_low, np.fmin(O, C))
    H = H.mask(bad_high, np.fmax(O, C))
    counts = {"spike": int(spike.to_numpy().sum()), "open": int(bad_open.to_numpy().sum()),
              "low": int(bad_low.to_numpy().sum()), "high": int(bad_high.to_numpy().sum())}
    if any(counts.values()):
        fixed = (spike | bad_open | bad_low | bad_high)
        names = [c for c in fixed.columns if fixed[c].any()][:12]
        log.info("תוקנו מחירים שגויים: %s (למשל %s)", counts, ", ".join(names))
    out = dict(panel)
    out.update(Close=C, Open=O, High=H, Low=L)
    return out, counts


def finished_days(panel: dict[str, pd.DataFrame], last, min_share: float = 0.7, names: list[str] | None = None) -> tuple[dict, dict]:
    """Keeps only finished trading days that arrived for (almost) all stocks.

    - days after `last` (the last finished session) are dropped: a scan that starts while the market is open would
      otherwise take the half-finished day as if it were closed
    - a last day that is missing for more than 30% of the stocks is dropped too: on 16/12 and 23/12 Yahoo sent it for
      20 and 7 stocks only, and the scan 'chose' from those. The day before is used and the scan is marked partial.
    names: the stocks to count. The missing day is asked again for the traded stocks only, so counting all 6,000 (most
    of the rest hardly trade and are filtered out anyway) would throw away a day that is complete for the scan."""
    C = panel["Close"]
    info = {"expected": str(last)[:10], "unfinished": 0, "missing": 0, "bar_date": None}
    if C.empty:
        return panel, info
    cut = pd.Timestamp(str(last)[:10])
    days = C.index.normalize()
    keep = days <= cut
    info["unfinished"] = int((~keep).sum())
    cols = [c for c in (names or []) if c in C.columns]
    n = (C[cols] if len(cols) >= 20 else C).notna().sum(axis=1).to_numpy()
    end = int(keep.sum())
    while end > 30:
        typical = float(np.median(n[max(0, end - 12):end - 1]))
        if n[end - 1] >= min_share * typical:
            break
        end -= 1
        info["missing"] += 1
    if end < len(C):
        idx = C.index[:end]
        panel = {k: v.loc[v.index.isin(idx)] if isinstance(v, pd.DataFrame) else v for k, v in panel.items()}
    info["bar_date"] = panel["Close"].index[-1].date().isoformat()
    return panel, info


def traded_names(panel: dict[str, pd.DataFrame], day, min_dollar: float = 0.0) -> list[str]:
    """Stocks with a price on the trading day before `day` and an average turnover of at least `min_dollar` a day."""
    C = panel["Close"]
    before = C.index[C.index.normalize() < pd.Timestamp(str(day)[:10])]
    if not len(before):
        return []
    ok = C.loc[before[-1]].notna()
    if min_dollar and "Volume" in panel:
        ok &= (C.loc[before[-20:]] * panel["Volume"].reindex(before[-20:])).mean().reindex(ok.index).fillna(0) >= min_dollar
    return [t for t in C.columns if bool(ok.get(t, False))]


def missing_last_day(panel: dict[str, pd.DataFrame], day, min_dollar: float = 0.0) -> list[str]:
    """Stocks that traded the day before `day` and have no price for `day` itself (optionally only liquid ones)."""
    C = panel["Close"]
    now = C.loc[C.index.normalize() == pd.Timestamp(str(day)[:10])]
    has = now.notna().any() if len(now) else pd.Series(False, index=C.columns)
    return [t for t in traded_names(panel, day, min_dollar) if not bool(has.get(t, False))]
