// Run with Node 24, against a running app (npm run build && npm start):
// node --import ./scripts/register-src-alias.mjs scripts/verify-card-images.mts [base URL, default http://localhost:3000]
//
// The card images the public pages and shared links name (og:image and
// twitter:image; the top page and shared links must) are ones robots.txt
// lets a crawler fetch: X obeys it, and shows
// a card without its picture when the image is disallowed. The rest of /api/
// stays disallowed. Plain requests, no browser.
import assert from 'node:assert/strict';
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

const images = new Map<string, string>();
for (const path of [...indexedPaths(), ...shared]) {
  const html = await text(path);
  for (const name of ['og:image', 'twitter:image']) {
    const found = [...html.matchAll(/<meta\b[^>]*>/g)].map(([tag]) => tag).filter((tag) => tag.includes(`="${name}"`))
      .map((tag) => /\bcontent="([^"]*)"/.exec(tag)?.[1].replaceAll('&amp;', '&') ?? '');
    if (path === '/' || shared.includes(path)) assert.ok(found.length > 0, `${path} has no ${name}`);
    for (const url of found) {
      const { pathname, search } = new URL(url);
      if (shared.includes(path)) assert.equal(pathname, '/api/solve-card', `${path}: ${name} is not the solve's card`);
      images.set(pathname + search, `${path} ${name}`);
    }
  }
}

const blocked = [...images].filter(([image]) => { const { longest, first } = allowed(image); return !longest || !first; });
assert.deepEqual(blocked.map(([image, where]) => `${where}: ${image}`), [], 'card images robots.txt disallows');
for (const path of ['/api/share-image', '/api/inquiry', '/api/build']) {
  assert.deepEqual(allowed(path), { longest: false, first: false }, `robots.txt lets crawlers fetch ${path}`);
}
console.log(`ok: ${images.size} card images named by ${indexedPaths().length + shared.length} pages, all open to crawlers`);
