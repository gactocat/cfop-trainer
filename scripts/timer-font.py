# Makes the big timer's font (src/fonts/timer-segments.woff2) from DSEG
# (keshikan, SIL OFL 1.1): DSEG7 Classic Bold for the figures, the point, the
# colon, the minus and DNF, whose capitals are drawn there as seven segments
# can (a low d and n, a high F), so the text stays "DNF"; DSEG14 Classic Bold for
# the + of a +2, which they cannot draw. Only those characters are kept, so the
# file is about 3 KB rather than 11 KB for the two fonts whole. A subset is a
# Modified Version under the OFL, and "DSEG" is a Reserved Font Name, so the
# result is named Timer Segments; the copyright and licence stay in its name
# table. See THIRD_PARTY_NOTICES.md.
#
#   python3 -m venv .venv && .venv/bin/pip install fonttools brotli
#   npm pack dseg@0.46.0 && tar xzf dseg-0.46.0.tgz
#   .venv/bin/python scripts/timer-font.py package/fonts src/fonts/timer-segments.woff2
import sys
import tempfile
from fontTools.ttLib import TTFont
from fontTools.subset import Subsetter, Options
from fontTools.merge import Merger

fonts_dir, out = sys.argv[1], sys.argv[2]
FAMILY = 'Timer Segments'
PS_NAME = 'TimerSegments-Bold'


def subset(path, text, tmp):
    font = TTFont(path)
    options = Options()
    options.layout_features = []
    options.name_IDs = ['*']
    options.notdef_outline = True
    options.hinting = False
    subsetter = Subsetter(options)
    subsetter.populate(text=text)
    subsetter.subset(font)
    # The merger wants the tables both fonts share and nothing it cannot merge.
    for tag in ('FFTM', 'GDEF', 'GSUB', 'GPOS', 'cvt ', 'fpgm', 'prep', 'gasp'):
        if tag in font:
            del font[tag]
    font.save(tmp)
    return tmp


tmp = tempfile.mkdtemp()
seven = subset(f'{fonts_dir}/DSEG7-Classic/DSEG7Classic-Bold.ttf', '0123456789.:-DNF', f'{tmp}/seven.ttf')
fourteen = subset(f'{fonts_dir}/DSEG14-Classic/DSEG14Classic-Bold.ttf', '+', f'{tmp}/fourteen.ttf')
merged = Merger().merge([seven, fourteen])

names = merged['name']
names.names = [n for n in names.names if n.nameID in (13, 14)]
for name_id, value in {
    0: 'Copyright (c) 2017, keshikan (http://www.keshikan.net), with Reserved Font Name "DSEG". Modified: a subset of DSEG7 Classic Bold and DSEG14 Classic Bold.',
    1: FAMILY,
    2: 'Bold',
    3: f'{PS_NAME};0.46',
    4: f'{FAMILY} Bold',
    5: 'Version 0.46',
    6: PS_NAME,
}.items():
    names.setName(value, name_id, 3, 1, 0x409)
merged['OS/2'].usWeightClass = 700
merged.flavor = 'woff2'
merged.save(out)
print(out, sorted(merged.getBestCmap().items()))
