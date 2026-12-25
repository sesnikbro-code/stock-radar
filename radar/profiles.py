"""What is already known about a company: name, sector, industry, country and value.

On some runs Yahoo refuses the company details for the whole run (it depends on the address of the cloud machine). Without
sectors the list may fill up from one industry, and the radar screen has no directions. So every good answer is kept in the
journal, and a run without one uses the last known details. The first time, the memory is filled from the app's saved daily
files. A company never seen before gets its sector from the SEC industry code (SIC).
"""
from __future__ import annotations

import json
import logging
import re
from datetime import date
from pathlib import Path

from .util import INDUSTRY_HE, SECTOR_HE, num

log = logging.getLogger("radar")

VALUE_DAYS = 45        # an older company value is not used: it may have changed a lot
FIELDS = ("name", "sector", "industry", "country", "market_cap", "updated")

# SEC industry codes -> the sector names Yahoo uses. (first code, last code, sector); the first match wins.
SIC_SECTORS = [
    (100, 999, "Consumer Defensive"), (1000, 1099, "Basic Materials"), (1200, 1399, "Energy"), (1400, 1499, "Basic Materials"),
    (1520, 1531, "Consumer Cyclical"), (1500, 1799, "Industrials"), (2000, 2199, "Consumer Defensive"),
    (2200, 2399, "Consumer Cyclical"), (2430, 2439, "Industrials"), (2450, 2459, "Consumer Cyclical"), (2400, 2499, "Basic Materials"),
    (2500, 2599, "Consumer Cyclical"), (2600, 2629, "Basic Materials"), (2630, 2699, "Consumer Cyclical"),
    (2700, 2749, "Communication Services"), (2750, 2799, "Industrials"), (2830, 2836, "Healthcare"), (2840, 2844, "Consumer Defensive"),
    (2800, 2899, "Basic Materials"), (2900, 2949, "Energy"), (2950, 2999, "Basic Materials"), (3011, 3029, "Consumer Cyclical"),
    (3000, 3099, "Industrials"), (3100, 3199, "Consumer Cyclical"), (3200, 3399, "Basic Materials"), (3533, 3533, "Energy"), (3400, 3558, "Industrials"),
    (3559, 3559, "Technology"), (3570, 3579, "Technology"), (3560, 3629, "Industrials"), (3630, 3639, "Consumer Cyclical"),
    (3640, 3649, "Industrials"), (3650, 3679, "Technology"), (3680, 3699, "Industrials"), (3710, 3719, "Consumer Cyclical"),
    (3720, 3749, "Industrials"), (3750, 3759, "Consumer Cyclical"), (3760, 3789, "Industrials"), (3790, 3799, "Consumer Cyclical"),
    (3812, 3812, "Industrials"), (3826, 3826, "Healthcare"), (3820, 3829, "Technology"), (3840, 3859, "Healthcare"),
    (3860, 3869, "Technology"), (3870, 3999, "Consumer Cyclical"), (4600, 4699, "Energy"), (4700, 4729, "Consumer Cyclical"),
    (4000, 4799, "Industrials"), (4800, 4899, "Communication Services"), (4950, 4959, "Industrials"), (4922, 4923, "Energy"), (4900, 4999, "Utilities"),
    (5045, 5045, "Technology"), (5047, 5047, "Healthcare"), (5065, 5065, "Technology"), (5000, 5099, "Industrials"),
    (5122, 5122, "Healthcare"), (5130, 5139, "Consumer Cyclical"), (5160, 5169, "Basic Materials"), (5170, 5179, "Energy"),
    (5100, 5199, "Consumer Defensive"), (5331, 5399, "Consumer Defensive"), (5400, 5499, "Consumer Defensive"), (5912, 5912, "Healthcare"),
    (5200, 5999, "Consumer Cyclical"), (6324, 6324, "Healthcare"), (6500, 6599, "Real Estate"), (6798, 6798, "Real Estate"),
    (6792, 6792, "Energy"), (6000, 6799, "Financial Services"), (7310, 7319, "Communication Services"), (7370, 7379, "Technology"),
    (7320, 7369, "Industrials"), (7380, 7399, "Industrials"), (7500, 7699, "Industrials"), (7800, 7899, "Communication Services"),
    (7000, 7999, "Consumer Cyclical"), (8731, 8734, "Healthcare"), (8000, 8099, "Healthcare"), (8200, 8299, "Consumer Defensive"),
    (8100, 8999, "Industrials"),
]


