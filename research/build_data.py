"""Research data: 16 years of daily prices for every listed company, SEC fundamentals (XBRL frames) and earnings dates.
Written to rdata/ (kept in the Actions cache, never committed)."""
from __future__ import annotations

import json
import logging
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

from radar.net import Http
from radar.settings import load_settings
from radar.sources import get_sources, sec

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
log = logging.getLogger("research")
logging.getLogger("yfinance").setLevel(logging.CRITICAL)
OUT = Path("rdata")
START = "2010-06-01"
EXTRA = ["SPY", "IWM", "QQQ", "MDY", "RSP", "IJR", "MTUM", "QUAL", "USMV", "SPLV", "SPMO", "BIL"]


def download(yf, tickers, chunk=120):
    frames, failed = {f: [] for f in ("Open", "High", "Low", "Close", "Adj Close", "Volume", "Stock Splits")}, []
    for i in range(0, len(tickers), chunk):
        batch = tickers[i:i + chunk]
        ok = False
        for attempt in range(3):
            try:
                df = yf.download(batch, start=START, interval="1d", auto_adjust=False, actions=True, group_by="column",
                                 threads=True, progress=False)
                if df is not None and len(df):
                    ok = True
                    break
            except Exception as e:  # noqa: BLE001
                log.warning("chunk %d failed (%d): %s", i, attempt, e)
            time.sleep(8 * (attempt + 1))
        if not ok:
            failed += batch
            continue
        df.index = pd.to_datetime(df.index).tz_localize(None) if getattr(df.index, "tz", None) else pd.to_datetime(df.index)
        c = df["Close"]
        got = [t for t in batch if t in c.columns and c[t].notna().sum() > 20]
        failed += [t for t in batch if t not in got]
        for f in frames:
            if f in df.columns.get_level_values(0):
                frames[f].append(df[f].reindex(columns=got).astype("float32"))
        if (i // chunk) % 5 == 0:
            log.info("prices %d/%d, got %d, missing %d", i + len(batch), len(tickers),
                     sum(x.shape[1] for x in frames["Close"]), len(failed))
    return {f: (pd.concat(v, axis=1) if v else pd.DataFrame()) for f, v in frames.items()}, failed


def main():
    import yfinance as yf
    OUT.mkdir(exist_ok=True)
    s = load_settings()
    src = get_sources(s)
    uni = src.universe()
    log.info("universe %d", len(uni))
    meta = pd.DataFrame(uni)
    tickers = sorted(set(meta["ticker"]) | set(EXTRA))
    t0 = time.time()
    P, failed = download(yf, tickers)
    log.info("first pass: %d columns, %d missing, %.0f min", P["Close"].shape[1], len(failed), (time.time() - t0) / 60)
    if failed:
        P2, failed2 = download(yf, sorted(set(failed)), chunk=40)
        for f in P:
            if len(P2[f].columns):
                P[f] = pd.concat([P[f], P2[f]], axis=1)
        log.info("second pass: %d columns, still missing %d", P["Close"].shape[1], len(failed2))
    idx = P["Close"].index.union(P["Close"].index).sort_values()
    spy = P["Close"]["SPY"].dropna().index
    idx = idx[idx.isin(spy)]
    cols = [c for c in P["Close"].columns if P["Close"][c].reindex(idx).notna().sum() > 60]
    for f in P:
        P[f] = P[f].loc[:, ~P[f].columns.duplicated()].reindex(index=idx, columns=cols)
    adj = (P["Adj Close"] / P["Close"]).astype("float32")
    spl = P["Stock Splits"].fillna(0).replace(0, 1.0).astype("float64")
    later = spl[::-1].cumprod()[::-1].shift(-1).fillna(1.0)      # product of the splits after each day
    raw_close = (P["Close"].astype("float64") * later).astype("float32")
    out = {"C": P["Close"] * adj, "O": P["Open"] * adj, "H": P["High"] * adj, "L": P["Low"] * adj,
           "V": P["Volume"], "CS": P["Close"], "RAW": raw_close, "SPLF": later.astype("float32")}
    np.save(OUT / "dates.npy", idx.values.astype("datetime64[D]"))
    (OUT / "tickers.json").write_text(json.dumps(cols))
    meta.to_json(OUT / "meta.json", orient="records")
    for k, v in out.items():
        np.save(OUT / f"{k}.npy", v.to_numpy(dtype="float32"))
    log.info("saved prices %s, %.0f min", v.shape, (time.time() - t0) / 60)

    # ---------------------------------------------------------------- fundamentals
    http = Http(Path("/tmp/research_http"), s.user_agent, timeout=60)
    this_year = date.today().year
    dur = ["NetIncomeLoss", "Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet",
           "GrossProfit", "CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold", "OperatingIncomeLoss",
           "NetCashProvidedByUsedInOperatingActivities", "ResearchAndDevelopmentExpense",
           "PaymentsToAcquirePropertyPlantAndEquipment"]
    inst = ["Assets", "StockholdersEquity", "LongTermDebt", "CashAndCashEquivalentsAtCarryingValue"]
    jobs = []
    for y in range(2009, this_year + 1):
        for c in dur:
            jobs.append(("us-gaap", c, "USD", f"CY{y}"))
            if c not in ("NetCashProvidedByUsedInOperatingActivities", "PaymentsToAcquirePropertyPlantAndEquipment"):
                jobs += [("us-gaap", c, "USD", f"CY{y}Q{q}") for q in (1, 2, 3, 4)]
        for c in inst:
            jobs += [("us-gaap", c, "USD", f"CY{y}Q{q}I") for q in (1, 2, 3, 4)]
        jobs += [("dei", "EntityCommonStockSharesOutstanding", "shares", f"CY{y}Q{q}I") for q in (1, 2, 3, 4)]
        jobs += [("us-gaap", "CommonStockSharesOutstanding", "shares", f"CY{y}Q{q}I") for q in (1, 2, 3, 4)]
        jobs += [("us-gaap", "WeightedAverageNumberOfDilutedSharesOutstanding", "shares", f"CY{y}Q{q}") for q in (1, 2, 3, 4)]
    ciks = {int(c) for c in meta["cik"].dropna()}
    rows, n_ok = [], 0

    def frame(job):
        tax, c, unit, per = job
        try:
            d = http.get(f"https://data.sec.gov/api/xbrl/frames/{tax}/{c}/{unit}/{per}.json", as_json=True, retries=4)
        except Exception as e:  # noqa: BLE001
            log.debug("frame %s %s: %s", c, per, e)
            return None
        if not d:
            return None
        df = pd.DataFrame(d.get("data") or [])
        if df.empty:
            return None
        df = df[df["cik"].isin(ciks)]
        keep = df[["cik", "end", "val", "accn"]].copy()
        keep["start"] = df["start"] if "start" in df else None
        keep["concept"], keep["period"] = c, per
        return keep

    with ThreadPoolExecutor(6) as ex:
        for i, r in enumerate(ex.map(frame, jobs), 1):
            if r is not None:
                rows.append(r)
                n_ok += 1
            if i % 200 == 0:
                log.info("frames %d/%d (%d with data)", i, len(jobs), n_ok)
    F = pd.concat(rows, ignore_index=True)
    F["val"] = pd.to_numeric(F["val"], errors="coerce")
    F.to_parquet(OUT / "frames.parquet", index=False)
    log.info("fundamentals: %d facts, %d companies, %.0f min", len(F), F["cik"].nunique(), (time.time() - t0) / 60)

    # ---------------------------------------------------------------- industry codes and earnings dates
    dv = (P["Close"] * P["Volume"]).rolling(20, min_periods=15).mean()
    liquid = dv.max() >= 3e6
    names = [t for t in cols if bool(liquid.get(t, False))]
    cik_of = {r["ticker"]: r["cik"] for r in uni if r.get("cik")}
    since = date(2010, 9, 1)

    def info(t):
        cik = cik_of.get(t)
        if not cik:
            return t, None, None
        try:
            return t, sec.company_sic(http, int(cik), ttl=86400), sec.earnings_filing_dates(http, int(cik), since, ttl=86400)
        except Exception as e:  # noqa: BLE001
            log.debug("submissions %s: %s", t, e)
            return t, None, None

    sic, ev = {}, {}
    with ThreadPoolExecutor(6) as ex:
        for i, (t, s_, e_) in enumerate(ex.map(info, names), 1):
            if s_:
                sic[t] = s_
            if e_:
                ev[t] = [d.isoformat() for d in e_]
            if i % 500 == 0:
                log.info("submissions %d/%d, %.0f min", i, len(names), (time.time() - t0) / 60)
    (OUT / "sic.json").write_text(json.dumps(sic))
    (OUT / "earnings.json").write_text(json.dumps(ev))
    summary = {"tickers": len(cols), "days": len(idx), "first": str(idx[0].date()), "last": str(idx[-1].date()),
               "missing": len(failed), "liquid": len(names), "sic": len(sic), "earnings": len(ev),
               "facts": int(len(F)), "minutes": round((time.time() - t0) / 60, 1),
               "facts_by_concept": F["concept"].value_counts().to_dict()}
    Path("results").mkdir(exist_ok=True)
    Path("results/data_summary.json").write_text(json.dumps(summary, indent=1))
    log.info("%s", summary)


if __name__ == "__main__":
    sys.exit(main())
