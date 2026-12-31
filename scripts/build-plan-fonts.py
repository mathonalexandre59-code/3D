"""Les polices des planches PDF (public/fonts), tirées d'Archivo, la police de l'application.

Un PDF doit contenir ses polices, et ne sait pas lire une police « variable » : on en tire trois
fichiers légers, limités aux lettres du français et des langues voisines.

    pip install fonttools
    python3 scripts/build-plan-fonts.py Archivo[wdth,wght].ttf public/fonts

Source : https://github.com/google/fonts/tree/main/ofl/archivo (licence SIL OFL 1.1, voir OFL.txt).
"""
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

SIGNS = [0x2009, 0x202F, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x20AC, 0x2032, 0x2033, 0x2192, 0x2212, 0x2264, 0x2265]
LETTERS = [*range(0x20, 0x7F), *range(0xA0, 0x180), *SIGNS]

source, target = sys.argv[1:3]
for name, weight, width in (("regular", 400, 100), ("bold", 600, 100), ("title", 700, 112)):
    font = instantiateVariableFont(TTFont(source), {"wght": weight, "wdth": width})
    # L'espace fine insécable des nombres français (« 1 460 ») manque à la police : celle de l'espace fine convient.
    for table in font["cmap"].tables:
        if table.isUnicode() and 0x2009 in table.cmap:
            table.cmap[0x202F] = table.cmap[0x2009]
    options = subset.Options()
    options.layout_features = []
    options.hinting = False
    options.notdef_outline = True
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=LETTERS)
    subsetter.subset(font)
    for record in font["name"].names:
        if record.nameID in (1, 4):
            record.string = f"Archivo Plan {name}"
        elif record.nameID == 6:
            record.string = f"ArchivoPlan-{name}"
    missing = [hex(u) for u in LETTERS if u not in font.getBestCmap()]
    font.save(f"{target}/plan-{name}.ttf")
    print(name, "signes absents :", missing or "aucun")
