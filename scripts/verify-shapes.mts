// Run with Node 24:
//   node scripts/verify-shapes.mts
//
// Corners, the heights of what is pressed or typed into, and the kinds of
// button are few, each by its role (globals.css, components/ui.tsx):
//   rounded-mark     3 px  drawn smaller than a finger: a chart's bar, a box to tick, a colour beside words
//   rounded-control  8 px  pressed or typed into
//   rounded-surface 12 px  holds other things: a card, a panel, a dialog, a menu, a picture
//   rounded-full           a tag, a bar, a round button
//   h-control       32 px  in a line with other things
//   h-row           44 px  takes the whole width of a line (min-h-row: more where what is in it needs it)
//   primary, secondary, plain, danger; `on` while what it turned on is on; Google's and Apple's
// A primary button straight in a form is on a line of its own under the boxes,
// so it is h-row and as wide as they are.
// Any other corner in src fails, and so does another height written on what is
// pressed or typed into (a button, a link, a box, a menu, a summary, or what
// has such a role), or on a class string it is given by name, unless it is
// below with its reason. An entry no source needs any more fails too. Reads
// the sources alone, no build. Which of them a place takes is not checked,
// nor a height that comes from padding. The share and card images
// (lib/share-image) and the prototypes only `next dev` has (app/dev) are not
// read.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const C = 'src/components/';
/** In px, as globals.css has them. */
const CORNERS = { mark: 3, control: 8, surface: 12 } as const;
const HEIGHTS = { control: 32, row: 44 } as const;
const KINDS = ['primary', 'secondary', 'plain', 'danger'];
const STATES = ['on', 'google', 'apple'];
/** Others, a line of source each: the file, that line's classes as written, and why. */
const KEPT: readonly (readonly [file: string, classes: readonly string[], why: string])[] = [
  // Corners
  [`${C}ui.tsx`, ['rounded-[calc(var(--radius-control)-2px)]', 'h-[calc(var(--spacing-control)-4px)]', 'pointer-coarse:h-[calc(var(--spacing-row)-4px)]'], "a segmented choice's option, 2 px inside its track on every side"],
  [`${C}SolvePenalty.tsx`, ['rounded-[calc(var(--radius-control)-2px)]', 'h-[22px]'], "+2 and DNF, 2 px inside their track over the time's end: 26 px tall on purpose, quieter than the time, and pressed over 44"],
  // Heights
  [`${C}ui.tsx`, ['size-[46px]'], "iPhone Duo's side strip, as wide as the bar's clock and Wi-Fi ring"],
  [`${C}ui.tsx`, ['h-[18px]'], 'a tag, also one that leads to a page (LinkChip): as low as the words it stands beside'],
  [`${C}ui.tsx`, ['h-6'], 'the switch, the shape iOS gives it'],
  [`${C}SolveStages.tsx`, ['h-[18px]'], "the hint mark, a tag's height in its stage's line"],
  [`${C}AccountChoice.tsx`, ['min-h-15'], "the line atop a page on a phone: two lines of words, their place kept before they are known"],
  [`${C}GuideBand.tsx`, ['h-15'], 'the guide band on a phone: two lines of words'],
  [`${C}LandingPage.tsx`, ['h-32', 'sm:h-40'], 'an entrance on the top page: its cube over its name'],
  [`${C}ContactForm.tsx`, ['min-h-36'], 'the box for a message of some lines'],
  [`${C}drills/DrillMoves.tsx`, ['h-[18px]'], "a drill's stop among its moves, a tag's height"],
];

const VARIANTS = String.raw`(?:[@a-z][\w/@-]*(?:\[[^\]\s]*\])?(?:\/[\w-]+)?:|\[[^\]\s]*\]:)*`;
/** Any corner but the four (and none). */
const CORNER = new RegExp(String.raw`(?<![\w:-])${VARIANTS}rounded(?:-(?:[trblse]{1,2}))?(?:-(?!(?:mark|control|surface|full|none)(?![\w-]))(?:\[[^\]\s]*\]|[\w.]+))?(?![\w-])`, 'g');
const FINE = /rounded(?:-[trblse]{1,2})?-(?:mark|control|surface|full|none)$/;
/** A height written on a control: a number of Tailwind's, or one written out. */
const HEIGHT = new RegExp(String.raw`(?<![\w:-])${VARIANTS}(?:h|min-h|size)-(?:[\d.]+|\[[^\]\s]*\])(?![\w-])`, 'g');
const PRESSED = new Set(['button', 'a', 'Link', 'select', 'input', 'textarea', 'summary']);
const ROLES = new Set(['button', 'radio', 'checkbox', 'switch', 'slider', 'link', 'menuitem', 'tab']);

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name)).map((name) => join('src', name))
  .filter((name) => !name.startsWith(join('src', 'lib', 'share-image')) && !name.startsWith(join('src', 'app', 'dev'))).sort();
