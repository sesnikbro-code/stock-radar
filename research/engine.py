"""Shared research engine: loads rdata/, computes point-in-time features on weekly snapshots, measures how each
feature ranked the stocks, and replays whole portfolios day by day (numba)."""
from __future__ import annotations

import json
import logging
from pathlib import Path

import numpy as np
import pandas as pd
from numba import njit

log = logging.getLogger("engine")
R = Path("rdata")


# ------------------------------------------------------------------ data
class Data:
    def __init__(self, root: Path = R):
        root = Path(root)
        self.dates = pd.DatetimeIndex(np.load(root / "dates.npy"))
        self.tickers = json.loads((root / "tickers.json").read_text())
        for k in ("C", "O", "H", "L", "V", "CS", "RAW", "SPLF"):
            setattr(self, k, np.load(root / f"{k}.npy"))
        meta = pd.read_json(root / "meta.json")
        self.cik = dict(zip(meta["ticker"], meta["cik"]))
        self.name = dict(zip(meta["ticker"], meta["name"]))
        self.sic = json.loads((root / "sic.json").read_text())
        self.events = json.loads((root / "earnings.json").read_text())
        self.frames_path = root / "frames.parquet"
        self.ix = {t: i for i, t in enumerate(self.tickers)}
        self.T, self.N = self.C.shape
        self._clean()

    def _clean(self):
        """Wrong single prices (a spike that comes straight back, an open/low/high far from everything else)."""
        C, O, H, L = (getattr(self, k).astype("float64") for k in "COHL")
        with np.errstate(all="ignore"):
            prev, nxt = np.vstack([np.full(self.N, np.nan), C[:-1]]), np.vstack([C[1:], np.full(self.N, np.nan)])
            spike = (np.abs(C / prev - 1) > 0.4) & (np.abs(nxt / prev - 1) <= 0.15)
            for A in (C, O, H, L):
                A[spike] = prev[spike]
            prev = np.vstack([np.full(self.N, np.nan), C[:-1]])
            bad = (np.abs(O / prev - 1) > 0.25) & (np.abs(O / C - 1) > 0.25)
            O[bad] = C[bad]
            lo, hi = np.fmin(np.fmin(O, C), np.where(np.isnan(prev), C, prev)), np.fmax(np.fmax(O, C), np.where(np.isnan(prev), C, prev))
            b1, b2 = L < lo * 0.75, H > hi * 1.25
            L[b1], H[b2] = np.fmin(O, C)[b1], np.fmax(O, C)[b2]
        self.n_fixed = int(spike.sum() + bad.sum() + b1.sum() + b2.sum())
        for k, A in zip("COHL", (C, O, H, L)):
            setattr(self, k, A.astype("float32"))

    def col(self, t):
        return self.C[:, self.ix[t]]


def _df(a):
    return pd.DataFrame(a)


def snapshots(D: Data, first="2012-06-01", step=5, offset=0):
    p0 = int(D.dates.searchsorted(pd.Timestamp(first)))
    return np.arange(max(p0, 253) + offset, D.T - 1, step)


