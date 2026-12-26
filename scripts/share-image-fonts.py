# Makes the fonts the server draws a solve's share image with
# (src/fonts/share/, read by lib/share-image/fonts.ts). Satori takes TTF,
# not WOFF2, and static weights, not a variable font, so each face is cut
# to the weights and characters the image uses:
#
# - Geist (400, 500, 600, 800) and Geist Mono (400, 500, 600), the app's
#   faces (next/font/google), Latin-1 and the few marks dates use, with
#   Latin Extended-A and the Vietnamese letters (precomposed, as the messages
#   are NFC) so French and Vietnamese words draw in the same face.
# - Noto Sans JP, Noto Sans SC and Noto Sans TC (400), only the characters the image's
#   Japanese and Chinese text can have (its words and dates), passed in.
# - Noto Sans Thai (500), the whole script, with each pair of marks one above
#   the other as one glyph (lib/share-image/thai-marks.ts says why).
# - Timer Segments, the app's timer face (src/fonts/timer-segments.woff2,
#   timer-font.py), unpacked to TTF as it is.
#
# All are under the SIL OFL 1.1; see THIRD_PARTY_NOTICES.md.
#
#   python3 -m venv .venv && .venv/bin/pip install fonttools brotli uharfbuzz
#   # From github.com/google/fonts, ofl/: geist/Geist[wght].ttf,
#   # geistmono/GeistMono[wght].ttf, notosansjp/NotoSansJP[wght].ttf,
#   # notosanssc/NotoSansSC[wght].ttf, notosanstc/NotoSansTC[wght].ttf,
#   # notosansthai/NotoSansThai[wdth,wght].ttf,
#   # into one folder.
#   node --import ./scripts/register-src-alias.mjs -e \
#     "import('@/lib/share-image/text').then((m) => process.stdout.write(m.cjkText()))" > cjk.txt
#   .venv/bin/python scripts/share-image-fonts.py <folder> cjk.txt src/fonts/share
import os
import sys
import uharfbuzz as hb
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen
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
cut(f'{fonts_dir}/NotoSansTC[wght].ttf', 400, CJK, 'NotoSansTC-400.ttf')


def cut_thai(source, weight, out):
    font = instantiateVariableFont(TTFont(source), {'wght': weight, 'wdth': 100}, updateFontNames=True)
    options = Options()
    options.layout_features = ['*']
    options.name_IDs = ['*']
    options.notdef_outline = True
    options.hinting = False
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=range(0xE00, 0xE80))
    subsetter.subset(font)
    path = os.path.join(out_dir, out)
    font.save(path)
    # The marks as HarfBuzz sets them on a plain letter and on a tall one, drawn as
    # one glyph without width: the numbers are those of lib/share-image/thai-marks.ts.
    shaper = hb.Font(hb.Face(hb.Blob.from_file_path(path)))
    names, glyphs, order = font.getGlyphSet(), font['glyf'], font.getGlyphOrder()
    vowels = '\u0e31\u0e34\u0e35\u0e36\u0e37\u0e4d\u0e47'
    tones = '\u0e48\u0e49\u0e4a\u0e4b\u0e4c'
    made = {}
    for tall, letter in ((0, '\u0e01'), (64, '\u0e1b')):
        for v, vowel in enumerate(('', *vowels)):
            for t, tone in enumerate(('', *tones)):
                if not ((vowel and tone) or (tall and (vowel or tone))):
                    continue
                buffer = hb.Buffer()
                buffer.add_str(letter + vowel + tone)
                buffer.guess_segment_properties()
                hb.shape(shaper, buffer)
                (base, *marks), (first, *places) = buffer.glyph_infos, buffer.glyph_positions
                assert order[base.codepoint] == font.getBestCmap()[ord(letter)]
                pen, x = TTGlyphPen(None), 0
                for mark, place in zip(marks, places):
                    outline = DecomposingRecordingPen(names)
                    names[order[mark.codepoint]].draw(outline)
                    outline.replay(TransformPen(pen, (1, 0, 0, 1, x + place.x_offset, place.y_offset)))
                    x += place.x_advance
                made[0xE000 + tall + v * 8 + t] = pen.glyph()
    for code, glyph in made.items():
        name = f'marks{code:04X}'
        glyphs[name] = glyph
        glyph.recalcBounds(glyphs)
        font['hmtx'][name] = (0, glyph.xMin)
        for table in font['cmap'].tables:
            if table.isUnicode():
                table.cmap[code] = name
    # Satori would only trip over the anchors it does not read.
    for tag in ('GPOS', 'GSUB', 'GDEF'):
        if tag in font:
            del font[tag]
    font['OS/2'].usWeightClass = weight
    font.save(path)
    print(path, os.path.getsize(path), len(made), 'marks')


cut_thai(f'{fonts_dir}/NotoSansThai[wdth,wght].ttf', 500, 'NotoSansThai-500.ttf')

timer = TTFont(os.path.join(os.path.dirname(__file__), '..', 'src', 'fonts', 'timer-segments.woff2'))
timer.flavor = None
timer.save(os.path.join(out_dir, 'TimerSegments-700.ttf'))
print('TimerSegments-700.ttf')
