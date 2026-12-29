// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-share-link.mts
//
// Short share links (docs/share-links.md) without a database: the server's
// two sides (keeping a link, reading one) and the device's, with a stand-in
// for Supabase: which links are made short, solves and practice attempts
// down to the longest, data that is no solve, the function missing, the
// database down or at its limit, a retried save, how long a link read is
// kept, copying a link still on its way, and that an id never reaches
// analytics. The database's own part is verify-share-link-db.mts.
import assert from 'node:assert/strict';
import { bare, redact, scrub } from '@/lib/analytics';
import { notePage, supportTrail } from '@/lib/inquiry/support-trail';
import { createShareLinkReader } from '@/lib/share-link/read-share-link';
import { isLongLink, isShareLinkId, LONG_LINK, withoutShareLinkIds } from '@/lib/share-link/share-link';
import { createShareLinkHandler } from '@/lib/share-link/share-link-handler';
import { decodeSolveLink, encodeSolveLink } from '@/lib/solve/solve-link';
import type * as Fakes from './fakes/share-links.mts';

const { HAND_SOLVE, idOf, longestLink, memoryRpc, rpcFetch, samplePractice, sampleSolves } = await import(new URL('./fakes/share-links.mts', import.meta.url).href) as typeof Fakes;
type Rpc = Fakes.Rpc;

const solves = sampleSolves();
const cube = solves.filter((s) => s.turns).map((s) => encodeSolveLink(s)).filter((d) => d !== null);
const hand = solves.filter((s) => !s.turns).map((s) => encodeSolveLink(s)!);
const practice = samplePractice();
const longest = longestLink(solves);
const LONG = 'https://cfop.app/s?d=';
console.error = () => {};

// Which are made short: a cube's, not one timed by hand.
for (const data of [...cube, practice, longest]) assert.ok(isLongLink(data));
for (const data of [...hand, HAND_SOLVE]) assert.ok(!isLongLink(data));
assert.ok(!isLongLink('A'.repeat(LONG_LINK - LONG.length)) && isLongLink('A'.repeat(LONG_LINK - LONG.length + 1)));
for (const id of ['ab3dE9xK', 'z'.repeat(21)]) assert.ok(isShareLinkId(id));
for (const id of ['ab3dE9x', 'ab3dE9x0', 'ab3dE9xO', 'ab3dE9xI', 'ab3dE9xl', 'ab3dE9x-', 'z'.repeat(22), '', null, 5]) assert.ok(!isShareLinkId(id), String(id));

// --- Keeping one (POST /api/share-link)

const seen: { name: string; args: Record<string, unknown> }[] = [];
let answer: Rpc = memoryRpc();
const watched: Rpc = async (name, args) => { seen.push({ name, args }); return answer(name, args); };
const options = { supabaseUrl: 'https://db.test/', supabaseKey: 'public-key', fetcher: rpcFetch(watched), now: () => new Date('2026-12-25T00:00:00Z') };
const request = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => new Request('https://cfop.app/api/share-link', {
  method, headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.9, 10.0.0.1', ...headers },
  ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
});
const handle = createShareLinkHandler(options);

