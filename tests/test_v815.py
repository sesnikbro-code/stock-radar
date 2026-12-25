"""Tests for version 8.15: simple selection rules checked on history, and picks by the rule when no model passed.
Run:  python -m unittest discover tests"""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from radar import rules  # noqa: E402
from radar.settings import load_settings  # noqa: E402


def _settings(d):
    s = load_settings(root=ROOT)
    s.cfg["general"]["data_dir"] = str(Path(d) / "data")
    s.cfg["general"]["reports_dir"] = str(Path(d) / "reports")
    s.root = Path(d)
    s.cfg["scan"]["method"] = "auto"      # these tests check the choice made by the training, as in version 8
    return s


def _day(n=200, seed=1):
    rng = np.random.default_rng(seed)
    return pd.DataFrame({
        "mom_6_1": rng.normal(0.1, 0.3, n), "rs_63": rng.normal(0, 0.2, n), "ret_21": rng.normal(0, 0.1, n),
        "dist_high": -rng.uniform(0, 0.6, n), "above_50": rng.integers(0, 2, n).astype(float),
        "trend_50_200": rng.integers(0, 2, n).astype(float), "squeeze": rng.uniform(0.5, 5, n),
        "atr_pct": rng.uniform(0.01, 0.1, n), "tech_score": rng.uniform(20, 90, n), "log_dollar_vol": rng.uniform(6.7, 10, n),
    }, index=[f"T{i:03d}" for i in range(n)])


