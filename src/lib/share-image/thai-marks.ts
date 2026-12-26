// Thai marks for the share image. A letter can carry a vowel mark and a tone
// mark, one above the other (ขั้, ที่), set apart by the font's anchors, which
// Satori does not read: it draws both in the same place, and either into
// the tall strokes of ป, ฝ and ฟ. So the font has each such pair, and each
// mark beside a tall stroke, as one glyph with the marks where they belong,
// at a private code point (scripts/share-image-fonts.py makes them by the
// same numbers), and the words are written with those.

const VOWELS = 'ัิีึืํ็';
const TONES = '่้๊๋์';
const TALL = 'ปฝฟ';
/** The first private code point; a tall letter's marks are 64 further. */
const BASE = 0xe000;

/** A text with its Thai marks as the share image's font has them. */
export function thaiMarks(text: string): string {
  return text
    // ำ is a mark above and า after it, with the tone between them.
    .replace(new RegExp(`([${TONES}]?)ำ`, 'g'), (_, tone: string) => `ํ${tone}า`)
    .replace(new RegExp(`(.)([ุู]?)([${VOWELS}]?)([${TONES}]?)`, 'gu'), (all, letter: string, below: string, vowel: string, tone: string) => {
      const tall = TALL.includes(letter);
      if (!(vowel && tone) && !(tall && (vowel || tone))) return all;
      return `${letter}${below}${String.fromCodePoint(BASE + (tall ? 64 : 0) + (VOWELS.indexOf(vowel || '-') + 1) * 8 + TONES.indexOf(tone || '-') + 1)}`;
    });
}