const sources = files.map((file) => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));

/** The strings an expression is made of, with those of the names in it: a const of the file, or one it imports. */
const consts = new Map<string, Map<string, ts.Node>>();
const imports = new Map<string, Map<string, string>>();
for (const source of sources) {
  const own = new Map<string, ts.Node>(), from = new Map<string, string>();
  const read = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) own.set(node.name.text, node.initializer);
    if (ts.isFunctionDeclaration(node) && node.name && node.body) own.set(node.name.text, node.body);
    ts.forEachChild(node, read);
  };
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.importClause?.namedBindings && ts.isNamedImports(statement.importClause.namedBindings)) {
      const path = statement.moduleSpecifier.text;
      const base = path.startsWith('@/') ? join('src', path.slice(2)) : path.startsWith('.') ? join(source.fileName, '..', path) : null;
      const file = base && files.find((name) => name === `${base}.tsx` || name === `${base}.ts`);
      if (file) for (const { name, propertyName } of statement.importClause.namedBindings.elements) if ((propertyName ?? name).text === name.text) from.set(name.text, file);
    }
  }
  read(source);
  consts.set(source.fileName, own);
  imports.set(source.fileName, from);
}
const wrong: string[] = [];
/** A line's classes outside the set, by the file and line, so a line is told once. */
const found = new Map<string, Set<string>>();
const add = (source: ts.SourceFile, position: number, name: string) => {
  const at = `${source.fileName}:${source.getLineAndCharacterOfPosition(position).line + 1}`;
  found.set(at, (found.get(at) ?? new Set()).add(name));
};
const isText = (node: ts.Node): node is ts.StringLiteral | ts.TemplateHead => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
const read = new Set<ts.Node>();
let controls = 0;
/** What a control is given for its look: every string in it, names followed to where they are written. */
const heights = (node: ts.Node) => {
  if (read.has(node)) return;
  read.add(node);
  const source = node.getSourceFile();
  if (isText(node)) for (const match of node.getText().matchAll(HEIGHT)) add(source, node.getStart() + match.index, match[0]);
  if (ts.isIdentifier(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
    const own = consts.get(source.fileName)?.get(node.text);
    const file = imports.get(source.fileName)?.get(node.text);
    const there = own ?? (file && consts.get(file)?.get(node.text));
    // A class string, or a function that gives one; never a component, whose own controls are read where they are.
    if (there && !(ts.isBlock(there) && /^[A-Z]/.test(node.text)) && !(ts.isArrowFunction(there) && /^[A-Z][a-z]/.test(node.text))) heights(there);
  }
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) return;
  ts.forEachChild(node, heights);
};
const kinds = new Map<string, number>();
for (const source of sources) {
  const visit = (node: ts.Node) => {
    if (isText(node)) for (const match of node.getText().matchAll(CORNER)) {
      // Words that are no class ("rounded to the thousandth") stand in a string without any.
      if (!FINE.test(match[0]) && (match[0] !== 'rounded' || /(?:^|[\s"'`])(?:flex|inline|block|border|bg-|p[xy]?-|h-|size-|w-)/.test(node.getText()))) add(source, node.getStart() + match.index, match[0]);
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attribute = (name: string) => node.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name)?.initializer;
      const role = attribute('role');
      if (PRESSED.has(node.tagName.getText()) || (role && ts.isStringLiteral(role) && ROLES.has(role.text))) {
        controls++;
        const look = attribute('className');
        if (look) heights(look);
        // Straight in a form, not in a line with others (Cancel beside Save).
        const own = ts.isJsxOpeningElement(node) && ts.isJsxElement(node.parent.parent) && node.parent.parent.openingElement.tagName.getText() === 'form';
        if (own && look && /buttonClass\('primary'/.test(look.getText()) && !(/buttonClass\('primary', 'row'\)/.test(look.getText()) && /(?<![\w:-])w-full(?![\w-])/.test(look.getText()))) wrong.push(`${source.fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: a form's primary button on a line of its own is buttonClass('primary', 'row') and w-full`);
      }
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'buttonClass') {
      const names: string[] = [];
      const strings = (n: ts.Node) => { if (ts.isStringLiteral(n) && !(ts.isBinaryExpression(n.parent))) names.push(n.text); ts.forEachChild(n, strings); };
      if (node.arguments[0]) strings(node.arguments[0]);
      for (const name of names) {
        kinds.set(name, (kinds.get(name) ?? 0) + 1);
        if (![...KINDS, ...STATES].includes(name)) wrong.push(`${source.fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: buttonClass('${name}') is no kind of button`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

const seen = new Set<number>();
for (const [at, names] of found) {
  const file = at.slice(0, at.lastIndexOf(':'));
  const kept = KEPT.findIndex(([where, classes], k) => !seen.has(k) && where === file && classes.length === names.size && classes.every((name) => names.has(name)));
  if (kept >= 0) seen.add(kept);
  else wrong.push(`${at}: ${[...names].join(' ')}`);
}
KEPT.forEach(([file, classes, why], k) => { if (!seen.has(k)) wrong.push(`KEPT has ${classes.join(' ')} in ${file} (${why}), which is not there any more: take it out`); });

const css = readFileSync('src/app/globals.css', 'utf8');
const px = (name: string) => { const rem = new RegExp(String.raw`--${name}: ([\d.]+)rem;`).exec(css)?.[1]; return rem === undefined ? null : Number(rem) * 16; };
for (const [prefix, values] of [['radius', CORNERS], ['spacing', HEIGHTS]] as const) for (const [name, value] of Object.entries(values)) {
  const is = px(`${prefix}-${name}`);
  if (is !== value) wrong.push(`--${prefix}-${name} is ${is === null ? 'not defined' : `${is} px`} in globals.css, not ${value} px`);
}
const all = sources.map((source) => source.text).join('\n');
const used = (name: string) => all.match(new RegExp(String.raw`(?<![\w-])${name}(?![\w-])`, 'g'))?.length ?? 0;
for (const name of [...Object.keys(CORNERS).map((n) => `rounded-${n}`), 'h-control', 'h-row']) if (used(name) === 0) wrong.push(`${name} is on nothing any more: take it out`);
for (const kind of KINDS) if (!kinds.has(kind)) wrong.push(`no button is ${kind} any more: take it out`);
const defined = /const BUTTON_KIND = \{([\s\S]*?)\n\} as const;/.exec(readFileSync(`${C}ui.tsx`, 'utf8'))?.[1].match(/^ {2}\w+(?=:)/gm)?.map((name) => name.trim());
if (defined?.join() !== KINDS.join()) wrong.push(`BUTTON_KIND in ${C}ui.tsx has ${defined?.join(', ') ?? 'nothing'}, not ${KINDS.join(', ')}`);

if (wrong.length > 0) {
  console.error(`${wrong.join('\n')}\n\n${wrong.length} to put right. Corners are rounded-mark, rounded-control, rounded-surface or rounded-full, what is pressed or typed into is h-control or h-row (globals.css), and a button is ${KINDS.join(', ')} (BUTTON_KIND in ui.tsx); the catalog's Corner, Height and Button say which. Anything else goes in KEPT in scripts/verify-shapes.mts with its reason.`);
  process.exit(1);
}
console.log(`Corners: ${Object.entries(CORNERS).map(([name, value]) => `${value} px in ${used(`rounded-${name}`)} places`).join(', ')}, round in ${used('rounded-full')}. ${controls} controls are ${HEIGHTS.control} or ${HEIGHTS.row} px tall, or as tall as what is in them. Buttons: ${KINDS.map((kind) => `${kind} ${kinds.get(kind)}`).join(', ')}. ${KEPT.length} others are kept, each with a reason.`);
