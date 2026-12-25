// Run with Node 24, against a running app (npm run build && npm start):
// node --import ./scripts/register-src-alias.mjs scripts/verify-card-images.mts [base URL, default http://localhost:3000]
//
// Every public page and shared link names a card image (og:image and
// twitter:image, with its size and alt text), the app's or the solve's, that
// robots.txt lets a crawler fetch: X obeys it, and shows a card without its
// picture when the image is disallowed. The pages themselves, in every
// language, are open. The rest of /api/ stays disallowed. A shared link's card is at its
// drawing's version, and an address without one leads there. Plain requests, no browser.
import assert from 'node:assert/strict';
import { PATH_LOCALES } from '@/i18n/path-locales';
import { localePath } from '@/lib/locale-path';
import { encodePracticeLink } from '@/lib/practice-link';
import { indexedPaths } from '@/lib/site-pages';
import { modeHandSolve } from '@/lib/solve/mode-record';
import { encodeSolveLink, SOLVE_LINK_PARAM, SOLVE_LINK_PATH } from '@/lib/solve/solve-link';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

async function text(path: string) {
  const response = await fetch(`${BASE}${path}`);
  assert.equal(response.status, 200, `${path} answered ${response.status}`);
  return response.text();
}

// robots.txt has one group, for every crawler, of plain path prefixes. The
// reading below knows no more than that, so anything else fails here.
const lines = (await text('/robots.txt')).split('\n').map((line) => line.replace(/#.*/, '').trim()).filter(Boolean);
const fields = lines.map((line) => {
  const [, name, value] = /^([^:]+):\s*(.*)$/.exec(line) ?? assert.fail(`robots.txt: cannot read "${line}"`);
  return { name: name.toLowerCase(), value };
});
assert.deepEqual(fields.filter(({ name }) => name === 'user-agent').map(({ value }) => value), ['*'], 'robots.txt: one group for every crawler');
const rules = fields.filter(({ name }) => name === 'allow' || name === 'disallow').map(({ name, value }) => ({ allow: name === 'allow', prefix: value }));
for (const { prefix } of rules) assert.match(prefix, /^\/[^*$]*$/, `robots.txt: "${prefix}" is not a plain path prefix`);

/** Whether a crawler may fetch `path`, by the longest rule that matches (RFC 9309) and by the first one (older crawlers). */
function allowed(path: string) {
  const matches = rules.filter(({ prefix }) => path.startsWith(prefix));
  const longest = [...matches].sort((a, b) => b.prefix.length - a.prefix.length || Number(b.allow) - Number(a.allow))[0];
  return { longest: longest?.allow ?? true, first: matches[0]?.allow ?? true };
}

const solve = encodeSolveLink(modeHandSolve('cfop', "R U R' U' F2 D L2 B' R2 U2", 12_345));
const attempt = encodePracticeLink({ practice: 'pll', caseId: 'Ua', solution: "R U' R U R U R U' R' U' R2", ms: 1234, recognitionMs: null, moveCount: 11, cube: null });
assert.ok(solve && attempt, 'the sample links were not made');
const shared = [solve, attempt].map((data) => `${SOLVE_LINK_PATH}?${SOLVE_LINK_PARAM}=${data}`);

// The pages in the sitemap, in every language with pages of its own, one that is not listed and one of someone's own data.
const pages = [...indexedPaths(), ...PATH_LOCALES.flatMap((locale) => indexedPaths().map((path) => localePath(path, locale))), '/contact', '/stats'];
const images = new Map<string, string>();
const problems: string[] = [];
for (const path of [...pages, ...shared]) {
  const html = await text(path);
  const metas = [...html.matchAll(/<meta\b[^>]*>/g)].map(([tag]) => ({
    name: /\b(?:property|name)="([^"]*)"/.exec(tag)?.[1],
    content: /\bcontent="([^"]*)"/.exec(tag)?.[1].replaceAll('&amp;', '&') ?? '',
  }));
  const valuesOf = (name: string) => metas.filter((meta) => meta.name === name).map(({ content }) => content);
  for (const [name, file] of [['og:image', '/opengraph-image.png'], ['twitter:image', '/twitter-image.png']]) {
    const urls = valuesOf(name);
    if (urls.length !== 1) { problems.push(`${path}: ${urls.length} ${name}`); continue; }
    const { pathname, search } = new URL(urls[0]);
    const expected = shared.includes(path) ? '/api/solve-card' : file;
    if (pathname !== expected) problems.push(`${path}: ${name} is ${pathname}, not ${expected}`);
    const size = [...valuesOf(`${name}:width`), ...valuesOf(`${name}:height`)].join('x');
    if (size !== '1200x630') problems.push(`${path}: ${name} is sized "${size}"`);
    if (!valuesOf(`${name}:alt`)[0]) problems.push(`${path}: ${name} has no alt text`);
    images.set(pathname + search, `${path} ${name}`);
  }
}
assert.deepEqual(problems.slice(0, 10), [], `${problems.length} problems with the pages' card images`);

// The app's own images are served (a shared link's is drawn on request, and left out here).
for (const image of images.keys()) {
  if (image.startsWith('/api/')) continue;
  const response = await fetch(`${BASE}${image}`);
  assert.equal(response.status, 200, `${image} answered ${response.status}`);
  assert.equal(response.headers.get('content-type'), 'image/png', `${image} is not a PNG`);
  await response.arrayBuffer();
}

// A shared link's card carries its drawing's version, and an address without it leads to that one.
const cards = [...images.keys()].filter((image) => image.startsWith('/api/solve-card'));
assert.equal(cards.length, shared.length, 'a card for each shared link');
for (const card of cards) {
  assert.match(card, /&v=[0-9a-f]{8}$/, `${card} has no version`);
  for (const old of [card.replace(/&v=.*/, ''), card.replace(/v=.*/, 'v=old')]) {
    const response = await fetch(`${BASE}${old}`, { redirect: 'manual' });
    assert.deepEqual([response.status, response.headers.get('location'), response.headers.get('cache-control')], [307, card, 'no-store'], `${old} does not lead to its card`);
  }
}

const closed = pages.filter((path) => { const { longest, first } = allowed(path); return !longest || !first; });
assert.deepEqual(closed, [], 'pages robots.txt disallows');
const blocked = [...images].filter(([image]) => { const { longest, first } = allowed(image); return !longest || !first; });
assert.deepEqual(blocked.map(([image, where]) => `${where}: ${image}`), [], 'card images robots.txt disallows');
for (const path of ['/api/share-image', '/api/share-link', '/api/inquiry', '/api/build']) {
  assert.deepEqual(allowed(path), { longest: false, first: false }, `robots.txt lets crawlers fetch ${path}`);
}
console.log(`ok: ${images.size} card images named by ${pages.length + shared.length} pages, all open to crawlers`);
