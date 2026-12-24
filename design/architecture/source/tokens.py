"""
tokens.py - the interface's colour tokens, read from styles/globals.css.

The figure takes its colours from the light theme of the Mingrove interface, so it
looks like the product and follows it when the tokens change. Fills and borders that
the interface has no token for are mixed from the tokens here, never picked by hand.
"""
import colorsys
import re
from pathlib import Path

CSS = Path(__file__).resolve().parents[3] / "styles" / "globals.css"


def light(css: Path = CSS) -> dict:
    """The light theme's colour tokens, without the leading dashes: {"bg": "#F4F3EC", ...}."""
    text = css.read_text(encoding="utf-8")
    block = re.search(r"^:root\s*\{(.*?)^\}", text, re.S | re.M)
    if not block:
        raise SystemExit(f"{css} has no :root block")
    tokens = {name: value.upper() for name, value in re.findall(r"--([\w-]+):\s*(#[0-9A-Fa-f]{6})\s*;", block.group(1))}
    if not tokens:
        raise SystemExit(f"{css} defines no colour tokens in :root")
    return tokens


def _rgb(colour: str) -> list:
    return [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]


def _hex(rgb) -> str:
    return "#" + "".join(f"{max(0, min(255, round(c * 255))):02X}" for c in rgb)


def mix(a: str, b: str, share: float) -> str:
    """`share` of colour a over colour b, mixed in sRGB."""
    return _hex([x * share + y * (1 - share) for x, y in zip(_rgb(a), _rgb(b))])


def lighten(colour: str, amount: float) -> str:
    """Move HSL lightness by `amount` (negative darkens), keeping hue and saturation."""
    h, l, s = colorsys.rgb_to_hls(*_rgb(colour))
    return _hex(colorsys.hls_to_rgb(h, min(1.0, max(0.0, l + amount)), s))


if __name__ == "__main__":
    for name, value in light().items():
        print(f"--{name}: {value}")
