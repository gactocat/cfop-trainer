// Run with Node 24:
//   node scripts/verify-text-sizes.mts
//
// Words have four sizes by their role, one class each, the same at every width (globals.css),
// but text-note, which is 12 px everywhere in a window from 1024 px (--size-note, set there alone):
//   text-note  11 px  what goes with something else: a date, a unit, a tick, a table's head and small figures, a second line, a tag
//   text-read  14 px  sentences to read, what one presses, a panel's heading
//   text-lead  16 px  the screen's name, the figure one looks at most, a box to type in
//   text-hero  20 px  an entrance on the top page, a document's title
// Any other size for words in src fails (a Tailwind size, one written out, a
// fontSize), and so does one of the four at some widths only, unless it is
// below with its reason: the big times, the logo, a drawing, words fitted to
// their room. An entry no source needs any more fails too, and so does a box
// to type in under 16 px (iOS zooms into one). Reads the sources alone, no
// build. Which of the four a place takes is not checked. The share and card
// images (lib/share-image) are drawn apart and not read.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const C = 'src/components/';
/** The four, in px, as globals.css has them; NOTE_WIDE is text-note's from `lg` on. */
const SIZES = { note: 11, read: 14, lead: 16, hero: 20 } as const;
const NOTE_WIDE = 12;
/** The boxes to type in and the menus (ui.tsx): text-lead, each. */
const BOXES = ['INPUT', 'INPUT_ROW', 'TEXTAREA'];
/** Other sizes, a line of source each: the file, that line's sizes as written, and why. */
const KEPT: readonly (readonly [file: string, sizes: readonly string[], why: string])[] = [
  // The big times
  [`${C}TimerDigits.tsx`, ['text-[2.5rem]', 'sm:text-[3rem]', 'text-[3rem]', 'sm:text-[4rem]', 'text-[4rem]', 'sm:text-[6rem]'], "the timer's digits"],
  [`${C}TimerDigits.tsx`, ['text-[0.7em]'], 'their decimals'],
  [`${C}TimerDigits.tsx`, ['text-[0.7em]'], 'their + or DNF'],
  [`${C}PracticeResult.tsx`, ['text-[4rem]', 'sm:text-[6rem]'], "a practice result's time"],
  [`${C}SolveScreens.tsx`, ['text-[4rem]', 'sm:text-[6rem]', 'wide:text-[min(6rem,calc(100cqi/var(--digits-em)))]', 'tall-wide:text-[6rem]'], "a solve's time, fitted to its column"],
  [`${C}timer-samples.css`, ['font-size'], "the timer's digits in its ring, as large as the ring is"],
  [`${C}timer-samples.css`, ['font-size'], "a result's time, fitted to its row"],
  [`${C}timer-samples.css`, ['font-size'], "a result's time beside its averages, fitted to what they leave"],
  [`${C}drills/F2LLookaheadDrill.tsx`, ['text-3xl', 'sm:text-5xl'], 'the % beside digits, which grows with them'],
  [`${C}catalog/records.tsx`, ['text-[4rem]', 'sm:text-[6rem]'], "the catalog's result time"],
  // A mark
  [`${C}SolveEvaluation.tsx`, ['text-[9px]'], 'Best, Fast or Slow on a small figure: a mark, seen by its colour and shape, not words to read, and clear of the digits only so'],
  // Words fitted to their room
  [`${C}SolveStages.tsx`, ['group-data-tight/stages:text-note'], 'a stage table wider than a narrow phone: its times as small as the rest'],
  [`${C}SolveStages.tsx`, ['max-[360px]:[--size-note:0.625rem]', 'data-[fit=2]:[--size-note:0.625rem]'], 'the same table, before that: its small words 10 px'],
  [`${C}PracticeRuns.tsx`, ['fontSize'], "a practice's moves over its line, as large as they fit (lib/practice-runs.ts)"],
  [`${C}PracticeRuns.tsx`, ['fontSize'], "its pauses' times in their gaps on it, the same"],
  [`${C}SolveScreens.tsx`, ['pointer-coarse:large:text-[max(1rem,calc(17px/var(--solve-zoom,1)))]'], "a tablet's scramble, 17 px on the glass at least whatever the screen's zoom"],
  // The logo and drawings
  [`${C}BrandName.tsx`, ['text-[calc(var(--h)*0.82)]'], 'the logo'],
  ...Array.from({ length: 5 }, () => [`${C}BluetoothFigures.tsx`, ['fontSize'], "a drawn guide's words"] as const),
  ...Array.from({ length: 11 }, () => [`${C}MacGuideFigures.tsx`, ['fontSize'], "a drawn guide's words"] as const),
];

