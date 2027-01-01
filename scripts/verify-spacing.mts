// Run with Node 24:
//   node scripts/verify-spacing.mts
//
// Gaps are few, each by what stands on its two sides (globals.css):
//   pair     4 px  the two are one thing: a sign and its word, two lines that say one thing
//   item     8 px  things of one row, or rows of one group
//   part    12 px  a heading and what it heads
//   area    16 px  blocks of a screen, and the screen's edge
//   group   32 px  groups with a heading of their own and no frame round them
//   surface        the inside of a surface (a card, a panel, a dialog)
// Any other gap, margin or padding in a class string in src fails (a number of
// Tailwind's too, so a gap is always named), unless it is below with its
// reason. None (0), auto, a line's width (px) and what keeps clear of the
// safe area (env(...)) are no steps. An entry no source needs any more fails
// too. Reads the sources alone, no build. Which of them a place takes is not
// checked, nor a gap made by a height, a grid's track or an inline style. The
// share and card images (lib/share-image) and the prototypes only `next dev`
// has (app/dev) are not read.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const C = 'src/components/';
/** In px, as globals.css has them. */
const STEPS = { pair: 4, item: 8, part: 12, area: 16, group: 32 } as const;
/** Others, a line of source each: the file, that line's classes as written, and why. */
const KEPT: readonly (readonly [file: string, classes: readonly string[], why: string])[] = [
  [`${C}ui.tsx`, ['gap-0.5', 'p-0.5'], 'a segmented choice: its options 2 px apart and 2 px inside their track'],
  [`${C}SolvePenalty.tsx`, ['gap-0.5', 'p-0.5'], "the penalty's switch, set as a segmented choice is"],
  [`${C}ui.tsx`, ['p-0.5'], "the switch's knob, 2 px inside it"],
  [`${C}ui.tsx`, ['pr-8'], "a select's chevron and the room round it, over the box"],
  [`${C}InfoTip.tsx`, ['-m-1.5'], 'an (i) pressed over 32 px in a line of words 20 px tall'],
  [`${C}AppHeader.tsx`, ['-ml-1.5'], "the back button's arrow, near the edge: 44 px for a finger, and the logo beside a long title"],
  [`${C}OAuthButtons.tsx`, ['gap-2.5!'], "Google's and Apple's mark and words, as they ask"],
  [`${C}AlgorithmRow.tsx`, ['py-0.5'], "an algorithm's moves in lines of 28 px, with the 32 px buttons that float at their end"],
  [`${C}AlgorithmRow.tsx`, ['-my-0.5'], 'those buttons, 2 px over the line on both sides'],
  [`${C}SolveScreens.tsx`, ['stack:pt-[var(--solve-top-in)]'], "a solve's screen centred in a large window, worked out in globals.css"],
  [`${C}SolveScreens.tsx`, ['-mt-14'], "the status line's own place, taken back so the scramble is midway"],
  [`${C}SolveStages.tsx`, ['gap-x-[5px]', 'max-[375px]:gap-x-[3px]', 'max-[360px]:gap-x-[2px]', 'wide:@max-[46.125rem]/result:gap-x-[5px]', 'group-data-[fit=1]/stages:gap-x-[3px]', 'group-data-[fit=2]/stages:gap-x-[2px]'], "the stages table's columns, by how wide its figures are"],
  [`${C}SolveStages.tsx`, ['max-[375px]:pl-0.5', 'max-[360px]:pl-[3px]', 'group-data-[fit=1]/stages:pl-0.5', 'group-data-[fit=2]/stages:pl-[3px]'], "the stages table's last column, the same"],
  [`${C}SolveStages.tsx`, ['pl-0.5'], "the stages table's names, clear of the colour at the row's edge"],
  [`${C}SolveStages.tsx`, ['gap-0.5'], 'the hint mark: as wide with "12" as with a check'],
  [`${C}StatsCharts.tsx`, ['gap-[3px]'], "a drawing: the year's weeks"],
  [`${C}StatsCharts.tsx`, ['gap-[3px]', 'pt-[17px]'], 'its days, under the line of months'],
  [`${C}StatsCharts.tsx`, ['gap-[3px]'], "a week's days"],
  [`${C}TimerDigits.tsx`, ['ml-[0.1em]'], "the timer's digits"],
  [`${C}drills/DrillCharts.tsx`, ['-mt-20'], "a chart's lines, drawn over its bars"],
];

