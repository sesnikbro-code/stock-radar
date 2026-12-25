"""Prints 'yes' when the app does not have the last finished trading session yet (or has only part of it).
Runs before any package is installed: standard library only."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from radar.usmarket import last_session  # noqa: E402


def have(d: dict) -> str:
    """The trading day the saved scan is based on (scans before version 9 only have the chart dates)."""
    dates = d.get("spark_dates") or [""]
    return str(d.get("bar_date") or dates[-1] or "")[:10]


def main(now=None) -> str:
    try:
        d = json.loads((ROOT / "docs" / "data" / "latest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return "yes"
    if d.get("degraded"):
        return "yes"
    return "no" if have(d) >= last_session(now).isoformat() else "yes"


if __name__ == "__main__":
    print(main())
