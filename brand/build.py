"""Build cavimg's brand assets from one token table.

Writes brand/tokens.css, brand/mark.svg, brand/wordmark-{dark,light}.svg,
brand/social-preview.svg and images/how-it-works-{dark,light}.svg. Run from the repo root:

    uv run --no-project python brand/build.py
    uv run --no-project python brand/build.py --selftest
"""

from __future__ import annotations

import re
import sys
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parent.parent

THEMES = {
    "dark": {
        "bg": "#0b1020",
        "panel": "#141b30",
        "line": "#263149",
        "ink": "#e7ecf5",
        "muted": "#9aa6bf",
        "ok": "#9be8bf",
        "ok-bg": "#0f2e1e",
        "bad": "#ffb4c0",
        "bad-bg": "#3a1220",
        "mid": "#f3d18a",
        "tiles": "#9be8bf #f3d18a #ffb4c0",
    },
    "light": {
        "bg": "#f6f7fb",
        "panel": "#ffffff",
        "line": "#d3d9e6",
        "ink": "#0b1020",
        "muted": "#4a5672",
        "ok": "#17603e",
        "ok-bg": "#e3f6ec",
        "bad": "#a3283f",
        "bad-bg": "#fbe6ea",
        "mid": "#7a5a12",
        "tiles": "#34a874 #e8a92a #e5607a",
    },
}

SANS = "ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"

MOSAIC_COLS, MOSAIC_ROWS, MOSAIC_TILE, MOSAIC_GAP = 4, 3, 16, 4
MOSAIC_W = MOSAIC_COLS * MOSAIC_TILE + (MOSAIC_COLS - 1) * MOSAIC_GAP
SHUFFLE = [7, 2, 10, 4, 11, 0, 5, 9, 1, 8, 3, 6]


def mark(size: int = 64, bg: str = "#0b1020", tile: str = "#9be8bf") -> str:
    cells = []
    for r in range(3):
        for c in range(3):
            if (r, c) == (0, 2):
                continue
            cells.append(f'<rect x="{12 + c * 14}" y="{16 + r * 14}" width="11" height="11" rx="2" fill="{tile}"/>')
    cells.append(f'<rect x="44" y="8" width="11" height="11" rx="2" fill="{tile}" transform="rotate(12 49.5 13.5)"/>')
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="{size}" height="{size}" role="img" aria-labelledby="cavimg-mark-title">'
        '<title id="cavimg-mark-title">cavimg</title>'
        f'<rect width="64" height="64" rx="14" fill="{bg}"/>' + "".join(cells) + "</svg>\n"
    )


def wordmark(theme: str) -> str:
    t = THEMES[theme]
    inner = re.sub(r"(?:^<svg[^>]*>)|(?:<title[^>]*>.*?</title>)|(?:</svg>\n$)", "", mark(bg=THEMES["dark"]["bg"], tile=THEMES["dark"]["ok"]))
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 264 64" width="264" height="64" role="img" aria-labelledby="cavimg-wordmark-{theme}-title">'
        f'<title id="cavimg-wordmark-{theme}-title">cavimg</title>'
        f"<g>{inner}</g>"
        f'<text x="80" y="44" fill="{t["ink"]}" font-family="{MONO}" font-size="36" font-weight="600" letter-spacing="-0.5">cavimg</text>'
        "</svg>\n"
    )


def tokens_css() -> str:
    def block(theme: str) -> str:
        return "\n".join(f"  --cav-{k}: {v};" for k, v in THEMES[theme].items() if k != "tiles")

    return (
        ":root {\n" + block("dark") + "\n"
        f"  --cav-sans: {SANS};\n  --cav-mono: {MONO};\n  --cav-radius: 6px;\n"
        "}\n\n@media (prefers-color-scheme: light) {\n  :root {\n"
        + "\n".join("  " + line for line in block("light").splitlines())
        + "\n  }\n}\n"
    )


