#!/usr/bin/env python3
"""Backs up the user's opinions on stocks and paper trades (made in the app) to docs/data/notes.json.

The app can start a cloud run with two fields only, and the 'symbols' field lets through capital letters, digits,
dots and dashes. So the app packs the list: JSON, compressed (raw deflate) when the phone can, written in base32
(A-Z, 2-7) and cut into words of 'N' + 9 letters, after a first word that says how it was packed (NOTESZ1 / NOTESR1).
This script puts it back together, checks every field and writes the file the app reads on any phone.
Usage: python3 ci/notes.py NOTESZ1 NABCDEFGHI NJKLMNOPQR ..."""
from __future__ import annotations

import base64
import json
import re
import sys
import zlib
from datetime import datetime, timezone
from pathlib import Path

MAX_NOTES = 450
SNAP_KEYS = {"date": str, "price": (int, float), "upside": (int, float), "risk": (int, float), "pick": bool,
             "why_not": str, "tg_n": (int, float), "spy": (int, float), "gen": str,
             # a paper trade (stance 'buy'): its plan and, once closed, how it ended. No amounts of money.
             "stop": (int, float), "target": (int, float), "days": (int, float), "out": (int, float),
             "out_spy": (int, float),
             "out_date": str, "out_why": str, "held": (int, float)}


def unpack(tokens: list[str]) -> dict:
    if not tokens or tokens[0] not in ("NOTESZ1", "NOTESR1"):
        raise ValueError("not a notes payload")
    s = "".join(t[1:] for t in tokens[1:] if t.startswith("N"))
    s += "=" * (-len(s) % 8)
    raw = base64.b32decode(s)
    if tokens[0] == "NOTESZ1":
        raw = zlib.decompress(raw, -15)
    return json.loads(raw.decode("utf-8"))


def clean(rows: list) -> list[dict]:
    out = []
    for row in rows[-MAX_NOTES:]:
        if not isinstance(row, list) or len(row) < 5:
            continue
        nid, t, ts, stance, text = row[:5]
        snap = row[5] if len(row) > 5 and isinstance(row[5], dict) else None
        if not (isinstance(nid, str) and re.fullmatch(r"[a-z0-9]{4,24}", nid)):
            continue
        if not (isinstance(t, str) and re.fullmatch(r"[A-Z][A-Z0-9.-]{0,9}", t)):
            continue
        if not (isinstance(ts, str) and re.fullmatch(r"\d{4}-\d\d-\d\dT[\d:.]+Z?", ts)):
            continue
        stance = stance if stance in ("up", "down", "flat", "buy") else None
        text = str(text or "")[:1000]
        if snap is not None:
            snap = {k: v for k, v in snap.items() if k in SNAP_KEYS and (v is None or isinstance(v, SNAP_KEYS[k]))}
        out.append({"id": nid, "t": t, "ts": ts, "stance": stance, "text": text, "snap": snap})
    return out


def main(argv: list[str], out: Path = Path("docs/data/notes.json")) -> int:
    data = unpack([a.strip().upper() for a in argv if a.strip()])
    notes = clean(data.get("n") or [])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "notes": notes},
                              ensure_ascii=False), encoding="utf-8")
    print(f"saved {len(notes)} notes")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