class TestRules(unittest.TestCase):
    def test_rules_skip_the_extremes(self):
        df = _day()
        atr_rank, near_rank = df["atr_pct"].rank(pct=True), df["dist_high"].rank(pct=True)
        for key in rules.RULES:
            s = rules.score_day(df, key)
            took = s.dropna().index
            self.assertTrue(len(took) > 0, key)
            if key != "tight_base":   # every rule but the tight base keeps out the most volatile fifth
                self.assertTrue((atr_rank[took] <= 0.8 + 1e-9).all() or key == "calm_near_high", key)
            if key in ("calm_momentum", "steady_strength", "score_no_lottery"):
                self.assertTrue((near_rank[took] >= 0.2 - 1e-9).all(), key)   # not far below the yearly high
        # the calm near-high rule prefers a calm stock at its high to a wild one far from it
        s = rules.score_day(df.assign(trend_50_200=1.0), "calm_near_high")
        calm_high = (df["dist_high"].rank(pct=True) - df["atr_pct"].rank(pct=True)).idxmax()
        self.assertEqual(s.idxmax(), calm_high)

    def test_panel_ranks_each_day_on_its_own(self):
        a, b = _day(seed=1), _day(seed=1)
        b["atr_pct"] *= 10     # every stock 10x more volatile on day 2: the ranks, and so the scores, stay the same
        T = pd.concat([a.assign(pos=1), b.assign(pos=2)]).reset_index(drop=True)
        sc = rules.score_panel(T, "calm_momentum")
        np.testing.assert_allclose(sc[T["pos"] == 1].to_numpy(), sc[T["pos"] == 2].to_numpy())

    def test_train_rule_then_rule_driven_scan(self):
        from radar.export import _clean, scan_json
        from radar.model import ProbModel
        from radar.pipeline import run_scan
        from radar.train import train_model

        with tempfile.TemporaryDirectory() as d:
            s = _settings(d)
            s.cfg["train"]["years"] = 4
            path = Path(d) / "model.json"
            meta = train_model(s, demo=True, out_path=path)
            r = meta["rule"]
            self.assertEqual(len(r["rules"]), len(rules.RULES))   # every rule checked, all reported
            self.assertIn(r["key"], rules.RULES)
            best = max(r["rules"], key=lambda x: x["edge_sel"])
            self.assertEqual(best["key"], r["key"])                # chosen on period A only
            ok = r["edge_sel"] > 0 and r["edge_fin"] > 0 and r["fin"]["ret"] > 0
            self.assertEqual(r["passed"], bool(ok and r["fin"].get("ret_2x_cost", 1) > 0))

            # a model that failed its test, and a rule that passed: the rule picks
            meta["quality"] = 0.0
            meta["validation"]["passed"] = False
            meta["rule"]["passed"] = True
            if not meta["rule"].get("plan"):
                meta["rule"]["plan"] = dict(meta["plan"])
            path.write_text(json.dumps(_clean(meta)), encoding="utf-8")
            m = ProbModel.load(path)
            self.assertIsNotNone(m.rule)
            res = run_scan(s, demo=True, model_path=path)
            self.assertEqual(res["pick_mode"], "rule")
            self.assertTrue(res["method"]["active"])
            self.assertEqual(res["method"]["label"], rules.label(r["key"]))
            self.assertTrue(res["picks"])
            for p in res["picks"]:
                self.assertTrue(p["in_band"])
                self.assertIsNotNone(p["rule_score"])
                self.assertEqual(p["vol_penalty"], 0)              # the rule already keeps out the wild stocks
                self.assertEqual(p["plan"]["days"], meta["rule"]["plan"]["window"])
            sc = [p["rule_score"] for p in res["picks"]]
            self.assertEqual(sc, sorted(sc, reverse=True))           # in the rule's order
            j = scan_json(res)
            self.assertEqual(j["pick_mode"], "rule")
            self.assertTrue(j["method"]["passed"])
            json.dumps(_clean(j), allow_nan=False)
            # a later single-stock refresh: the same rule, by the scan's ranking
            top = res["picks"][0]["ticker"]
            outs = [x for x in res["results"] if x["why_not"] == "band"]
            tick = [top] + ([outs[0]["ticker"]] if outs else [])
            one = run_scan(s, demo=True, tickers=tick, model_path=path)
            self.assertEqual(one["rules"], "rule")
            got = {x["ticker"]: x for x in one["results"]}
            self.assertTrue(got[top]["in_band"])
            if outs:
                self.assertEqual(got[outs[0]["ticker"]]["why_not"], "band")

            # 8.16: both passed - the one that beat the average by more in its weaker period picks
            meta["quality"] = 1.0
            meta["validation"]["passed"] = True
            meta["validation"]["edge_sel"], meta["validation"]["edge_fin"] = 0.0046, 0.0123   # min 0.46%
            meta["rule"]["edge_sel"], meta["rule"]["edge_fin"] = 0.0146, 0.0101                # min 1.01%
            path.write_text(json.dumps(_clean(meta)), encoding="utf-8")
            res3 = run_scan(s, demo=True, model_path=path)
            self.assertEqual(res3["pick_mode"], "rule")
            self.assertAlmostEqual(res3["method"]["rule_min_edge"], 0.0101)
            self.assertTrue(res3["method"]["model_passed"])
            meta["rule"]["edge_sel"] = 0.003                                                    # min 0.3%: the model
            path.write_text(json.dumps(_clean(meta)), encoding="utf-8")
            res4 = run_scan(s, demo=True, model_path=path)
            self.assertEqual(res4["pick_mode"], "model")
            self.assertFalse(res4["method"]["active"])
            meta["quality"] = 0.0
            meta["validation"]["passed"] = False

            # no rule passed either: the combined score, and the app is told so
            meta["rule"]["passed"] = False
            path.write_text(json.dumps(_clean(meta)), encoding="utf-8")
            res2 = run_scan(s, demo=True, model_path=path)
            self.assertEqual(res2["pick_mode"], "score")
            self.assertFalse(res2["method"]["active"])
            self.assertFalse(res2["method"]["passed"])
            self.assertEqual(len(res2["method"]["tried"]), len(rules.RULES))

    def test_misleading_signals_out_of_the_score(self):
        s = load_settings(root=ROOT)
        self.assertEqual(s.get("weights.price_target"), 0.0)
        self.assertEqual(s.get("weights.options_flow"), 0.0)
        self.assertEqual(s.get("telegram.channels"), ["Tisraelnewss", "TheAmericanDream5"])


if __name__ == "__main__":
    unittest.main()