for (const data of [cube[0], practice, longest]) {
  const response = await handle(request({ d: data }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { ok: true, id: idOf(data) });
  const { args } = seen.at(-1)!;
  assert.deepEqual(Object.keys(args).sort(), ['p_data', 'p_source'], 'nothing else goes to the database');
  assert.equal(args.p_data, data);
  assert.match(String(args.p_source), /^[0-9a-f]{16}$/);
}
// Kept again after a lost answer: the same id.
assert.deepEqual(await (await handle(request({ d: cube[0] }))).json(), { ok: true, id: idOf(cube[0]) });

// Refused before the database is asked.
seen.length = 0;
const changed = `${cube[0].slice(0, 30)}${cube[0][30] === 'A' ? 'B' : 'A'}${cube[0].slice(31)}`;
assert.equal(decodeSolveLink(changed), null);
for (const [body, status, reason] of [
  ['not json', 400, 'body'], [[], 400, 'body'], [{}, 400, 'body'], ['null', 400, 'body'], [{ d: 5 }, 400, 'body'],
  [{ d: HAND_SOLVE }, 400, 'short'], [{ d: '' }, 400, 'short'],
  [{ d: 'A'.repeat(100) }, 400, 'not a solve'], [{ d: changed }, 400, 'not a solve'], [{ d: `${cube[0]}AAAA` }, 400, 'not a solve'],
  [{ d: cube[0].slice(0, -8) }, 400, 'not a solve'], [{ d: `https://cfop.app/s?d=${cube[0]}` }, 400, 'not a solve'],
  [{ d: 'A'.repeat(6000) }, 413, 'too large'],
] as const) {
  const response = await handle(request(body));
  assert.deepEqual([response.status, (await response.json() as { reason: string }).reason], [status, reason], JSON.stringify(body).slice(0, 60));
}
assert.equal(seen.length, 0);

// The migration not run, the limit, the database failing, not answering, or answering something else.
for (const [status, body, expected] of [[404, { code: 'PGRST202' }, 503], [429, { code: 'PT429' }, 429], [500, {}, 502], [400, {}, 502], [200, null, 502], [200, 'x', 502]] as const) {
  answer = async () => ({ status, body });
  assert.equal((await handle(request({ d: cube[0] }))).status, expected, `${status}`);
}
answer = async () => { throw new TypeError('fetch failed'); };
assert.equal((await handle(request({ d: cube[0] }))).status, 502);
assert.equal((await createShareLinkHandler({ ...options, supabaseUrl: undefined })(request({ d: cube[0] }))).status, 503);
assert.equal((await handle(request(null, {}, 'GET'))).status, 405);

// CORS for the apps only.
answer = memoryRpc();
for (const origin of ['capacitor://localhost', 'https://localhost']) {
  const app = { Origin: origin };
  assert.equal((await handle(request(null, app, 'OPTIONS'))).status, 204, origin);
  assert.equal((await handle(request({ d: practice }, app))).headers.get('Access-Control-Allow-Origin'), origin);
}
assert.equal((await handle(request(null, { Origin: 'https://evil.example' }, 'OPTIONS'))).status, 403);
assert.equal((await handle(request({ d: practice }))).headers.get('Access-Control-Allow-Origin'), null);

// --- Reading one (/s/<id>)

let clock = Date.parse('2026-12-25T00:00:00Z');
const rows = new Map([[idOf(cube[0]), cube[0]], ['garbage8', 'A'.repeat(50)]]);
answer = memoryRpc(rows);
const read = createShareLinkReader({ ...options, now: () => new Date(clock) });
seen.length = 0;
assert.deepEqual(await read(idOf(cube[0])), { state: 'found', data: cube[0] });
assert.deepEqual(await read(idOf(cube[0])), { state: 'found', data: cube[0] });
assert.equal(seen.length, 1, 'kept in memory');
// Deleted: still there within the hour, gone after it; and one not found is asked for each time.
rows.delete(idOf(cube[0]));
clock += 59 * 60_000;
assert.equal((await read(idOf(cube[0]))).state, 'found');
clock += 60_000;
assert.equal((await read(idOf(cube[0]))).state, 'missing');
rows.set(idOf(cube[0]), cube[0]);
assert.equal((await read(idOf(cube[0]))).state, 'found');
assert.equal((await read('garbage8')).state, 'missing', 'what is no solve is not shown');
seen.length = 0;
for (const id of ['nope', 'ab3dE9x0', '../../etc', '']) assert.equal((await read(id)).state, 'missing');
assert.equal(seen.length, 0, 'not asked for what is no id');
// The database down or without the function: said so, and asked again the next time.
for (const down of [async () => ({ status: 500, body: {} }), async () => ({ status: 404, body: { code: 'PGRST202' } }), async () => { throw new TypeError('fetch failed'); }] as Rpc[]) {
  answer = down;
  assert.equal((await read(idOf(practice))).state, 'unavailable');
}
assert.equal((await read(idOf(cube[0]))).state, 'found', 'one in memory opens all the same');
answer = memoryRpc(new Map([[idOf(practice), practice]]));
assert.equal((await read(idOf(practice))).state, 'found');
assert.equal((await createShareLinkReader({})(idOf(practice))).state, 'unavailable');

// --- On the device (short-link.ts)

const { copyText, knownShortLink, shortLink } = await import('@/lib/share-link/short-link');
const asked: { url: string; body: unknown }[] = [];
let respond: () => Promise<Response> = async () => Response.json({ ok: true, id: 'ab3dE9xK' });
globalThis.fetch = (async (url: string, init: RequestInit) => { asked.push({ url, body: JSON.parse(String(init.body)) }); return respond(); }) as typeof fetch;
const browser = (over: object) => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true, ...over } });
browser({});
// Whatever goes wrong, no short link, and the next dialog asks again.
for (const bad of [async () => Response.json({ ok: false }, { status: 503 }), async () => Response.json({ ok: true, id: '<x>' }), async () => new Response('oops'), async () => { throw new TypeError('failed'); }]) {
  respond = bad;
  assert.equal(await shortLink(`${LONG}${cube[0]}`), null);
  assert.equal(knownShortLink(`${LONG}${cube[0]}`), null);
}
assert.equal(asked.length, 4);
respond = async () => Response.json({ ok: true, id: 'ab3dE9xK' });
const [a, b] = await Promise.all([shortLink(`${LONG}${cube[0]}`), shortLink(`${LONG}${cube[0]}`)]);
assert.deepEqual([a, b], ['https://cfop.app/s/ab3dE9xK', 'https://cfop.app/s/ab3dE9xK']);
assert.equal(a!.length, 27);
assert.deepEqual(asked.slice(4), [{ url: '/api/share-link', body: { d: cube[0] } }], 'asked once for both');
assert.equal(knownShortLink(`${LONG}${cube[0]}`), a);
assert.equal(await shortLink(`http://localhost:3000/s?d=${cube[1]}`), 'http://localhost:3000/s/ab3dE9xK', 'where the page is');
// Not asked: short enough as it is, or offline.
asked.length = 0;
assert.equal(await shortLink(`${LONG}${HAND_SOLVE}`), null);
browser({ onLine: false });
assert.equal(await shortLink(`${LONG}${cube[2]}`), null);
assert.equal(asked.length, 0);

