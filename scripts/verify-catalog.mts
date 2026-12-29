// Run with Node 24:
//   node --import ./scripts/register-src-alias.mjs scripts/verify-catalog.mts
//
// The component catalog (/components, docs/dev-mode.md) is complete: every
// shared component (exported from src/components and used by two files or
// more there; what only routes use is a whole screen) and every export of ui.tsx is in an entry's
// `code` in src/components/catalog/parts.ts, or among its exceptions with a
// reason. An entry naming something that is not there, an exception not
// needed any more, a name used twice, a mark no source has and a link to no
// screen fail too. That each variant has a specimen is a type (Specimens).
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NOT_SHOWN, PART_IDS, PARTS, SCREENS, type CatalogPart } from '@/components/catalog/parts';

const files = (folder: string) => readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name)).map((name) => join(folder, name));
const CATALOG = 'src/components/catalog/';
const UI = 'src/components/ui.tsx';
const text = new Map([...files('src/components'), ...files('src/app')].filter((name) => !name.startsWith(CATALOG)).map((name) => [name, readFileSync(name, 'utf8')]));

/** The values a file exports, by name (types left out). */
const exportsOf = (source: string) => [...source.matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)].map(([, name]) => name);
/** The names a file takes from others, by the last part of the path they come from. */
const importsOf = (source: string) => [...source.matchAll(/import\s+(?:type\s+)?(?:\w+\s*,\s*)?\{([^}]*)\}\s*from\s*'([^']+)'/g)]
  .flatMap(([, names, from]) => names.split(',').map((name) => `${from.split('/').at(-1)}:${name.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]}`));

const users = new Map<string, number>();
for (const [file, source] of text) if (file.startsWith('src/components/')) for (const name of new Set(importsOf(source))) users.set(name, (users.get(name) ?? 0) + 1);

const exported = new Map<string, string>();
const shared = new Map<string, string>();
for (const [file, source] of text) {
  if (!file.startsWith('src/components/')) continue;
  const from = file.split('/').at(-1)!.replace(/\.tsx?$/, '');
  for (const name of exportsOf(source)) {
    exported.set(name, file);
    const component = /^[A-Z].*[a-z]/.test(name) && !name.endsWith('Context');
    if (file === UI || (component && (users.get(`${from}:${name}`) ?? 0) >= 2)) shared.set(name, file);
  }
}
assert.ok(shared.size > 50, `read the components: only ${shared.size} shared ones found`);

const entries = PART_IDS.map((id) => [id, PARTS[id] as CatalogPart] as const);
const shown = new Set(entries.flatMap(([, part]) => part.code));
const wrong: string[] = [];
for (const [name, file] of shared) {
  if (!shown.has(name) && !(name in NOT_SHOWN)) wrong.push(`${name} (${file}) is shared and not in the catalog: give it an entry in ${CATALOG}parts.ts, or a reason in NOT_SHOWN there`);
}
for (const [name, reason] of Object.entries(NOT_SHOWN)) {
  if (!shared.has(name)) wrong.push(`NOT_SHOWN has ${name}, which is not a shared component any more: take it out`);
  if (shown.has(name)) wrong.push(`NOT_SHOWN has ${name}, which has an entry: take it out`);
  if (reason.trim().length < 10) wrong.push(`NOT_SHOWN: say why ${name} is not shown`);
}
// A key's name on a button is a KeyHint, which a touch device does not show.
for (const [file, source] of text) if (file !== UI && source.includes('<kbd')) wrong.push(`${file}: a <kbd> of its own; take KeyHint (${UI})`);
const sources = [...text.values()].join('\n');
const names = new Map<string, string>();
for (const [id, part] of entries) {
  if (!existsSync(part.file)) wrong.push(`${id}: there is no ${part.file}`);
  const own = existsSync(part.file) ? readFileSync(part.file, 'utf8') : '';
  for (const code of part.code) if (/^\w+$/.test(code) && !exported.has(code) && !new RegExp(`export (?:function|const) ${code}\\b`).test(own)) wrong.push(`${id}: nothing exports ${code}`);
  for (const ui of part.ui ?? []) {
    // A mark is written whole, or from a prop (`ui="PllGrid.case"`, `<ui>.body`).
    if (!sources.includes(`"${ui}"`) && !sources.includes(`'${ui}'`)) wrong.push(`${id}: no source has the mark ${ui}`);
  }
  for (const name of [part.name[0], part.name[1]]) {
    const other = names.get(name);
    if (other && other !== id) wrong.push(`${id} and ${other} are both called ${name}`);
    names.set(name, id);
  }
  const variants = Object.values(part.variants);
  if (new Set(variants).size !== variants.length) wrong.push(`${id}: two variants have one name`);
  if (part.where.length === 0) wrong.push(`${id}: say where it is used`);
}
for (const [id, { href }] of Object.entries(SCREENS)) {
  const [first, second] = href.split('/').slice(1);
  if (first && !existsSync(`src/app/${first}`)) wrong.push(`SCREENS.${id}: no page at ${href}`);
  if (second && !existsSync(`src/app/${first}/${second}`) && !readdirSync(`src/app/${first}`).some((name) => name.startsWith('['))) wrong.push(`SCREENS.${id}: no page at ${href}`);
}
if (wrong.length > 0) {
  console.error(wrong.join('\n'));
  process.exit(1);
}
console.log(`The catalog has ${entries.length} parts in ${entries.reduce((sum, [, part]) => sum + Object.keys(part.variants).length, 0)} variants; of ${shared.size} shared components and styles, ${Object.keys(NOT_SHOWN).length} are left out with a reason.`);