def ramp(k: int, t: dict[str, str]) -> str:
    stops = t["tiles"].split()
    c, r = k % MOSAIC_COLS, k // MOSAIC_COLS
    p = (c + r) / (MOSAIC_COLS + MOSAIC_ROWS - 2)
    i = min(int(p * 2), 1)
    f = p * 2 - i
    a, b = stops[i], stops[i + 1]
    mix = [round(int(a[j:j + 2], 16) * (1 - f) + int(b[j:j + 2], 16) * f) for j in (1, 3, 5)]
    return "#" + "".join(f"{v:02x}" for v in mix)


def tile_xy(slot: int, ox: int, oy: int) -> tuple[int, int]:
    return ox + (slot % MOSAIC_COLS) * (MOSAIC_TILE + MOSAIC_GAP), oy + (slot // MOSAIC_COLS) * (MOSAIC_TILE + MOSAIC_GAP)


def mosaic(ox: int, oy: int, t: dict[str, str], shuffled: bool, cls: str = "") -> str:
    out = []
    for slot in range(MOSAIC_COLS * MOSAIC_ROWS):
        k = SHUFFLE[slot] if shuffled else slot
        x, y = tile_xy(slot, ox, oy)
        extra = f' class="{cls} {cls}{k}"' if cls else ""
        out.append(f'<rect{extra} x="{x}" y="{y}" width="{MOSAIC_TILE}" height="{MOSAIC_TILE}" rx="3" fill="{ramp(k, t)}"/>')
    return "".join(out)


def node(x: int, y: int, w: int, h: int, tag: str, name: str, sub: str, t: dict[str, str], focal: bool = False) -> str:
    stroke = t["ok"] if focal else t["line"]
    return (
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="6" fill="{t["panel"]}" stroke="{stroke}" stroke-width="{1.2 if focal else 1}"/>'
        f'<text x="{x + 16}" y="{y + 28}" fill="{t["ok"] if focal else t["muted"]}" font-family="{MONO}" font-size="14" letter-spacing="1.2">{tag}</text>'
        f'<text x="{x + 16}" y="{y + 52}" fill="{t["ink"]}" font-family="{SANS}" font-size="16" font-weight="600">{name}</text>'
        f'<text x="{x + 16}" y="{y + h - 16}" fill="{t["muted"]}" font-family="{MONO}" font-size="16">{sub}</text>'
    )


def arrow(x1: int, x2: int, y: int, label: str, t: dict[str, str]) -> str:
    w = len(label) * 9 + 12
    mid = (x1 + x2) // 2
    return (
        f'<line x1="{x1}" y1="{y}" x2="{x2 - 2}" y2="{y}" stroke="{t["muted"]}" stroke-width="1.2" marker-end="url(#how-arrow-{t["_name"]})"/>'
        f'<rect x="{mid - w // 2}" y="{y - 24}" width="{w}" height="16" rx="2" fill="{t["bg"]}"/>'
        f'<text x="{mid}" y="{y - 12}" fill="{t["muted"]}" font-family="{MONO}" font-size="14" text-anchor="middle" letter-spacing="0.8">{label}</text>'
    )


def outcome(x: int, y: int, items: list[tuple[bool, str]], t: dict[str, str], width: int = 192) -> str:
    out = []
    for i, (blocked, text) in enumerate(items):
        cy = y + i * 32
        colour = t["ok"] if blocked else t["bad"]
        out.append(f'<rect x="{x - 8}" y="{cy - 20}" width="{width}" height="28" rx="6" fill="{t["ok-bg"] if blocked else t["bad-bg"]}"/>')
        glyph = (
            f'<path d="M{x + 3} {cy - 5} l4 4 l7 -8" fill="none" stroke="{colour}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
            if blocked
            else f'<path d="M{x + 3} {cy - 9} l8 8 M{x + 11} {cy - 9} l-8 8" fill="none" stroke="{colour}" stroke-width="2" stroke-linecap="round"/>'
        )
        out.append(glyph + f'<text x="{x + 24}" y="{cy}" fill="{t["ink"]}" font-family="{SANS}" font-size="16">{text}</text>')
    return "".join(out)


W, H = 1200, 488
NODE_W, NODE_H, GAP = 248, 136, 80
MOSAIC_DX, MOSAIC_DY = NODE_W - 16 - MOSAIC_W, 20
COL = [32, 32 + NODE_W + GAP, 32 + 2 * (NODE_W + GAP)]
RESULT_X = COL[2] + NODE_W + 48
ROW = [64, 280]
CYCLE = 10.0


def motion(theme: str) -> str:
    rules = []
    for slot in range(MOSAIC_COLS * MOSAIC_ROWS):
        k = SHUFFLE[slot]
        sx, sy = tile_xy(slot, COL[1] + MOSAIC_DX, ROW[1] + MOSAIC_DY)
        dx, dy = tile_xy(k, COL[2] + MOSAIC_DX, ROW[1] + MOSAIC_DY)
        start = 10 + slot * 4
        end = start + 14
        rules.append(
            f"@keyframes how-{theme}-b{k}{{0%,{start}%{{transform:translate({sx - dx}px,{sy - dy}px);opacity:0}}"
            f"{start + 1}%{{opacity:1}}{end}%,92%{{transform:translate(0,0);opacity:1}}100%{{transform:translate(0,0);opacity:0}}}}"
            f".how-{theme}-b{k}{{animation:how-{theme}-b{k} {CYCLE}s cubic-bezier(.3,.7,.2,1) infinite}}"
        )
    for k in range(MOSAIC_COLS * MOSAIC_ROWS):
        start = 6 + k * 3
        rules.append(
            f"@keyframes how-{theme}-a{k}{{0%,{start}%{{opacity:0}}{start + 4}%,92%{{opacity:1}}100%{{opacity:0}}}}"
            f".how-{theme}-a{k}{{animation:how-{theme}-a{k} {CYCLE}s linear infinite}}"
        )
    return "@media (prefers-reduced-motion:no-preference){" + "".join(rules) + "}"


def heading(y: int, name: str, note: str, t: dict[str, str], focal: bool = False) -> str:
    return (
        f'<text x="32" y="{y}" font-family="{SANS}" font-size="20" font-weight="700" fill="{t["ok"] if focal else t["ink"]}">{name}'
        f'<tspan dx="12" font-size="16" font-weight="400" fill="{t["muted"]}">{note}</tspan></text>'
    )


def diagram(theme: str) -> str:
    t = {**THEMES[theme], "_name": theme}
    slug = f"how-it-works-{theme}"
    a_y, b_y = ROW
    mid_a, mid_b = a_y + NODE_H // 2, b_y + NODE_H // 2
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" aria-labelledby="{slug}-title {slug}-desc">',
        f'<title id="{slug}-title">How cavimg works</title>',
        f'<desc id="{slug}-desc">Two ways to deliver an image. In src mode, with no server change, the page names an image, the browser loads it in memory and draws it on a canvas with the URL removed: right-click save, drag-out and the URL in the page are blocked, while the Network tab and canvas.toDataURL still get the picture. In manifest mode, the cavimg-origin server shuffles the image into 8 signed pieces with a secret key and the element puts them back on a canvas scripts cannot read: the Network tab only sees jigsaw pieces and toDataURL throws, while screenshots and someone who reads the code can still get the picture.</desc>',
        f'<defs><marker id="how-arrow-{theme}" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0,8 3,0 6" fill="{t["muted"]}"/></marker>'
        f"<style>{motion(theme)}</style></defs>",
        f'<rect width="{W}" height="{H}" rx="12" fill="{t["bg"]}"/>',
        heading(a_y - 20, "src mode", "no server change", t),
        heading(b_y - 20, "manifest mode", "with cavimg-origin", t, focal=True),
        f'<line x1="32" y1="{b_y - 48}" x2="{W - 32}" y2="{b_y - 48}" stroke="{t["line"]}" stroke-width="1"/>',
        arrow(COL[0] + NODE_W, COL[1], mid_a, "LOAD", t),
        arrow(COL[1] + NODE_W, COL[2], mid_a, "DRAW", t),
        arrow(COL[0] + NODE_W, COL[1], mid_b, "SPLIT", t),
        arrow(COL[1] + NODE_W, COL[2], mid_b, "REBUILD", t),
        node(COL[0], a_y, NODE_W, NODE_H, "HTML", "Your page", "&lt;cav-img src&gt;", t),
        node(COL[1], a_y, NODE_W, NODE_H, "BROWSER", "Loads in memory", "src not in the page", t),
        node(COL[2], a_y, NODE_W, NODE_H, "SHADOW ROOT", "Canvas", "scripts can read it", t),
        mosaic(COL[2] + MOSAIC_DX, a_y + MOSAIC_DY, t, shuffled=False, cls=f"how-{theme}-a"),
        node(COL[0], b_y, NODE_W, NODE_H, "SERVER", "cavimg-origin", "HMAC(secret, id:hour)", t),
        node(COL[1], b_y, NODE_W, NODE_H, "NETWORK", "8 pieces", "signed, no CORS", t),
        mosaic(COL[1] + MOSAIC_DX, b_y + MOSAIC_DY, t, shuffled=True),
        node(COL[2], b_y, NODE_W, NODE_H, "SHADOW ROOT", "Tainted canvas", "scripts can't read it", t, focal=True),
        mosaic(COL[2] + MOSAIC_DX, b_y + MOSAIC_DY, t, shuffled=False, cls=f"how-{theme}-b"),
        f'<line x1="{RESULT_X - 20}" y1="{a_y}" x2="{RESULT_X - 20}" y2="{b_y + NODE_H}" stroke="{t["line"]}" stroke-width="1"/>',
        outcome(RESULT_X, a_y + 22, [(True, "Right-click save"), (True, "Drag out"), (False, "Network tab"), (False, "toDataURL()")], t),
        outcome(RESULT_X, b_y + 22, [(True, "Network tab"), (True, "toDataURL()"), (False, "Screenshots"), (False, "Code readers")], t),
        f'<line x1="32" y1="{H - 60}" x2="{W - 32}" y2="{H - 60}" stroke="{t["line"]}" stroke-width="1"/>',
        outcome(40, H - 28, [(True, "Blocked")], t, width=128),
        outcome(192, H - 28, [(False, "Still possible")], t, width=168),
        f'<text x="{W - 32}" y="{H - 28}" fill="{t["ink"]}" font-family="{SANS}" font-size="16" font-weight="600" text-anchor="end">Deters casual copying. Not DRM.</text>',
        "</svg>\n",
    ]
    return "".join(parts)


