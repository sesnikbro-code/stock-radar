"""Version 9: the market clock, only finished trading days, broken scans out of the journal, the paper account as a
real account, results of each way of choosing, quiet hours."""
import json
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "ci"))

from radar import usmarket as M  # noqa: E402
from radar.alerts import quiet_now  # noqa: E402
from radar.dataguard import finished_days, missing_last_day  # noqa: E402
from radar.journal import Journal  # noqa: E402

utc = lambda s: datetime.fromisoformat(s).replace(tzinfo=timezone.utc)  # noqa: E731


def panel(days, names=("SPY", "AAA", "BBB"), last_missing=()):
    idx = pd.bdate_range(end=days, periods=60) if isinstance(days, str) else days
    rng = np.random.default_rng(3)
    c = pd.DataFrame({n: 50 * np.exp(np.cumsum(rng.normal(0.0005, 0.01, len(idx)))) for n in names}, index=idx)
    p = {"Close": c, "Open": c * 0.999, "High": c * 1.01, "Low": c * 0.99, "Volume": c * 0 + 1e6}
    for n in last_missing:
        for f in p:
            p[f].loc[idx[-1], n] = np.nan
    return p


class TestMarketClock(unittest.TestCase):
    def test_holidays_and_early_closes(self):
        self.assertIn(date(2026, 4, 3), M.holidays(2026))       # Good Friday
        self.assertIn(date(2026, 7, 3), M.holidays(2026))       # July 4th on a Saturday
        self.assertNotIn(date(2021, 12, 31), M.holidays(2021))  # New Year's Day on a Saturday is not moved
        self.assertFalse(M.is_trading_day(date(2026, 12, 25)))
        self.assertEqual(M.close_at(date(2026, 12, 24)).hour, 13)
        self.assertEqual(M.close_at(date(2026, 11, 27)).hour, 13)

    def test_last_session(self):
        for now, want in (("2026-12-25T02:00", "2026-12-24"), ("2026-12-24T18:10", "2026-12-23"), ("2026-12-24T18:25", "2026-12-24"),
                          ("2026-12-08T15:12", "2026-12-07"),   # the market was open: the day before counts
                          ("2026-12-28T10:00", "2026-12-24"), ("2026-07-01T20:25", "2026-07-01"), ("2026-03-08T12:00", "2026-03-06")):
            self.assertEqual(M.last_session(utc(now)).isoformat(), want, now)
        self.assertTrue(M.is_open(utc("2026-12-08T15:12")))
        self.assertFalse(M.is_open(utc("2026-12-24T18:10")))

    def test_same_clock_in_the_app(self):
        js = (ROOT / "docs" / "app.js").read_text(encoding="utf-8")
        for needed in ("function closingBell", "function lastClose", "function easter"):
            self.assertIn(needed, js)


