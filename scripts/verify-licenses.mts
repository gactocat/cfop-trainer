// Run with Node 24:
//   node --import ./scripts/register-src-alias.mjs scripts/verify-licenses.mts
//
// Nothing of others is in the sources without an entry on the Licenses page
// (src/data/licenses/entries.ts, docs/licenses.md): a LICENSE file, a source
// file that names where its code is from, a font, a stylesheet's package, and
// the iOS app's Swift packages and the Android app's Gradle packages, with the
// files in them that have a licence of their own. The entries say what the licence files at hand say, word for word,
// and THIRD_PARTY_NOTICES.md is made from them. What the bundles hold is for
// verify-licenses-bundles.mts, which needs a build.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { LICENSE_ENTRIES, LICENSE_TEXTS, type LicenseTextId } from '@/data/licenses/entries';
import { licensesOf, licenseText, noticesMarkdown } from '@/lib/licenses/licenses';

/**
 * Source files that name another's page and hold nothing of its code, with the
 * reason. The first is written from a description its author put under no
 * licence: that is the owner's to decide, so it stays named here.
 */
const NO_ENTRY: Record<string, string> = {
  'src/lib/smart-cube/moyu32.ts': 'written from a description without a licence (github.com/lukeburong/weilong-v10-ai-protocol); no licence to show',
};
/** Copyright lines in a licence file at hand that are for code we do not ship. */
const NOT_SHIPPED: Record<string, RegExp> = {
  // React Native and Node.js parts.
  'node_modules/posthog-js/LICENSE': /2017 Sentry|Meta Platforms|650 Industries/,
};
/** The Android app's packages that are no open source, by what their names start with: the page has the open code in them alone (docs/licenses.md, Android). */
const NOT_OPEN: Record<string, string> = {
  'com.google.android.gms:': 'Google Play services\' client libraries, under the Android SDK\'s terms',
  'com.google.android.libraries.identity.googleid:': 'Google\'s sign-in, under the same',
};
const OWN = /github\.com\/gactocat\//;

const wrong: string[] = [];
const need = (what: string) => wrong.push(`${what}: no entry in src/data/licenses/entries.ts (docs/licenses.md)`);
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter((path) => path && existsSync(path));
const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9©]+/g, ' ').trim();
const all = <K extends 'files' | 'licenseFiles' | 'webFonts' | 'swift' | 'gradle' | 'packages'>(key: K) => new Set(LICENSE_ENTRIES.flatMap((entry) => entry[key] ?? []));
const files = all('files');
const licenseFiles = all('licenseFiles');

