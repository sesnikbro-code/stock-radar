"""Experiment 4: the numbers and the practice cases the app shows, for the method that was chosen.

Also checks that the daily scan's own code (radar/) picks the same stocks as this research code on the same prices."""
from __future__ import annotations

import json
import logging
import time
from pathlib import Path

import numpy as np
import pandas as pd

from radar import rules as live_rules
from radar.features import tech_frame
from radar.signals.technical import compute_panel_features, eligibility

from . import engine as E
from .exp_exits import calm, run
from .exp_methods import all_features
from .exp_signals import PERIODS

log = logging.getLogger("exp4")
KEY = "calm_liquid"
PLAN = live_rules.PLANS[KEY]


def main():
    t0 = time.time()
    D, pos, f, e = all_features()
    dts, spy_c, cost = D.dates, D.col("SPY").astype("float64"), E.costs(f)
    liq = e & (E.rk(f["dv"], e) >= 0.5)
    s = np.where(liq, calm(f, e, E.rk(f["r6_1"], e)), np.nan)
    kw = dict(stop_atr=PLAN["stop_atr"], max_days=PLAN["window"])
    st, curves = run(D, f, s, liq, pos, cost, spy_c, dts, 20, **kw)
    rnd = np.where(liq, np.random.default_rng(3).random(e.shape), np.nan)
    st_rnd, cur_rnd = run(D, f, rnd, liq, pos, cost, spy_c, dts, 20, **kw)
    old, _ = run(D, f, np.where(e, calm(f, e, E.rk(f["r6_1"], e)), np.nan), e, pos, cost, spy_c, dts, 20, stop_atr=2.5, target_r=3.0, max_days=63)
    out = {"made": time.strftime("%Y-%m-%d"), "key": KEY, "plan": PLAN["he"], "first": str(dts[pos[0]].date()), "last": str(dts[-1].date()),
           "stocks": int((~np.isnan(D.C)).any(0).sum()), "spy": E.curve_stats(np.where(np.arange(D.T) >= pos[0], spy_c, np.nan), dts),
           "method": st, "random": st_rnd, "old_plan": old}
    # growth of 1 dollar, month by month: the average of the five weekday versions
    al = pd.concat([c / c.iloc[0] for c, _b, _t in curves], axis=1).ffill().mean(axis=1)
    ar = pd.concat([c / c.iloc[0] for c, _b, _t in cur_rnd], axis=1).ffill().mean(axis=1)
    b = curves[0][1] / curves[0][1].iloc[0]
    m = lambda x: x.resample("ME").last()  # noqa: E731
    out["curve"] = {"dates": [str(d.date()) for d in m(al).index], "method": [round(float(v), 3) for v in m(al)],
                    "spy": [round(float(v), 3) for v in m(b.reindex(al.index).ffill())], "random": [round(float(v), 3) for v in m(ar.reindex(al.index).ffill())]}
    rel = (m(al) / m(b.reindex(al.index).ffill())).to_numpy()
    peak, longest, cur = -1.0, 0, 0
    for v in rel:
        cur = 0 if v >= peak else cur + 1
        peak, longest = max(peak, v), max(longest, cur)
    y12 = rel[12:] / rel[:-12]
    out["behind_longest_months"], out["ahead_12m"] = int(longest), float((y12 > 1).mean())
    out["ahead_36m"] = float((rel[36:] / rel[:-36] > 1).mean())
    # what a list of the 10 top names did, week by week
    pr = -np.sort(-np.where(np.isnan(s), -np.inf, s), axis=1)
    sel = (s >= pr[:, 9][:, None]) & np.isfinite(s)
    out["picks"] = {}
    for h in (21, 63, 126):
        fw = E.forward(D, pos, h)
        sp, y = fw[:, D.ix["SPY"]], np.clip(fw, -0.95, 3) - cost
        any_ = np.where(e & np.isfinite(fw), y > sp[:, None], np.nan)
        hit = np.where(sel & np.isfinite(fw), y > sp[:, None], np.nan)
        ex = np.nanmean(np.where(sel, y, np.nan), axis=1) - sp
        out["picks"][str(h)] = {"hit": float(np.nanmean(np.nanmean(hit, axis=1))), "any": float(np.nanmean(np.nanmean(any_, axis=1))),
                                "excess": E.nw_t(ex[np.isfinite(ex)], h // 5 + 1), "ret": float(np.nanmean(np.where(sel, y, np.nan))), "spy": float(np.nanmean(sp))}
    log.info("numbers %.1f min", (time.time() - t0) / 60)

    # ---------------------------------------------------------------- does the scan's own code pick the same?
    same = []
    for i in range(len(pos) - 1, 0, -45):
        p = pos[i]
        w = slice(max(0, p - 503), p + 1)
        panel = {k: pd.DataFrame(getattr(D, a)[w].astype("float64"), index=dts[w], columns=D.tickers)
                 for k, a in (("Close", "C"), ("High", "H"), ("Low", "L"), ("Open", "O"), ("Volume", "V"))}
        ft = compute_panel_features(panel)
        # the research used the price and the dollar volume of that day before later splits
        t = dts[p]
        tf = tech_frame(ft, t)
        ok = pd.Series(e[i], index=D.tickers)
        tf["log_dollar_vol"] = np.log10(pd.Series(f["dv"][i], index=D.tickers).where(lambda x: x > 0))
        sc = live_rules.score_day(tf[ok], KEY).dropna().sort_values(ascending=False)
        mine = pd.Series(s[i], index=D.tickers).dropna().sort_values(ascending=False)
        same.append({"date": str(t.date()), "top20": len(set(sc.index[:20]) & set(mine.index[:20])), "n_live": len(sc), "n_research": len(mine),
                     "elig_live": int(eligibility(ft, {"min_price": 2, "min_dollar_volume": 5e6, "min_history_days": 252}).loc[t].sum()), "elig": int(e[i].sum())})
    out["check_live_code"] = same
    log.info("live code check %s", same)

    # ---------------------------------------------------------------- practice cases
    rng = np.random.default_rng(11)
    W, B, step = PLAN["window"], 126, 2
    last = D.T - W - 2
    vol, mom = E.rk(f["vol126"], e), E.rk(f["r6_1"], e)
    kinds = {"rule": sel, "any": liq & ~sel, "hot": e & (vol > 0.85) & (mom > 0.85) & ~sel}
    want = {"rule": 130, "any": 100, "hot": 70}
    names = json.loads(Path("rdata/names.json").read_text()) if Path("rdata/names.json").exists() else {}
    cases, used = [], set()
    for kind, mask in kinds.items():
        cells = np.argwhere(mask & (pos[:, None] < last) & (pos[:, None] > B + 1))
        rng.shuffle(cells)
        n = 0
        for i, j in cells:
            if n >= want[kind]:
                break
            p, t = pos[i], D.tickers[j]
            if (t, dts[p].year) in used or len(t) > 5:
                continue
            c = D.C[p - B:p + 1, j].astype("float64")
            o1 = float(D.O[p + 1, j])
            a = float(f["atr"][i, j])
            if np.isnan(c).any() or not o1 > 0 or not a > 0 or 5 * a >= o1:
                continue
            stop, fut, why, k, px = o1 - PLAN["stop_atr"] * a, [], "time", 0, None
            for d in range(p + 1, p + 1 + W):
                k += 1
                op, lo, cl = float(D.O[d, j]), float(D.L[d, j]), float(D.C[d, j])
                if np.isnan(cl):
                    continue
                if k > 1 and op <= stop:
                    px, why = op, "stop"
                elif lo <= stop:
                    px, why = stop, "stop"
                fut.append(px if px is not None else cl)
                if px is not None:
                    break
            if len(fut) < 5:
                continue
            px = px if px is not None else fut[-1]
            q = p + k
            so = float(D.O[p + 1, D.ix["SPY"]])
            spy_r = float(spy_c[q] / so - 1)
            r = px / o1 - 1 - float(cost[i, j])
            z = 100 / c[-1]
            ff = fut[step - 1::step]
            if (len(fut) % step) or not ff:
                ff.append(fut[-1])
            ff[-1] = px
            cases.append({"id": len(cases), "t": t, "n": names.get(t, ""), "d": str(dts[p].date()), "c": [round(float(v) * z, 1) for v in c[::step]],
                          "f": [round(float(v) * z, 1) for v in ff], "k": k, "w": why, "r": round(r, 4), "s": round(spy_r, 4), "p": int(kind == "rule"),
                          "e": round(o1 * z, 2), "stop": round(1 - stop / o1, 4), "kind": kind,
                          "x": {"mom": round(float(f["r6_1"][i, j]), 3), "dist": round(float(f["dist_high"][i, j]), 3), "atr": round(float(f["atr_pct"][i, j]), 4),
                                "spy": round(float(spy_c[p] / spy_c[p - 63] - 1), 3)}})
            used.add((t, dts[p].year))
            n += 1
    g = pd.DataFrame(cases)
    out["cases"] = {k: {"n": int(len(x)), "ret": float(x["r"].mean()), "excess": float((x["r"] - x["s"]).mean()), "win": float((x["r"] > 0).mean()),
                        "beat": float((x["r"] > x["s"]).mean()), "stop": float((x["w"] == "stop").mean())} for k, x in g.groupby("kind")}
    Path("results/cases.json").write_text(json.dumps({"made": out["made"], "days": W, "step": step, "cases": cases}, ensure_ascii=False, separators=(",", ":")))
    Path("results/research.json").write_text(json.dumps(out, ensure_ascii=False))
    log.info("done %.1f min, %d cases", (time.time() - t0) / 60, len(cases))
