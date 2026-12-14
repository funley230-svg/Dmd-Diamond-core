#!/usr/bin/env python3
"""Generate the original MDIMER brand assets (SVG + PNG). Pure geometry: no fonts, no outside artwork.

Run:  python3 tools/make_icons.py     (needs rsvg-convert for the PNG files)
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ICONS = Path(__file__).resolve().parent.parent / "frontend" / "assets" / "icons"

# Gem geometry (512 x 512 canvas). Girdle at y=226, culet at (256,392).
A, B, C, D, E = (184, 150), (328, 150), (392, 226), (256, 392), (120, 226)
L, R = (220, 226), (292, 226)
FACETS = [  # (points, fill)
    ([E, A, L], "#E4EEFB"), ([A, B, R, L], "#FFFFFF"), ([B, C, R], "#B9CFEC"),
    ([E, L, D], "#86A9D6"), ([L, R, D], "#C5D7EE"), ([R, C, D], "#6489BE"),
]


def pts(points):
    return " ".join(f"{x},{y}" for x, y in points)


def gem(group_attrs="") -> str:
    facets = "".join(f'<polygon points="{pts(p)}" fill="{f}"/>' for p, f in FACETS)
    outline = f'<polygon points="{pts([A, B, C, D, E])}" fill="none" stroke="#0A1424" stroke-opacity=".38" stroke-width="3" stroke-linejoin="round"/>'
    inner = (f'<path d="M{E[0]} {E[1]}H{C[0]}M{A[0]} {A[1]}L{L[0]} {L[1]}L{D[0]} {D[1]}M{B[0]} {B[1]}L{R[0]} {R[1]}L{D[0]} {D[1]}" '
             'fill="none" stroke="#0A1424" stroke-opacity=".28" stroke-width="2.5" stroke-linejoin="round"/>')
    return f'<g {group_attrs}>{facets}{inner}{outline}</g>'


DEFS = ('<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14294A"/>'
        '<stop offset="1" stop-color="#070F1D"/></linearGradient>'
        '<linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E9F0F9"/>'
        '<stop offset=".5" stop-color="#7F93AE"/><stop offset="1" stop-color="#DCE6F2"/></linearGradient></defs>')


def app_icon(rounded: bool = True) -> str:
    if rounded:
        base = ('<rect x="8" y="8" width="496" height="496" rx="112" fill="url(#bg)"/>'
                '<rect x="12" y="12" width="488" height="488" rx="108" fill="none" stroke="url(#rim)" stroke-width="4" stroke-opacity=".75"/>')
    else:
        base = '<rect width="512" height="512" fill="url(#bg)"/>'
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="DMD diamond icon">'
            f'{DEFS}{base}{gem("transform=\"translate(0 -15)\"")}</svg>\n')


# Monoline geometric letters, each 40 wide (I is a single stroke).
LETTERS = {
    "M": "M0 56V0L20 34L40 0V56",
    "D": "M0 0V56H12C34 56 40 40 40 28C40 16 34 0 12 0Z",
    "I": "M0 0V56",
    "E": "M40 0H0V56H40M0 28H31",
    "R": "M0 56V0H18C34 0 40 8 40 18C40 30 32 34 18 34H0M20 34L40 56",
}


def wordmark_paths(word: str, x0: float = 0, gap: float = 22):
    x, out = x0, []
    for ch in word:
        w = 0 if ch == "I" else 40
        out.append(f'<path transform="translate({x} 0)" d="{LETTERS[ch]}"/>')
        x += w + gap
    return "".join(out), x - gap


def logo(scale_gem: float = 0.2) -> str:
    paths, width = wordmark_paths("MDIMER")
    pad, gem_w, gap = 8, 272 * scale_gem, 28
    text_x = pad + gem_w + gap
    total_w = text_x + width + pad
    gx, gy = pad - 120 * scale_gem, 12 - 150 * scale_gem
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total_w:.0f} 72" role="img" aria-label="MDIMER">'
            '<defs><linearGradient id="ink" gradientUnits="userSpaceOnUse" x1="0" y1="0" '
            f'x2="{width:.0f}" y2="0"><stop offset="0" stop-color="#F4F7FB"/>'
            '<stop offset="1" stop-color="#B7C5D9"/></linearGradient></defs>'
            f'{gem(f"transform=\"translate({gx:.2f} {gy:.2f}) scale({scale_gem})\"")}'
            f'<g transform="translate({text_x:.1f} 8)" fill="none" stroke="url(#ink)" stroke-width="6" '
            f'stroke-linecap="round" stroke-linejoin="round">{paths}</g></svg>\n')


def png(svg: Path, out: Path, size: int):
    if not shutil.which("rsvg-convert"):
        print("rsvg-convert not found; skipping", out.name)
        return
    subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), str(svg), "-o", str(out)], check=True)


def main():
    ICONS.mkdir(parents=True, exist_ok=True)
    (ICONS / "icon.svg").write_text(app_icon(True), encoding="utf-8")
    (ICONS / "icon-maskable.svg").write_text(app_icon(False), encoding="utf-8")
    (ICONS / "logo.svg").write_text(logo(), encoding="utf-8")
    png(ICONS / "icon.svg", ICONS / "icon-192.png", 192)
    png(ICONS / "icon.svg", ICONS / "icon-512.png", 512)
    png(ICONS / "icon-maskable.svg", ICONS / "icon-maskable-512.png", 512)
    png(ICONS / "icon-maskable.svg", ICONS / "apple-touch-icon.png", 180)
    png(ICONS / "icon.svg", ICONS / "favicon-32.png", 32)
    print("wrote", ", ".join(sorted(p.name for p in ICONS.iterdir())))


if __name__ == "__main__":
    sys.exit(main())