# ------------------------------------------------------------------ price features (only data up to the snapshot's close)
def price_features(D: Data, pos: np.ndarray) -> dict[str, np.ndarray]:
    C, H, L, V = (_df(getattr(D, k).astype("float64")) for k in ("C", "H", "L", "V"))
    spy = C[D.ix["SPY"]]
    f = {}
    take = lambda df: df.to_numpy()[pos]  # noqa: E731
    lr = np.log(C / C.shift(1)).replace([np.inf, -np.inf], np.nan)
    mk = np.log(spy / spy.shift(1))
    f["r1w"] = take(C / C.shift(5) - 1)
    f["r1"] = take(C / C.shift(21) - 1)
    f["r3"] = take(C / C.shift(63) - 1)
    f["r6_1"] = take(C.shift(21) / C.shift(126) - 1)
    f["r12_1"] = take(C.shift(21) / C.shift(252) - 1)
    vol = lr.rolling(126, min_periods=90).std()
    f["vol126"] = take(vol) * np.sqrt(252)
    f["vol21"] = take(lr.rolling(21, min_periods=15).std()) * np.sqrt(252)
    # market beta and the return that beta does not explain (residual momentum)
    m = mk.to_numpy()[:, None]
    X = lr.to_numpy()
    MX = _df(np.where(np.isnan(X), np.nan, X * m))
    mm = _df(np.broadcast_to(m, X.shape).copy()).where(~lr.isna())
    n252 = 252
    cov = MX.rolling(n252, min_periods=180).mean() - lr.rolling(n252, min_periods=180).mean() * mm.rolling(n252, min_periods=180).mean()
    var = (mk ** 2).rolling(n252, min_periods=180).mean() - mk.rolling(n252, min_periods=180).mean() ** 2
    beta = cov.div(var, axis=0)
    f["beta"] = take(beta)
    m12 = np.log(spy.shift(21) / spy.shift(252)).to_numpy()[pos][:, None]
    ivol = np.sqrt(np.maximum(take(lr.rolling(n252, min_periods=180).var()) - f["beta"] ** 2 * var.to_numpy()[pos][:, None], 1e-10))
    f["resmom"] = (np.log1p(f["r12_1"]) - f["beta"] * m12) / (ivol * np.sqrt(231))
    f["ivol"] = ivol * np.sqrt(252)
    # frog in the pan: a rise made of many small up days (negative = smoother)
    up, dn = (lr > 0).astype("float32"), (lr < 0).astype("float32")
    pu, pd_ = up.rolling(231, min_periods=160).mean().shift(21), dn.rolling(231, min_periods=160).mean().shift(21)
    f["id"] = np.sign(f["r12_1"]) * (take(pd_) - take(pu))
    # trend line quality: slope x R2 of log price over 90 days
    w = 90
    x = np.arange(w) - (w - 1) / 2
    lp = np.log(C.to_numpy())
    slope, r2 = np.full((len(pos), D.N), np.nan), np.full((len(pos), D.N), np.nan)
    for i, p in enumerate(pos):
        y = lp[p - w + 1:p + 1]
        ym = y.mean(0)
        sxy, sxx = (x[:, None] * y).sum(0), (x ** 2).sum()
        b = sxy / sxx
        sst = ((y - ym) ** 2).sum(0)
        with np.errstate(all="ignore"):
            slope[i], r2[i] = b, np.where(sst > 0, b * sxy / sst, np.nan)
    f["clenow"] = (np.exp(slope * 252) - 1) * r2
    f["r2"] = np.where(slope > 0, r2, -r2)
    f["dist_high"] = take(C / H.rolling(252, min_periods=120).max() - 1)
    f["max21"] = take((C / C.shift(1) - 1).rolling(21, min_periods=15).max())
    prev = C.shift(1)
    tr = np.fmax(H - L, np.fmax((H - prev).abs(), (L - prev).abs()))
    atr = tr.rolling(14, min_periods=10).mean()
    f["atr"] = take(atr)
    f["atr_pct"] = take(atr / C)
    s50, s200 = C.rolling(50, min_periods=40).mean(), C.rolling(200, min_periods=150).mean()
    f["ext50"] = take(C / s50 - 1)
    f["ext200"] = take(C / s200 - 1)
    f["up_trend"] = take((s50 > s200).astype(float).where(s200.notna()))
    f["above50"] = take((C > s50).astype(float).where(s50.notna()))
    f["above200"] = take((C > s200).astype(float).where(s200.notna()))
    dv = _df(D.CS.astype("float64") * D.V.astype("float64")).rolling(20, min_periods=15).mean()
    f["dv"] = take(dv)
    f["volratio"] = take(V.rolling(5, min_periods=4).mean() / V.rolling(50, min_periods=30).mean())
    f["volume_trend"] = take(V.rolling(21, min_periods=15).mean() / V.rolling(252, min_periods=150).mean())
    ma20 = C.rolling(20, min_periods=18).mean()
    bbw = 4 * C.rolling(20, min_periods=18).std() / ma20
    f["squeeze"] = take(bbw / bbw.rolling(126, min_periods=60).min())
    f["raw"] = D.RAW[pos].astype("float64")
    f["history"] = np.cumsum(~np.isnan(D.C), axis=0)[pos].astype("float64")
    f["mom_6_1"], f["rs_63"] = f["r6_1"], f["r3"] - (spy / spy.shift(63) - 1).to_numpy()[pos][:, None]
    f["spy_above200"] = ((spy > spy.rolling(200).mean()).astype(float)).to_numpy()[pos]
    for k in f:
        a = f[k]
        a[~np.isfinite(a)] = np.nan
    return f


