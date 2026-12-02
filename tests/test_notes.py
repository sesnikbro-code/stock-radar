"""Tests for the backup of the user's opinions (ci/notes.py).
Run:  python -m unittest discover tests"""
from __future__ import annotations

import base64
import json
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "ci"))

import notes  # noqa: E402


def pack(rows, compress=True):
    raw = json.dumps({"v": 1, "n": rows}, ensure_ascii=False).encode("utf-8")
    head = "NOTESR1"
    if compress:
        c = zlib.compressobj(9, zlib.DEFLATED, -15)
        raw, head = c.compress(raw) + c.flush(), "NOTESZ1"
    s = base64.b32encode(raw).decode().rstrip("=")
    return [head] + ["N" + s[i:i + 9] for i in range(0, len(s), 9)]


class TestNotes(unittest.TestCase):
    def test_roundtrip_and_checks(self):
        rows = [["ab12cd34", "IOVA", "2026-11-06T07:40:00.000Z", "up", "מחכה לדוח",
                 {"date": "2026-11-05", "price": 5.6, "upside": 69, "pick": True, "evil": "<script>"}],
                ["ab12cd35", "brk-b", "2026-11-06T07:41:00.000Z", "up", "bad ticker"],
                ["ab12cd36", "NVDA", "not a time", "up", "bad time"],
                ["ab12cd37", "NVDA", "2026-11-06T07:42:00.000Z", "sideways", "x" * 5000, None]]
        for compress in (True, False):
            words = pack(rows, compress)
            self.assertTrue(all(w == w.upper() for w in words))          # survives the capital-letters field
            with tempfile.TemporaryDirectory() as d:
                out = Path(d) / "notes.json"
                notes.main([w.lower() if i % 2 else w for i, w in enumerate(words)], out)   # case does not matter
                got = json.loads(out.read_text(encoding="utf-8"))["notes"]
                self.assertEqual([n["t"] for n in got], ["IOVA", "NVDA"])
                self.assertEqual(got[0]["text"], "מחכה לדוח")
                self.assertNotIn("evil", got[0]["snap"])
                self.assertIsNone(got[1]["stance"])                        # unknown stance dropped
                self.assertEqual(len(got[1]["text"]), 1000)

    def test_rejects_other_input(self):
        with self.assertRaises(ValueError):
            notes.unpack(["NVDA", "AAPL"])


if __name__ == "__main__":
    unittest.main()
