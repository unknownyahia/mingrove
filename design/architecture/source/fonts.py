"""
fonts.py - static TrueType copies of the product's own typefaces for rendering.

The figure uses the same type as the Mingrove interface: Instrument Sans for text
and Bricolage Grotesque for names and headings. Both come with the app as
variable WOFF2 files (@fontsource-variable, installed by `npm ci`); this module
fixes each needed weight into a static TrueType font, because the measurements,
the SVG subsets and Chromium's PDF output all need one file per weight. Output
is cached in ./fonts. Both typefaces are licensed under the SIL Open Font
License 1.1.
"""
import os
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = Path(__file__).resolve().parent
TTF_DIR = HERE / "fonts"
# The repository's node_modules; override with FONTSOURCE_DIR.
FONTSOURCE = Path(os.environ.get("FONTSOURCE_DIR", HERE.parents[2] / "node_modules" / "@fontsource-variable"))

# family -> (CSS name, variable source, fixed axes, weights)
FAMILIES = {
    "body": ("Instrument Sans", "instrument-sans/files/instrument-sans-latin-standard-normal.woff2",
             {"wdth": 100}, (400, 500, 600, 700)),
    # Optical size 14 matches the interface's names and card titles.
    "heading": ("Bricolage Grotesque", "bricolage-grotesque/files/bricolage-grotesque-latin-opsz-normal.woff2",
                {"opsz": 14}, (600, 700, 800)),
}


STYLE_NAMES = {400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold"}


def _name_instance(font: TTFont, css_name: str, weight: int) -> None:
    """Name a fixed instance after its weight, so PDF and SVG tools list the right font.

    The web font files keep the names of the variable font's default instance, so
    every weight would otherwise be called "Regular" (or "96pt ExtraBold").
    """
    style = STYLE_NAMES[weight]
    ps_name = f"{css_name.replace(' ', '')}-{style}"
    table = font["name"]
    for name_id in (1, 2, 3, 4, 6, 16, 17, 21, 22, 25):
        table.removeNames(nameID=name_id)
    legacy_family = css_name if style in ("Regular", "Bold") else f"{css_name} {style}"
    for name_id, value in ((1, legacy_family), (2, "Bold" if style == "Bold" else "Regular"),
                           (3, f"{ps_name};static"), (4, f"{css_name} {style}"), (6, ps_name),
                           (16, css_name), (17, style)):
        table.setName(value, name_id, 3, 1, 0x409)
    os2 = font["OS/2"]
    os2.usWeightClass = weight
    os2.fsSelection = (os2.fsSelection & ~0b1100001) | {400: 0b1000000, 700: 0b100000}.get(weight, 0)
    font["head"].macStyle = 1 if weight == 700 else 0


def ttf_paths() -> dict:
    """{(family, weight): path to a static TTF}, built on first use."""
    TTF_DIR.mkdir(exist_ok=True)
    out = {}
    for family, (css_name, source, axes, weights) in FAMILIES.items():
        for weight in weights:
            dst = TTF_DIR / f"{css_name.replace(' ', '')}-{STYLE_NAMES[weight]}.ttf"
            if not dst.exists():
                font = TTFont(FONTSOURCE / source)
                static = instancer.instantiateVariableFont(font, {**axes, "wght": weight})
                static.flavor = None
                _name_instance(static, css_name, weight)
                static.save(dst)
            out[(family, weight)] = dst
    return out


if __name__ == "__main__":
    for key, path in ttf_paths().items():
        print(key, path.name, path.stat().st_size)
