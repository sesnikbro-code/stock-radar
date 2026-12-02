"""Simple selection rules, checked on 5 years of history before any of them picks stocks.

Why: in the 5-year check of 28/11 the stocks with the highest combined score did WORSE than an average stock
(the score favours the most volatile, most stretched stocks - "lottery tickets" that lose on average), and the
probability model did not pass its test either. These rules come from well-known findings instead of a fitted
model: stocks near their yearly high, calm stocks, steady strength - and they all skip the extremes.

How they are judged (in train.py, the same test the model must pass): each week of the history, the rule's 10 top
stocks are bought under the same plan as every other stock. The rule with the best result in period A is chosen,
and it is used only if it also beat the average stock in period B (years it was not chosen on), with a profit left
after double trading costs. Five rules are tried, fixed in advance - not tuned on the results.

All features are ranked among the stocks of the same day, so a rule means the same with 400 or 4,000 stocks."""
from __future__ import annotations

import numpy as np
import pandas as pd

# key -> (Hebrew name, one-line explanation shown in the app)
RULES = {
    "calm_momentum": ("מומנטום רגוע",
                      "מניות במגמה עולה, בחצי הקרוב לשיא השנתי ולא מהתנודתיות – מדורגות לפי העלייה בחצי השנה האחרונה"),
    "calm_near_high": ("קרובה לשיא ורגועה",
                       "מניות במגמה עולה שקרובות לשיא השנתי ותנודתיות פחות מהשאר"),
    "tight_base": ("בסיס צפוף ליד השיא",
                   "מניות מעל ממוצע 50 יום, קרובות לשיא, שהתנודה שלהן התכווצה (לפני פריצה אפשרית)"),
    "steady_strength": ("חוזק יציב בלי קיצוניות",
                        "מניות חזקות מה־S&P 500, בלי התנודתיות הגבוהה, בלי חודש של זינוק ובלי נפילה מהשיא"),
    "score_no_lottery": ("הציון הטכני בלי מניות קיצוניות",
                         "הציון הטכני של המערכת, אחרי שמוציאים את המניות התנודתיות ביותר ואת הרחוקות מהשיא"),
}
NEEDS = ["mom_6_1", "rs_63", "ret_21", "dist_high", "above_50", "trend_50_200", "squeeze", "atr_pct"]


def _rk(s: pd.Series) -> pd.Series:
    return s.rank(pct=True)


def score_day(df: pd.DataFrame, key: str) -> pd.Series:
    """The rule's score for the stocks of one day (higher = better). NaN = the rule does not take the stock."""
    atr, near, sq = _rk(df["atr_pct"]), _rk(df["dist_high"]), _rk(df["squeeze"])
    up = df["trend_50_200"] == 1
    if key == "calm_momentum":
        ok = up & (atr <= 0.6) & (near >= 0.5)
        s = _rk(df["mom_6_1"])
    elif key == "calm_near_high":
        ok = up
        s = near - atr
    elif key == "tight_base":
        ok = (sq <= 0.3) & (near >= 0.7) & (df["above_50"] == 1)
        s = near - sq
    elif key == "steady_strength":
        ok = (atr <= 0.8) & (_rk(df["ret_21"]) <= 0.9) & (near >= 0.2) & (df["above_50"] == 1)
        s = _rk(df["rs_63"])
    elif key == "score_no_lottery":
        ok = (atr <= 0.8) & (near >= 0.2)
        s = df["tech_score"] if "tech_score" in df else pd.Series(np.nan, index=df.index)
    else:
        raise KeyError(key)
    return s.where(ok.fillna(False) & s.notna())


def score_panel(T: pd.DataFrame, key: str) -> pd.Series:
    """The rule's score for every row of the history (each day ranked on its own)."""
    out = pd.Series(np.nan, index=T.index)
    for _p, g in T.groupby("pos", sort=False):
        out.loc[g.index] = score_day(g, key)
    return out


def label(key: str | None) -> str | None:
    return RULES[key][0] if key in RULES else None