class TestFinishedDays(unittest.TestCase):
    def test_an_open_day_is_dropped(self):
        p = panel("2026-12-08")
        q, info = finished_days(p, "2026-12-07")
        self.assertEqual(info["bar_date"], "2026-12-07")
        self.assertEqual(info["unfinished"], 1)
        self.assertEqual(len(q["Volume"]), 59)

    def test_a_day_that_arrived_for_few_stocks_is_dropped(self):
        names = ["SPY"] + [f"S{i}" for i in range(40)]
        p = panel("2026-12-22", names, last_missing=names[7:])
        q, info = finished_days(p, "2026-12-22")
        self.assertEqual(info["bar_date"], "2026-12-21")
        self.assertEqual(info["missing"], 1)
        p = panel("2026-12-22", names, last_missing=names[-3:])
        self.assertEqual(finished_days(p, "2026-12-22")[1]["bar_date"], "2026-12-22")

    def test_a_day_completed_for_the_traded_stocks_counts(self):
        """25/12: Yahoo sent 24/12 for nobody, it was completed for all 3,397 traded stocks, and then thrown away because
        the other 2,600, which hardly trade, still missed it."""
        from radar.dataguard import traded_names
        idx = pd.bdate_range("2026-10-01", "2026-12-24")
        cols = [f"T{i:03}" for i in range(100)]
        c = pd.DataFrame(20.0, index=idx, columns=cols)
        v = pd.DataFrame(1e6, index=idx, columns=cols)
        v[cols[55:]] = 100.0                                   # 45 of 100 hardly trade
        c.loc[idx[-1]] = np.nan
        p = {"Close": c, "Open": c.copy(), "High": c.copy(), "Low": c.copy(), "Volume": v}
        lost, traded = missing_last_day(p, "2026-12-24", 2.5e6), traded_names(p, "2026-12-24", 2.5e6)
        self.assertEqual((lost, traded), (cols[:55], cols[:55]))
        for f in ("Close", "Open", "High", "Low"):
            p[f].loc[idx[-1], lost] = 21.0
        self.assertEqual(finished_days(p, "2026-12-24")[1]["bar_date"], "2026-12-23")
        q, info = finished_days(p, "2026-12-24", names=traded)
        self.assertEqual((info["bar_date"], info["missing"]), ("2026-12-24", 0))
        p["Close"].loc[idx[-1], cols[10:]] = np.nan             # really missing: the day before is used
        self.assertEqual(finished_days(p, "2026-12-24", names=traded)[1]["bar_date"], "2026-12-23")

    def test_who_misses_the_last_day(self):
        p = panel("2026-12-22", last_missing=("BBB",))
        self.assertEqual(missing_last_day(p, "2026-12-22"), ["BBB"])
        self.assertEqual(missing_last_day(p, "2026-12-23"), ["SPY", "AAA"])     # the day is not there at all


class TestNeedScan(unittest.TestCase):
    def test_once_per_trading_day(self):
        import need_scan
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "docs" / "data").mkdir(parents=True)
            f = root / "docs" / "data" / "latest.json"
            old, need_scan.ROOT = need_scan.ROOT, root
            try:
                self.assertEqual(need_scan.main(utc("2026-12-25T02:00")), "yes")            # nothing yet
                f.write_text(json.dumps({"date": "2026-12-24", "spark_dates": ["2026-12-22", "2026-12-23"]}))
                self.assertEqual(need_scan.main(utc("2026-12-24T17:00")), "no")
                self.assertEqual(need_scan.main(utc("2026-12-25T02:00")), "yes")
                f.write_text(json.dumps({"bar_date": "2026-12-24"}))
                self.assertEqual(need_scan.main(utc("2026-12-28T12:00")), "no")
                f.write_text(json.dumps({"bar_date": "2026-12-24", "degraded": ["x"]}))
                self.assertEqual(need_scan.main(utc("2026-12-28T12:00")), "yes")
            finally:
                need_scan.ROOT = old


