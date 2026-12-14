# Makes the fonts the server draws a solve's share image with
# (src/fonts/share/, read by lib/share-image/fonts.ts). Satori takes TTF,
# not WOFF2, and static weights, not a variable font, so each face is cut
# to the weights and characters the image uses:
#
# - Geist (400, 500, 600, 800) and Geist Mono (400, 500, 600), the app's
#   faces (next/font/google), Latin-1 and the few marks dates use, with
#   Latin Extended-A and the Vietnamese letters (precomposed, as the messages
#   are NFC) so French and Vietnamese words draw in the same face.
# - Noto Sans JP and Noto Sans SC (400), only the characters the image's
#   Japanese and Chinese text can have (its words and dates), passed in.
# - Timer Segments, the app's timer face (src/fonts/timer-segments.woff2,
#   timer-font.py), unpacked to TTF as it is.
#
# All are under the SIL OFL 1.1; see THIRD_PARTY_NOTICES.md.
#
#   python3 -m venv .venv && .venv/bin/pip install fonttools brotli
#   # From github.com/google/fonts, ofl/: geist/Geist[wght].ttf,
#   # geistmono/GeistMono[wght].ttf, notosansjp/NotoSansJP[wght].ttf,
#   # notosanssc/NotoSansSC[wght].ttf, into one folder.
#   node --import ./scripts/register-src-alias.mjs -e \
#     "import('@/lib/share-image/text').then((m) => process.stdout.write(m.cjkText()))" > cjk.txt
#   .venv/bin/python scripts/share-image-fonts.py <folder> cjk.txt src/fonts/share
import os
import sys
from fontTools.ttLib import TTFont
from fontTools.subset import Subsetter, Options
from fontTools.varLib.instancer import instantiateVariableFont

fonts_dir, cjk_file, out_dir = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out_dir, exist_ok=True)

LATIN = ''.join(chr(c) for c in [*range(0x20, 0x7F), *range(0xA0, 0x100)]) + '  –—‘’“”…·'
# Latin Extended-A (French œ, Ÿ; Vietnamese ă, đ, ĩ, ũ), Vietnamese ơ, ư and
# the letters with tone marks (U+1EA0-U+1EF9).
LATIN += ''.join(chr(c) for c in [*range(0x100, 0x180), 0x1A0, 0x1A1, 0x1AF, 0x1B0, *range(0x1EA0, 0x1EFA)])
with open(cjk_file, encoding='utf-8') as f:
    CJK = ''.join(sorted(set(f.read()) - set('\n')))


def cut(source, weight, text, out):
    font = TTFont(source)
    if 'fvar' in font:
        font = instantiateVariableFont(font, {'wght': weight}, updateFontNames=True)
    options = Options()
    options.layout_features = ['kern', 'liga', 'calt', 'tnum']
    options.name_IDs = ['*']
    options.notdef_outline = True
    options.hinting = False
    subsetter = Subsetter(options)
    subsetter.populate(text=text)
    subsetter.subset(font)
    font['OS/2'].usWeightClass = weight
    font.flavor = None
    path = os.path.join(out_dir, out)
    font.save(path)
    print(path, os.path.getsize(path))


for weight in (400, 500, 600, 800):
    cut(f'{fonts_dir}/Geist[wght].ttf', weight, LATIN, f'Geist-{weight}.ttf')
for weight in (400, 500, 600):
    cut(f'{fonts_dir}/GeistMono[wght].ttf', weight, LATIN, f'GeistMono-{weight}.ttf')
cut(f'{fonts_dir}/NotoSansJP[wght].ttf', 400, CJK, 'NotoSansJP-400.ttf')
cut(f'{fonts_dir}/NotoSansSC[wght].ttf', 400, CJK, 'NotoSansSC-400.ttf')

timer = TTFont(os.path.join(os.path.dirname(__file__), '..', 'src', 'fonts', 'timer-segments.woff2'))
timer.flavor = None
timer.save(os.path.join(out_dir, 'TimerSegments-700.ttf'))
print('TimerSegments-700.ttf')