def sic_sector(sic) -> str:
    code = num(sic)
    if not code:
        return ""
    return next((s for lo, hi, s in SIC_SECTORS if lo <= code <= hi), "")


def clean_name(name: str | None) -> str:
    """SEC titles look like 'Viridian Therapeutics, Inc.\\DE' or 'MANHATTAN ASSOCIATES INC'."""
    s = re.sub(r"\s*[\\/][A-Z]{2,3}[\\/]?\s*$", "", str(name or "").strip())
    shout = s == s.upper()
    keep = {"USA", "US", "II", "III", "PLC", "AG", "NV", "SA", "SE", "LP", "LLC", "REIT", "ETF"}
    fix = lambda w: w if "&" in w or w.strip(".,") in keep or not (shout or len(w) > 4) or w != w.upper() or "/" in w else w.capitalize()  # noqa: E731
    return " ".join(fix(w) for w in s.split())


def from_history(folder: Path) -> dict[str, dict]:
    """The details in the app's saved daily files (they are in Hebrew there), newest day first."""
    sec = {v: k for k, v in SECTOR_HE.items()}
    ind = {}
    for k, v in INDUSTRY_HE.items():
        ind.setdefault(v, k)
    out: dict[str, dict] = {}
    for f in sorted(Path(folder).glob("20*.json"), reverse=True):
        try:
            d = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for r in d.get("results") or []:
            t, s = r.get("ticker"), r.get("sector")
            if not t or not s or t in out:
                continue
            out[t] = {"name": r.get("name"), "sector": sec.get(s, s), "industry": ind.get(r.get("industry"), r.get("industry") or ""),
                      "country": "", "market_cap": num(r.get("market_cap")), "updated": str(d.get("date") or f.stem)[:10]}
    return out


def load(journal, folder: Path | None = None) -> dict[str, dict]:
    rows = {r[0]: dict(zip(FIELDS, r[1:])) for r in journal.conn.execute(
        f"SELECT ticker, {', '.join(FIELDS)} FROM profiles")}
    if len(rows) < 200 and folder is not None and Path(folder).exists():
        seed = {t: p for t, p in from_history(folder).items() if t not in rows}
        _write(journal, seed)
        rows.update(seed)
    return rows


def _write(journal, rows: dict[str, dict]) -> None:
    journal.conn.executemany(
        f"INSERT OR REPLACE INTO profiles (ticker, {', '.join(FIELDS)}) VALUES (?,?,?,?,?,?,?)",
        [(t, *[p.get(k) for k in FIELDS]) for t, p in rows.items()])
    journal.conn.commit()


def complete(td, known: dict[str, dict], today: date) -> str | None:
    """Fills what Yahoo did not send. Returns where the sector came from: 'memory', 'sic' or None (nothing to fill)."""
    info, k = td.info, known.get(td.ticker) or {}
    if not info.get("longName") and not info.get("shortName"):
        td.name = k.get("name") or clean_name(td.name)
    if info.get("sector"):
        return None
    if k.get("sector"):
        info["sector"], info["industry"] = k["sector"], info.get("industry") or k.get("industry") or ""
        info["country"] = info.get("country") or k.get("country") or ""
        try:
            fresh = (today - date.fromisoformat(str(k.get("updated"))[:10])).days <= VALUE_DAYS
        except ValueError:
            fresh = False
        if fresh and not num(info.get("marketCap")) and num(k.get("market_cap")):
            info["marketCap"] = k["market_cap"]
        return "memory"
    s = sic_sector(getattr(td, "sic", None))
    if s:
        info["sector"] = s
        return "sic"
    return None


def remember(journal, tds, today: date) -> int:
    """Keeps the details Yahoo sent on this run."""
    rows = {td.ticker: {"name": td.name, "sector": td.info["sector"], "industry": td.info.get("industry") or "",
                        "country": td.info.get("country") or "", "market_cap": num(td.info.get("marketCap")),
                        "updated": today.isoformat()} for td in tds if td.info.get("sector")}
    _write(journal, rows)
    return len(rows)
