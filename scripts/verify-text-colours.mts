// Run with Node 24:
//   node scripts/verify-text-colours.mts
//
// Words take a colour for its meaning, by its name in components/ui.tsx
// (NAMES). Any other colour for words in src fails, unless it is below with its
// reason: words on a tinted surface, buttons and links, the timer's digits, the
// star. An entry no source needs any more fails too, and so does a name nothing
// uses. Reads the sources alone, no build. Which name a place takes is not
// checked, nor greys, nor words inside drawn guides.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const C = 'src/components/';
/** Coloured words by what the colour means, each defined in components/ui.tsx for both themes. */
const NAMES = ['GOOD_TEXT', 'DONE_TEXT', 'BAD_TEXT', 'ERROR_TEXT', 'SLIP_TEXT', 'NOTICE_TEXT', 'HINT_TEXT', 'RECOGNITION_TEXT'];
/** The loaders' green, the logo's: an icon's, never words'. */
const LOADER = 'text-[#43bd89]';
/** Google's greys for its button. */
const GREY_HEX = ['text-[#1f1f1f]', 'dark:text-[#e3e3e3]'];
/** Colours without a name, a line of source each: the file, that line's classes as written, and why. */
const KEPT: readonly (readonly [file: string, classes: readonly string[], why: string])[] = [
  // The three exceptions: the timer's digits, the star, green on buttons and links
  [`${C}TimerDigits.tsx`, ['text-rose-600', 'dark:text-rose-400'], "the timer's digits, held but not ready"],
  [`${C}TimerDigits.tsx`, ['text-emerald-600', 'dark:text-emerald-400'], "the timer's digits, ready to start"],
  [`${C}AlgorithmRow.tsx`, ['text-amber-500', 'dark:text-amber-400'], 'the star of the favourite algorithm'],
  [`${C}SolveRecords.tsx`, ['text-amber-500', 'dark:text-amber-400'], 'the star of a favourite solve'],
  [`${C}ui.tsx`, ['text-amber-500', 'hover:text-amber-600', 'dark:text-amber-400', 'dark:hover:text-amber-300'], 'the star as a button, on'],
  [`${C}ui.tsx`, ['text-emerald-700', 'dark:text-emerald-300'], 'a button among ghost ones'],
  [`${C}ui.tsx`, ['text-emerald-700', 'dark:text-emerald-300'], 'a link'],
  [`${C}ui.tsx`, ['text-emerald-600', 'hover:text-emerald-700', 'dark:text-emerald-400', 'dark:hover:text-emerald-300'], 'an icon button (play)'],
  [`${C}ui.tsx`, ['text-emerald-700', 'dark:text-emerald-300'], 'an icon button that is on'],
  [`${C}ui.tsx`, ['text-emerald-700', 'dark:text-emerald-300'], "the side strip's button that is on"],
  // Buttons that delete, in red's own meaning
  [`${C}ui.tsx`, ['text-rose-600', 'dark:text-rose-400'], 'delete among ghost buttons'],
  [`${C}ui.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'a delete button'],
  // Words on a surface tinted in their meaning's colour, a step darker to be read there
  [`${C}SolveEvaluation.tsx`, ['text-emerald-700', 'dark:text-emerald-300'], 'the Fast tag'],
  [`${C}SolveEvaluation.tsx`, ['text-orange-700', 'dark:text-orange-300'], 'the Slow tag'],
  [`${C}CubeSteps.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'the Wasted tag'],
  [`${C}drills/DrillAdvice.tsx`, ['text-emerald-700', 'dark:text-emerald-300'], 'the mark of an advised drill, on its green card'],
  [`${C}drills/F2LSlotsDrill.tsx`, ['text-emerald-800', 'dark:text-emerald-200'], 'the slot to fill next'],
  [`${C}ReportContent.tsx`, ['text-sky-800', 'dark:text-sky-200'], 'a verdict: still measuring'],
  [`${C}ReportContent.tsx`, ['text-emerald-800', 'dark:text-emerald-200'], 'a verdict: effective'],
  [`${C}ReportContent.tsx`, ['text-emerald-800', 'dark:text-emerald-200'], 'a verdict: working'],
  [`${C}ReportContent.tsx`, ['text-amber-800', 'dark:text-amber-200'], 'a verdict: inconclusive'],
  [`${C}ReportSmartCube.tsx`, ['text-emerald-800', 'dark:text-emerald-200'], 'a result: connected'],
  [`${C}ReportSmartCube.tsx`, ['text-orange-800', 'dark:text-orange-200'], 'a result: failed'],
  [`${C}ReportSearch.tsx`, ['text-emerald-800', 'dark:text-emerald-200'], 'the tag of a new word'],
  [`${C}TestCubePanel.tsx`, ['text-amber-900', 'dark:text-amber-100'], "the developer cube's button"],
  [`${C}TestCubePanel.tsx`, ['text-amber-900', 'dark:text-amber-200'], "the developer cube's title"],
  [`${C}TestCubePanel.tsx`, ['text-amber-900', 'dark:text-amber-100'], "the developer cube's note"],
  ['src/app/dev/gan-i4/GanI4Spike.tsx', ['text-amber-800', 'dark:text-amber-200'], 'a prototype only `next dev` has: a message'],
  ['src/app/dev/gan-i4/GanI4Spike.tsx', ['text-rose-800', 'dark:text-rose-200'], 'the same prototype: an error'],
  ['src/app/dev/gan-i4/GanI4Spike.tsx', ['text-rose-800', 'dark:text-rose-200'], 'the same prototype: an error'],
  // A shade of a meaning of its own
  [`${C}PracticeResult.tsx`, ['text-amber-700/80', 'dark:text-amber-300/80'], 'moves not in the algorithm, but for the one the replay is at: NOTICE_TEXT, quieter'],
  [`${C}ReportCharts.tsx`, ['text-rose-600', 'dark:text-rose-400'], 'a change for the worse'],
  [`${C}ReportCharts.tsx`, ['text-emerald-700', 'dark:text-emerald-400'], 'a change for the better, 11 px small: GOOD_TEXT, darker in light'],
  // Mistakes in a shade of their own
  [`${C}drills/AlgRepeatDrill.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'a wrong turn'],
  [`${C}drills/AlgRepeatDrill.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'a stop, on the line'],
  [`${C}drills/AlgRepeatDrill.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'a move with many stops'],
  [`${C}drills/AlgRepeatDrill.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'an algorithm that cannot be read'],
  [`${C}drills/AufDrill.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'a wrong answer'],
  [`${C}drills/CrossDrill.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'a cross not made'],
  [`${C}drills/DrillMoves.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'a stop, on its tint'],
  [`${C}drills/F2LSlotsDrill.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'a wrong pair'],
  [`${C}drills/PllTwoSideDrill.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'a wrong answer'],
  // What the developer's cube monitor tells apart, and the colours a user gives a label
  [`${C}CubeMonitor.tsx`, ['text-sky-700', 'dark:text-sky-300'], 'a turn read as a slice'],
  [`${C}CubeMonitor.tsx`, ['text-sky-700', 'dark:text-sky-300'], 'its tag'],
  [`${C}CubeMonitor.tsx`, ['text-violet-700', 'dark:text-violet-300'], 'a packet sent'],
  [`${C}CubeMonitor.tsx`, ['text-emerald-800', 'dark:text-emerald-300'], "a packet's bytes, decrypted"],
  [`${C}CaseLabelMarks.tsx`, ['text-[#7c3aed]', 'dark:text-[#a78bfa]', 'text-[#c026d3]', 'dark:text-[#e879f9]', 'text-[#0e7490]', 'dark:text-[#22d3ee]'], 'three of the label colours'],
  [`${C}CaseLabelMarks.tsx`, ['text-[#8a5a3c]', 'dark:text-[#c49a7c]', 'text-[#64748b]', 'dark:text-[#94a3b8]', 'text-[#6b7a0f]', 'dark:text-[#b9c74a]'], 'three of the label colours'],
];

const VARIANTS = String.raw`(?:[a-z][\w-]*(?:\[[^\]\s]*\])?:|\[[^\]\s]*\]:)*`;
const COLOURED = new RegExp(String.raw`(?<![\w:-])${VARIANTS}text-(?:(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+|\[#[0-9a-f]{3,8}\])(?:\/[\w.[\]%]+)?(?![\w-])`, 'gi');
/** A name's definition, in ui.tsx. */
const DEFINED = /^export const (\w+_TEXT) = '(text-[a-z]+-\d+ dark:text-[a-z]+-\d+)';$/;

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) => /\.(?:tsx?|css)$/.test(name)).map((name) => join('src', name)).sort();
const wrong: string[] = [];
const seen = new Set<number>();
const defined = new Set<string>();
const named = new Map<string, number>();
for (const file of files) {
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    const at = `${file}:${i + 1}`;
    const name = file === join(C, 'ui.tsx') ? DEFINED.exec(line)?.[1] : undefined;
    if (name && NAMES.includes(name)) { defined.add(name); return; }
    if (!/^\s*import /.test(line)) for (const [word] of line.matchAll(/\b[A-Z]+_TEXT\b/g)) named.set(word, (named.get(word) ?? 0) + 1);
    const own = new Set([...line.matchAll(COLOURED)].map(([name]) => name).filter((name) => name !== LOADER && !GREY_HEX.includes(name)));
    if (own.size > 0) {
      const kept = KEPT.findIndex(([where, classes], k) => !seen.has(k) && where === file && classes.length === own.size && classes.every((name) => own.has(name)));
      if (kept >= 0) seen.add(kept);
      else wrong.push(`${at}: ${[...own].join(' ')}`);
    }
  });
}
KEPT.forEach(([file, classes, why], k) => { if (!seen.has(k)) wrong.push(`KEPT has ${classes.join(' ')} in ${file} (${why}), which is not there any more: take it out`); });
for (const name of NAMES) {
  if (!defined.has(name)) wrong.push(`${name} is not defined in ${C}ui.tsx as a colour for each theme`);
  else if (!named.has(name)) wrong.push(`${name} colours no words any more: take it out`);
}
if (wrong.length > 0) {
  console.error(`${wrong.join('\n')}\n\n${wrong.length} to put right. Words take a colour by its meaning (${NAMES.join(', ')} in ui.tsx; the catalog's Text colour says which); anything else goes in KEPT in scripts/verify-text-colours.mts with its reason.`);
  process.exit(1);
}
console.log(`Words take a colour by its name in ${[...named.values()].reduce((a, b) => a + b, 0)} places; ${KEPT.length} others are kept, each with a reason.`);
