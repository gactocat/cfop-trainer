// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-algorithm-presets.mts
//
// Every case's preset algorithms are listed: all of them on a first visit,
// once the ones an earlier list lacks (it keeps its own algorithms, edits,
// star and times), and never again after that. Every PLL and F2L preset
// solves its case as shown. Each case's default star (its first preset) is starred on a
// first visit, is the case it is listed under, and replaces a star nobody chose.
// An algorithm typed on an iPhone, its apostrophes curled, reads as any other.
import assert from 'node:assert/strict';
import { cube3x3x3 } from 'cubing/puzzles';
import { ALL_F2LS } from '@/data/f2l-definitions';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { addedTo, algorithmKey, listPresets, PRESETS_LISTED, starDefaultPresets } from '@/lib/algorithm-presets';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { rotationNeutral } from '@/lib/cube-rotation';
import { prefixAuf } from '@/lib/f2l-auf';
import { parseAlg } from '@/lib/flat-cube';
import { invertAlg } from '@/lib/invert-alg';
import { straightPrimes } from '@/lib/normalize-alg';
import { enforceStarInvariant } from '@/lib/storage';
import { getPllPermutation } from '@/data/pll-definitions';
import { AUFS, PLL_IDS, type AlgorithmRecord, type PllId } from '@/types/pll';

let checks = 0;
const ok = (condition: boolean, message: string) => { assert.ok(condition, message); checks++; };

let ids = 0;
const options = {
  ids: PLL_IDS,
  caseOf: (r: AlgorithmRecord) => r.pllId,
  presets: (id: PllId) => PRESET_ALGORITHMS[id].map((alg) => splitAuf(alg)),
  create: (pllId: PllId, { auf, rest }: { auf: AlgorithmRecord['auf']; rest: string }): AlgorithmRecord => ({
    id: `new-${ids++}`, pllId, auf, algorithm: rest, times: [], isStarred: false, createdAt: 'now', updatedAt: 'now',
  }),
};
const list = (records: AlgorithmRecord[] | null) => {
  const next = listPresets(records, options);
  return next && enforceStarInvariant(next);
};
const presetKeys = (id: PllId) => new Set(PRESET_ALGORITHMS[id].map((alg) => {
  const { auf, rest } = splitAuf(alg);
  return algorithmKey(auf, rest);
}));
const keysOf = (records: AlgorithmRecord[], id: PllId) => records.filter((r) => r.pllId === id).map((r) => algorithmKey(r.auf, r.algorithm));

// --- A first visit: every preset, the first of each case starred.
const fresh = list(null)!;
for (const id of PLL_IDS) {
  const mine = fresh.filter((r) => r.pllId === id);
  const first = splitAuf(PRESET_ALGORITHMS[id][0]);
  ok(mine.length === presetKeys(id).size, `${id}: every preset listed once`);
  ok(mine.filter((r) => r.isStarred).length === 1 && mine[0].isStarred && mine[0].algorithm === first.rest && mine[0].auf === first.auf,
    `${id}: the first preset starred`);
}
ok(fresh.every((r) => r.v === PRESETS_LISTED), 'a first visit is listed');
ok(list(fresh) === null, 'listed once only');

