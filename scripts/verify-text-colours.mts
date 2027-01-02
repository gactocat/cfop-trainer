// Run with Node 24:
//   node scripts/verify-text-colours.mts
//
// Words have three greys by their role, one class each for both themes (globals.css):
//   text-body       the screen's lead: headings, names, times, moves, the words on buttons
//   text-secondary  sentences to read: explanations, notes, confirm texts, guiding text
//   text-faint      what goes with a lead: dates, counts, units, category
//                   headings, icons, the small figures and moves beside it
// and colours by their meaning, each by its name in components/ui.tsx (NAMES).
// Any other grey or colour for words in src fails, unless it is below with its
// reason: a state, words on a tinted surface, buttons and links, the timer's
// digits, the star, the logo or a drawing. An entry no source needs any more
// fails too, and so does a name nothing uses. Reads the sources alone, no
// build. Which grey or name a place takes is not checked, nor words inside
// drawn guides.
//
// Recognition and execution have no colour of their own, only two greys where
// they are drawn (globals.css), by their names in components/ui.tsx
// (RECOGNITION_FILL, EXECUTION_FILL, RECOGNITION_ARC, EXECUTION_ARC). Those
// tokens anywhere else fail, and so does a line about either that fills or
// strokes with a colour of its own (any line of the bar's and the ring's
// components), and any sky but those in SKY, which mean
// something else.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const C = 'src/components/';
const PLACEHOLDER = ['placeholder:text-zinc-400', 'dark:placeholder:text-zinc-600'];
/** Coloured words by what the colour means, each defined in components/ui.tsx for both themes. */
const NAMES = ['GOOD_TEXT', 'DONE_TEXT', 'NOTICE_TEXT', 'ERROR_TEXT', 'SLIP_TEXT']; // green twice, amber, red twice
/** Recognition's and execution's shades by their names, as ui.tsx has them. */
const PARTS: Readonly<Record<string, string>> = { RECOGNITION_FILL: 'bg-recog', EXECUTION_FILL: 'bg-exec', RECOGNITION_ARC: 'stroke-recog', EXECUTION_ARC: 'stroke-exec' };
/** Sky with a meaning of its own, by file: a drawing's or a chart's, never recognition's. */
const SKY: Readonly<Record<string, string>> = {
  [`${C}BluetoothFigures.tsx`]: 'the connect guide: where to look in a drawing',
  [`${C}MacGuideFigures.tsx`]: 'the MAC guide: what to press in a drawing',
  [`${C}DevNoteLayer.tsx`]: 'developer notes: the part picked',
  [`${C}ReportContent.tsx`]: 'reports: a verdict still measuring',
  [`${C}drills/AufDrill.tsx`]: 'the AUF drill: the gap before the AUF, with its key',
  [`${C}drills/CrossDrill.tsx`]: 'the cross drill: made in the fewest moves, with its key',
  [`${C}drills/SlotCharts.tsx`]: 'the slots drill: the front slots, with its key',
};
/** The loaders' green, the logo's: an icon's, never words'. */
const LOADER = 'text-[#43bd89]';
/** Greys outside the three and colours without a name, a line of source each: the file, that line's classes as written, and why. */
const KEPT: readonly (readonly [file: string, classes: readonly string[], why: string])[] = [
  // States
  [`${C}SolveStages.tsx`, ['text-zinc-400', 'dark:text-zinc-500'], 'a stage skipped: dimmed'],
  [`${C}ReplayControls.tsx`, ['text-zinc-400', 'dark:text-zinc-500'], 'a stage the replay is not at: dimmed'],
  [`${C}drills/AlgRepeatDrill.tsx`, ['text-zinc-400', 'dark:text-zinc-500'], 'a move with no stop: its 0 dimmed'],
  [`${C}SmartCubePanel.tsx`, ['text-zinc-300', 'dark:text-zinc-700'], 'no turn made yet: a dash in its place'],
  [`${C}SmartCubePanel.tsx`, PLACEHOLDER, 'a placeholder'],
  ['src/app/dev/connect-ux/ConnectUxMockups.tsx', PLACEHOLDER, 'a placeholder'],
  // Words on a coloured surface
  [`${C}ui.tsx`, ['text-[#1f1f1f]', 'dark:text-[#e3e3e3]'], "Google's own colours for its button"],
  [`${C}ui.tsx`, ['dark:text-black'], "Apple's for its button"],
  [`${C}ReportCharts.tsx`, ['dark:text-zinc-900'], "a chart's bubble, dark on light"],
  [`${C}SolvePenalty.tsx`, ['dark:text-zinc-900'], 'the penalty that is on, dark on a light fill'],
  [`${C}ReportContent.tsx`, ['text-zinc-700', 'dark:text-zinc-200'], 'a grey verdict among coloured ones'],
  [`${C}ReportSmartCube.tsx`, ['text-zinc-700', 'dark:text-zinc-200'], 'a grey result among coloured ones'],
  // The logo and drawings
  [`${C}BrandName.tsx`, ['text-zinc-500', 'dark:text-zinc-400'], 'the logo'],
  [`${C}CubeColourMark.tsx`, ['text-zinc-500', 'dark:text-zinc-500'], "the outline of a cross's colour, the same on every sticker colour"],
  [`${C}catalog/frame.tsx`, ['text-zinc-300', 'dark:text-zinc-700'], "the catalog's drawing of a cube not started"],
  // The three exceptions: the timer's digits, the star, green on buttons and links
  [`${C}TimerDigits.tsx`, ['text-rose-600', 'dark:text-rose-400'], "the timer's digits, held but not ready"],
  [`${C}TimerDigits.tsx`, ['text-emerald-600', 'dark:text-emerald-400'], "the timer's digits, ready to start"],
  [`${C}AlgorithmRow.tsx`, ['text-amber-500', 'dark:text-amber-400'], 'the star of the favourite algorithm'],
  [`${C}SolveRecords.tsx`, ['text-amber-500', 'dark:text-amber-400'], 'the star of a favourite solve'],
  [`${C}ui.tsx`, ['text-amber-500', 'hover:text-amber-600', 'dark:text-amber-400', 'dark:hover:text-amber-300'], 'the star as a button, on'],
  [`${C}ui.tsx`, ['text-emerald-700', 'dark:text-emerald-300'], 'a link'],
  // Buttons that delete, in red's own meaning
  [`${C}ui.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'a delete button'],
  // Words on a surface tinted in their meaning's colour, a step darker to be read there
  [`${C}SolveEvaluation.tsx`, ['text-emerald-700', 'dark:text-emerald-300'], 'the Fast tag'],
  [`${C}SolveEvaluation.tsx`, ['text-amber-700', 'dark:text-amber-300'], 'the Slow tag'],
  [`${C}CubeSteps.tsx`, ['text-rose-700', 'dark:text-rose-300'], 'the Wasted tag'],
  [`${C}drills/DrillAdvice.tsx`, ['text-emerald-700', 'dark:text-emerald-300'], 'the mark of an advised drill, on its green card'],
  [`${C}drills/F2LSlotsDrill.tsx`, ['text-emerald-800', 'dark:text-emerald-200'], 'the slot to fill next'],
  [`${C}ReportContent.tsx`, ['text-sky-800', 'dark:text-sky-200'], 'a verdict: still measuring'],
  [`${C}ReportContent.tsx`, ['text-emerald-800', 'dark:text-emerald-200'], 'a verdict: effective'],
  [`${C}ReportContent.tsx`, ['text-emerald-800', 'dark:text-emerald-200'], 'a verdict: working'],
  [`${C}ReportContent.tsx`, ['text-amber-800', 'dark:text-amber-200'], 'a verdict: inconclusive'],
  [`${C}ReportSmartCube.tsx`, ['text-emerald-800', 'dark:text-emerald-200'], 'a result: connected'],
  [`${C}ReportSmartCube.tsx`, ['text-amber-800', 'dark:text-amber-200'], 'a result: failed'],
  [`${C}ReportSearch.tsx`, ['text-emerald-800', 'dark:text-emerald-200'], 'the tag of a new word'],
  [`${C}catalog/words.tsx`, ['text-emerald-800', 'dark:text-emerald-200'], 'the status tag in the catalog'],
  [`${C}TestCubePanel.tsx`, ['text-amber-900', 'dark:text-amber-100'], "the developer cube's button"],
  [`${C}TestCubePanel.tsx`, ['text-amber-900', 'dark:text-amber-200'], "the developer cube's title"],
  [`${C}TestCubePanel.tsx`, ['text-amber-900', 'dark:text-amber-100'], "the developer cube's note"],
  ['src/app/dev/gan-i4/GanI4Spike.tsx', ['text-amber-800', 'dark:text-amber-200'], 'a prototype only `next dev` has: a message'],
  ['src/app/dev/gan-i4/GanI4Spike.tsx', ['text-rose-800', 'dark:text-rose-200'], 'the same prototype: an error'],
  ['src/app/dev/gan-i4/GanI4Spike.tsx', ['text-rose-800', 'dark:text-rose-200'], 'the same prototype: an error'],
  // A shade of a meaning of its own
  [`${C}PracticeResult.tsx`, ['text-amber-700/80', 'dark:text-amber-300/80'], 'moves not in the algorithm, but for the one the replay is at: NOTICE_TEXT, quieter'],
  [`${C}ReportCharts.tsx`, ['text-emerald-700', 'dark:text-emerald-400'], 'a change for the better, 11 px small: GOOD_TEXT, darker in light'],
  // What the developer's cube monitor tells apart, and the colours a user gives a label
  [`${C}CubeMonitor.tsx`, ['text-sky-700', 'dark:text-sky-300'], 'a turn read as a slice'],
  [`${C}CubeMonitor.tsx`, ['text-sky-700', 'dark:text-sky-300'], 'its tag'],
  [`${C}CubeMonitor.tsx`, ['text-violet-700', 'dark:text-violet-300'], 'a packet sent'],
  [`${C}CubeMonitor.tsx`, ['text-emerald-800', 'dark:text-emerald-300'], "a packet's bytes, decrypted"],
  [`${C}CaseLabelMarks.tsx`, ['text-[#7c3aed]', 'dark:text-[#a78bfa]', 'text-[#c026d3]', 'dark:text-[#e879f9]', 'text-[#0e7490]', 'dark:text-[#22d3ee]'], 'three of the label colours'],
  [`${C}CaseLabelMarks.tsx`, ['text-[#8a5a3c]', 'dark:text-[#c49a7c]', 'text-[#64748b]', 'dark:text-[#94a3b8]', 'text-[#6b7a0f]', 'dark:text-[#b9c74a]'], 'three of the label colours'],
];

const VARIANTS = String.raw`(?:[a-z][\w-]*(?:\[[^\]\s]*\])?:|\[[^\]\s]*\]:)*`;
const GREY = new RegExp(String.raw`(?<![\w:-])${VARIANTS}text-(?:(?:zinc|gray|slate|neutral|stone)-\d+|black|white|foreground|\[#[0-9a-f]{3,8}\])(?:\/[\w.[\]%]+)?(?![\w-])`, 'gi');
const COLOURED = new RegExp(String.raw`(?<![\w:-])${VARIANTS}text-(?:(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+|\[#[0-9a-f]{3,8}\])(?:\/[\w.[\]%]+)?(?![\w-])`, 'gi');
/** A name's definition, in ui.tsx. */
const DEFINED = /^export const (\w+_TEXT) = '(text-[a-z]+-\d+ dark:text-[a-z]+-\d+)';$/;
/** A token's own dark or light partner: each has both themes in it. */
const PARTNER = /(?<![\w-])dark:[\w:-]*text-(?:body|secondary|faint)(?![\w-])/g;
/** Words drawn in an SVG take their colour as a fill (a chart's ticks: fill-faint). */
const DRAWN = /(?<![\w-])(?:dark:)?fill-[a-z]+-\d+(?=[^'"`]*text-(?:note|read|\[\d))/g;

/** White is for words on a fill, in both themes; as a dark theme's grey it is one more. A hex colour is grey when its channels are close. */
function isGrey(name: string): boolean {
  const colour = name.slice(name.lastIndexOf('text-') + 5);
  if (colour.startsWith('white')) return name.includes('dark:');
  if (!colour.startsWith('[#')) return true;
  const hex = colour.slice(2, colour.indexOf(']'));
  const channels = (hex.length < 6 ? [...hex.slice(0, 3)].map((c) => c + c) : hex.match(/../g)!.slice(0, 3)).map((c) => parseInt(c, 16));
  return Math.max(...channels) - Math.min(...channels) <= 16;
}

/** Recognition's and execution's own tokens, however they are used. */
const PART = /(?<![\w-])(?:[a-z-]+:)*(?:bg|fill|stroke|text|border|ring|outline|from|via|to)-(?:recog|exec)(?![\w-])/g;
/** A fill or stroke in a palette colour or a hex, and one in sky. */
const FILLED = /(?<![\w-])(?:bg|fill|stroke|from|via|to)-(?:[a-z]+-\d+|\[#[0-9a-f]{3,8}\])(?![\w-])/gi;
const SKY_FILL = /(?<![\w-])(?:bg|fill|stroke|from|via|to)-sky-\d+/;
/** A line of code about recognition or execution (not recognising a cube, nor a RegExp's exec), not a comment. */
const ABOUT = /recog(?!nis|niz)|execution|(?<!\.)\bexec(?:Ms|Pct)?\b(?!\()/i;
/** The components that draw them: every line of theirs is about them. */
const DRAWER = /^(?:Recog\w*|SplitBar)$/;
const COMMENT = /^\s*(?:\/\/|\*|\/\*)/;

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) => /\.(?:tsx?|css)$/.test(name)).map((name) => join('src', name)).sort();
const wrong: string[] = [];
const seen = new Set<number>();
const skies = new Set<string>();
const defined = new Set<string>();
const named = new Map<string, number>();
let used = 0;
for (const file of files) {
  let inside = '';
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    inside = /^(?:export )?function (\w+)/.exec(line)?.[1] ?? (line === '}' ? '' : inside);
    const at = `${file}:${i + 1}`;
    used += line.match(/(?<![\w-])text-(?:body|secondary|faint)(?![\w-])/g)?.length ?? 0;
    if (SKY_FILL.test(line)) {
      skies.add(file);
      if (!(file in SKY)) wrong.push(`${at}: ${SKY_FILL.exec(line)![0]}: sky means nothing on the app's screens; recognition is RECOGNITION_FILL (ui.tsx), another meaning goes in SKY here with its reason`);
    }
    if (/\.tsx?$/.test(file) && !COMMENT.test(line)) {
      const part = file === join(C, 'ui.tsx') ? Object.entries(PARTS).find(([name, token]) => line === `export const ${name} = '${token}';`)?.[0] : undefined;
      if (part) { defined.add(part); return; }
      for (const [name] of line.matchAll(PART)) wrong.push(`${at}: ${name}, only by its name in ui.tsx (${Object.keys(PARTS).join(', ')})`);
      if (ABOUT.test(line) || DRAWER.test(inside)) for (const [name] of line.matchAll(FILLED)) wrong.push(`${at}: ${name}, on a line about recognition or execution: ${Object.keys(PARTS).join(', ')} (ui.tsx)`);
      if (!/^\s*import /.test(line)) for (const name of Object.keys(PARTS)) if (line.includes(name)) named.set(name, (named.get(name) ?? 0) + 1);
    }
    const name = file === join(C, 'ui.tsx') ? DEFINED.exec(line)?.[1] : undefined;
    if (name && NAMES.includes(name)) { defined.add(name); return; }
    if (!/^\s*import /.test(line)) for (const [word] of line.matchAll(/\b[A-Z]+_TEXT\b/g)) named.set(word, (named.get(word) ?? 0) + 1);
    const own = new Set([...[...line.matchAll(GREY)].map(([name]) => name).filter(isGrey), ...[...line.matchAll(COLOURED)].map(([name]) => name).filter((name) => name !== LOADER && !(name.includes('[#') && isGrey(name)))]);
    if (own.size > 0) {
      const kept = KEPT.findIndex(([where, classes], k) => !seen.has(k) && where === file && classes.length === own.size && classes.every((name) => own.has(name)));
      if (kept >= 0) seen.add(kept);
      else wrong.push(`${at}: ${[...own].join(' ')}`);
    }
    for (const [name] of line.matchAll(DRAWN)) wrong.push(`${at}: ${name}, for words in a drawing: fill-faint`);
    for (const [name] of line.matchAll(PARTNER)) wrong.push(`${at}: ${name}, which has the dark theme in it already`);
  });
}
KEPT.forEach(([file, classes, why], k) => { if (!seen.has(k)) wrong.push(`KEPT has ${classes.join(' ')} in ${file} (${why}), which is not there any more: take it out`); });
for (const file of Object.keys(SKY)) if (!skies.has(file)) wrong.push(`SKY has ${file} (${SKY[file]}), which has no sky any more: take it out`);
for (const [name, token] of Object.entries(PARTS)) {
  if (!defined.has(name)) wrong.push(`${name} is not defined in ${C}ui.tsx as '${token}'`);
  else if (!named.has(name)) wrong.push(`${name} draws nothing any more: take it out`);
}
for (const name of NAMES) {
  if (!defined.has(name)) wrong.push(`${name} is not defined in ${C}ui.tsx as a colour for each theme`);
  else if (!named.has(name)) wrong.push(`${name} colours no words any more: take it out`);
}
if (used < 100) wrong.push(`only ${used} of the three found in src`);
if (wrong.length > 0) {
  console.error(`${wrong.join('\n')}\n\n${wrong.length} to put right. Words are text-body, text-secondary or text-faint (globals.css), or a colour by its meaning (${NAMES.join(', ')} in ui.tsx; the catalog's Text colour says which); anything else goes in KEPT in scripts/verify-text-colours.mts with its reason.`);
  process.exit(1);
}
console.log(`Words take one of three greys in ${used} places and a colour by its name in ${NAMES.reduce((sum, name) => sum + named.get(name)!, 0)}; ${KEPT.length} others are kept, each with a reason.`);
