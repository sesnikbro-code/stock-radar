"""The last step of the study: adds to results/research.json what the app says about all the combinations that were tested,
and an estimate of the result after Israeli tax. Run after exp_export.

    python3 -m research.finish
"""
import json
import math
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "results"
TAX = 0.25


def mean(rows):
    return round(sum(rows) / len(rows), 4) if rows else None


def taxed_every_year(years: dict) -> float:
    """Growth of 1 when each year's profit is realised and taxed, and a year's loss is set against later profits."""
    v, carry = 1.0, 0.0
    for y in sorted(years):
        net = v * years[y] + carry
        tax, carry = (TAX * net, 0.0) if net > 0 else (0.0, net)
        v += v * years[y] - tax
    return v


def main():
    r = json.loads((OUT / "research.json").read_text(encoding="utf-8"))
    methods = json.loads((OUT / "exp_methods.json").read_text(encoding="utf-8"))["port"]
    exits = json.loads((OUT / "exp_exits.json").read_text(encoding="utf-8"))
    ports = json.loads((OUT / "exp_portfolios.json").read_text(encoding="utf-8"))["port"]
    rows = [dict(zip(("method", "stocks", "exit", "slots", "market"), k.split("|")), **v) for k, v in methods.items()]
    by = lambda col, val: mean([x["cagr"] for x in rows if x[col] == val])
    every = [v for part in (methods, exits["grid"], exits["calm"], exits["rank"], exits["trend"], ports) for v in part.values()
             if isinstance(v, dict) and v.get("cagr") is not None and v.get("sharpe") is not None]
    spy = r["spy"]
    r["tested"] = {
        "n": len(every),
        "beat_cagr": sum(v["cagr"] > spy["cagr"] for v in every),
        "beat_sharpe": sum(v["sharpe"] > spy["sharpe"] for v in every),
        "exit": {"near": by("exit", "now"), "months3": by("exit", "hold63"), "months6": by("exit", "hold126")},
        "stocks": {"liquid": by("stocks", "liquid"), "all": by("stocks", "all"), "big": by("stocks", "cap2b")},
        "market": {"always": by("market", "any"), "above_average": by("market", "trend")},
    }
    n = len(r["curve"]["dates"]) / 12
    m_end = taxed_every_year(r["method"]["years"])
    s_end = 1 + (math.prod(1 + x for x in spy["years"].values()) - 1) * (1 - TAX)
    r["after_tax"] = {"rate": TAX, "years": round(n, 1), "method": round(m_end ** (1 / n) - 1, 4), "spy": round(s_end ** (1 / n) - 1, 4)}
    (OUT / "research.json").write_text(json.dumps(r, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(json.dumps({"tested": r["tested"], "after_tax": r["after_tax"]}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