// --- A list from before: the first preset of each case, as the first visit
// used to make it, with what its owner did to it since.
const record = (pllId: PllId, alg: string, patch: Partial<AlgorithmRecord> = {}): AlgorithmRecord => {
  const { auf, rest } = splitAuf(alg);
  return { id: `old-${ids++}`, pllId, auf, algorithm: rest, times: [], isStarred: false, createdAt: 'before', updatedAt: 'before', ...patch };
};
const times = [{ id: 't1', seconds: 1.5, recordedAt: 'before' }];
const old: AlgorithmRecord[] = PLL_IDS.map((id) => record(id, PRESET_ALGORITHMS[id][0], { isStarred: true }));
const z = old.findIndex((r) => r.pllId === 'Z');
const t = old.findIndex((r) => r.pllId === 'T');
const h = old.findIndex((r) => r.pllId === 'H');
old[z] = { ...old[z], isStarred: false, times };
// Z: an algorithm of their own, starred, and one written as a preset with other spacing and its AUF in the moves.
const zSecond = splitAuf(PRESET_ALGORITHMS.Z[1]);
old.push(record('Z', "x R U' R U R U R U' R' U' R2 x'", { isStarred: true, times }));
old.push(record('Z', `  ${zSecond.auf === 'U0' ? '' : `${zSecond.auf} `}${zSecond.rest.replace(/ /g, '  ')}`));
// T: the starred preset edited; H: every algorithm deleted, Aa: its preset deleted.
old[t] = { ...old[t], algorithm: "R U R' U' R' F R2 U' R' U' R U R' F' U", updatedAt: 'edited' };
old.splice(h, 1);
const withoutAa = old.filter((r) => r.pllId !== 'Aa');
const moved = list(withoutAa)!;
ok(moved.every((r) => r.v === PRESETS_LISTED), 'a list from before is listed');
for (const before of withoutAa) {
  const after = moved.find((r) => r.id === before.id);
  ok(!!after && after.algorithm === before.algorithm && after.auf === before.auf && after.isStarred === before.isStarred
    && after.times === before.times && after.updatedAt === before.updatedAt, `${before.pllId} ${before.id}: kept as it was`);
}
ok(moved.slice(0, withoutAa.length).every((r, i) => r.id === withoutAa[i].id), 'its own records first, the presets after');
for (const id of PLL_IDS) {
  const keys = keysOf(moved, id);
  ok(new Set(keys).size === keys.length, `${id}: no algorithm twice`);
  ok([...presetKeys(id)].every((key) => keys.includes(key)), `${id}: every preset listed`);
  ok(moved.filter((r) => r.pllId === id && r.isStarred).length === 1, `${id}: one star`);
}
ok(moved.find((r) => r.pllId === 'Z' && r.isStarred)?.algorithm.startsWith('x R') === true, 'Z keeps the star moved to its own algorithm');
ok(moved.filter((r) => r.pllId === 'Z').length === presetKeys('Z').size + 1, 'Z: the presets and its own, the second preset not again');
ok(moved.filter((r) => r.pllId === 'T').length === presetKeys('T').size + 1, 'T: the edit kept and the preset listed beside it');
ok(moved.find((r) => r.pllId === 'T' && r.isStarred)?.updatedAt === 'edited', 'T: the star stays on the edit');
ok(moved.find((r) => r.pllId === 'H' && r.isStarred)?.algorithm === splitAuf(PRESET_ALGORITHMS.H[0]).rest, 'H: listed again, the first preset starred');

// --- A preset dropped later (it did not solve its case) stays in a list
// that holds it, with its times: only the preset list loses it.
{
  const dropped = record('Gc', "B2 L2 U' B2 D B2 D' R2 U M2 F2 x2", { times, updatedAt: 'later' });
  ok(!presetKeys('Gc').has(algorithmKey(dropped.auf, dropped.algorithm)), 'Gc: the dropped preset is not listed');
  const before = [...old, dropped];
  const kept = list(before)!.find((r) => r.id === dropped.id);
  ok(!!kept && kept.algorithm === dropped.algorithm && kept.times === times, 'Gc: a list from before keeps it, times and all');
  const listed = [...fresh, { ...dropped, v: PRESETS_LISTED }];
  ok(list(listed) === null && (starDefaultPresets(listed, options) ?? listed).some((r) => r.id === dropped.id), 'Gc: a listed list keeps it');
}

// --- After that, nothing comes back by itself.
const deleted = moved.filter((r) => !(r.pllId === 'Aa' && r.isStarred === false));
ok(list(deleted) === null, 'a preset deleted later stays deleted');
ok(list([]) === null, 'an empty list (all deleted) stays empty');
const ownOnly = [addedTo(moved, record('Ua', "R U' R U R U R U' R' U' R2"))];
ok(ownOnly[0].v === PRESETS_LISTED && list(ownOnly) === null, 'an algorithm added later is marked, so the list stays listed');
ok(addedTo(old, record('Ua', "R U R'")).v === undefined, 'one added to a list from before is not (its presets are still to come)');