// --- The entries themselves
const names = LICENSE_ENTRIES.map(({ name }) => name);
for (const name of names) if (names.indexOf(name) !== names.lastIndexOf(name)) wrong.push(`${name}: two entries`);
const texts = new Set(LICENSE_ENTRIES.flatMap(licensesOf));
for (const id of Object.keys(LICENSE_TEXTS) as LicenseTextId[]) {
  if (!texts.has(id)) wrong.push(`${id}: a licence no entry has`);
  if (licenseText(id).length < 500) wrong.push(`texts/${id}.txt: too short for a licence`);
}
/** The lines that say whose it is. */
const copyrightLines = (text: string) => text.split('\n').map((line) => line.replace(/^[\s/*#]+/, '').trim())
  .filter((line) => /^(?:copyright\b|\(c\) \d{4}|©)/i.test(line) && !/^copyright (?:holder|owner|notice|and|license|\[)/i.test(line) && !line.startsWith('copyright '));
const shownLines = LICENSE_ENTRIES.flatMap(({ copyright }) => copyright).map(words);
for (const entry of LICENSE_ENTRIES) {
  if (!entry.copyright.length) wrong.push(`${entry.name}: no copyright line`);
  for (const path of entry.files ?? []) if (!existsSync(path)) wrong.push(`${entry.name}: there is no ${path}`);
  for (const path of entry.licenseFiles ?? []) {
    if (!existsSync(path)) { wrong.push(`${entry.name}: there is no ${path}`); continue; }
    const text = readFileSync(path, 'utf8');
    for (const id of licensesOf(entry)) if (!words(text.replace(/^\s*(?:\/\/|\*) ?/gm, '')).includes(words(licenseText(id)))) wrong.push(`${entry.name}: ${path} is not what texts/${id}.txt says`);
    for (const line of copyrightLines(text)) if (!NOT_SHIPPED[path]?.test(line) && !shownLines.some((shown) => shown.includes(words(line)))) wrong.push(`${entry.name}: ${path} says "${line}", and no entry does`);
  }
}
const cubing = JSON.parse(readFileSync('node_modules/cubing/package.json', 'utf8')).version;
const { source } = LICENSE_ENTRIES.find(({ name }) => name === 'cubing.js')!;
if (!source?.endsWith(`/v${cubing}`)) wrong.push(`cubing.js: we ship ${cubing}, and the page says its source is at ${source}`);

// --- What is in the repository. Scripts, tests' fixtures and documents are not shipped.
const shipped = tracked.filter((path) => /^(?:src|public|ios|android)\//.test(path) && !path.startsWith('src/data/licenses/') && !path.startsWith('src/app/dev/'));
for (const path of shipped) {
  if (/(?:^|[/_.-])(?:licen[cs]e|copying|notice)[^/]*(?:\.(?:txt|md))?$/i.test(path) && !/\.(?:tsx?|mts|json|swift)$/.test(path) && !licenseFiles.has(path)) need(path);
  if (/\.(?:woff2?|[to]tf)$/i.test(path) && !files.has(path)) need(path);
  if (!/\.(?:tsx?|js|css|swift|kt|java)$/.test(path) || path.startsWith('src/i18n/messages')) continue;
  const text = readFileSync(path, 'utf8');
  // A comment that leads to someone's code, or names a licence.
  const comments = [...text.matchAll(/(?:^|\s)\/\/.*|\/\*[\s\S]*?\*\//g)].map(([comment]) => comment).join('\n');
  const from = [...comments.matchAll(/https?:\/\/(?:www\.)?(?:github\.com|gist\.github\.com|codeberg\.org|gitlab\.com|bitbucket\.org|stackoverflow\.com)\/[^\s)]+/g)].map(([url]) => url).find((url) => !OWN.test(url))
    ?? /\b(?:MIT|BSD|ISC|Apache|MPL|GPL)[- ](?:2\.0 )?licen[cs]e|\bported from\b|\blicen[cs]ed under\b|@license|\(lucide\b/i.exec(comments)?.[0];
  if (from && !files.has(path) && !(path in NO_ENTRY)) need(`${path} (it says "${from}")`);
}
for (const path of Object.keys(NO_ENTRY)) if (!existsSync(path) || files.has(path)) wrong.push(`${path}: in NO_ENTRY, and it is gone or has an entry`);

// --- Fonts and styles taken in by name
const webFonts = all('webFonts');
for (const path of shipped.filter((name) => /\.tsx?$/.test(name))) {
  for (const [, fonts] of readFileSync(path, 'utf8').matchAll(/import \{([^}]*)\} from 'next\/font\/google'/g)) {
    for (const font of fonts.split(',').map((name) => name.trim()).filter(Boolean)) if (!webFonts.has(font)) need(`the font ${font} (${path})`);
  }
}
for (const path of shipped.filter((name) => name.endsWith('.css'))) {
  for (const [, name] of readFileSync(path, 'utf8').matchAll(/@(?:import|plugin)\s+(?:url\()?["']([^."'/][^"']*)["']/g)) if (!all('packages').has(name)) need(`the stylesheet ${name} (${path})`);
}

// --- The iOS app's native parts
const swift = all('swift');
const resolved = tracked.filter((path) => path.endsWith('Package.resolved'));
if (!resolved.length) wrong.push('no Package.resolved: the iOS app\'s Swift packages are not known');
const used = new Set(resolved.flatMap((path) => (JSON.parse(readFileSync(path, 'utf8')) as { pins: { identity: string }[] }).pins.map(({ identity }) => identity)));
for (const [, name] of readFileSync('ios/App/CapApp-SPM/Package.swift', 'utf8').matchAll(/path: "[^"]*node_modules\/([^"]+)"/g)) used.add(name);
for (const name of used) if (!swift.has(name)) need(`the Swift package ${name}`);
for (const name of swift) if (!used.has(name)) wrong.push(`${name}: an entry's Swift package the iOS app does not have any more`);
const under = (folder: string, kinds: RegExp): string[] => existsSync(folder) ? readdirSync(folder, { recursive: true, encoding: 'utf8' }).map((name) => join(folder, name)).filter((name) => kinds.test(name) && statSync(name).isFile()) : [];
/** The files with a licence of their own, not their package's. */
function ownLicences(paths: string[]) {
  for (const path of paths) {
    if (/Redistribution and use|Permission is hereby granted|Licensed to the Apache|apache\.org\/licenses|licen[cs]ed under|source code is governed by/i.test(readFileSync(path, 'utf8').slice(0, 3000)) && ![...files].some((file) => file === path || (file.endsWith('/') && path.startsWith(file)))) need(path);
  }
}
ownLicences(['@capacitor/ios', ...[...used].filter((name) => name.startsWith('@')).map((name) => `${name}/ios/Sources`)].flatMap((folder) => under(`node_modules/${folder}`, /\.(?:swift|h|m|mm|c|cpp)$/)));

// --- The Android app's: what Gradle takes for a release (it writes the list and stops at anything else), and the plugins it builds from npm's
const modules = [...readFileSync('android/app/gradle.lockfile', 'utf8').matchAll(/^([\w.-]+:[\w.-]+):[^=]+=.*\breleaseRuntimeClasspath\b/gm)].map(([, name]) => name);
if (!modules.length) wrong.push('android/app/gradle.lockfile: no packages of a release');
const plugins = [...readFileSync('android/capacitor.settings.gradle', 'utf8').matchAll(/node_modules\/((?:@[^/']+\/)?[^/']+)/g)].map(([, name]) => name);
const matches = (entry: string, name: string) => (entry.endsWith('*') ? name.startsWith(entry.slice(0, -1)) : name === entry);
const gradle = all('gradle');
for (const name of [...modules, ...plugins]) {
  if (![...gradle].some((entry) => matches(entry, name)) && !Object.keys(NOT_OPEN).some((start) => name.startsWith(start))) need(`the Android app's package ${name}`);
}
for (const entry of gradle) if (![...modules, ...plugins].some((name) => matches(entry, name))) wrong.push(`${entry}: an entry's package the Android app does not have any more`);
for (const start of Object.keys(NOT_OPEN)) if (!modules.some((name) => name.startsWith(start))) wrong.push(`${start}: in NOT_OPEN, and the Android app has none of it any more`);
ownLicences(plugins.flatMap((name) => under(`node_modules/${name}/${name === '@capacitor/android' ? 'capacitor' : 'android'}/src/main`, /\.(?:java|kt)$/)));

if (readFileSync('THIRD_PARTY_NOTICES.md', 'utf8') !== noticesMarkdown()) wrong.push('THIRD_PARTY_NOTICES.md is not what src/data/licenses/ says: node --import ./scripts/register-src-alias.mjs scripts/make-notices.mts');

if (wrong.length) { console.error(wrong.join('\n')); process.exit(1); }
console.log(`PASS: ${LICENSE_ENTRIES.length} entries with ${texts.size} licences; every LICENSE file, source from elsewhere, font, stylesheet, Swift and Gradle package has one, and THIRD_PARTY_NOTICES.md is made from them`);
