"""Experiment 2: which way of choosing, which universe and which exit hold up in every period.

Fixed before looking: 5 ways of choosing x 3 universes x 5 exits x 10 or 20 positions x with / without a market filter.
A single best combination is luck; what counts is the average effect of each choice over all the others, in each of the
four periods."""
from __future__ import annotations

import itertools
import json
import logging
import time
from pathlib import Path

import numpy as np
import pandas as pd

from . import engine as E
from .exp_signals import PERIODS, base_filter, groups, per, rule_calm

log = logging.getLogger("exp2")


def all_features():
    D = E.Data()
    pos = E.snapshots(D)
    f = E.price_features(D, pos)
    f.update(E.earnings_features(D, pos))
    f.update(E.fundamentals(D, pos))
    e = E.eligible(f)
    for t in ("SPY", "IWM", "QQQ", "MDY", "RSP", "IJR", "MTUM", "QUAL", "USMV", "SPLV", "SPMO", "BIL"):
        if t in D.ix:
            e[:, D.ix[t]] = False
    return D, pos, f, e


def selections(f, e):
    g = groups(f, e)
    ok = base_filter(f, e)
    with np.errstate(all="ignore"):
        ram = (E.rk(f["r12_1"] / f["vol126"], e) + E.rk(f["r6_1"] / f["vol126"], e)) / 2
        noiss = (E.rk(f["issue"], e) <= 0.8) & ~(f["cfo_ttm"] < 0)
    uni = {"all": e, "liquid": e & (E.rk(f["dv"], e) >= 0.5), "cap2b": e & (f["mcap"] >= 2e9)}
    base = {"calm": rule_calm(f, e), "mom": np.where(ok, g["mom"], np.nan), "ram": np.where(ok, ram, np.nan),
            "mom_ni": np.where(ok & noiss, g["mom"], np.nan), "ram_ni": np.where(ok & noiss, ram, np.nan)}
    return {f"{k}|{u}": np.where(m, s, np.nan) for k, s in base.items() for u, m in uni.items()}, uni


def main():
    t0 = time.time()
    D, pos, f, e = all_features()
    S, uni = selections(f, e)
    dts = D.dates
    spy_c = D.col("SPY").astype("float64")
    sma = pd.Series(spy_c).rolling(200, min_periods=200).mean().to_numpy()
    fw = {h: E.forward(D, pos, h) for h in (21, 63)}
    spy = {h: fw[h][:, D.ix["SPY"]] for h in fw}
    ew = {h: np.nanmean(np.where(e, np.clip(fw[h], -0.95, 3), np.nan), axis=1) for h in fw}
    cost = E.costs(f)
    log.info("ready %.1f min", (time.time() - t0) / 60)
    out = {"picks": {}, "port": {}}
    # what a user of the list would have seen: the 10 top names of each week
    for k, s in S.items():
        pr = -np.sort(-np.where(np.isnan(s), -np.inf, s), axis=1)
        sel = (s >= pr[:, 9][:, None]) & np.isfinite(s)
        o = {"names": float(sel.sum(1).mean()), "pool": float(np.isfinite(s).sum(1).mean())}
        for h in fw:
            y = np.where(sel, np.clip(fw[h], -0.95, 3) - cost, np.nan)
            ex = y - spy[h][:, None]
            with np.errstate(all="ignore"):
                a = np.nanmean(y, axis=1)
                hit = np.nanmean(np.where(np.isfinite(ex), ex > 0, np.nan), axis=1)
            for n, x, b in PERIODS:
                m = per(dts, pos, x, b)
                o[f"{h}_{n}"] = {"vs_all": E.nw_t((a - ew[h])[m], h // 5 + 1), "vs_spy": E.nw_t((a - spy[h])[m], h // 5 + 1),
                                 "hit": float(np.nanmean(hit[m])), "ret": float(np.nanmean(a[m]))}
        out["picks"][k] = o
    # for comparison: how often any eligible stock beats the index
    for h in fw:
        z = np.where(e & np.isfinite(fw[h]), fw[h] > spy[h][:, None], np.nan)
        out["picks"][f"any_{h}"] = {n: float(np.nanmean(np.nanmean(z, axis=1)[per(dts, pos, x, b)])) for n, x, b in PERIODS}
    exits = {"now": dict(stop_atr=2.5, target_r=3.0, max_days=63), "hold63": dict(stop_atr=5.0, max_days=63),
             "hold126": dict(stop_atr=5.0, max_days=126), "rank70w": dict(stop_atr=5.0, exit_rank=0.70),
             "rank50w": dict(stop_atr=5.0, exit_rank=0.50)}
    yr = pd.Series(dts.year)
    for (k, s), (xn, xp), slots, mk in itertools.product(S.items(), exits.items(), (10, 20), (0, 1)):
        u = uni[k.split("|")[1]]
        rk = out.setdefault("_rk", {}).get(k)
        if rk is None:
            rk = pd.DataFrame(np.where(u, np.where(np.isnan(s), -1, s), np.nan)).rank(axis=1, pct=True).to_numpy()
            out["_rk"] = {k: rk}
        rows = []
        for off in range(5):
            pp = pos + off
            pp = pp[pp < D.T - 1]
            n = len(pp)
            ok = (spy_c[pp] >= sma[pp]) if mk else np.ones(n, dtype=bool)
            eq, tr, inv = E.replay(D, {"atr": f["atr"][:n]}, s[:n], rk[:n], pp, cost[:n], slots=slots, buy_ok=ok, **xp)
            st = E.curve_stats(eq, dts, spy_c)
            st.update(trades=int(len(tr)), avg_trade=float(tr[:, 3].mean()), win=float((tr[:, 3] > 0).mean()),
                      hold=float((tr[:, 2] - tr[:, 1]).mean()), stops=float((tr[:, 4] == 1).mean()), invested=float(inv))
            # yearly growth over the index in each period
            c = pd.Series(eq, index=dts).dropna()
            b = pd.Series(spy_c, index=dts).reindex(c.index)
            for pn, x, y in PERIODS[:4]:
                q = c[(c.index >= x) & (c.index <= y)]
                if len(q) > 60:
                    w = (q.index[-1] - q.index[0]).days / 365.25
                    bb = b.reindex(q.index)
                    st["ex_" + pn] = float((q.iloc[-1] / q.iloc[0]) ** (1 / w) - (bb.iloc[-1] / bb.iloc[0]) ** (1 / w))
            rows.append(st)
        keys = [q for q in rows[0] if q not in ("years",) and rows[0][q] is not None]
        avg = {q: round(float(np.mean([r[q] for r in rows])), 4) for q in keys}
        avg["lo"], avg["hi"] = round(min(r["cagr"] for r in rows), 4), round(max(r["cagr"] for r in rows), 4)
        out["port"][f"{k}|{xn}|{slots}|{'trend' if mk else 'any'}"] = avg
    out.pop("_rk", None)
    out["spy"] = E.curve_stats(np.where(np.arange(D.T) >= pos[0], spy_c, np.nan), dts)
    Path("results/exp_methods.json").write_text(json.dumps(out))
    log.info("done %.1f min", (time.time() - t0) / 60)
