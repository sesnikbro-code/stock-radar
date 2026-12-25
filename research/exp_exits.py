"""Experiment 3: is the best corner of experiment 2 a plateau or a lucky spike?

Around 'calm momentum, the more liquid half, a far emergency stop, a long holding time' every knob is moved: how far the
stop is, how long a stock is held, how calm, how near the high, what it is ranked by, and an exit when the trend breaks."""
from __future__ import annotations

import json
import logging
import time
from pathlib import Path

import numpy as np
import pandas as pd

from . import engine as E
from .exp_methods import all_features
from .exp_signals import PERIODS, base_filter, groups

log = logging.getLogger("exp3")


def calm(f, e, by, atr_max=0.6, near_min=0.5):
    ok = e & (f["up_trend"] == 1) & (E.rk(f["atr_pct"], e) <= atr_max) & (E.rk(f["dist_high"], e) >= near_min)
    return np.where(ok, by, np.nan)


def run(D, f, s, u, pos, cost, spy_c, dts, slots, rk=None, **xp):
    if rk is None:
        rk = pd.DataFrame(np.where(u, np.where(np.isnan(s), -1, s), np.nan)).rank(axis=1, pct=True).to_numpy()
    rows, curves = [], []
    for off in range(5):
        pp = pos + off
        pp = pp[pp < D.T - 1]
        n = len(pp)
        eq, tr, inv = E.replay(D, {"atr": f["atr"][:n]}, s[:n], rk[:n], pp, cost[:n], slots=slots, **xp)
        st = E.curve_stats(eq, dts, spy_c)
        t = tr[:, 3]
        st.update(trades=len(tr), avg=t.mean(), win=(t > 0).mean(), hold=(tr[:, 2] - tr[:, 1]).mean(), stops=(tr[:, 4] == 1).mean(),
                  avg_win=t[t > 0].mean() if (t > 0).any() else 0, avg_loss=t[t <= 0].mean() if (t <= 0).any() else 0)
        c = pd.Series(eq, index=dts).dropna()
        b = pd.Series(spy_c, index=dts).reindex(c.index)
        for pn, x, y in PERIODS[:4]:
            q = c[(c.index >= x) & (c.index <= y)]
            if len(q) > 60:
                w, bb = (q.index[-1] - q.index[0]).days / 365.25, b.reindex(q.index)
                st["ex_" + pn] = (q.iloc[-1] / q.iloc[0]) ** (1 / w) - (bb.iloc[-1] / bb.iloc[0]) ** (1 / w)
        rows.append(st)
        curves.append((c, b, tr))
    out = {k: round(float(np.mean([r[k] for r in rows])), 4) for k in rows[0] if k != "years" and rows[0][k] is not None}
    out["lo"], out["hi"] = round(float(min(r["cagr"] for r in rows)), 4), round(float(max(r["cagr"] for r in rows)), 4)
    out["years"] = {y: round(float(np.mean([r["years"].get(y, np.nan) for r in rows])), 4) for y in rows[0]["years"]}
    return out, curves


def main():
    t0 = time.time()
    D, pos, f, e = all_features()
    dts, spy_c, cost = D.dates, D.col("SPY").astype("float64"), E.costs(f)
    g, liq = groups(f, e), e & (E.rk(f["dv"], e) >= 0.5)
    with np.errstate(all="ignore"):
        ram = (E.rk(f["r12_1"] / f["vol126"], e) + E.rk(f["r6_1"] / f["vol126"], e)) / 2
    r6 = E.rk(f["r6_1"], e)
    lq = lambda s: np.where(liq, s, np.nan)  # noqa: E731
    base = lq(calm(f, e, r6))
    S = {"calm": base, "mom": lq(np.where(base_filter(f, e), g["mom"], np.nan)), "ram": lq(np.where(base_filter(f, e), ram, np.nan))}
    out = {"spy": E.curve_stats(np.where(np.arange(D.T) >= pos[0], spy_c, np.nan), dts), "grid": {}, "calm": {}, "rank": {}, "trend": {}}
    for k, s in S.items():
        for sa in (3.0, 4.0, 5.0, 6.0, 8.0, 0.0):
            for md in (42, 63, 126, 189, 252):
                for slots in (10, 20):
                    out["grid"][f"{k}|{sa:g}|{md}|{slots}"] = run(D, f, s, liq, pos, cost, spy_c, dts, slots, stop_atr=sa, max_days=md)[0]
        log.info("grid %s %.1f min", k, (time.time() - t0) / 60)
    for am in (0.4, 0.5, 0.6, 0.7, 0.8):
        for nm in (0.3, 0.5, 0.7):
            out["calm"][f"{am}|{nm}"] = run(D, f, lq(calm(f, e, r6, am, nm)), liq, pos, cost, spy_c, dts, 20, stop_atr=5.0, max_days=126)[0]
    for k, by in {"r6_1": r6, "r12_1": E.rk(f["r12_1"], e), "mom": g["mom"], "ram": ram, "r3": E.rk(f["r3"], e),
                  "random": E.rk(np.random.default_rng(5).random(e.shape), e)}.items():
        out["rank"][k] = run(D, f, lq(calm(f, e, by)), liq, pos, cost, spy_c, dts, 20, stop_atr=5.0, max_days=126)[0]
    above = np.where(f["above200"] == 1, 1.0, 0.0)
    up = np.where(f["up_trend"] == 1, 1.0, 0.0)
    for k, r in {"below200": above, "cross": up}.items():
        for md in (0, 252):
            out["trend"][f"{k}|{md}"] = run(D, f, base, liq, pos, cost, spy_c, dts, 20, rk=r, exit_rank=0.5, stop_atr=5.0, max_days=md)[0]
    Path("results/exp_exits.json").write_text(json.dumps(out))
    log.info("done %.1f min", (time.time() - t0) / 60)
