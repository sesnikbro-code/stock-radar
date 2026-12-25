"""Experiment 1: every feature on its own, then groups fixed in advance from the literature, then whole portfolios."""
from __future__ import annotations

import json
import logging
import time
from pathlib import Path

import numpy as np
import pandas as pd

from . import engine as E

log = logging.getLogger("exp1")
PERIODS = [("2012-16", "2012-01-01", "2016-12-31"), ("2017-20", "2017-01-01", "2020-12-31"),
           ("2021-23", "2021-01-01", "2023-12-31"), ("2024-26", "2024-01-01", "2027-12-31"), ("all", "2012-01-01", "2027-12-31")]


def groups(f, e):
    """Five groups, equal weight inside each. Fixed before looking at any result."""
    r = lambda k, s=1: E.rk(s * f[k], e)  # noqa: E731
    g = {}
    g["mom"] = (r("r12_1") + r("r6_1") + r("resmom")) / 3
    g["smooth"] = (r("id", -1) + r("r2")) / 2
    g["high"] = r("dist_high")
    g["calm"] = (r("vol126", -1) + r("max21", -1) + r("beta", -1)) / 3
    g["quality"] = (r("gp_a") + r("roa") + r("cfo_a") + r("accr", -1) + r("issue", -1)) / 5
    g["earn"] = (r("ear") + r("ni_yoy")) / 2
    g["value"] = (r("ep") + r("cfp") + r("sp")) / 3
    return g


def rule_calm(f, e):
    """The rule in use since 2/12 ('calm momentum')."""
    atr, near = E.rk(f["atr_pct"], e), E.rk(f["dist_high"], e)
    ok = e & (f["up_trend"] == 1) & (atr <= 0.6) & (near >= 0.5)
    return np.where(ok, E.rk(f["r6_1"], e), np.nan)


def base_filter(f, e):
    """Uptrend, not a lottery ticket, not stretched, and no known loss-making company."""
    vol, mx = E.rk(f["vol126"], e), E.rk(f["max21"], e)
    with np.errstate(invalid="ignore"):
        ok = e & (f["up_trend"] == 1) & (f["above200"] == 1) & (vol <= 0.8) & (mx <= 0.9) & ~(f["ext50"] > 0.30)
        loss = (f["ni_ttm"] < 0) & ~(f["cfo_ttm"] > 0)
    return ok & ~loss


def scores(f, e):
    g = groups(f, e)
    ok = base_filter(f, e)
    S = {"calm_momentum": rule_calm(f, e)}
    m = lambda ks, w=None: np.where(ok, np.average([g[k] for k in ks], axis=0, weights=w), np.nan)  # noqa: E731
    S["five"] = m(["mom", "high", "calm", "quality", "earn"])
    S["five_smooth"] = m(["mom", "smooth", "high", "calm", "quality", "earn"])
    S["mom_quality"] = m(["mom", "quality"])
    S["mom_calm_quality"] = m(["mom", "calm", "quality"])
    S["mom_quality_earn"] = m(["mom", "quality", "earn"])
    S["price_only"] = m(["mom", "smooth", "high", "calm"])
    S["quality_calm"] = m(["quality", "calm"])
    S["six_value"] = m(["mom", "high", "calm", "quality", "earn", "value"])
    S["mom_only"] = m(["mom"])
    return S, g


def per(dates, pos, a, b):
    d = dates[pos]
    return np.asarray((d >= a) & (d <= b))


