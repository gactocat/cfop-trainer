// Run with Node 24, with PGlite (Postgres in WebAssembly) installed outside the repository:
//   npm install --prefix <dir> @electric-sql/pglite
//   node --import ./scripts/register-src-alias.mjs scripts/verify-share-link-db.mts <dir>
//
// The short share links' migration (supabase/migrations/20261225000000_share_links.sql)
// as written, in a throwaway Postgres with stand-ins for Supabase's roles and
// its default grants, called as the public key's role and through the
// server's own code: the ids and what happens when two would be the same, one
// row for a link however often it is kept, the bounds, the limits and what is
// kept for them, who can read and write what (nobody the whole table), and a
// deleted link. Run twice it fails and changes nothing.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createShareLinkReader } from '@/lib/share-link/read-share-link';
import { createShareLinkHandler } from '@/lib/share-link/share-link-handler';
import { encodeSolveLink } from '@/lib/solve/solve-link';
import type * as Fakes from './fakes/share-links.mts';
import type * as DbFakes from './fakes/share-links-db.mts';

const fake = (name: string) => import(new URL(`./fakes/${name}.mts`, import.meta.url).href);
const { HAND_SOLVE, idOf, longestLink, rpcFetch, samplePractice, sampleSolves } = await fake('share-links') as typeof Fakes;
const { databaseRpc } = await fake('share-links-db') as typeof DbFakes;

