"""Gera app/fonts/: só os emojis novos da Noto Color Emoji (licença OFL).

Uso:
  npm install --no-save emojibase-data @fontsource/noto-color-emoji
  pip install fonttools brotli lxml
  python scripts/generate-emoji-font.py [pasta node_modules]
"""

import json
import shutil
import sys
from pathlib import Path

from fontTools import subset

modules = Path(sys.argv[1] if len(sys.argv) > 1 else "node_modules")
source = modules / "@fontsource/noto-color-emoji"
target = Path("app/fonts")

# Sistemas sem atualização costumam parar perto daqui (2018).
OLDEST_VERSION = 11
# Tons de pele, junções e símbolos de gênero, usados nas combinações.
JOINERS = {0x200D, 0x2640, 0x2642, *range(0x1F3FB, 0x1F400)}

emojis = json.loads((modules / "emojibase-data/pt/data.json").read_text())
codepoints = set(JOINERS)
# O que o aparelho pode desenhar sozinho. Ficam de fora os que também são texto
# (com U+FE0F, como ❤️), que já funcionam sem isso.
device = set(JOINERS)
for item in emojis:
    base = item["emoji"].replace("\ufe0f", "")
    if len(item["emoji"]) == 1:
        device.add(ord(item["emoji"]))
    if item["version"] >= OLDEST_VERSION and len(base) == 1:
        codepoints.add(ord(base))

target.mkdir(exist_ok=True)
for origin, name in (("normal", "colr"), ("normal-svg", "svg")):
    options = subset.Options(flavor="woff2", layout_features=["*"])
    font = subset.load_font(
        source / f"files/noto-color-emoji-emoji-400-{origin}.woff2", options
    )
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=codepoints)
    subsetter.subset(font)
    codepoints &= set(font.getBestCmap()) | JOINERS
    subset.save_font(font, target / f"new-emojis-{name}.woff2", options)
shutil.copy(source / "LICENSE", target / "LICENSE")


def unicode_range(codes):
    ranges, ordered = [], sorted(codes)
    start = previous = ordered[0]
    for code in [*ordered[1:], None]:
        if code is not None and code == previous + 1:
            previous = code
            continue
        ranges.append(f"U+{start:X}" + (f"-{previous:X}" if previous > start else ""))
        start = previous = code
    return ", ".join(ranges)


(target / "new-emojis.css").write_text(f"""\
/* Gerado por scripts/generate-emoji-font.py. O desenho do próprio aparelho tem
   preferência; a fonte só é baixada quando aparece um emoji que falta nele. */
@font-face {{
  font-family: "Device Emoji";
  src: local("Apple Color Emoji"), local("AppleColorEmoji"), local("Segoe UI Emoji"), local("Noto Color Emoji");
  unicode-range: {unicode_range(device)};
}}
@font-face {{
  font-family: "New Emoji";
  font-display: swap;
  src: url("./new-emojis-colr.woff2") format("woff2") tech(color-COLRv1), url("./new-emojis-svg.woff2") format("woff2") tech(color-SVG);
  unicode-range: {unicode_range(codepoints)};
}}
""")
print(len(codepoints), "caracteres")