def main():
    t0 = time.time()
    D = E.Data()
    pos = E.snapshots(D)
    log.info("data %s, fixed prices %d, snapshots %d, %.1f min", D.C.shape, D.n_fixed, len(pos), (time.time() - t0) / 60)
    f = E.price_features(D, pos)
    log.info("price features %.1f min", (time.time() - t0) / 60)
    f.update(E.earnings_features(D, pos))
    f.update(E.fundamentals(D, pos))
    log.info("fundamentals %.1f min", (time.time() - t0) / 60)
    e = E.eligible(f)
    for t in ("SPY", "IWM", "QQQ", "MDY", "RSP", "IJR", "MTUM", "QUAL", "USMV", "SPLV", "SPMO", "BIL"):
        if t in D.ix:
            e[:, D.ix[t]] = False
    np.savez_compressed("rdata/features.npz", pos=pos, e=e, **{k: v.astype("float32") for k, v in f.items() if v.ndim == 2})
    fw = {h: E.forward(D, pos, h) for h in (21, 63)}
    spy = {h: fw[h][:, D.ix["SPY"]] for h in fw}
    ew = {h: np.nanmean(np.where(e, np.clip(fw[h], -0.95, 3), np.nan), axis=1) for h in fw}
    dts = D.dates
    res = {"n_eligible": {str(dts[p].date()): int(x) for p, x in list(zip(pos, e.sum(1)))[::26]},
           "coverage": {k: float(np.isfinite(np.where(e, f[k], np.nan)).sum() / e.sum()) for k in f if f[k].ndim == 2},
           "ew_vs_spy": {}, "features": {}, "groups": {}, "scores": {}}
    for h in fw:
        for n, a, b in PERIODS:
            m = per(dts, pos, a, b)
            res["ew_vs_spy"][f"{h}_{n}"] = [float(np.nanmean(ew[h][m])), float(np.nanmean(spy[h][m]))]

    def ic_table(X, sign=1):
        out = {}
        for h in fw:
            y = np.where(e, fw[h], np.nan)
            ry = pd.DataFrame(y).rank(axis=1)
            rx = pd.DataFrame(np.where(np.isfinite(y), sign * X, np.nan)).rank(axis=1)
            ry = ry.where(rx.notna())
            ic = rx.corrwith(ry, axis=1).to_numpy()
            pr = pd.DataFrame(np.where(e, sign * X, np.nan)).rank(axis=1, pct=True).to_numpy()
            yy = np.clip(y, -0.95, 3)
            with np.errstate(all="ignore"):
                top = np.nanmean(np.where(pr >= 0.8, yy, np.nan), axis=1) - ew[h]
                bot = np.nanmean(np.where(pr <= 0.2, yy, np.nan), axis=1) - ew[h]
            for n, a, b in PERIODS:
                m = per(dts, pos, a, b)
                lag = h // 5 + 1
                out[f"{h}_{n}"] = {"ic": E.nw_t(ic[m], lag), "top": E.nw_t(top[m], lag), "bot": E.nw_t(bot[m], lag)}
        return out

    feats = ["r12_1", "r6_1", "r3", "r1", "r1w", "resmom", "id", "clenow", "r2", "dist_high", "vol126", "vol21", "ivol", "beta",
             "max21", "atr_pct", "ext50", "ext200", "dv", "volratio", "volume_trend", "squeeze", "raw", "ear", "gp_a", "roa",
             "oi_a", "cfo_a", "accr", "ag", "issue", "ni_yoy", "rev_yoy", "ep", "sp", "bp", "cfp", "mcap", "rd_a", "lev"]
    for k in feats:
        res["features"][k] = ic_table(f[k])
    S, g = scores(f, e)
    for k, x in g.items():
        res["groups"][k] = ic_table(x)
    log.info("feature tables %.1f min", (time.time() - t0) / 60)

    cost = E.costs(f)

    def top_stats(sc, n_top):
        o = {}
        pr = -np.sort(-np.where(np.isnan(sc), -np.inf, sc), axis=1)
        thr = pr[:, n_top - 1][:, None]
        sel = (sc >= thr) & np.isfinite(sc)
        cnt = sel.sum(1)
        for h in fw:
            y = np.where(sel, np.clip(fw[h], -0.95, 3) - cost, np.nan)
            with np.errstate(all="ignore"):
                a = np.nanmean(y, axis=1)
            a[cnt < max(3, n_top // 3)] = np.nan
            lag = h // 5 + 1
            for n, x, b in PERIODS:
                m = per(dts, pos, x, b)
                o[f"{h}_{n}"] = {"ret": float(np.nanmean(a[m])), "vs_all": E.nw_t((a - ew[h] + np.nanmean(np.where(e, cost, np.nan), axis=1))[m], lag),
                                 "vs_spy": E.nw_t((a - spy[h])[m], lag)}
        o["avg_names"] = float(cnt.mean())
        return o

    for k, sc in S.items():
        res["scores"][k] = {str(n): top_stats(sc, n) for n in (10, 30, 75)}
    log.info("score tables %.1f min", (time.time() - t0) / 60)
    Path("results/exp_signals.json").write_text(json.dumps(res))

    # ---------------------------------------------------------------- whole portfolios
    base_ok = np.ones(len(pos), dtype=bool)
    rng = np.random.default_rng(7)
    S["random"] = np.where(e, rng.random(e.shape), np.nan)
    S["random_filtered"] = np.where(base_filter(f, e), rng.random(e.shape), np.nan)
    RK = {k: pd.DataFrame(np.where(e, np.where(np.isnan(s), -1, s), np.nan)).rank(axis=1, pct=True).to_numpy() for k, s in S.items()}
    spy_c = D.col("SPY").astype("float64")
    exits = {
        "plan_now": dict(stop_atr=2.5, target_r=3.0, max_days=63, risk_pct=0.01),
        "plan_now_full": dict(stop_atr=2.5, target_r=3.0, max_days=63),
        "wide_time": dict(stop_atr=5.0, max_days=63),
        "trail3": dict(stop_atr=3.0, trail_atr=3.0),
        "trail5": dict(stop_atr=5.0, trail_atr=5.0),
        "rank70": dict(exit_rank=0.70, stop_pct=0.25),
        "rank85": dict(exit_rank=0.85, stop_pct=0.25),
        "rank70_s15": dict(exit_rank=0.70, stop_pct=0.15),
        "rank70_nostop": dict(exit_rank=0.70),
        "month": dict(max_days=21),
    }
    port = {}
    spy_stats = E.curve_stats(np.where(np.arange(D.T) >= pos[0], spy_c, np.nan), dts)
    for k, s in S.items():
        for xn, xp in exits.items():
            if k.startswith("random") and xn not in ("rank70", "plan_now_full", "wide_time", "month"):
                continue
            rows = []
            for off in range(5):    # the weekly check on five different weekdays: how much is luck
                sub = np.arange(len(pos))
                pp = pos + off
                pp = pp[pp < D.T - 1]
                n = len(pp)
                eq, tr, inv = E.replay(D, {"atr": f["atr"][:n]}, s[:n], RK[k][:n], pp, cost[:n], slots=10,
                                       buy_ok=base_ok[:n], **xp)
                st = E.curve_stats(eq, dts, spy_c)
                st["trades"] = int(len(tr))
                if len(tr):
                    st["avg_trade"], st["win"], st["hold"] = float(tr[:, 3].mean()), float((tr[:, 3] > 0).mean()), float((tr[:, 2] - tr[:, 1]).mean())
                    st["stops"] = float((tr[:, 4] == 1).mean())
                st["invested"] = float(inv)
                rows.append(st)
            avg = {q: float(np.mean([r[q] for r in rows if r.get(q) is not None])) for q in
                   ("cagr", "vol", "sharpe", "mdd", "years_beat", "n_years", "beta", "te_ir", "trades", "avg_trade", "win", "hold", "stops", "invested")
                   if any(r.get(q) is not None for r in rows)}
            avg["cagr_range"] = [min(r["cagr"] for r in rows), max(r["cagr"] for r in rows)]
            avg["years"] = {y: float(np.mean([r["years"].get(y, np.nan) for r in rows])) for y in rows[0]["years"]}
            port[f"{k}|{xn}"] = avg
        log.info("portfolio %s done %.1f min", k, (time.time() - t0) / 60)
    for t in ("IWM", "MDY", "RSP", "MTUM", "QUAL", "USMV", "SPMO"):
        if t in D.ix:
            c = D.col(t).astype("float64")
            port[f"ETF {t}"] = E.curve_stats(np.where(np.arange(D.T) >= pos[0], c, np.nan), dts, spy_c)
    Path("results/exp_portfolios.json").write_text(json.dumps({"spy": spy_stats, "port": port, "first": str(dts[pos[0]].date()),
                                                               "last": str(dts[-1].date())}))
    log.info("all done %.1f min", (time.time() - t0) / 60)


if __name__ == "__main__":
    main()