# ------------------------------------------------------------------ earnings reaction (SEC 8-K item 2.02 dates)
def earnings_features(D: Data, pos: np.ndarray, horizon=63) -> dict[str, np.ndarray]:
    P = len(pos)
    out = {k: np.full((P, D.N), np.nan) for k in ("ear", "ear_age")}
    spy = D.C[:, D.ix["SPY"]].astype("float64")
    di = D.dates
    for t, ds in D.events.items():
        j = D.ix.get(t)
        if j is None or not ds:
            continue
        c = D.C[:, j].astype("float64")
        ks = di.searchsorted(pd.to_datetime(ds).values)
        ks = np.unique(ks[(ks >= 1) & (ks + 1 < D.T)])
        if not len(ks):
            continue
        with np.errstate(all="ignore"):
            re = c[ks + 1] / c[ks - 1] - spy[ks + 1] / spy[ks - 1]
        av = ks + 1
        i = np.searchsorted(av, pos, side="right") - 1
        ok = i >= 0
        ii = np.where(ok, i, 0)
        age = pos - av[ii]
        ok &= age <= horizon
        out["ear"][ok, j] = np.clip(re[ii][ok], -0.5, 0.5)
        out["ear_age"][ok, j] = age[ok]
    return out


# ------------------------------------------------------------------ fundamentals from SEC XBRL frames
def fundamentals(D: Data, pos: np.ndarray) -> dict[str, np.ndarray]:
    """Trailing-12-month profitability, growth, accruals and share issuance, as known on each snapshot day.
    A quarter is treated as public 50 days after it ended (100 days for the last quarter of a fiscal year)."""
    F = pd.read_parquet(D.frames_path)
    F["end"] = pd.to_datetime(F["end"], errors="coerce")
    F = F.dropna(subset=["end", "val"])
    j_of = {}
    for t, c in D.cik.items():
        if t in D.ix and c == c and c is not None:
            j_of.setdefault(int(c), []).append(D.ix[t])
    F = F[F["cik"].isin(j_of)]
    rev = ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet"]
    cogs = ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"]
    alias = {**{r: "rev" for r in rev}, **{c: "cogs" for c in cogs}, "NetIncomeLoss": "ni", "GrossProfit": "gp",
             "OperatingIncomeLoss": "oi", "NetCashProvidedByUsedInOperatingActivities": "cfo", "Assets": "at",
             "StockholdersEquity": "eq", "EntityCommonStockSharesOutstanding": "sh", "CommonStockSharesOutstanding": "sh2",
             "WeightedAverageNumberOfDilutedSharesOutstanding": "shd", "ResearchAndDevelopmentExpense": "rd",
             "LongTermDebt": "ltd", "PaymentsToAcquirePropertyPlantAndEquipment": "capex"}
    F["k"] = F["concept"].map(alias)
    F = F.dropna(subset=["k"])
    F["prio"] = F["concept"].map({c: i for i, c in enumerate(rev + cogs)}).fillna(0)
    per = F["period"].str.extract(r"CY(\d{4})(?:Q(\d))?(I)?")
    F["y"], F["q"] = per[0].astype(int), per[1].astype(float)
    F = F.sort_values(["cik", "k", "period", "prio"]).drop_duplicates(["cik", "k", "period"])
    ann = F[F["q"].isna()]
    qtr = F[F["q"].notna()]
    P = len(pos)
    names = ["gp_a", "roa", "oi_a", "cfo_a", "accr", "ag", "issue", "ni_yoy", "rev_yoy", "gm_chg", "ni_ttm", "cfo_ttm",
             "at", "eq", "sh", "rev_ttm", "rd_a", "lev"]
    out = {k: np.full((P, D.N), np.nan, dtype="float64") for k in names}
    days = D.dates.values.astype("datetime64[D]")
    snap = days[pos]
    lag_q, lag_y = np.timedelta64(50, "D"), np.timedelta64(100, "D")
    qg = {c: g for c, g in qtr.groupby("cik")}
    ag_ = {c: g for c, g in ann.groupby("cik")}
    for cik, js in j_of.items():
        q, a = qg.get(cik), ag_.get(cik)
        if q is None and a is None:
            continue
        # quarterly series by period index y*4+q
        ser = {}
        ends = {}
        if q is not None:
            pi = (q["y"] * 4 + q["q"].astype(int) - 1).to_numpy()
            for k, g in q.assign(pi=pi).groupby("k"):
                ser[k] = dict(zip(g["pi"], g["val"]))
                for p_, e_ in zip(g["pi"], g["end"].values.astype("datetime64[D]")):
                    ends[p_] = max(ends.get(p_, e_), e_) if k in ("ni", "rev", "at") else ends.get(p_, e_)
        an, an_end = {}, {}
        if a is not None:
            for k, g in a.groupby("k"):
                an[k] = dict(zip(g["y"], g["val"]))
                for y_, e_ in zip(g["y"], g["end"].values.astype("datetime64[D]")):
                    an_end[y_] = e_
        # the missing quarter of a fiscal year = the year minus the other three
        for k in ("ni", "rev", "gp", "cogs", "oi", "rd"):
            s_ = ser.get(k, {})
            for y_, v in an.get(k, {}).items():
                e_ = an_end.get(y_)
                if e_ is None:
                    continue
                mth = (e_.astype("datetime64[M]").astype(int) % 12) + 1
                yy = e_.astype("datetime64[Y]").astype(int) + 1970
                last = yy * 4 + (mth - 1) // 3
                need = [last - 1, last - 2, last - 3]
                if last not in s_ and all(n in s_ for n in need):
                    s_[last] = v - sum(s_[n] for n in need)
                    ends.setdefault(last, e_)
            if s_:
                ser[k] = s_
        allp = sorted(set().union(*[set(v) for v in ser.values()])) if ser else []
        if not allp:
            continue
        fy_last = set()
        for y_, e_ in an_end.items():
            mth = (e_.astype("datetime64[M]").astype(int) % 12) + 1
            fy_last.add((e_.astype("datetime64[Y]").astype(int) + 1970) * 4 + (mth - 1) // 3)
        avail = np.array([(ends.get(p_, np.datetime64("NaT")) + (lag_y if p_ in fy_last else lag_q)) for p_ in allp])
        ok = ~np.isnat(avail)
        allp, avail = np.array(allp)[ok], avail[ok]
        if not len(allp):
            continue
        g_ = lambda k, p_: ser.get(k, {}).get(p_, np.nan)  # noqa: E731
        ttm = lambda k, p_: sum(g_(k, p_ - i) for i in range(4))  # noqa: E731
        rec = {k: np.full(len(allp), np.nan) for k in names}
        cfo_y = an.get("cfo", {})
        for i, p_ in enumerate(allp):
            at = g_("at", p_)
            if not at > 0:
                at = g_("at", p_ - 1)
            at4 = g_("at", p_ - 4)
            ni, rv = ttm("ni", p_), ttm("rev", p_)
            gp = ttm("gp", p_)
            if gp != gp:
                gp = rv - ttm("cogs", p_)
            # annual cash flow of the last fiscal year that is already public
            cf = np.nan
            for y_ in sorted(cfo_y, reverse=True):
                e_ = an_end.get(y_)
                if e_ is not None and e_ + lag_y <= avail[i]:
                    if avail[i] - e_ < np.timedelta64(560, "D"):
                        cf = cfo_y[y_]
                    break
            if at > 0:
                rec["gp_a"][i], rec["roa"][i], rec["oi_a"][i] = gp / at, ni / at, ttm("oi", p_) / at
                rec["cfo_a"][i] = cf / at
                rec["accr"][i] = (ni - cf) / at
                rec["rd_a"][i] = ttm("rd", p_) / at
                rec["lev"][i] = g_("ltd", p_) / at
                rec["ni_yoy"][i] = (g_("ni", p_) - g_("ni", p_ - 4)) / at
                rec["at"][i] = at
                if at4 > 0:
                    rec["ag"][i] = at / at4 - 1
            if g_("rev", p_ - 4) > 0:
                rec["rev_yoy"][i] = g_("rev", p_) / g_("rev", p_ - 4) - 1
            rec["ni_ttm"][i], rec["cfo_ttm"][i], rec["rev_ttm"][i], rec["eq"][i] = ni, cf, rv, g_("eq", p_)
            sh = g_("shd", p_)
            rec["sh"][i] = sh if sh > 0 else (g_("sh", p_) if g_("sh", p_) > 0 else g_("sh2", p_))
            s4 = g_("shd", p_ - 4)
            if sh > 0 and s4 > 0:
                rec["issue"][i] = sh / s4 - 1
        order = np.argsort(avail, kind="stable")
        av = avail[order]
        k_ = np.searchsorted(av, snap, side="right") - 1
        fresh = (k_ >= 0)
        kk = np.where(fresh, k_, 0)
        fresh &= (snap - av[kk]) < np.timedelta64(250, "D")
        for k in names:
            v = rec[k][order][kk]
            for j in js:
                out[k][fresh, j] = v[fresh]
    # shares are as reported: split-adjust the issuance (a split between the two dates is not an issuance)
    sf = D.SPLF.astype("float64")
    lagp = np.maximum(pos - 252, 0)
    ratio = np.ones((P, D.N))
    with np.errstate(all="ignore"):
        ratio = sf[lagp] / sf[pos]          # >1 when a split happened in the last year
        iss = (1 + out["issue"]) / np.where(np.abs(out["issue"] + 1 - ratio) < np.abs(out["issue"]), ratio, 1.0) - 1
        out["issue"] = np.clip(iss, -0.9, 5)
        mc = out["sh"] * D.RAW[pos]
        out["mcap"] = mc
        out["ep"], out["sp"], out["bp"], out["cfp"] = out["ni_ttm"] / mc, out["rev_ttm"] / mc, out["eq"] / mc, out["cfo_ttm"] / mc
    for k in out:
        a = out[k]
        a[~np.isfinite(a)] = np.nan
    return out


def eligible(f: dict, min_price=2.0, min_dv=5e6, min_hist=252, vol_floor=0.10) -> np.ndarray:
    with np.errstate(invalid="ignore"):
        e = (f["raw"] >= min_price) & (f["dv"] >= min_dv) & (f["history"] >= min_hist) & (f["vol126"] >= vol_floor)
    return e & np.isfinite(f["r12_1"])


def rk(a: np.ndarray, e: np.ndarray, fill=0.5) -> np.ndarray:
    """Percentile rank among the eligible stocks of each day. Unknown = the middle."""
    x = np.where(e, a, np.nan)
    r = pd.DataFrame(x).rank(axis=1, pct=True).to_numpy()
    return np.where(e, np.where(np.isnan(r), fill, r), np.nan)


# ------------------------------------------------------------------ outcomes
def forward(D: Data, pos: np.ndarray, h: int) -> np.ndarray:
    """Buy at the next day's open, sell at the close h trading days later. NaN when not finished yet."""
    C = pd.DataFrame(D.C).ffill(limit=10).to_numpy()
    out = np.full((len(pos), D.N), np.nan)
    for i, p in enumerate(pos):
        if p + h < D.T:
            with np.errstate(all="ignore"):
                out[i] = C[p + h] / D.O[p + 1] - 1
    return out


def nw_t(x: np.ndarray, lag: int) -> tuple[float, float]:
    x = x[np.isfinite(x)]
    n = len(x)
    if n < 20:
        return float("nan"), float("nan")
    m = x.mean()
    e = x - m
    s = (e * e).mean()
    for k in range(1, lag + 1):
        s += 2 * (1 - k / (lag + 1)) * (e[k:] * e[:-k]).mean()
    return float(m), float(m / np.sqrt(max(s, 1e-16) / n))


# ------------------------------------------------------------------ portfolio replay
@njit(cache=True)
def _replay(O, H, L, C, ATR, S, RK, sector, pos, cost, buy_ok, slots, max_sec, stop_atr, stop_pct, target_r, trail_atr,
            max_days, exit_rank, risk_pct, cooldown, cash_yield):
    T, N = C.shape
    W = len(pos)
    eq = np.full(T, np.nan)
    cash = 1.0
    tk = np.full(slots, -1, dtype=np.int64)
    sh, ent, stp, tgt = np.zeros(slots), np.zeros(slots), np.zeros(slots), np.zeros(slots)
    hi, last, atr_e = np.zeros(slots), np.zeros(slots), np.zeros(slots)
    day = np.zeros(slots, dtype=np.int64)
    exit_flag = np.zeros(slots, dtype=np.int64)
    pend = np.full(slots, -1, dtype=np.int64)
    n_pend = 0
    banned = np.full(N, -10 ** 9, dtype=np.int64)
    tr = np.zeros((60000, 6))
    nt = 0
    wi = 0
    d0 = pos[0]
    invested = 0.0
    for d in range(d0, T):
        # morning: planned exits, then entries, at the open
        if d > d0:
            for s in range(slots):
                j = tk[s]
                if j < 0:
                    continue
                o = O[d, j]
                if np.isnan(o):
                    continue
                px, why = np.nan, 0
                if exit_flag[s] > 0:
                    px, why = o, exit_flag[s]
                elif stp[s] > 0 and o <= stp[s]:
                    px, why = o, 1
                elif tgt[s] > 0 and o >= tgt[s]:
                    px, why = o, 2
                if why > 0:
                    c = cost[min(wi, W - 1), j] * 0.5
                    cash += sh[s] * px * (1 - c)
                    tr[nt, 0], tr[nt, 1], tr[nt, 2] = j, day[s], d
                    tr[nt, 3], tr[nt, 4], tr[nt, 5] = px / ent[s] - 1 - 2 * c, why, sh[s] * ent[s]
                    nt += 1
                    if why == 1:
                        banned[j] = d
                    tk[s] = -1
                    exit_flag[s] = 0
            if n_pend > 0:
                equity = cash
                for s in range(slots):
                    if tk[s] >= 0:
                        equity += sh[s] * last[s]
                for q in range(n_pend):
                    j = pend[q]
                    o = O[d, j]
                    if np.isnan(o) or o <= 0:
                        continue
                    s = -1
                    for k in range(slots):
                        if tk[k] < 0:
                            s = k
                            break
                    if s < 0:
                        break
                    a = ATR[max(wi - 1, 0), j]
                    st = 0.0
                    if stop_atr > 0:
                        st = o - stop_atr * a
                    if stop_pct > 0:
                        st = max(st, o * (1 - stop_pct))
                    val = equity / slots
                    if risk_pct > 0 and st > 0:
                        val = min(val, equity * risk_pct / max(1e-6, (o - st) / o))
                    val = min(val, cash)
                    if val < equity * 0.005 or st < 0:
                        continue
                    c = cost[min(wi, W - 1), j] * 0.5
                    tk[s], ent[s], sh[s], day[s] = j, o, val * (1 - c) / o, d
                    stp[s], hi[s], last[s], atr_e[s] = st, o, o, a
                    tgt[s] = o + target_r * (o - st) if (target_r > 0 and st > 0) else 0.0
                    exit_flag[s] = 0
                    cash -= val
                n_pend = 0
        # during the day
        equity = cash
        for s in range(slots):
            j = tk[s]
            if j < 0:
                continue
            lo, h_, c_ = L[d, j], H[d, j], C[d, j]
            px, why = np.nan, 0
            if not np.isnan(lo):
                if stp[s] > 0 and lo <= stp[s]:
                    px, why = stp[s], 1
                elif tgt[s] > 0 and h_ >= tgt[s]:
                    px, why = tgt[s], 2
            if why > 0:
                c = cost[min(wi, W - 1), j] * 0.5
                cash += sh[s] * px * (1 - c)
                tr[nt, 0], tr[nt, 1], tr[nt, 2] = j, day[s], d
                tr[nt, 3], tr[nt, 4], tr[nt, 5] = px / ent[s] - 1 - 2 * c, why, sh[s] * ent[s]
                nt += 1
                if why == 1:
                    banned[j] = d
                equity += sh[s] * px * (1 - c)
                tk[s] = -1
                continue
            if not np.isnan(c_):
                last[s] = c_
                if c_ > hi[s]:
                    hi[s] = c_
                if trail_atr > 0:
                    stp[s] = max(stp[s], hi[s] - trail_atr * atr_e[s])
            equity += sh[s] * last[s]
            if max_days > 0 and d - day[s] + 1 >= max_days:
                exit_flag[s] = 3
        cash *= 1 + cash_yield
        eq[d] = equity
        invested += 1 - cash / max(equity, 1e-9)
        # the weekly check, after the close
        if wi < W and d == pos[wi]:
            for s in range(slots):
                j = tk[s]
                if j >= 0 and exit_rank > 0 and exit_flag[s] == 0:
                    r = RK[wi, j]
                    if np.isnan(r) or r < exit_rank:
                        exit_flag[s] = 4
            free = 0
            for s in range(slots):
                if tk[s] < 0 or exit_flag[s] > 0:
                    free += 1
            n_pend = 0
            if free > 0 and buy_ok[wi]:
                row = S[wi]
                order = np.argsort(-np.where(np.isnan(row), -1e9, row))
                for q in range(N):
                    j = order[q]
                    if np.isnan(row[j]) or n_pend >= free:
                        break
                    held = False
                    ns = 0
                    for s in range(slots):
                        if tk[s] >= 0 and exit_flag[s] == 0:
                            if tk[s] == j:
                                held = True
                            if sector[tk[s]] == sector[j] and sector[j] >= 0:
                                ns += 1
                        elif tk[s] == j:
                            held = True
                    for k in range(n_pend):
                        if sector[pend[k]] == sector[j] and sector[j] >= 0:
                            ns += 1
                    if held or (max_sec > 0 and ns >= max_sec) or d - banned[j] < cooldown:
                        continue
                    pend[n_pend] = j
                    n_pend += 1
            wi += 1
    return eq, tr[:nt], invested / max(1, T - d0)


def replay(D: Data, f: dict, S: np.ndarray, RK: np.ndarray, pos: np.ndarray, cost: np.ndarray, *, slots=10, max_sec=3,
           stop_atr=0.0, stop_pct=0.0, target_r=0.0, trail_atr=0.0, max_days=0, exit_rank=0.0, risk_pct=0.0, cooldown=10,
           buy_ok=None, cash_yield=0.0):
    if buy_ok is None:
        buy_ok = np.ones(len(pos), dtype=bool)
    sec = np.array([int(str(D.sic.get(t, "0"))[:2] or 0) or -1 for t in D.tickers], dtype=np.int64)
    eq, tr, inv = _replay(D.O.astype("float64"), D.H.astype("float64"), D.L.astype("float64"), D.C.astype("float64"),
                          f["atr"], S, RK, sec, pos.astype(np.int64), cost, buy_ok, int(slots), int(max_sec),
                          float(stop_atr), float(stop_pct), float(target_r), float(trail_atr), int(max_days),
                          float(exit_rank), float(risk_pct), int(cooldown), float(cash_yield))
    return eq, tr, inv


def curve_stats(eq: np.ndarray, dates: pd.DatetimeIndex, bench: np.ndarray | None = None) -> dict:
    ok = np.isfinite(eq)
    e, d = eq[ok], dates[ok]
    if len(e) < 60:
        return {}
    r = e[1:] / e[:-1] - 1
    yrs = (d[-1] - d[0]).days / 365.25
    dd = e / np.maximum.accumulate(e) - 1
    out = {"cagr": float((e[-1] / e[0]) ** (1 / yrs) - 1), "vol": float(r.std() * np.sqrt(252)),
           "sharpe": float(r.mean() / r.std() * np.sqrt(252)) if r.std() > 0 else None, "mdd": float(dd.min())}
    s = pd.Series(e, index=d)
    y = s.groupby(s.index.year).last()
    y0 = s.groupby(s.index.year).first()
    ret_y = (y / y.shift(1).fillna(y0) - 1)
    out["years"] = {int(k): round(float(v), 4) for k, v in ret_y.items()}
    if bench is not None:
        b = pd.Series(bench[ok], index=d)
        by = b.groupby(b.index.year).last()
        by = by / by.shift(1).fillna(b.groupby(b.index.year).first()) - 1
        out["years_beat"] = int((ret_y > by).sum())
        out["n_years"] = int(len(ret_y))
        br = b.to_numpy()[1:] / b.to_numpy()[:-1] - 1
        out["beta"] = float(np.cov(r, br)[0, 1] / br.var())
        out["te_ir"] = float((r - br).mean() / (r - br).std() * np.sqrt(252))
    return out


def costs(f: dict, base=0.002) -> np.ndarray:
    """Round-trip cost: 0.2% plus a spread that grows as the stock gets less liquid (up to 1%)."""
    with np.errstate(all="ignore"):
        lv = np.log10(np.where(f["dv"] > 0, f["dv"], np.nan))
    return base + np.nan_to_num(np.clip(0.005 * (np.log10(5e7) - lv), 0, 0.01), nan=0.01)