class TestJournal(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory()
        self.j = Journal(Path(self.d.name) / "j.sqlite")

    def tearDown(self):
        self.j.close()
        self.d.cleanup()

    def add_run(self, day, n, pick="AAA"):
        c = self.j.conn
        c.execute("INSERT INTO runs VALUES (?,?,?,?,?)", (day, 0, "", n, 1))
        c.execute("INSERT INTO candidates (run_date, ticker, price, pick) VALUES (?,?,10,1)", (day, pick))
        bar = (date.fromisoformat(day) - timedelta(days=1)).isoformat()
        c.execute("INSERT INTO predictions (run_date, ticker, bar_date, pick) VALUES (?,?,?,1)", (day, pick, bar))

    def test_broken_scans_are_removed_with_their_trades(self):
        for k in range(1, 12):
            self.add_run(f"2026-12-{k:02d}", 110)
        self.add_run("2026-12-16", 20, "MBWM")
        self.j.conn.execute("INSERT INTO paper (ticker, entry_date, entry_price, shares, status) VALUES ('MBWM','2026-12-16',50,10,'open')")
        self.j.conn.execute("INSERT INTO paper (ticker, entry_date, entry_price, shares, status) VALUES ('AAA','2026-12-02',10,10,'open')")
        self.assertEqual(self.j.void_partial_runs(), ["2026-12-16"])
        self.assertEqual([r[0] for r in self.j.conn.execute("SELECT ticker FROM paper")], ["AAA"])
        self.assertEqual(self.j.conn.execute("SELECT COUNT(*) FROM predictions WHERE run_date='2026-12-16'").fetchone()[0], 0)
        self.assertEqual(self.j.void_partial_runs(), [])        # nothing to do the second time

    def test_modes_of_old_days(self):
        self.add_run("2026-10-30", 110)
        self.add_run("2026-12-02", 110)
        self.assertTrue(self.j.missing_modes())
        self.j.fill_modes({"2026-12-02": "rule:calm_momentum"})
        self.assertEqual([r[0] for r in self.j.conn.execute("SELECT mode FROM predictions ORDER BY run_date")], ["score", "rule:calm_momentum"])
        self.assertFalse(self.j.missing_modes())

    def test_second_scan_of_a_day_buys_no_second_round(self):
        pick = lambda t: {"ticker": t, "price": 10.0, "atr": 0.5, "plan": {"stop": 9.0, "shares": 5}}  # noqa: E731
        day, bar = date(2026, 12, 23), date(2026, 12, 22)
        self.assertEqual(self.j.paper_open([pick(t) for t in "ABCDE"], day, 20, bar_date=bar, max_new=3), 3)
        self.assertEqual(self.j.paper_open([pick(t) for t in "FGHIJ"], day, 20, bar_date=bar, max_new=3), 0)
        self.assertEqual(self.j.paper_open([pick(t) for t in "FGHIJ"], day, 20, bar_date=date(2026, 12, 23), max_new=3), 3)

    def test_the_account_never_buys_with_money_it_does_not_have(self):
        idx = pd.bdate_range("2026-11-02", periods=30)
        c = pd.DataFrame({"SPY": np.linspace(100, 110, 30), "AAA": np.linspace(10, 20, 30), "BBB": np.full(30, 10.0)}, index=idx)
        p = {"Close": c}
        ins = "INSERT INTO paper (ticker, entry_date, entry_price, shares, status, exit_date, exit_price, last_price) VALUES (?,?,?,?,?,?,?,?)"
        d = lambda i: idx[i].date().isoformat()  # noqa: E731
        self.j.conn.execute(ins, ("AAA", d(1), float(c["AAA"].iloc[1]), 600, "closed", d(20), float(c["AAA"].iloc[20]), None))
        self.j.conn.execute(ins, ("BBB", d(2), 10.0, 900, "open", None, None, 10.0))     # wants 9,000, only ~3,800 is left
        a = self.j.paper_account(p, 10000, cost=0.0)
        self.assertEqual(a["smaller"], 1)
        self.assertGreater(a["ret"], 0.3)
        self.assertAlmostEqual(a["curve"][0], 10000)
        self.assertAlmostEqual(a["spy"][0], 10000)
        gain = 600 * (c["AAA"].iloc[20] - c["AAA"].iloc[1])
        self.assertAlmostEqual(a["value"], 10000 + gain, delta=1)
        self.assertGreaterEqual(a["cash"], 0)
        self.assertEqual(len(a["dates"]), len(a["curve"]))

    def test_every_method_has_its_own_account(self):
        idx = pd.bdate_range("2026-11-02", periods=30)
        c = pd.DataFrame({"SPY": np.linspace(100, 110, 30), "OLD": np.linspace(10, 5, 30), "NEW": np.linspace(10, 12, 30)}, index=idx)
        pick = lambda t: {"ticker": t, "price": 10.0, "atr": 0.5, "plan": {"stop": 7.5, "shares": 100}}  # noqa: E731
        d = lambda i: idx[i].date()  # noqa: E731
        hold = {"key": "hold", "stop_atr": 5.0, "target_r": None, "target_pct": None, "window": 126, "trail_atr": None}
        self.j.paper_open([pick("OLD")], d(1), 20, bar_date=d(0), mode="rule:calm_momentum")
        self.j.paper_open([pick("NEW")], d(1), 20, bar_date=d(0), plan=hold, mode="rule:calm_liquid")
        self.assertEqual([p["ticker"] for p in self.j.open_positions("rule:calm_liquid")], ["NEW"])
        self.j.conn.execute("UPDATE paper SET status='open', entry_date=?, last_price=entry_price", (d(1).isoformat(),))
        pos = {x["ticker"]: x for x in self.j.paper_summary(c["SPY"])["open_positions"]}
        self.assertEqual((pos["NEW"]["mode"], pos["NEW"]["days"], pos["NEW"]["target"]), ("rule:calm_liquid", 126, None))
        new, both = (self.j.paper_account({"Close": c}, 50000, 0.0, mode=m) for m in ("rule:calm_liquid", None))
        self.assertGreater(new["ret"], 0)
        self.assertLess(both["ret"], new["ret"])               # the old method's loss is not counted against the new one
        self.assertIsNone(self.j.paper_account({"Close": c}, 50000, 0.0, mode="rule:none"))


class TestByMethod(unittest.TestCase):
    def test_methods_are_not_mixed(self):
        from radar.review import by_method, method_name

        n = 6
        df = pd.DataFrame({"mode": ["score"] * n + ["rule:calm_momentum"] * n, "run_date": ["2026-10-10"] * n + ["2026-12-02"] * n,
                           "ret21": [0.05, -0.02, 0.03, 0.01, -0.04, 0.02] + [np.nan] * n, "spy21": [0.01] * n + [np.nan] * n,
                           "rx21": [0.0] * n + [np.nan] * n, "ret": [0.05] * n + [-0.01] * n, "spy": [0.01] * (2 * n),
                           "status": ["closed"] * n + ["open"] * n, "kind": [1, -1, 1, 0, -1, 1] + [0] * n})
        out = by_method(df)
        self.assertEqual([x["key"] for x in out], ["rule:calm_momentum", "score"])       # the newest first
        self.assertEqual(out[0]["graded"], 0)
        self.assertIsNone(out[0]["beat21"])
        self.assertAlmostEqual(out[1]["beat21"], 3 / 6)
        self.assertEqual((out[1]["target"], out[1]["stop"]), (3, 2))
        self.assertIn("מומנטום רגוע", method_name("rule:calm_momentum"))

    def test_a_stock_the_old_method_held_is_a_new_idea_of_the_new_one(self):
        from radar.review import by_method
        nan = [np.nan] * 3
        df = pd.DataFrame({"ticker": ["XERS", "XERS", "XERS"], "mode": ["rule:calm_momentum", "rule:calm_momentum", "rule:calm_liquid"],
                           "run_date": ["2026-12-19", "2026-12-22", "2026-12-25"], "ret21": nan, "spy21": nan, "rx21": nan, "ret63": nan,
                           "spy63": nan, "ret": nan, "spy": nan, "status": ["open"] * 3, "exit_date": [None] * 3, "kind": [0] * 3})
        m = {x["key"]: x for x in by_method(df)}
        self.assertEqual((m["rule:calm_liquid"]["n"], m["rule:calm_liquid"]["since"]), (1, "2026-12-25"))
        self.assertEqual((m["rule:calm_momentum"]["n"], m["rule:calm_momentum"]["last"]), (1, "2026-12-22"))

    def test_the_conclusions_say_when_the_numbers_are_of_older_methods(self):
        from radar.review import conclusions
        old = {"key": "score", "graded": 63, "since": "2026-10-08", "last": "2026-12-01"}
        new = {"key": "rule:calm_liquid", "graded": 0, "since": "2026-12-25", "last": "2026-12-25"}
        base = {"counts": {"graded": 97}, "score": {}, "final": {}}
        self.assertIn("מ־25/12", conclusions({**base, "methods": [new, old]})[0]["text"])
        self.assertFalse(any("שהוחלפו" in x["text"] for x in conclusions({**base, "methods": [{**new, "graded": 12}, old]})))
        self.assertFalse(any("שהוחלפו" in x["text"] for x in conclusions({**base, "methods": [old]})))

    def test_the_three_month_grade(self):
        from radar.review import by_method

        n = 4
        df = pd.DataFrame({"mode": ["rule:calm_liquid"] * n, "run_date": ["2026-12-28", "2026-12-28", "2026-12-29", "2027-04-01"],
                           "ret21": [0.02, 0.01, -0.01, np.nan], "spy21": [0.01] * 3 + [np.nan], "rx21": [0.0] * 3 + [np.nan],
                           "ret63": [0.10, -0.05, np.nan, np.nan], "spy63": [0.03, 0.03, np.nan, np.nan], "ret": [0.1, -0.05, 0.0, 0.0],
                           "spy": [0.03] * n, "status": ["open"] * n, "kind": [0] * n})
        m = by_method(df)[0]
        self.assertEqual((m["n"], m["graded"], m["graded63"]), (4, 3, 2))
        self.assertAlmostEqual(m["ret63"], 0.025)
        self.assertAlmostEqual(m["spy63"], 0.03)
        self.assertAlmostEqual(m["beat63"], 0.5)
        self.assertEqual(m["since"], "2026-12-28")


class TestFixedMethod(unittest.TestCase):
    def test_the_scan_uses_the_method_and_its_plan(self):
        from radar.pipeline import run_scan
        from radar.settings import load_settings

        with tempfile.TemporaryDirectory() as d:
            s = load_settings(root=ROOT)
            s.cfg["general"]["data_dir"], s.cfg["general"]["reports_dir"], s.root = str(Path(d) / "data"), str(Path(d) / "r"), Path(d)
            self.assertEqual(s.get("scan.method"), "calm_liquid")
            res = run_scan(s, demo=True, model_path=Path(d) / "none.json")     # no trained model is needed
            self.assertEqual(res["pick_mode"], "rule")
            self.assertEqual((res["method"]["key"], res["method"]["pinned"], res["method"]["active"]), ("calm_liquid", True, True))
            self.assertEqual((res["plan"]["stop_atr"], res["plan"]["target_r"], res["plan"]["window"]), (5.0, None, 126))
            self.assertTrue(res["picks"])
            for r in res["picks"]:
                p = r["plan"]
                self.assertIsNone(p["target"])
                self.assertEqual(p["days"], 126)
                self.assertLessEqual(p["pct_of_account"], 0.0501)      # 20 positions of 5%
                self.assertAlmostEqual((r["price"] - p["stop"]) / r["atr"], 5.0, delta=0.1)
                self.assertTrue(r["in_band"])
            from radar.export import scan_json
            out = scan_json(res)
            self.assertEqual(str(out["bar_date"]), out["spark_dates"][-1])
            json.dumps(out, default=str)

    def test_the_liquid_half_only(self):
        from radar import rules

        rng, n = np.random.default_rng(2), 400
        df = pd.DataFrame({"mom_6_1": rng.normal(0.1, 0.3, n), "dist_high": -rng.uniform(0, 0.5, n), "trend_50_200": 1.0,
                           "squeeze": 1.0, "atr_pct": rng.uniform(0.01, 0.1, n), "log_dollar_vol": rng.uniform(6.7, 10, n)})
        sc = rules.score_day(df, "calm_liquid").dropna()
        self.assertGreater(len(sc), 20)
        self.assertGreaterEqual(df.loc[sc.index, "log_dollar_vol"].min(), df["log_dollar_vol"].quantile(0.49))
        self.assertLessEqual(df.loc[sc.index, "atr_pct"].max(), df["atr_pct"].quantile(0.61))
        calm = rules.score_day(df, "calm_momentum").dropna()
        self.assertTrue(set(sc.index) <= set(calm.index))


class TestCompanyMemory(unittest.TestCase):
    """Yahoo refuses the company details on some runs: the sectors must not disappear with them."""

    def setUp(self):
        from radar.journal import Journal
        self.d = tempfile.TemporaryDirectory()
        self.j = Journal(Path(self.d.name) / "j.sqlite")

    def tearDown(self):
        self.j.close()
        self.d.cleanup()

    @staticmethod
    def td(ticker, info=None, sic=None, name=None):
        from radar.util import TickerData
        return TickerData(ticker=ticker, name=name or ticker, cik=1, price=10.0, tech={}, prices=pd.DataFrame(), info=info or {}, sic=sic)

    def test_remembered_and_completed(self):
        from radar import profiles

        good = self.td("AAA", {"sector": "Healthcare", "industry": "Biotechnology", "country": "Israel", "marketCap": 5e9,
                               "longName": "Aaa Bio"}, name="Aaa Bio")
        self.assertEqual(profiles.remember(self.j, [good, self.td("BBB")], date(2026, 12, 24)), 1)
        known = profiles.load(self.j)
        a, b, c = self.td("AAA", name="AAA BIO INC"), self.td("BBB", sic="7372"), self.td("CCC")
        got = [profiles.complete(x, known, date(2026, 12, 28)) for x in (a, b, c)]
        self.assertEqual(got, ["memory", "sic", None])
        self.assertEqual((a.name, a.info["sector"], a.info["industry"], a.info["marketCap"]), ("Aaa Bio", "Healthcare", "Biotechnology", 5e9))
        self.assertEqual(b.info["sector"], "Technology")
        old = self.td("AAA")
        profiles.complete(old, known, date(2027, 3, 1))
        self.assertEqual(old.info["sector"], "Healthcare")
        self.assertNotIn("marketCap", old.info)                # the value may have changed a lot since
        self.assertIsNone(profiles.complete(good, known, date(2026, 12, 28)))     # what Yahoo sent is never replaced

    def test_first_filled_from_the_saved_days(self):
        from radar import profiles

        h = Path(self.d.name) / "history"
        h.mkdir()
        day = lambda d, r: (h / f"{d}.json").write_text(json.dumps({"date": d, "results": r}, ensure_ascii=False), encoding="utf-8")  # noqa: E731
        day("2026-12-21", [{"ticker": "OLD", "name": "Old Co", "sector": "אנרגיה", "industry": "זהב", "market_cap": 3e9},
                           {"ticker": "TWO", "name": "Two", "sector": "אנרגיה"}])
        day("2026-12-22", [{"ticker": "TWO", "name": "Two", "sector": "בריאות", "industry": "ביוטכנולוגיה"}, {"ticker": "NON", "sector": ""}])
        k = profiles.load(self.j, h)
        self.assertEqual((k["OLD"]["sector"], k["OLD"]["industry"], k["TWO"]["sector"]), ("Energy", "Gold", "Healthcare"))
        self.assertNotIn("NON", k)
        self.assertEqual(set(profiles.load(self.j)), {"OLD", "TWO"})              # kept in the journal

    def test_names_and_codes(self):
        from radar import profiles
        self.assertEqual([profiles.clean_name(x) for x in ("Viridian Therapeutics, Inc.\\DE", "MANHATTAN ASSOCIATES INC", "GLAUKOS Corp",
                                                           "AT&T INC.", "NVIDIA Corp", "Fox plc")],
                         ["Viridian Therapeutics, Inc.", "Manhattan Associates Inc", "Glaukos Corp", "AT&T Inc.", "Nvidia Corp", "Fox plc"])
        self.assertEqual([profiles.sic_sector(x) for x in ("1311", "2834", "3674", "6022", "6798", "4911", None, "9999")],
                         ["Energy", "Healthcare", "Technology", "Financial Services", "Real Estate", "Utilities", "", ""])

    def test_missing_analysts_do_not_stop_the_paper_account(self):
        from radar.pipeline import data_quality
        h = {"n": 120, "analysts": 0, "sector": 118, "filings": 118}
        self.assertEqual(len(data_quality(h)), 1)
        self.assertEqual(data_quality({**h, "analysts": 120}), [])
        self.assertEqual(len(data_quality({**h, "sector": 0})), 1)


class TestReasons(unittest.TestCase):
    def test_every_sentence_on_its_own_side(self):
        from radar.pipeline import explain
        from radar.util import SignalResult

        rev = SignalResult("analyst_revisions", 0.4, 0.9, ["תחזית הרווח לשנה הבאה ירדה 3% ב־30 הימים האחרונים",
                                                           "בחודש האחרון 7 עדכוני תחזית כלפי מעלה ו־3 כלפי מטה"])
        pead = SignalResult("earnings", -0.5, 0.9, ["ירדה 3% מתחת לשוק בתגובה לדוח הרבעוני לפני כ־40 ימי מסחר – מניות כאלה נוטות להמשיך לחלוש",
                                                    "הרווח בדוח האחרון עקף את תחזית האנליסטים ב־5%"])
        macro = SignalResult("macro", 0.3, 0.8, ["מצב השוק חיובי, והמניה תנודתית מהשוק (בטא 1.4)"])
        why = explain({"a": rev, "b": pead, "c": macro}, {"a": 1.0, "b": 1.0, "c": 1.0})
        self.assertEqual(why["pros"], [rev.reasons[1], macro.reasons[0], pead.reasons[1]])
        self.assertEqual(why["cons"], [pead.reasons[0], rev.reasons[0]])

    def test_sides(self):
        from radar.util import pct, reason_side
        for text, side in (("עלתה 50% בשלושת החודשים האחרונים, 54% יותר מ־S&P 500", 1), ("עלתה 5% בשלושת החודשים האחרונים, 2% פחות מ־S&P 500", 0),
                           ("קרובה לשיא השנתי (10% מתחתיו)", 1), ("רחוקה 40% מהשיא השנתי ומתחת לממוצע 200 ימים", -1),
                           ("בחודש האחרון: 2 שדרוגים/העלאות יעד ו־5 הורדות", -1), ("מחזור גבוה פי 2.0 עם ירידה במחיר – לחץ מכירות", -1),
                           (f"מחיר היעד הממוצע של 9 אנליסטים: 8.00$ ({pct(-0.2, sign=True)} מהמחיר)", -1),
                           (f"מחיר היעד הממוצע של 9 אנליסטים: 12.00$ ({pct(0.2, sign=True)} מהמחיר)", 1),
                           ("המתיחות סביב מתקפות סייבר עלתה (פי 1.2 מהממוצע) – בדרך כלל חיובי לענף הסייבר", 1),
                           ("המתיחות סביב סין ירדה (פי 0.7 מהממוצע) – בדרך כלל שלילי לענף הביטחון", -1),
                           ("צמיחה בישראל: 3.0% השנה, תחזית 4.0% לשנה הבאה (IMF), אינפלציה 2.0%", 0)):
            self.assertEqual(reason_side(text), side, text)

    def test_an_old_deal_of_the_buyer_is_over(self):
        from radar.signals.deals import deal_check, parse_filings
        flat = pd.Series(np.linspace(50, 53, 260), index=pd.bdate_range(end="2026-12-24", periods=260))
        block = lambda *rows: parse_filings({"form": [r[0] for r in rows], "filingDate": [r[1] for r in rows], "items": [r[2] for r in rows]})  # noqa: E731
        ask = lambda f: deal_check(f, flat, [], "GMAB", "Genmab A/S", date(2026, 12, 25))  # noqa: E731
        self.assertIsNone(ask(block(("SC TO-T/A", "2025-12-30", "")))["status"])                # finished a year ago
        self.assertEqual(ask(block(("SC TO-T", "2026-11-20", "")))["status"], "involved")
        # proxy material next to an ordinary agreement is not a merger
        self.assertIsNone(ask(block(("DEFA14A", "2026-11-20", ""), ("8-K", "2026-11-19", "1.01")))["status"])


class TestPaperTradesBackup(unittest.TestCase):
    def test_a_paper_trade_travels_with_the_notes(self):
        import notes
        snap = {"date": "2026-12-23", "price": 15.15, "stop": 13.6, "target": None, "days": 126, "out": 16.1,
                "out_spy": 700.5, "shares": 330}
        out = notes.clean([["mjk3abcd12", "GDYN", "2026-12-25T01:00:00.000Z", "buy", "", snap]])
        self.assertEqual(out[0]["stance"], "buy")
        self.assertEqual(out[0]["snap"]["stop"], 13.6)
        self.assertEqual((out[0]["snap"]["target"], out[0]["snap"]["out_spy"]), (None, 700.5))
        self.assertNotIn("shares", out[0]["snap"])         # amounts stay on the phone


class TestQuietHours(unittest.TestCase):
    def test_night_and_weekend(self):
        self.assertTrue(quiet_now(utc("2026-12-28T22:10")))      # midnight in Israel
        self.assertTrue(quiet_now(utc("2026-12-26T09:00")))      # Saturday
        self.assertFalse(quiet_now(utc("2026-12-28T08:00")))


if __name__ == "__main__":
    unittest.main()
