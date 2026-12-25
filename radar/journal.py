"""SQLite journal: every scored stock is logged, then checked after 30/90 days. This gives
(1) an honest track record, (2) a paper-trading portfolio and (3) data for learning which signals work.
The self-review (review.py) keeps its predictions, outcomes and log in the same file."""
from __future__ import annotations

import json
import sqlite3
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from .util import clip

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (run_date TEXT PRIMARY KEY, regime REAL, label TEXT, n_candidates INT, n_picks INT);
CREATE TABLE IF NOT EXISTS candidates (
    run_date TEXT, ticker TEXT, price REAL, upside REAL, risk REAL, coverage REAL, pick INT,
    signals TEXT, reasons TEXT, PRIMARY KEY (run_date, ticker));
CREATE TABLE IF NOT EXISTS evaluations (
    run_date TEXT, ticker TEXT, horizon INT, ret REAL, spy_ret REAL, excess REAL, max_gain REAL,
    PRIMARY KEY (run_date, ticker, horizon));
CREATE TABLE IF NOT EXISTS paper (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ticker TEXT, entry_date TEXT, entry_price REAL, initial_stop REAL,
    stop REAL, atr REAL, shares INT, status TEXT, exit_date TEXT, exit_price REAL, exit_reason TEXT,
    last_price REAL, plan TEXT);
CREATE TABLE IF NOT EXISTS firm_calls (
    firm TEXT, ticker TEXT, date TEXT, direction INT, excess REAL, hit INT,
    PRIMARY KEY (firm, ticker, date, direction));
CREATE TABLE IF NOT EXISTS options_hist (ticker TEXT, date TEXT, total_vol REAL, PRIMARY KEY (ticker, date));
CREATE TABLE IF NOT EXISTS weights (signal TEXT PRIMARY KEY, factor REAL, ic REAL, n INT, updated TEXT);
CREATE TABLE IF NOT EXISTS predictions (
    run_date TEXT, ticker TEXT, bar_date TEXT, pick INT, why_not TEXT, price REAL, atr REAL, cost REAL,
    prob REAL, exp_ret REAL, bucket INT, model TEXT, upside REAL, risk REAL, sector TEXT, earnings_date TEXT,
    risk_off INT, ext50 REAL, feats TEXT, signals TEXT, pros TEXT, plan TEXT, tg INT, PRIMARY KEY (run_date, ticker));
CREATE TABLE IF NOT EXISTS outcomes (
    run_date TEXT, ticker TEXT, status TEXT, entry_date TEXT, entry REAL, stop REAL, target REAL,
    exit_date TEXT, exit REAL, kind INT, ret REAL, r REAL, days INT, spy REAL, mfe_r REAL,
    ret21 REAL, spy21 REAL, PRIMARY KEY (run_date, ticker));
CREATE TABLE IF NOT EXISTS review_log (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, kind TEXT, text TEXT);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS profiles (
    ticker TEXT PRIMARY KEY, name TEXT, sector TEXT, industry TEXT, country TEXT, market_cap REAL, updated TEXT);
CREATE TABLE IF NOT EXISTS tg_mentions (
    url TEXT, ticker TEXT, name TEXT, channel TEXT, date TEXT, headline TEXT, seen TEXT, PRIMARY KEY (url, ticker));