// --- Keys: spacing, brackets, U2' and the AUF in the moves or beside them.
ok(algorithmKey('U2', "M2' U M U2 M' U M2'") === algorithmKey('U0', "U2'  M2' U M U2 M' U M2'"), 'the AUF beside or in the moves');
ok(algorithmKey('U0', "(R U2 R') (R' F R F')") === algorithmKey('U0', "R U2 R' R' F R F'"), 'brackets aside');
ok(algorithmKey('U0', "R U R'") !== algorithmKey('U', "R U R'"), 'another AUF is another algorithm');

// --- Every F2L preset solves its case as shown (the first two layers and the centres).
const kpuzzle = await cube3x3x3.kpuzzle();
const solved = kpuzzle.defaultPattern();
const f2lSolved = (pattern: typeof solved) => {
  const a = pattern.patternData, b = solved.patternData;
  const same = (orbit: string, from: number, to: number) => {
    for (let i = from; i < to; i++) {
      if (a[orbit].pieces[i] !== b[orbit].pieces[i] || a[orbit].orientation[i] !== b[orbit].orientation[i]) return false;
    }
    return true;
  };
  return same('CORNERS', 4, 8) && same('EDGES', 4, 12) && a.CENTERS.pieces.every((p, i) => p === b.CENTERS.pieces[i]);
};
for (const def of ALL_F2LS) {
  const presets = F2L_PRESET_ALGORITHMS[def.id];
  ok(new Set(presets).size === presets.length, `${def.id}: no preset twice`);
  for (const alg of presets) {
    ok(f2lSolved(solved.applyAlg(def.setupAlg).applyAlg(rotationNeutral(alg))), `${def.id} ${alg}: solves the case`);
  }
}


// --- Every PLL preset is that PLL: from the case as its definition draws it,
// the AUF and the moves solve the cube (a last U turn allowed). The first is
// the default star. Corners 0=UBL 1=UBR 2=UFR 3=UFL and edges 0=UB 1=UR 2=UF
// 3=UL are cubing.js's UBL URB UFR ULF and UB UR UF UL.
const LL = [2, 1, 0, 3];
for (const id of PLL_IDS) {
  const { cornerAt, edgeAt } = getPllPermutation(id);
  const data = structuredClone(solved.patternData);
  for (let i = 0; i < 4; i++) {
    data.CORNERS.pieces[LL[i]] = LL[cornerAt[i]];
    data.EDGES.pieces[LL[i]] = LL[edgeAt[i]];
  }
  const shown = JSON.stringify(data);
  PRESET_ALGORITHMS[id].forEach((alg, i) => {
    const { auf, rest } = splitAuf(alg);
    // The list draws the case from the starred algorithm (its inverse), so any
    // U turn before it shows the same case from another side.
    const solves = AUFS.some((before) => AUFS.some((after) => {
      const turn = (a: string) => (a === 'U0' ? '' : a);
      const drawn = solved.applyAlg(turn(before)).applyAlg(invertAlg(rotationNeutral(prefixAuf(auf, rest)))).applyAlg(turn(after));
      return JSON.stringify(drawn.patternData) === shown;
    }));
    ok(solves, `${id}: ${i === 0 ? 'the default star' : 'the preset'} ${alg} solves the case`);
  });
}
for (const def of ALL_F2LS) {
  ok(def.primaryAlg === F2L_PRESET_ALGORITHMS[def.id][0], `${def.id}: the definition's algorithm is the default star`);
}

