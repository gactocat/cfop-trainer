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
//   h-row           44 px  what is in it uses the line's width: a row, a box (min-h-row: more where what is in it needs it)
//   primary, secondary, plain, danger; `on` while what it turned on is on; Google's and Apple's
// A button (buttonClass) is h-control and as wide as its words. It fails when it
// is as tall as a row or stretched: by a class of its own (w-full, flex-1,
// self-stretch...) or by a column or a grid straight around it that stretches
// what is in it. The screen's next step alone in the middle is a primary with
// NEXT_STEP, 120 px wide at least; no other button has a least width. So does anything else pressed that is as tall as a row or takes
// its line's width, unless it is in ROWS with why it is no button, and
// signInButtonClass anywhere but where SIGN_IN has it.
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

/** What is pressed, as tall as a row or as wide as its line, and is no button: the file, its data-ui or the component it is in, and why. */
const ROWS: readonly (readonly [file: string, name: string, why: string])[] = [
  [`${C}AccountChoice.tsx`, 'AccountChoice', 'the line atop a page: a sentence and a chevron'],
  [`${C}CaseLabelMenus.tsx`, 'TickRows', "a menu's row"],
  [`${C}CaseLabelMenus.tsx`, 'CaseLabelMenu.new', "a menu's row"],
  [`${C}CaseLabelMenus.tsx`, 'ShowLabelMenu', "a menu's row"],
  [`${C}CaseNeighbours.tsx`, 'CaseNeighbours', 'a link to the case beside this one: its picture and name, no frame'],
  [`${C}ContactForm.tsx`, 'ContactForm', 'the head of what is folded, a row of its card'],
  [`${C}GuideBand.tsx`, 'GuideBand', "the guide's band: its name and what it is about in a line"],
  [`${C}HeaderLogo.tsx`, 'AppHeader.logo', 'the logo, no frame'],
  [`${C}HomeSettings.tsx`, 'DialogRow', 'a row of settings'],
  [`${C}LandingPage.tsx`, 'LandingPage.entry', 'an entrance, a card: its cube over its name'],
  [`${C}LicensesPage.tsx`, 'LicensesPage', 'the head of what is folded, a row of its card'],
  [`${C}PracticeResult.tsx`, 'PracticeResult.play', 'the round button that plays a result, as wide as it is tall'],
  [`${C}ReplayControls.tsx`, 'ReplayControls.play', 'the same, of a solve'],
  [`${C}ReplaySpeed.tsx`, 'ReplaySpeed', "a finger's height around a button drawn 32 px tall"],
  [`${C}PracticeSessionPage.tsx`, 'SessionAttempts.row', "a record's row"],
  [`${C}SolveRecords.tsx`, 'SolveRow', "a record's row"],
  [`${C}TimeHistoryPanel.tsx`, 'TimeRow', "a record's row"],
  [`${C}PublicLinks.tsx`, 'PublicLinks', "words at a page's foot, no frame; a finger's height"],
  [`${C}RecordNeighbours.tsx`, 'RecordNeighbours', 'a link to the record beside this one: its time and date, no frame'],
  [`${C}ReportContent.tsx`, 'ExactTable', "the words over what is folded, no frame; a finger's height"],
  [`${C}ReportContent.tsx`, 'Notes', 'the same'],
  [`${C}ReportSmartCube.tsx`, 'Attempts', 'the same'],
  [`${C}ReportContent.tsx`, 'ReleaseFigure', 'a picture, pressed to be seen larger'],
  [`${C}Reports.tsx`, 'Reports.day', "a list's row"],
  [`${C}Reports.tsx`, 'Reports.release', "a list's row"],
  [`${C}SmartCubePanel.tsx`, 'SmartCubePanel.brand', "a list's row: a maker and its cubes"],
  [`${C}SolveShare.tsx`, 'ShareDialogButton', 'a row of where to share'],
  [`${C}SolveShare.tsx`, 'SolveShare.x', 'a row of where to share'],
  [`${C}drills/AufDrill.tsx`, 'AufAnswers', "a quiz's answers: keys of one size in a grid, pressed against the clock"],
  [`${C}drills/PllTwoSideDrill.tsx`, 'Answers', 'the same'],
  [`${C}drills/DrillAdvice.tsx`, 'DrillAdvice.item', "a list's row: a drill and why it is for you"],
];
/** Where a button is as wide and tall as the boxes: signing in, the owner's choice. */
const SIGN_IN = [`${C}AccountPanel.tsx`, `${C}OAuthButtons.tsx`, `${C}catalog/controls.tsx`];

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
let controls = 0, buttons = 0, steps = 0;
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
/** Every string a look is made of, names followed to where they are written. */
const words = (node: ts.Node, from = new Set<ts.Node>()): string => {
  if (from.has(node) || ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) return '';
  from.add(node);
  if (isText(node)) return ` ${node.text} `;
  let out = '';
  if (ts.isIdentifier(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
    const name = node.getSourceFile().fileName;
    const there = consts.get(name)?.get(node.text) ?? consts.get(imports.get(name)?.get(node.text) ?? '')?.get(node.text);
    // What every button has is read once, where it is written (below), not at each.
    if (there && node.text !== 'buttonClass' && !/^[A-Z][a-z]/.test(node.text)) out += words(there, from);
  }
  ts.forEachChild(node, (child) => { out += words(child, from); });
  return out;
};
/** The look is made with `name`, also through a const of the file (`const small = buttonClass('secondary')`). */
const looks = (node: ts.Node, name: string): boolean => {
  if (ts.isIdentifier(node)) {
    if (node.text === name) return true;
    const own = consts.get(node.getSourceFile().fileName)?.get(node.text);
    return !!own && (ts.isCallExpression(own) || ts.isTemplateExpression(own) || ts.isConditionalExpression(own)) && new RegExp(String.raw`\b${name}\(`).test(own.getText());
  }
  return !!ts.forEachChild(node, (child) => looks(child, name) || undefined);
};
const line = (names: string) => new RegExp(String.raw`(?<![\w:-])${VARIANTS}(?:${names})!?(?![\w-])`);
const LEAST = line(String.raw`min-w-(?:[1-9][\d.]*|\[[^\]\s]*\])`);
/** In Tailwind's quarter rems: 120 px. */
const NEXT_STEP = 'min-w-30';
const TALL = line('(?:h|min-h|size)-row');
const STRETCHED = line(String.raw`w-full|w-screen|w-\[100%\]|min-w-full|flex-1|flex-auto|grow|basis-full|self-stretch|justify-self-stretch|place-self-stretch|col-span-full`);
const COLUMN = line('grid|inline-grid|flex-col|flex-col-reverse'), HELD = line('(?:items|justify-items|place-items)-(?:start|center|end|baseline)'), OWN = line('(?:self|justify-self|place-self)-(?:start|center|end)|w-fit|w-max|mx-auto|ml-auto|mr-auto');
const rows = new Set<number>();
/** The component something is in. */
const within = (node: ts.Node): string => {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if (ts.isFunctionDeclaration(n) && n.name && /^[A-Z]/.test(n.name.text)) return n.name.text;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && /^[A-Z]/.test(n.name.text)) return n.name.text;
  }
  return '';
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
        const tag = node.tagName.getText();
        if (look && !['input', 'select', 'textarea'].includes(tag)) {
          const own = words(look), at = `${source.fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
          const which = /\bsignInButtonClass\(/.test(look.getText()) ? 'signIn' : /\bbuttonClass\(/.test(look.getText()) || looks(look, 'buttonClass') ? 'button' : 'other';
          const bad = TALL.exec(own)?.[0] ?? STRETCHED.exec(own)?.[0];
          const ui = attribute('data-ui'), name = ui && ts.isStringLiteral(ui) ? ui.text : within(node);
          if (which === 'button') {
            buttons++;
            const least = LEAST.exec(own)?.[0];
            if (least) steps++;
            if (least && !(least === NEXT_STEP && /\bNEXT_STEP\b/.test(look.getText()) && /buttonClass\('primary'\)/.test(look.getText()))) wrong.push(`${at}: a button has no least width (${least}) but the screen's next step, a primary with NEXT_STEP`);
            if (bad) wrong.push(`${at}: a button is h-control and as wide as its words, not ${bad}`);
            const box = ts.isJsxOpeningElement(node) ? node.parent.parent : node.parent;
            const around = ts.isJsxElement(box) ? box.openingElement.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === 'className')?.initializer : undefined;
            const room = around ? words(around) : '';
            if (COLUMN.test(room) && !HELD.test(room) && !OWN.test(own)) wrong.push(`${at}: the column or grid around this button stretches it: items-start, items-center or self-start`);
          } else if (which === 'signIn') {
            if (!SIGN_IN.includes(source.fileName)) wrong.push(`${at}: signInButtonClass is for signing in alone`);
          } else if (bad) {
            const kept = ROWS.findIndex(([file, n]) => file === source.fileName && n === name);
            if (kept >= 0) rows.add(kept); else wrong.push(`${at}: ${name} is pressed and ${bad}: a button is buttonClass alone; a row goes in ROWS with its reason`);
          }
        }
      }
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'buttonClass') {
      const names: string[] = [];
      const strings = (n: ts.Node) => { if (ts.isStringLiteral(n) && !(ts.isBinaryExpression(n.parent))) names.push(n.text); ts.forEachChild(n, strings); };
      if (node.arguments[0]) strings(node.arguments[0]);
      if (node.arguments.length > 1) wrong.push(`${source.fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: buttonClass takes a kind alone, no height: a button is h-control and as wide as its words, not ${node.arguments[1].getText()}`);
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

const every = consts.get(join(C, 'ui.tsx'))?.get('buttonClass');
const wide = every && words(every);
if (!wide || TALL.test(wide) || STRETCHED.test(wide)) wrong.push(`buttonClass in ${C}ui.tsx makes every button as tall as a row, or stretches it`);
if (steps === 0) wrong.push('no button is a screen\'s next step (NEXT_STEP) any more: take it out');
ROWS.forEach(([file, name, why], k) => { if (!rows.has(k)) wrong.push(`ROWS has ${name} in ${file} (${why}), which is no row any more: take it out`); });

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
console.log(`Corners: ${Object.entries(CORNERS).map(([name, value]) => `${value} px in ${used(`rounded-${name}`)} places`).join(', ')}, round in ${used('rounded-full')}. ${controls} controls are ${HEIGHTS.control} or ${HEIGHTS.row} px tall, or as tall as what is in them. ${buttons} places draw a button, each as wide as its words (${steps} a screen's next step, 120 px at least); ${ROWS.length} rows and others are wider or taller, each with a reason. Buttons: ${KINDS.map((kind) => `${kind} ${kinds.get(kind)}`).join(', ')}. ${KEPT.length} others are kept, each with a reason.`);