def social() -> str:
    t = THEMES["dark"]
    inner = re.sub(r"(?:^<svg[^>]*>)|(?:<title[^>]*>.*?</title>)|(?:</svg>\n$)", "", mark(bg=t["panel"], tile=t["ok"]))
    big = 40
    gap = 10
    def grid(ox: int, oy: int, shuffled: bool) -> str:
        out = []
        for slot in range(MOSAIC_COLS * MOSAIC_ROWS):
            k = SHUFFLE[slot] if shuffled else slot
            x = ox + (slot % MOSAIC_COLS) * (big + gap)
            y = oy + (slot // MOSAIC_COLS) * (big + gap)
            out.append(f'<rect x="{x}" y="{y}" width="{big}" height="{big}" rx="6" fill="{ramp(k, t)}"/>')
        return "".join(out)
    gw = MOSAIC_COLS * big + (MOSAIC_COLS - 1) * gap
    gh = MOSAIC_ROWS * big + (MOSAIC_ROWS - 1) * gap
    lx, rx, gy = 744, 1004, 300
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 640" width="1280" height="640" role="img" aria-labelledby="cavimg-social-title cavimg-social-desc">'
        '<title id="cavimg-social-title">cavimg</title>'
        '<desc id="cavimg-social-desc">A web component that shows images on a canvas, so they cannot be right-click saved, dragged out or copied from the page.</desc>'
        f'<rect width="1280" height="640" fill="{t["bg"]}"/>'
        f'<g transform="translate(96 96) scale(1.5)">{inner}</g>'
        f'<text x="212" y="166" fill="{t["ink"]}" font-family="{MONO}" font-size="64" font-weight="600" letter-spacing="-1">cavimg</text>'
        f'<text x="96" y="296" fill="{t["ink"]}" font-family="{SANS}" font-size="52" font-weight="700" letter-spacing="-1">Images on a canvas.</text>'
        f'<text x="96" y="360" fill="{t["muted"]}" font-family="{SANS}" font-size="32">No right-click save, no drag-out,</text>'
        f'<text x="96" y="404" fill="{t["muted"]}" font-family="{SANS}" font-size="32">no copying from the page.</text>'
        f'<rect x="96" y="484" width="248" height="56" rx="6" fill="{t["panel"]}" stroke="{t["line"]}"/>'
        f'<text x="120" y="521" fill="{t["ok"]}" font-family="{MONO}" font-size="26">npm i cavimg</text>'
        f'<text x="376" y="521" fill="{t["muted"]}" font-family="{MONO}" font-size="22">th3r-dev.github.io/cavimg</text>'
        + grid(lx, gy - gh // 2, True)
        + f'<path d="M{lx + gw + 20} {gy} H{rx - 24}" stroke="{t["muted"]}" stroke-width="3" fill="none"/>'
        + f'<path d="M{rx - 34} {gy - 9} L{rx - 22} {gy} L{rx - 34} {gy + 9}" stroke="{t["muted"]}" stroke-width="3" fill="none" stroke-linejoin="round"/>'
        + grid(rx, gy - gh // 2, False)
        + f'<text x="{lx}" y="{gy + gh // 2 + 48}" fill="{t["muted"]}" font-family="{MONO}" font-size="20">sent shuffled</text>'
        + f'<text x="{rx}" y="{gy + gh // 2 + 48}" fill="{t["ok"]}" font-family="{MONO}" font-size="20">drawn in place</text>'
        + "</svg>\n"
    )


def outputs() -> dict[Path, str]:
    files = {
        ROOT / "brand/tokens.css": tokens_css(),
        ROOT / "brand/mark.svg": mark(),
        ROOT / "brand/wordmark-dark.svg": wordmark("dark"),
        ROOT / "brand/wordmark-light.svg": wordmark("light"),
        ROOT / "brand/social-preview.svg": social(),
    }
    for theme in THEMES:
        files[ROOT / f"images/how-it-works-{theme}.svg"] = diagram(theme)
    return files


def contrast(a: str, b: str) -> float:
    def lum(h: str) -> float:
        def ch(v: int) -> float:
            s = v / 255
            return s / 12.92 if s <= 0.03928 else ((s + 0.055) / 1.055) ** 2.4

        r, g, bb = (int(h[i:i + 2], 16) for i in (1, 3, 5))
        return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(bb)

    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def selftest() -> None:
    for name, t in THEMES.items():
        for fg in ("ink", "muted", "ok", "bad", "mid"):
            for bg in ("bg", "panel"):
                ratio = contrast(t[fg], t[bg])
                assert ratio >= 4.5, f"{name}: {fg} on {bg} is {ratio:.2f}:1"
    for path, text in outputs().items():
        if path.suffix == ".svg":
            root = ElementTree.fromstring(text)
            assert root[0].tag.endswith("title"), f"{path.name}: <title> must come first"
            assert root.get("role") == "img", f"{path.name}: role=img missing"
            for ref in root.get("aria-labelledby", "").split():
                assert root.find(f".//*[@id='{ref}']") is not None, f"{path.name}: {ref} not found"
            assert "<script" not in text and "@import" not in text, f"{path.name}: must be self-contained"
    d = diagram("dark")
    assert "prefers-reduced-motion:no-preference" in d, "motion must sit behind the reduced-motion query"
    assert sorted(SHUFFLE) == list(range(MOSAIC_COLS * MOSAIC_ROWS)), "SHUFFLE must be a permutation"
    print("selftest ok")


def main() -> None:
    if "--selftest" in sys.argv:
        selftest()
        return
    for path, text in outputs().items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        print(path.relative_to(ROOT))


if __name__ == "__main__":
    main()
