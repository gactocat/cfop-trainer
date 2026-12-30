// Run with Node 24, after a build with source maps (SOURCE_MAPS=1):
//   SOURCE_MAPS=1 npm run build && npm start
//   node --import ./scripts/register-src-alias.mjs scripts/verify-licenses-bundles.mts http://localhost:3000 .next/static
//   SOURCE_MAPS=1 npm run build:ios:web
//   node --import ./scripts/register-src-alias.mjs scripts/verify-licenses-bundles.mts --app out
//
// Every package whose code is in the browser's files has an entry on the
// Licenses page (src/data/licenses/entries.ts, docs/licenses.md), and so does a
// file in one that names a holder of its own. Read from the source maps, which
// say what each file was made of, so a tool of the build alone needs none, and
// what a package brings along does. The page of this build shows every
// entry and every text. On the website an entry's package that is in no file any
// more fails too.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LICENSE_ENTRIES } from '@/data/licenses/entries';
import { licensesContent } from '@/lib/licenses/licenses';

const [where, folder] = process.argv.slice(2);
const app = where === '--app';
const POLYFILLS = 'node_modules/next/dist/build/polyfills/polyfill-nomodule.js';
/** The packages of these are folders of a repository of their own: their maps have no scope. */
const SCOPED: Record<string, string> = { core: '@posthog/core', 'browser-common': '@posthog/browser-common', types: '@posthog/types', shared: '@supabase/shared' };

const wrong: string[] = [];
/** What a file was made of, as entries name it (`packages`), or null for our own. */
function idOf(source: string): string | null {
  const at = source.lastIndexOf('node_modules/');
  if (at < 0) return source.includes('[turbopack]/') ? 'turbopack' : source.includes('[next]/internal/font/') || source.includes('[project]/src/') ? null : source;
  const path = source.slice(at + 'node_modules/'.length).replace(/ \[.*$/, '');
  const [first] = path.split('/');
  if (first in SCOPED) return SCOPED[first] + path.slice(first.length);
  return path.replace(/^next\/dist\/compiled\//, 'next-compiled/').replace(/^cubing\/.*\/vendor\//, 'cubing-vendor/');
}

// --- The files and their maps
const names = readdirSync(folder, { recursive: true, encoding: 'utf8' }).map((name) => join(folder, name));
/** Each source, with its text where the map has it. */
const sources = new Map<string, string>();
type SourceMap = { sources?: string[]; sourcesContent?: (string | null)[]; sections?: { map: SourceMap }[] };
const read = (map: SourceMap) => {
  map.sources?.forEach((source, index) => { const id = idOf(source); if (id) sources.set(id, map.sourcesContent?.[index] ?? sources.get(id) ?? ''); });
  for (const section of map.sections ?? []) read(section.map);
};
const scripts = names.filter((name) => name.endsWith('.js') && !/_(?:build|ssg|clientMiddleware)Manifest\.js$/.test(name));
for (const name of names.filter((path) => path.endsWith('.map'))) read(JSON.parse(readFileSync(name, 'utf8')));
const polyfills = readFileSync(POLYFILLS, 'utf8').trim();
for (const name of scripts) {
  const text = readFileSync(name, 'utf8');
  const map = /\/\/# sourceMappingURL=(\S+)\s*$/.exec(text)?.[1];
  if (map ? existsSync(join(name, '..', decodeURIComponent(map))) : text.trim() === polyfills) continue;
  wrong.push(`${name}: no source map, so what it is made of is not known (a build with SOURCE_MAPS=1?)`);
}
if (scripts.length < 50 || sources.size < 300) wrong.push(`${folder}: only ${scripts.length} scripts of ${sources.size} sources; is this the build?`);

// --- An entry for each
const items = LICENSE_ENTRIES.flatMap((entry) => (entry.packages ?? []).map((name) => ({ name, entry })));
const holds = (name: string, id: string) => id === name || id.startsWith(`${name}/`);
const missing = new Map<string, number>();
const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
for (const [id, text] of sources) {
  const entries = items.filter(({ name }) => holds(name, id)).map(({ entry }) => entry);
  if (!entries.length) { const name = id.split('/').slice(0, /^@|^next-compiled|^cubing-vendor/.test(id) ? 2 : 1).join('/'); missing.set(name, (missing.get(name) ?? 0) + 1); continue; }
  // A holder named in the file itself has to be in one of its entries.
  for (const [, line] of text.matchAll(/^\s*(?:\/\/|\/?\*+|)\s*(?:@copyright )?(copyright (?:\(c\)|©|\d{4}|[A-Z]\w+,? inc)[^\n*]*)/gim)) {
    const said = plain(line);
    if (!LICENSE_ENTRIES.some(({ copyright }) => copyright.some((own) => plain(own).includes(said) || said.includes(plain(own))))) wrong.push(`${id} says "${line.trim()}": no entry has that line`);
  }
}
for (const [name, count] of missing) wrong.push(`${name}: ${count} ${count === 1 ? 'file' : 'files'} of it in ${folder}, and no entry in src/data/licenses/entries.ts (docs/licenses.md)`);
// The stylesheets' package has no map of its own: verify-licenses.mts sees to it.
if (!app) for (const { name, entry } of items) if (name !== 'tailwindcss' && ![...sources.keys()].some((id) => holds(name, id))) wrong.push(`${entry.name}: ${name} is in no file of the website any more; take it out`);

// --- The page
const html = app ? readFileSync(join(folder, 'licenses/index.html'), 'utf8') : await (await fetch(`${where}/licenses`)).text();
const shown = plain(html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&(?:quot|#x27|lt|gt|amp);/g, ' '));
const { groups, texts } = licensesContent();
for (const { name, copyright } of groups.flatMap(({ entries }) => entries)) for (const line of [name, ...copyright]) if (!shown.includes(plain(line))) wrong.push(`/licenses does not show "${line}"`);
for (const { name, text } of texts) if (shown.split(plain(text)).length !== 2) wrong.push(`/licenses does not show the ${name} once`);
if (!/<meta name="robots" content="noindex/.test(html)) wrong.push('/licenses may be listed by search engines');

if (wrong.length) { console.error(wrong.join('\n')); process.exit(1); }
console.log(`PASS: ${scripts.length} scripts of ${folder}, made of ${sources.size} files of others, all with an entry; /licenses shows ${LICENSE_ENTRIES.length} entries and ${texts.length} texts, each once`);