const dir = process.argv[2];
if (!dir) { console.error('Usage: verify-share-link-db.mts <directory PGlite is installed in>'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(resolve(join(dir, 'node_modules/@electric-sql/pglite/dist/index.js'))).href) as { PGlite: new () => DbFakes.Database };
const db = new PGlite();
const migration = readFileSync('supabase/migrations/20261225000000_share_links.sql', 'utf8');
const rpc = await databaseRpc(db, migration);
const count = async (table = 'share_links') => Number((await db.query(`select count(*) as n from public.${table}`)).rows[0].n);
const clear = () => db.exec('delete from public.share_links; delete from public.share_link_sends;');
const save = (p_data: unknown, p_source: string | null = null) => rpc('save_share_link', { p_data, p_source });
const read = (p_id: string) => rpc('read_share_link', { p_id });
/** Data of the right shape that is no solve. */
const filler = (seed: number, length = 40) => createHash('sha512').update(`${seed}`).digest('base64url').repeat(50).slice(0, length);

const solves = sampleSolves();
const cfop = solves.filter((s) => s.event === 'cfop' && s.turns).map((s) => encodeSolveLink(s)).filter((d) => d !== null);
const longest = longestLink(solves);

// Ids: as worked out apart from the database, and the data comes back.
const links = [...new Set(cfop), samplePractice(), longest];
for (const data of links) {
  const { status, body } = await save(data);
  assert.equal(status, 200);
  assert.equal(body, idOf(data), 'the id is from the data');
  assert.equal((await read(String(body))).body, data);
}
const kept = await count();
assert.equal(kept, links.length);
// The same again: the same id, no row more.
assert.equal((await save(cfop[0])).body, idOf(cfop[0]));
assert.equal(await count(), kept);
assert.equal((await read('zzzzzzzz')).body, null, 'none there');

// Two links with the same id: the second's is longer, and each opens its own.
await clear();
await db.query('insert into public.share_links (id, data) values ($1, $2), ($3, $4)', [idOf(cfop[1]), filler(1), idOf(cfop[1], 9), filler(2)]);
assert.equal((await save(cfop[1])).body, idOf(cfop[1], 10));
assert.equal((await save(cfop[1])).body, idOf(cfop[1], 10), 'again the same');
assert.equal((await read(idOf(cfop[1]))).body, filler(1));
assert.equal((await read(idOf(cfop[1], 10))).body, cfop[1]);
assert.equal(await count(), 3);

// The bounds the function keeps by itself.
await clear();
for (const bad of [null, '', filler(3, 39), filler(3, 4097), `${filler(3)}!`, `${filler(3)}\n`, ` ${filler(3)}`]) assert.equal((await save(bad)).status, 400, JSON.stringify(bad)?.slice(0, 50));
for (const source of ['x', 'ABCDEF0123456789', '203.0.113.9']) assert.equal((await save(cfop[0], source)).status, 400);
assert.equal(await count(), 0);
assert.equal((await save(filler(3, 4096))).status, 200);

// Limits: 60 new links an hour from one connection. A link kept before is given all the same.
await clear();
const [ann, ben] = ['0123456789abcdef', 'fedcba9876543210'];
for (let i = 0; i < 60; i++) assert.equal((await save(filler(i), ann)).status, 200);
assert.equal((await save(filler(60), ann)).status, 429, 'the 61st');
assert.equal((await save(filler(5), ann)).body, idOf(filler(5)), 'one kept already');
assert.equal((await save(filler(60), ben)).status, 200, 'another connection');
assert.equal(await count('share_link_sends'), 61, 'only new links count');
// An hour later it is free again, and what was kept for the limit is gone, by a save or an opening.
await db.exec("update public.share_link_sends set at = at - interval '61 minutes'");
await read('zzzzzzzz');
assert.equal(await count('share_link_sends'), 0);
assert.equal((await save(filler(61), ann)).status, 200);
// 600 an hour in all, whatever the connection says it is.
await clear();
await db.query('insert into public.share_links (id, data) select public.share_link_id(d, 8), d from (select substr(repeat(md5(i::text), 2), 1, 40) as d from generate_series(1, 600) as i) as x', []);
assert.equal((await save(filler(1))).status, 429);
await db.exec("update public.share_links set created_at = created_at - interval '61 minutes'");
assert.equal((await save(filler(1))).status, 200);
// 2,000,000 characters a day in all.
await clear();
await db.query("insert into public.share_links (id, data, created_at) select public.share_link_id(d, 8), d, now() - interval '2 hours' from (select repeat(md5(i::text), 128) as d from generate_series(1, 488) as i) as x", []);
assert.equal((await save(filler(1, 1152))).status, 200, 'up to the last character');
assert.equal((await save(filler(2))).status, 429);
await db.exec("update public.share_links set created_at = created_at - interval '1 day'");
assert.equal((await save(filler(2))).status, 200);

// Nobody but the functions touches the tables, and only the two are the public key's: no way to list the links.
await clear();
await save(cfop[0], ann);
for (const role of ['anon', 'authenticated']) {
  await db.exec(`set role ${role}`);
  for (const sql of ['select * from public.share_links', 'select source from public.share_link_sends', 'select count(*) from public.share_links',
    `insert into public.share_links (id, data) values ('abcdefgh', '${filler(9)}')`, 'delete from public.share_links', "update public.share_links set data = data",
    "select public.share_link_id('x', 8)"]) {
    await assert.rejects(db.exec(sql), /permission denied/, `${role}: ${sql}`);
  }
  await db.exec('reset role');
  assert.deepEqual((await db.query("select proname from pg_proc where proname like '%share_link%' and has_function_privilege($1, oid, 'EXECUTE') order by proname", [role])).rows.map((r) => r.proname), ['read_share_link', 'save_share_link'], `${role}'s functions`);
}
assert.deepEqual((await db.query("select relname from pg_class where relname like 'share_link%' and relkind = 'r' and not relrowsecurity")).rows, [], 'row-level security on');

// Through the server's code: kept from the request, opened by its id, and a deleted one gone.
await clear();
const options = { supabaseUrl: 'https://db.test', supabaseKey: 'public-key', fetcher: rpcFetch(rpc) };
const post = (d: string) => createShareLinkHandler(options)(new Request('https://cfop.app/api/share-link', {
  method: 'POST', headers: { 'x-forwarded-for': '203.0.113.9' }, body: JSON.stringify({ d }),
}));
for (const data of [cfop[0], samplePractice(), longest]) {
  const response = await post(data);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, id: idOf(data) });
  assert.deepEqual(await createShareLinkReader(options)(idOf(data)), { state: 'found', data });
}
assert.equal((await post(HAND_SOLVE)).status, 400, 'one timed by hand is not kept');
assert.equal(await count(), 3);
const row = (await db.query('select * from public.share_links where id = $1', [idOf(cfop[0])])).rows[0];
assert.deepEqual(Object.keys(row).sort(), ['created_at', 'data', 'id'], 'nothing else is kept');
await db.query('delete from public.share_links where id = $1', [idOf(cfop[0])]);
assert.deepEqual(await createShareLinkReader(options)(idOf(cfop[0])), { state: 'missing' });

// Run again by mistake, the migration stops at its first line.
await assert.rejects(db.exec(migration), /already exists/);
assert.equal(await count(), 2);
console.log(`share links in the database: all checks passed (the longest link, ${longest.length} characters of data, too)`);
