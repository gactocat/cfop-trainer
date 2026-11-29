// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-algorithm-presets.mts
//
// Every case's preset algorithms are listed: all of them on a first visit,
// once the ones an earlier list lacks (it keeps its own algorithms, edits,
// star and times), and never again after that. Every F2L preset solves its
// case as shown.
import assert from 'node:assert/strict';
import { cube3x3x3 } from 'cubing/puzzles';
import { ALL_F2LS } from '@/data/f2l-definitions';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { addedTo, algorithmKey, listPresets, PRESETS_LISTED } from '@/lib/algorithm-presets';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { rotationNeutral } from '@/lib/cube-rotation';
import { enforceStarInvariant } from '@/lib/storage';
import { PLL_IDS, type AlgorithmRecord, type PllId } from '@/types/pll';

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

console.log(`Verified ${checks} checks: presets listed on a first visit, once for a list from before, and every F2L preset solving its case.`);