// Copying a text on its way: handed to the clipboard as a promise in the tap itself, else written once it is in.
let written: string[] = [];
class Item {
  parts: Record<string, Promise<Blob>>;
  constructor(parts: Record<string, Promise<Blob>>) { this.parts = parts; }
}
const globals = globalThis as { ClipboardItem?: unknown };
globals.ClipboardItem = Item;
let inTap = false;
browser({ clipboard: { write: async ([item]: Item[]) => { inTap = true; written.push(await (await item.parts['text/plain']).text()); }, writeText: async (text: string) => { written.push(text); } } });
const copying = copyText(new Promise((resolve) => { setTimeout(() => resolve('late'), 20); }));
assert.ok(inTap, 'asked for before the text is in');
await copying;
assert.deepEqual(written, ['late']);
written = [];
browser({ clipboard: { write: async () => { throw new TypeError('no promises'); }, writeText: async (text: string) => { written.push(text); } } });
await copyText(Promise.resolve('one'));
delete globals.ClipboardItem;
await copyText(Promise.resolve('two'));
assert.deepEqual(written, ['one', 'two']);

// --- An id never leaves with analytics or an inquiry

for (const [text, out] of [
  ['/s/ab3dE9xK', '/s'], ['/s', '/s'], ['https://cfop.app/s/ab3dE9xK', 'https://cfop.app/s'], ['https://cfop.app/s/ab3dE9xK?x=1', 'https://cfop.app/s?x=1'],
  ['Failed to fetch https://cfop.app/s/ab3dE9xK?_rsc=1, on "/s/ab3dE9xK"', 'Failed to fetch https://cfop.app/s?_rsc=1, on "/s"'],
  ['capacitor://localhost/s/ab3dE9xK', 'capacitor://localhost/s'], ['/solve/cfop', '/solve/cfop'], ['https://cfop.app/pll/s/x', 'https://cfop.app/pll/s/x'],
] as const) assert.equal(withoutShareLinkIds(text), out);
assert.equal(bare('https://cfop.app/s/ab3dE9xK?utm=1#x'), 'https://cfop.app/s');
assert.equal(redact('at https://cfop.app/s/ab3dE9xK', []), 'at https://cfop.app/s');
assert.equal(redact('at https://cfop.app/s?d=AQab_-9&x=1 and /s?d=AQ, not /pll?s=1 or /stats?d=1', []), 'at https://cfop.app/s and /s not /pll?s=1 or /stats?d=1');
assert.equal(redact('https://cfop.app/api/solve-card?d=AQab_-9', []), 'https://cfop.app/api/solve-card', 'the card in the page\'s head, which a replay records');
const properties: Record<string, unknown> = {
  $current_url: 'https://cfop.app/s/ab3dE9xK', $pathname: '/s/ab3dE9xK', $prev_pageview_pathname: '/s/ab3dE9xK', $referrer: 'https://cfop.app/s/ab3dE9xK',
  $set_once: { $initial_current_url: 'https://cfop.app/s/ab3dE9xK', $initial_pathname: '/s/ab3dE9xK' },
  $elements_chain: 'a:href="/s/ab3dE9xK"nth-child="1"', $elements: [{ attr__href: 'https://cfop.app/s/ab3dE9xK' }],
  $heatmap_data: { 'https://cfop.app/s/ab3dE9xK': [{ x: 1 }], 'https://cfop.app/s?d=AQ': [{ x: 2 }] },
};
scrub(properties);
assert.ok(!JSON.stringify(properties).includes('ab3dE9xK'), JSON.stringify(properties));
assert.equal(properties.$pathname, '/s');
assert.deepEqual(properties.$heatmap_data, { 'https://cfop.app/s': [{ x: 1 }, { x: 2 }] }, 'both links\' points are one page\'s');
notePage('/s/ab3dE9xK');
notePage('/contact');
assert.deepEqual(supportTrail('/contact').pages, ['/s']);

console.log(`share links: all checks passed (a cube's solve ${LONG.length + cube[0].length} characters long, 27 short; the longest ${LONG.length + longest.length})`);
process.exit(0);