const VARIANTS = String.raw`(?:[@a-z][\w/@-]*(?:\[[^\]\s]*\])?(?:\/[\w-]+)?:|\[[^\]\s]*\]:)*`;
const GAP = new RegExp(String.raw`(?<![\w:-])${VARIANTS}-?(?:gap(?:-[xy])?|space-[xy]|[pm][xytrblse]?)-(\[[^\]\s]*\]|\(--[\w-]+\)|[\d.]+|[a-z]+)!?(?![\w.-])`, 'g');
const FINE = new Set<string>([...Object.keys(STEPS), 'surface', '0', 'px', 'auto']);

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name)).map((name) => join('src', name))
  .filter((name) => !name.startsWith(join('src', 'lib', 'share-image')) && !name.startsWith(join('src', 'app', 'dev'))).sort();
const isText = (node: ts.Node) => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
/** A line's classes outside the set, by the file and line, so a line is told once. */
const found = new Map<string, Set<string>>();
const uses = new Map<string, number>();
for (const file of files) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node: ts.Node) => {
    if (isText(node)) for (const match of node.getText().matchAll(GAP)) {
      const [name, step] = match;
      if (FINE.has(step)) uses.set(step, (uses.get(step) ?? 0) + 1);
      // A word that is no size ("m-dash") is not a class; a length is.
      else if (/^[a-z]+$/.test(step) || step.includes('env(')) continue;
      else {
        const at = `${file}:${source.getLineAndCharacterOfPosition(node.getStart() + match.index).line + 1}`;
        found.set(at, (found.get(at) ?? new Set()).add(name));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

const wrong: string[] = [];
const seen = new Set<number>();
for (const [at, names] of found) {
  const file = at.slice(0, at.lastIndexOf(':'));
  const kept = KEPT.findIndex(([where, classes], k) => !seen.has(k) && where === file && classes.length === names.size && classes.every((name) => names.has(name)));
  if (kept >= 0) seen.add(kept);
  else wrong.push(`${at}: ${[...names].join(' ')}`);
}
KEPT.forEach(([file, classes, why], k) => { if (!seen.has(k)) wrong.push(`KEPT has ${classes.join(' ')} in ${file} (${why}), which is not there any more: take it out`); });

const css = readFileSync('src/app/globals.css', 'utf8');
for (const [name, value] of Object.entries(STEPS)) {
  const rem = new RegExp(String.raw`--spacing-${name}: ([\d.]+)rem;`).exec(css)?.[1];
  if (rem === undefined || Number(rem) * 16 !== value) wrong.push(`--spacing-${name} is ${rem === undefined ? 'not defined' : `${Number(rem) * 16} px`} in globals.css, not ${value} px`);
}
for (const name of [...Object.keys(STEPS), 'surface']) if (!uses.has(name)) wrong.push(`no gap is ${name} any more: take it out`);

if (wrong.length > 0) {
  console.error(`${wrong.join('\n')}\n\n${wrong.length} to put right. A gap, margin or padding is ${Object.entries(STEPS).map(([name, value]) => `${name} (${value})`).join(', ')} or, inside a surface, surface (globals.css); the catalog's Spacing says which. Anything else goes in KEPT in scripts/verify-spacing.mts with its reason.`);
  process.exit(1);
}
console.log(`Gaps: ${Object.entries(STEPS).map(([name, value]) => `${value} px in ${uses.get(name)} places`).join(', ')}, the inside of a surface in ${uses.get('surface')}. ${KEPT.length} others are kept, each with a reason.`);