const VARIANTS = String.raw`(?:[@a-z][\w/@-]*(?:\[[^\]\s]*\])?(?:\/[\w-]+)?:|\[[^\]\s]*\]:)*`;
/** A size of Tailwind's own, or one written out (a hex colour and var(--…) colours are not). */
const OTHER = new RegExp(String.raw`(?<![\w:-])${VARIANTS}(?:text-(?:xs|sm|base|lg|\d?xl)(?:\/[\w.[\]]+)?(?![\w-])|text-\[(?:length:|max\(|min\(|calc\(|clamp\(|[\d.])[^\]\s]*\]|\[(?:font-size|--size-note|--text-\w+):[^\]\s]*\])`, 'g');
/** One of the four at some widths or in some state only: a size is the same at every width. */
const PARTLY = new RegExp(String.raw`(?<![\w:-])(?:${VARIANTS})(?<=:)text-(?:note|read|lead|hero)(?![\w-])`, 'g');
const WRITTEN = /\bfontSize\b|(?<![\w-])font-size(?=\s*:)/g;

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) => /\.(?:tsx?|css)$/.test(name)).map((name) => join('src', name)).filter((name) => !name.startsWith(join('src', 'lib', 'share-image'))).sort();
const wrong: string[] = [];
const seen = new Set<number>();
const used = new Map<string, number>();
for (const file of files) {
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    for (const [, name] of line.matchAll(/(?<![\w-])text-(note|read|lead|hero)(?![\w-])/g)) used.set(name, (used.get(name) ?? 0) + 1);
    const own = new Set([OTHER, PARTLY, WRITTEN].flatMap((kind) => [...line.matchAll(kind)].map(([name]) => name)));
    if (own.size === 0) return;
    const kept = KEPT.findIndex(([where, sizes], k) => !seen.has(k) && where === file && sizes.length === own.size && sizes.every((name) => own.has(name)));
    if (kept >= 0) seen.add(kept);
    else wrong.push(`${file}:${i + 1}: ${[...own].join(' ')}`);
  });
}
KEPT.forEach(([file, sizes, why], k) => { if (!seen.has(k)) wrong.push(`KEPT has ${sizes.join(' ')} in ${file} (${why}), which is not there any more: take it out`); });
const css = readFileSync('src/app/globals.css', 'utf8');
for (const [name, px] of Object.entries(SIZES)) {
  const rem = new RegExp(name === 'note' ? String.raw`:root \{[^}]*?\s--size-note: ([\d.]+)rem;` : String.raw`--text-${name}: ([\d.]+)rem;`).exec(css)?.[1];
  if (Number(rem) * 16 !== px) wrong.push(`text-${name} is ${rem === undefined ? 'not defined' : `${Number(rem) * 16} px`} in globals.css, not ${px} px`);
  if (!used.has(name)) wrong.push(`text-${name} sizes no words any more: take it out`);
}
// text-note's size is set once, and once more for a wide window; nowhere else in the stylesheet.
const wide = /@media \(width >= 64rem\) \{\s*:root \{\s*--size-note: ([\d.]+)rem;\s*\}\s*\}/.exec(css)?.[1];
if (Number(wide) * 16 !== NOTE_WIDE) wrong.push(`text-note is not ${NOTE_WIDE} px from 64rem in globals.css`);
if (!css.includes('--text-note: var(--size-note);') || css.match(/--size-note:/g)?.length !== 2) wrong.push('globals.css sets --size-note twice (11 px, and 12 from 64rem) and text-note is it: something else is there');
const ui = readFileSync(join(C, 'ui.tsx'), 'utf8');
for (const name of BOXES) if (!new RegExp(String.raw`^export const ${name} = .*(?<![\w:-])text-lead(?![\w-])`, 'm').test(ui)) wrong.push(`${name} in ${C}ui.tsx is not text-lead: iOS zooms into a box under 16 px`);
if (wrong.length > 0) {
  console.error(`${wrong.join('\n')}\n\n${wrong.length} to put right. Words are text-note, text-read, text-lead or text-hero (globals.css; the catalog's Text size says which), the same at every width (text-note a pixel more from 1024 px, in globals.css alone); anything else goes in KEPT in scripts/verify-text-sizes.mts with its reason.`);
  process.exit(1);
}
console.log(`Words take one of four sizes in ${[...used.values()].reduce((a, b) => a + b, 0)} places (${Object.entries(SIZES).map(([name, px]) => `${px} px ${used.get(name)}`).join(', ')}); ${KEPT.length} others are kept, each with a reason.`);