CREATE TABLE IF NOT EXISTS tg_reads (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, mode TEXT, posts INT, per TEXT);
"""

HORIZONS = (30, 90)
# columns added after a table was first created (older journals get them on open)
ADDED_COLUMNS = [("predictions", "plan", "TEXT"), ("paper", "plan", "TEXT"), ("predictions", "tg", "INT"),
                 ("predictions", "mode", "TEXT"), ("paper", "mode", "TEXT"),
                 ("outcomes", "ret63", "REAL"), ("outcomes", "spy63", "REAL")]


def plan_text(plan: dict | None) -> str | None:
    """Compact form of an exit plan: stop|target|days|trailing (empty = none)."""
    if not plan:
        return None
    f = lambda v: "" if v in (None, 0) else f"{float(v):g}"  # noqa: E731
    return "|".join([f(plan.get("stop_atr")), f(plan.get("target_r")), str(int(plan.get("window") or 63)),
                     f(plan.get("trail_atr"))])


def plan_from_text(s: str | None, default: dict | None = None) -> dict | None:
    if not s:
        return default
    try:
        a, b, c, d = (s.split("|") + ["", "", "", ""])[:4]
        return {"stop_atr": float(a), "target_r": float(b) if b else None, "window": int(c or 63),
                "trail_atr": float(d) if d else None}
    except ValueError:
        return default


def spearman(x: pd.Series, y: pd.Series) -> float:
    """Rank correlation without SciPy (Pearson correlation of the ranks)."""
    rx, ry = x.rank(), y.rank()
    if rx.std() == 0 or ry.std() == 0:
        return 0.0
    v = float(rx.corr(ry))
    return 0.0 if np.isnan(v) else v


class Journal:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.conn = sqlite3.connect(self.path)
        self.conn.executescript(SCHEMA)
        for table, col, typ in ADDED_COLUMNS:
            have = {r[1] for r in self.conn.execute(f"PRAGMA table_info({table})")}
            if col not in have:
                self.conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {typ}")
        self.conn.commit()

    def close(self):
        self.conn.commit()
        self.conn.close()

    # ------------------------------------------------------------ housekeeping
    def void_partial_runs(self, min_share: float = 0.4) -> list[str]:
        """Deletes scans that saw only a fraction of the market and everything that came out of them (on 16/12 and
        23/12/2026 Yahoo sent prices for 20 and 7 stocks, and the scan 'chose' from those). A normal scan checks about
        the same number of stocks every day, so a day with less than 40% of the usual number is a broken one."""
        rows = self.conn.execute("SELECT run_date, n_candidates, n_picks FROM runs ORDER BY run_date").fetchall()
        if len(rows) < 8:
            return []
        usual = float(np.median([n or 0 for _d, n, _p in rows]))
        bad = [d for d, n, _p in rows if (n or 0) < min_share * usual]
        for d in bad:
            bars = {r[0] for r in self.conn.execute("SELECT DISTINCT bar_date FROM predictions WHERE run_date=?", (d,)) if r[0]}
            picks = {r[0] for r in self.conn.execute("SELECT ticker FROM candidates WHERE run_date=? AND pick=1", (d,))}
            for t in picks:   # the paper trade that this scan opened (filled on the next trading day at the latest)
                for b in bars or {d}:
                    self.conn.execute("DELETE FROM paper WHERE ticker=? AND entry_date>=? AND entry_date<=?",
                                      (t, b, (date.fromisoformat(b) + timedelta(days=5)).isoformat()))
            for table in ("candidates", "evaluations", "predictions", "outcomes", "runs"):
                self.conn.execute(f"DELETE FROM {table} WHERE run_date=?", (d,))
        if bad:
            self.conn.execute("INSERT INTO review_log (date, kind, text) VALUES (?,?,?)", (
                date.today().isoformat(), "clean",
                "מחקתי מהיומן סריקות שבורות, שבהן התקבלו מחירים רק למעט מניות: "
                + ", ".join(f"{date.fromisoformat(d):%d/%m}" for d in bad)))
        self.conn.commit()
        return bad

    def missing_modes(self) -> bool:
        return self.conn.execute("SELECT 1 FROM predictions WHERE mode IS NULL LIMIT 1").fetchone() is not None

    def fill_modes(self, modes: dict[str, str]) -> int:
        """How the picks of each past day were chosen (model / rule / score), for days saved before it was recorded.
        The first versions chose by the combined score, so a day without a record gets that."""
        n = 0
        for d, m in modes.items():
            n += self.conn.execute("UPDATE predictions SET mode=? WHERE run_date=? AND mode IS NULL", (m, d)).rowcount
        n += self.conn.execute("UPDATE predictions SET mode='score' WHERE mode IS NULL").rowcount
        self.conn.commit()
        return n

    # ------------------------------------------------------------ runs
    def record_run(self, run_date: date, regime: dict, results: list[dict], n_picks: int) -> None:
        d = run_date.isoformat()
        c = self.conn
        c.execute("DELETE FROM candidates WHERE run_date=?", (d,))
        c.execute("INSERT OR REPLACE INTO runs VALUES (?,?,?,?,?)",
                  (d, regime.get("score"), regime.get("label"), len(results), n_picks))
        rows = []
        for r in results:
            sig = {k: [round(s.score, 4), round(s.conf, 3)] for k, s in r["signals"].items()}
            rows.append((d, r["ticker"], r["price"], r["upside"], r["risk"], r["coverage"], int(r["pick"]),
                         json.dumps(sig), json.dumps(r["why"], ensure_ascii=False)))
        c.executemany("INSERT OR REPLACE INTO candidates VALUES (?,?,?,?,?,?,?,?,?)", rows)
        c.commit()

    # ------------------------------------------------------------ evaluation
    def pending(self, today: date) -> list[tuple[str, str, float, int]]:
        out = []
        for h in HORIZONS:
            cutoff = (today - timedelta(days=h)).isoformat()
            q = """SELECT c.run_date, c.ticker, c.price FROM candidates c
                   LEFT JOIN evaluations e ON e.run_date=c.run_date AND e.ticker=c.ticker AND e.horizon=?
                   WHERE e.ticker IS NULL AND c.run_date<=?"""
            out += [(rd, t, p, h) for rd, t, p in self.conn.execute(q, (h, cutoff))]
        return out

    def evaluate(self, panel: dict[str, pd.DataFrame], today: date) -> int:
        close, high = panel["Close"], panel["High"]
        if close.empty or "SPY" not in close.columns:
            return 0
        spy = close["SPY"].dropna()
        rows = []
        for run_date, ticker, price, h in self.pending(today):
            if ticker not in close.columns or not price:
                continue
            s = close[ticker].dropna()
            start, target = pd.Timestamp(run_date), pd.Timestamp(run_date) + pd.Timedelta(days=h)
            after = s[s.index >= target]
            if after.empty:
                continue
            end_date = after.index[0]
            ret = float(after.iloc[0] / price - 1)
            spy_start = spy[spy.index <= start]
            spy_end = spy[spy.index >= target]
            spy_ret = float(spy_end.iloc[0] / spy_start.iloc[-1] - 1) if len(spy_start) and len(spy_end) else 0.0
            window = high[ticker][(high.index > start) & (high.index <= end_date)].dropna()
            max_gain = float(window.max() / price - 1) if len(window) else ret
            rows.append((run_date, ticker, h, ret, spy_ret, ret - spy_ret, max_gain))
        self.conn.executemany("INSERT OR REPLACE INTO evaluations VALUES (?,?,?,?,?,?,?)", rows)
        self.conn.commit()
        return len(rows)

    def evaluated_frame(self, horizon: int) -> pd.DataFrame:
        q = """SELECT c.run_date, c.ticker, c.upside, c.risk, c.pick, c.signals, e.ret, e.excess, e.max_gain
               FROM candidates c JOIN evaluations e ON e.run_date=c.run_date AND e.ticker=c.ticker
               WHERE e.horizon=?"""
        return pd.read_sql_query(q, self.conn, params=(horizon,))

    # ------------------------------------------------------------ learning
    def learn(self, signal_names: list[str], cfg: dict, skip: set | None = None) -> dict:
        """30-day check of every signal. `skip`: signals whose weight the self-review already sets from the
        plan-based results (it has the better measure once there is enough data)."""
        skip = skip or set()
        h = int(cfg.get("horizon_days", 30))
        h = h if h in HORIZONS else 30
        df = self.evaluated_frame(h)
        stats = {"n": len(df), "signals": {}, "factors": {}}
        if df.empty:
            return stats
        parsed = df["signals"].apply(json.loads)
        for name in signal_names:
            sc = parsed.apply(lambda d, n=name: d.get(n, [None, 0]))
            mask = sc.apply(lambda x: x[0] is not None and x[1] > 0)
            if mask.sum() < 10:
                continue
            x = sc[mask].apply(lambda v: v[0]).astype(float)
            y = df.loc[mask, "excess"].astype(float)
            ic = spearman(x, y)
            ic = 0.0 if np.isnan(ic) else ic
            n = int(mask.sum())
            stats["signals"][name] = {"ic": ic, "n": n}
            if n >= cfg.get("min_samples", 60) and name not in skip:
                f = clip(1 + cfg.get("gain", 5.0) * ic, cfg.get("min_factor", 0.25), cfg.get("max_factor", 2.0))
                stats["factors"][name] = f
                self.conn.execute("INSERT OR REPLACE INTO weights VALUES (?,?,?,?,?)",
                                  (name, f, ic, n, date.today().isoformat()))
        self.conn.commit()
        picks = df[df["pick"] == 1]
        stats["picks"] = {
            "n": len(picks),
            "avg_excess": float(picks["excess"].mean()) if len(picks) else None,
            "hit_rate": float((picks["excess"] > 0).mean()) if len(picks) else None,
            "explosive_rate": float((picks["max_gain"] >= 0.30).mean()) if len(picks) else None,
        }
        stats["all"] = {
            "avg_excess": float(df["excess"].mean()),
            "explosive_rate": float((df["max_gain"] >= 0.30).mean()),
        }
        stats["horizon"] = h
        return stats

    def factors(self) -> dict[str, float]:
        return {s: f for s, f in self.conn.execute("SELECT signal, factor FROM weights")}

    # ------------------------------------------------------------ analyst firms
    def add_firm_calls(self, calls: list[dict]) -> None:
        self.conn.executemany(
            "INSERT OR REPLACE INTO firm_calls VALUES (?,?,?,?,?,?)",
            [(c["firm"], c["ticker"], c["date"], c["direction"], c["excess"], c["hit"]) for c in calls])
        self.conn.commit()

    def firm_calls(self) -> list[dict]:
        cur = self.conn.execute("SELECT firm, ticker, date, direction, excess, hit FROM firm_calls")
        return [dict(zip(("firm", "ticker", "date", "direction", "excess", "hit"), r)) for r in cur]

    # ------------------------------------------------------------ options history
    def add_option_volume(self, ticker: str, d: date, total: float) -> None:
        self.conn.execute("INSERT OR REPLACE INTO options_hist VALUES (?,?,?)", (ticker, d.isoformat(), total))

    def option_history(self, ticker: str, before: date, n: int = 30) -> list[float]:
        cur = self.conn.execute("SELECT total_vol FROM options_hist WHERE ticker=? AND date<? ORDER BY date DESC LIMIT ?",
                                (ticker, before.isoformat(), n))
        return [r[0] for r in cur]

    # ------------------------------------------------------------ paper trading
    # A pick becomes a 'pending' order. It is filled at the open of the first trading day after the prices the scan
    # used (what you could really get), keeping the same dollar distance to the stop.
    def _rows(self, where: str = "") -> list[dict]:
        cols = [d[1] for d in self.conn.execute("PRAGMA table_info(paper)")]
        return [dict(zip(cols, r)) for r in self.conn.execute(f"SELECT * FROM paper {where} ORDER BY entry_date, id")]

    def open_positions(self, mode: str | None = None) -> list[dict]:
        """mode: only the positions one way of choosing opened."""
        rows = self._rows("WHERE status IN ('open', 'pending')")
        return rows if mode is None else [r for r in rows if r.get("mode") == mode]

    def paper_open(self, picks: list[dict], today: date, max_open: int, bar_date: date | None = None,
                   max_new: int = 0, plan: dict | None = None, mode: str | None = None) -> int:
        """bar_date: the day of the last prices the scan used (the order fills on the next trading day's open).
        max_new: at most this many new positions a day (0 = no limit), so the portfolio keeps taking new picks
        over time instead of filling up on the first day.
        mode: the way of choosing. Each one fills its own account, so an old method's positions don't take the place
        of the new one's."""
        held = {p["ticker"] for p in self.open_positions(mode)}
        n_open = len(held)
        ref = (bar_date or today).isoformat()
        # a second scan of the same trading day must not buy another round of new positions
        opened = self.conn.execute("SELECT COUNT(*) FROM paper WHERE status='pending' AND entry_date=?", (ref,)).fetchone()[0]
        before = opened
        for r in picks:
            pl = r.get("plan") or {}
            if r["ticker"] in held or n_open >= max_open or not pl.get("shares"):
                continue
            if max_new and opened >= max_new:
                break
            self.conn.execute(
                "INSERT INTO paper (ticker, entry_date, entry_price, initial_stop, stop, atr, shares, status, last_price, "
                "plan, mode) VALUES (?,?,?,?,?,?,?, 'pending', ?, ?, ?)",
                (r["ticker"], ref, r["price"], pl["stop"], pl["stop"], r.get("atr"), pl["shares"], r["price"],
                 plan_text(plan), mode))
            n_open += 1
            opened += 1
        self.conn.commit()
        return opened - before

    def paper_update(self, panel: dict[str, pd.DataFrame], today: date, cfg: dict, atr_mult: float,
                     target_r: float | None = None, default_plan: dict | None = None) -> None:
        """Replays every open position from its entry with its plan: stop, target (entry + target_r x the initial
        risk) or none, trailing stop or fixed, and a maximum holding time in trading days."""
        o, h, lo, c = panel["Open"], panel["High"], panel["Low"], panel["Close"]
        # an exit far below its stop may have come from one wrong price: replayed again on the cleaned prices, and
        # reopened if the market never really reached the stop
        suspect = [dict(r, status="open", _was_closed=True) for r in self._rows("WHERE status='closed' AND "
                   "exit_reason IN ('stop','gap') AND exit_price < 0.85 * stop")]
        for p in self.open_positions() + suspect:
            t = p["ticker"]
            if t not in c.columns:
                continue
            pl = plan_from_text(p.get("plan"), default_plan)
            tr_ = pl.get("target_r") if pl else target_r
            if pl is not None and not cfg.get("take_profit", True):
                tr_ = None
            trail = (pl or {}).get("trail_atr") or (atr_mult if cfg.get("trailing_stop") else None)
            window = int((pl or {}).get("window") or 0)
            bars = pd.DataFrame({"o": o[t], "h": h[t], "l": lo[t], "c": c[t]}).dropna()
            bars = bars[bars.index > pd.Timestamp(p["entry_date"])]
            if p["status"] == "pending":
                if bars.empty:
                    continue
                fill_day = bars.index[0]
                dist = max(0.01, p["entry_price"] - p["initial_stop"])
                fill = float(bars["o"].iloc[0])
                p.update(entry_date=fill_day.date().isoformat(), entry_price=fill,
                         initial_stop=max(0.01, fill - dist), stop=max(0.01, fill - dist), status="open")
                self.conn.execute("UPDATE paper SET entry_date=?, entry_price=?, initial_stop=?, stop=?, status='open' "
                                  "WHERE id=?", (p["entry_date"], fill, p["initial_stop"], p["stop"], p["id"]))
                bars = bars[bars.index >= fill_day]
                first_is_fill = True
            else:
                bars = pd.DataFrame({"o": o[t], "h": h[t], "l": lo[t], "c": c[t]}).dropna()
                bars = bars[bars.index >= pd.Timestamp(p["entry_date"])]   # replay from the fill day itself
                first_is_fill = True
            stop, high_close = p["initial_stop"], p["entry_price"]   # replay from the entry: same result every day
            risk = p["entry_price"] - p["initial_stop"]
            target = p["entry_price"] + tr_ * risk if tr_ and risk > 0 else None
            exit_price = exit_date = reason = None
            for i, (d, b) in enumerate(bars.iterrows()):
                first = first_is_fill and i == 0
                if not first and b["o"] <= stop:   # gapped through the stop
                    exit_price, exit_date, reason = b["o"], d, "stop"
                    break
                if target and not first and b["o"] >= target:   # gapped above the target
                    exit_price, exit_date, reason = b["o"], d, "target"
                    break
                if b["l"] <= stop:   # a day that touches both counts as the stop (conservative)
                    exit_price, exit_date, reason = stop, d, "stop"
                    break
                if target and b["h"] >= target:
                    exit_price, exit_date, reason = target, d, "target"
                    break
                high_close = max(high_close, b["c"])
                if trail and p["atr"]:
                    stop = max(stop, high_close - trail * p["atr"])
                if window and i + 1 >= window:   # held the plan's number of trading days: sell at the close
                    exit_price, exit_date, reason = b["c"], d, "time"
                    break
            last = float(bars["c"].iloc[-1]) if len(bars) else (p.get("last_price") or p["entry_price"])
            held_days = (today - date.fromisoformat(p["entry_date"])).days
            if reason is None and not window and held_days >= cfg.get("max_hold_days", 90) and len(bars):
                exit_price, exit_date, reason = last, bars.index[-1], "time"
            if reason == "stop" and exit_price < 0.85 * stop:   # opened far below the stop: a gap, not the stop
                reason = "gap"
            if reason:
                self.conn.execute("UPDATE paper SET status='closed', exit_date=?, exit_price=?, exit_reason=?, stop=?, "
                                  "last_price=? WHERE id=?",
                                  (pd.Timestamp(exit_date).date().isoformat(), float(exit_price), reason, stop,
                                   float(exit_price), p["id"]))
            elif p.get("_was_closed"):
                self.conn.execute("UPDATE paper SET status='open', exit_date=NULL, exit_price=NULL, exit_reason=NULL, "
                                  "stop=?, last_price=? WHERE id=?", (stop, last, p["id"]))
            else:
                self.conn.execute("UPDATE paper SET stop=?, last_price=? WHERE id=?", (stop, last, p["id"]))
        self.conn.commit()

    def paper_account(self, panel: dict[str, pd.DataFrame], account: float, cost: float = 0.002,
                      max_points: int = 260, mode: str | None = None) -> dict | None:
        """The paper trades as one real account: it starts with `account` dollars, buys only with the cash it has (a
        trade that finds less cash is smaller, one that finds none is skipped), pays the trading costs, and is worth
        cash + stocks at every close. Next to it the same money in the S&P 500 from the same day.
        mode: only the trades of one way of choosing."""
        rows = [r for r in self._rows("WHERE status IN ('open','closed')") if mode is None or r.get("mode") == mode]
        C = panel["Close"]
        if not rows or C.empty or "SPY" not in C.columns:
            return None
        first = pd.Timestamp(min(r["entry_date"] for r in rows))
        start = int(C.index.searchsorted(first))
        if start < 1 or start >= len(C.index):
            return None
        idx = C.index[start:]
        names = sorted({r["ticker"] for r in rows if r["ticker"] in C.columns})
        px = C.loc[C.index[start - 1]:, names].ffill()
        buys, sells = {}, {}
        for r in rows:
            buys.setdefault(int(idx.searchsorted(pd.Timestamp(r["entry_date"]))), []).append(r)
            if r["status"] == "closed" and r["exit_date"]:
                sells.setdefault(int(idx.searchsorted(pd.Timestamp(r["exit_date"]))), []).append(r)
        cash, held, value, used, skipped, smaller = float(account), {}, [], [], 0, 0
        for i, d in enumerate(idx):
            for r in buys.get(i, []):
                want = r["shares"] * r["entry_price"]
                pay = min(want, cash / (1 + cost / 2))
                if pay < 0.2 * want or pay < 50:
                    skipped += 1
                    continue
                smaller += int(pay < 0.98 * want)
                held[r["id"]] = (r, pay / r["entry_price"])
                cash -= pay * (1 + cost / 2)
            for r in sells.get(i, []):
                if r["id"] in held:
                    cash += held.pop(r["id"])[1] * r["exit_price"] * (1 - cost / 2)
            worth = 0.0
            for r, sh in held.values():
                p = px[r["ticker"]].get(d) if r["ticker"] in px.columns else None
                worth += sh * float(p if p is not None and np.isfinite(p) else r["last_price"] or r["entry_price"])
            value.append(cash + worth)
            used.append(worth / (cash + worth) if cash + worth > 0 else 0.0)
        spy = C["SPY"].ffill()
        base = float(spy.iloc[start - 1])
        s = (spy.iloc[start:] / base * account).to_numpy(dtype=float)
        v = np.asarray(value, dtype=float)
        dates = [C.index[start - 1]] + list(idx)
        v, s = np.r_[account, v], np.r_[account, s]
        dd = lambda x: float((x / np.maximum.accumulate(x) - 1).min())  # noqa: E731
        step = max(1, int(np.ceil(len(v) / max_points)))
        keep = sorted(set(range(0, len(v), step)) | {len(v) - 1})
        return {"start": float(account), "since": dates[0].date().isoformat(), "value": round(float(v[-1]), 2),
                "ret": float(v[-1] / account - 1), "spy_ret": float(s[-1] / account - 1), "max_dd": dd(v),
                "spy_max_dd": dd(s), "cash": round(cash, 2), "cash_share": round(1 - used[-1], 4),
                "skipped": skipped, "smaller": smaller, "dates": [dates[i].date().isoformat() for i in keep],
                "curve": [round(float(v[i]), 1) for i in keep], "spy": [round(float(s[i]), 1) for i in keep]}

    def paper_summary(self, spy: pd.Series | None, target_r: float | None = None,
                      default_plan: dict | None = None) -> dict:
        rows = self._rows()
        if not rows:
            return {"n": 0}
        closed = [r for r in rows if r["status"] == "closed"]
        open_ = [r for r in rows if r["status"] == "open"]
        pending = [r for r in rows if r["status"] == "pending"]
        pnl = lambda r, px: (px - r["entry_price"]) * r["shares"]  # noqa: E731
        realized = sum(pnl(r, r["exit_price"]) for r in closed)
        unrealized = sum(pnl(r, r["last_price"] or r["entry_price"]) for r in open_)
        invested = sum(r["entry_price"] * r["shares"] for r in closed + open_)
        rets = [r["exit_price"] / r["entry_price"] - 1 for r in closed]
        wins = [x for x in rets if x > 0]
        losses = [x for x in rets if x <= 0]
        first = rows[0]["entry_date"]
        spy_ret = None
        if spy is not None and len(spy.dropna()):
            s = spy.dropna()
            base = s[s.index <= pd.Timestamp(first)]
            if len(base):
                spy_ret = float(s.iloc[-1] / base.iloc[-1] - 1)
        def tgt(r):
            pl = plan_from_text(r.get("plan"), default_plan)
            tr_ = (pl or {}).get("target_r") if pl else target_r
            if not target_r and pl is None:
                return None
            return (r["entry_price"] + tr_ * (r["entry_price"] - r["initial_stop"])
                    if tr_ and r["initial_stop"] and r["entry_price"] > r["initial_stop"] else None)
        days = lambda r: (plan_from_text(r.get("plan"), default_plan) or {}).get("window")  # noqa: E731
        pos = lambda r, st: {"ticker": r["ticker"], "entry": r["entry_price"], "last": r["last_price"],  # noqa: E731
                             "stop": r["stop"], "target": tgt(r), "since": r["entry_date"], "status": st,
                             "shares": r["shares"], "mode": r.get("mode"), "days": days(r),
                             "ret": (r["last_price"] or r["entry_price"]) / r["entry_price"] - 1 if st == "open" else 0.0}
        return {
            "n": len(rows), "open": len(open_), "pending": len(pending), "closed": len(closed), "since": first,
            "realized": realized, "unrealized": unrealized,
            "return_on_invested": (realized + unrealized) / invested if invested else None,
            "win_rate": len(wins) / len(rets) if rets else None,
            "avg_win": float(np.mean(wins)) if wins else None,
            "avg_loss": float(np.mean(losses)) if losses else None,
            "spy_ret": spy_ret,
            "open_positions": [pos(r, "open") for r in open_] + [pos(r, "pending") for r in pending],
            "closed_positions": [{"ticker": r["ticker"], "entry": r["entry_price"], "exit": r["exit_price"],
                                  "since": r["entry_date"], "until": r["exit_date"], "reason": r["exit_reason"], "mode": r.get("mode"),
                                  "ret": r["exit_price"] / r["entry_price"] - 1} for r in closed[-30:]][::-1],
        }

    # ------------------------------------------------------------ Telegram channels: what was read and taken
    def tg_record(self, read_at: str, mode: str, per: dict, mentions: list[dict], keep_days: int = 400) -> int:
        """Log one read of the channels and every stock mention in it (a post seen again is not counted twice).
        Returns how many mentions were new."""
        c = self.conn
        before = c.total_changes
        c.executemany("INSERT OR IGNORE INTO tg_mentions VALUES (?,?,?,?,?,?,?)",
                      [(m["u"], m["ticker"], m.get("name"), m.get("c"), m.get("d"), m.get("t"), read_at)
                       for m in mentions if m.get("u")])
        new = c.total_changes - before
        c.execute("INSERT INTO tg_reads (ts, mode, posts, per) VALUES (?,?,?,?)",
                  (read_at, mode, int(sum(per.values())), json.dumps(per, ensure_ascii=False)))
        cutoff = (date.fromisoformat(read_at[:10]) - timedelta(days=keep_days)).isoformat()
        c.execute("DELETE FROM tg_mentions WHERE COALESCE(date, seen) < ?", (cutoff,))
        c.execute("DELETE FROM tg_reads WHERE id NOT IN (SELECT id FROM tg_reads ORDER BY id DESC LIMIT 300)")
        c.commit()
        return new

    def tg_reads(self, n: int = 30) -> list[dict]:
        rows = self.conn.execute("SELECT ts, mode, posts, per FROM tg_reads ORDER BY id DESC LIMIT ?", (n,)).fetchall()
        return [{"ts": ts, "mode": mode, "posts": posts, "per": json.loads(per or "{}")} for ts, mode, posts, per in rows]

    def tg_stocks(self, limit: int = 200) -> dict:
        """Every stock the channels mentioned since the log started: how often, when, where, and the newest posts."""
        rows = self.conn.execute("SELECT url, ticker, name, channel, date, headline, seen FROM tg_mentions "
                                 "ORDER BY COALESCE(date, seen) DESC").fetchall()
        by: dict[str, dict] = {}
        for url, tk, name, ch, d, head, seen in rows:
            x = by.setdefault(tk, {"ticker": tk, "name": name, "n": 0, "first": None, "last": None, "channels": {},
                                   "tg": []})
            x["n"] += 1
            when = d or seen
            x["last"] = max(x["last"] or when, when)
            x["first"] = min(x["first"] or when, when)
            x["channels"][ch] = x["channels"].get(ch, 0) + 1
            if len(x["tg"]) < 3:
                x["tg"].append({"d": d, "t": head, "u": url, "c": ch})
        stocks = sorted(by.values(), key=lambda x: (x["n"], x["last"] or ""), reverse=True)
        first, reads = self.conn.execute("SELECT MIN(ts), COUNT(*) FROM tg_reads").fetchone()
        return {"stocks": stocks[:limit], "n_stocks": len(stocks), "n_mentions": len(rows), "since": first,
                "reads": reads or 0}

