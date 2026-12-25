"""Developer helper (not needed for daily use).

  python tools/build_app.py                 regenerate docs/workflow.js (+ icons if Pillow is installed)
  python tools/build_app.py --preview DIR   also build a single-file preview (app + embedded data from DIR/data)
"""
from __future__ import annotations

import argparse
import base64
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
SCRIPTS = ("workflow.js", "scope.js", "train.js", "app.js")


def write_workflow_js() -> None:
    yml = (ROOT / "ci" / "radar.yml").read_text(encoding="utf-8")
    (DOCS / "workflow.js").write_text(
        "/* generated from ci/radar.yml by tools/build_app.py */\nwindow.RADAR_WORKFLOW = "
        + json.dumps(yml, ensure_ascii=False) + ";\n", encoding="utf-8")


def make_icons() -> None:
    """The scope as an app icon: dark glass, two rings, the beam and three amber echoes."""
    try:
        from PIL import Image, ImageDraw, ImageFilter
    except ImportError:
        print("Pillow not installed - icons not regenerated")
        return

    def draw(size: int, safe: float) -> Image.Image:
        s = size * 4
        im = Image.new("RGB", (s, s), (4, 22, 31))
        c, r = s / 2, s / 2 * safe
        box = lambda k: [c - r * k, c - r * k, c + r * k, c + r * k]  # noqa: E731
        d = ImageDraw.Draw(im, "RGBA")
        for i in range(24):                                   # the glass is lighter in the middle
            k, t = 1 - i / 24, i / 23
            d.ellipse(box(k), fill=(int(8 + 11 * t), int(33 + 40 * t), int(45 + 48 * t), 255))
        for i in range(30):                                   # the beam fades behind its front edge
            d.pieslice(box(1), -90 + i * 2, -88 + i * 2, fill=(70, 207, 232, int(8 + 118 * (i / 29) ** 2)))
        for k, w, al in ((1.0, 0.022, 255), (0.64, 0.012, 130), (0.3, 0.012, 130)):
            d.ellipse(box(k), outline=(134, 212, 235, al), width=max(2, int(s * w)))
        ang = math.radians(-30)
        d.line([c, c, c + r * math.cos(ang), c + r * math.sin(ang)], fill=(200, 246, 255, 255), width=int(s * 0.016))
        echoes = Image.new("RGBA", (s, s), (0, 0, 0, 0))
        e = ImageDraw.Draw(echoes)
        for k, a0, a1 in ((0.64, 196, 238), (0.82, 62, 88), (0.46, 118, 160)):
            w = int(s * 0.046)
            b = [c - r * k - w / 2, c - r * k - w / 2, c + r * k + w / 2, c + r * k + w / 2]
            e.arc(b, a0, a1, fill=(255, 196, 77, 255), width=w)
            for a in (a0, a1):                                # round ends
                x, y = c + r * k * math.cos(math.radians(a)), c + r * k * math.sin(math.radians(a))
                e.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=(255, 196, 77, 255))
        glow = echoes.resize((s // 8, s // 8)).filter(ImageFilter.GaussianBlur(s / 8 * 0.02)).resize((s, s))
        im.paste(Image.new("RGB", (s, s), (255, 196, 77)), (0, 0), glow.getchannel("A").point(lambda v: int(v * 0.6)))
        im.paste(echoes, (0, 0), echoes)
        return im.resize((size, size), Image.LANCZOS)

    out = DOCS / "icons"
    out.mkdir(parents=True, exist_ok=True)
    draw(192, 0.82).save(out / "icon-192.png")
    draw(512, 0.82).save(out / "icon-512.png")
    draw(512, 0.66).save(out / "icon-maskable-512.png")
    draw(180, 0.8).save(out / "apple-touch-icon.png")


def build_preview(site: Path, out: Path) -> None:
    """One self-contained page: styles, scripts and demo data inlined (for sharing a preview)."""
    data = {}
    for p in sorted((site / "data").rglob("*.json")):
        data[p.relative_to(site / "data").as_posix()] = json.loads(p.read_text(encoding="utf-8"))
    html = (DOCS / "index.html").read_text(encoding="utf-8")
    body = html.split("<!--APP-->")[1].split("<!--/APP-->")[0]
    css = (DOCS / "app.css").read_text(encoding="utf-8")
    for f in sorted((DOCS / "fonts").glob("*.woff2")):
        css = css.replace(f"fonts/{f.name}", "data:font/woff2;base64," + base64.b64encode(f.read_bytes()).decode())
    js = "\n".join(f"<script>{(DOCS / n).read_text(encoding='utf-8')}</script>" for n in SCRIPTS)
    embed = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    page = f"""<title>רדאר מניות</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html{{direction:rtl}}
{css}
</style>
<div dir="rtl" lang="he">{body}</div>
<script>window.__RADAR_EMBED__={embed};</script>
{js}
"""
    out.write_text(page, encoding="utf-8")
    print(f"preview: {out} ({out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", help="site folder containing data/ (exported with run.py --export)")
    ap.add_argument("--out", default="preview.html")
    a = ap.parse_args()
    write_workflow_js()
    make_icons()
    if a.preview:
        build_preview(Path(a.preview), Path(a.out))