// --- A star nobody chose moves to the default star; one chosen stays.
const star = (records: AlgorithmRecord[]) => {
  const next = starDefaultPresets(records, options);
  return next ?? records;
};
const starredKey = (records: AlgorithmRecord[], id: PllId) => {
  const r = records.find((x) => x.pllId === id && x.isStarred)!;
  return algorithmKey(r.auf, r.algorithm);
};
const defaultKey = (id: PllId) => { const { auf, rest } = splitAuf(PRESET_ALGORITHMS[id][0]); return algorithmKey(auf, rest); };
ok(starDefaultPresets(fresh, options) === null, 'a first visit already stars the default');
// A list as an earlier version made it: every preset, with another one (the
// second) listed first and so starred, untouched except where noted.
const earlier = enforceStarInvariant(PLL_IDS.flatMap((id) => {
  const [first, second, ...others] = PRESET_ALGORITHMS[id];
  return [second, first, ...others].map((alg) => record(id, alg, { v: PRESETS_LISTED, createdAt: 'then', updatedAt: 'then' }));
}));
const practiced = earlier.map((r) => (r.pllId === 'Na' && r.isStarred ? { ...r, times, updatedAt: 'later' } : r));
const chosen = (() => {
  // Jb: starred by hand (both records stamped).
  const jb = practiced.filter((r) => r.pllId === 'Jb');
  return practiced.map((r) => (r.pllId !== 'Jb' ? r : r.id === jb[2].id ? { ...r, isStarred: true, updatedAt: 'later' }
    : r.isStarred ? { ...r, isStarred: false, updatedAt: 'later' } : r));
})();
const own = [...chosen.filter((r) => r.pllId !== 'V'), record('V', "R U R' U' R U R'", { isStarred: true, createdAt: 'then', updatedAt: 'then' }),
  ...chosen.filter((r) => r.pllId === 'V').map((r) => ({ ...r, isStarred: false }))];
const restarred = star(own);
for (const id of PLL_IDS) ok(restarred.filter((r) => r.pllId === id && r.isStarred).length === 1, `${id}: one star after the move`);
ok(starredKey(restarred, 'Y') === defaultKey('Y') && starredKey(own, 'Y') !== defaultKey('Y'), 'Y, never chosen: the star moves to the default');
ok(starredKey(restarred, 'Ua') === defaultKey('Ua') && starredKey(own, 'Ua') === algorithmKey('U0', "R U R' U R' U' R2 U' R' U R' U R"),
  'Ua, never chosen: the star moves from its R/U default to the M one');
for (const id of ['Ua', 'Ub', 'Z', 'H'] as const) ok(/\bM/.test(PRESET_ALGORITHMS[id][0]), `${id}: the default star turns M`);
ok(starredKey(restarred, 'Na') === starredKey(own, 'Na') && starredKey(own, 'Na') !== defaultKey('Na'), 'Na, practiced: the star stays');
ok(starredKey(restarred, 'Jb') === starredKey(own, 'Jb'), 'Jb, starred by hand: the star stays');
ok(starredKey(restarred, 'V') === starredKey(own, 'V'), 'V, an algorithm of their own starred: the star stays');
ok(restarred.every((r, i) => r.id === own[i].id && r.times === own[i].times && r.updatedAt === own[i].updatedAt), 'nothing else changes');
ok(starDefaultPresets(restarred, options) === null, 'moved once only');
const withoutDefault = own.filter((r) => !(r.pllId === 'Y' && algorithmKey(r.auf, r.algorithm) === defaultKey('Y')));
ok(starredKey(star(withoutDefault), 'Y') === starredKey(own, 'Y'), 'Y with its default deleted: the star stays');

const typed = 'x R2 F R F\u2019 R U2 r\u2019 U r U2 x\u2019';
assert.throws(() => parseAlg(typed), 'curled primes are not moves');
ok(straightPrimes(typed) === "x R2 F R F' R U2 r' U r U2 x'" && parseAlg(straightPrimes(typed)).length === 12, 'curled primes are straightened');
ok(algorithmKey('U0', typed) === algorithmKey('U0', straightPrimes(typed)), 'and it is the same algorithm');

console.log(`Verified ${checks} checks: presets listed on a first visit, once for a list from before, and every PLL and F2L preset solving its case, the default stars.`);
