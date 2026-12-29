// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-practice-setup.mts
//
// Practice setups computed by the two-phase solver (lib/solve/practice-setup.ts):
// checked on cubing.js's cube model, apart from the app's own, against the
// plain setup (the algorithm's inverse) for each AUF offset: the same state
// for PLL, the same orientation and first two layers for OLL, the same first
// two layers for F2L. Face turns only, no longer than a solve's scramble.
//
// Random practice's setups, asked for as the page asks (findPracticeSetup): a
// case gets none of its last ten again, with other cases between, after a
// reload, where nothing can be stored, on a slow device, and when every short
// one was among them. Every PLL and some OLL and F2L cases are asked for six;
// --all takes every case, --draws=<n> that many of each, and --part=<k>/<n>
// the k-th share of the cases.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cube3x3x3 } from 'cubing/puzzles';
import type { KPattern } from 'cubing/kpuzzle';
import { F2L_DEFINITIONS } from '@/data/f2l-definitions';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { buildF2LSetup, seededRandom } from '@/lib/f2l-scramble';
import { splitF2LAuf } from '@/lib/f2l-auf';
import { buildPracticeSetup } from '@/lib/last-layer-setup';
import { computePracticeSetup, PRACTICE_SETUP_MAX_MOVES, type PracticeSetupKind } from '@/lib/solve/practice-setup';
import { findPracticeSetup } from '@/lib/solve/scramble-client';
import { AUFS } from '@/types/pll';

// The page's storage; `blocked` as in a browser that keeps nothing.
const storage = { kept: new Map<string, string>(), blocked: false };
const open = () => { if (storage.blocked) throw new Error('storage is blocked'); return storage.kept; };
Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
  getItem: (key: string) => open().get(key) ?? null,
  setItem: (key: string, value: string) => { open().set(key, value); },
} } });
interface Case { kind: PracticeSetupKind; caseId: string; setup: string }
const draw = ({ kind, caseId, setup }: Case) => findPracticeSetup({ kind, caseId, setup, noise: true });
// The page loaded anew is this script in a new process, given what was stored: it says the next setup and what is stored then.
if (process.argv[2] === '--reloaded') {
  const [stored, one] = JSON.parse(process.argv[3]) as [[string, string][], Case];
  storage.kept = new Map(stored);
  const setup = await draw(one);
  console.log(JSON.stringify([setup, [...storage.kept]]));
  process.exit();
}

const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
let checks = 0;
const ok = (condition: boolean, message: string) => { assert.ok(condition, message); checks++; };

// cubing.js lists the U layer's pieces first in each orbit.
const LL = 4;
function sameCase(kind: PracticeSetupKind, a: KPattern, b: KPattern): boolean {
  if (a.patternData.CENTERS.pieces.some((p, i) => p !== b.patternData.CENTERS.pieces[i])) return false;
  return (['CORNERS', 'EDGES'] as const).every((orbit) => {
    const x = a.patternData[orbit];
    const y = b.patternData[orbit];
    return x.pieces.every((piece, i) => {
      if (kind === 'pll') return piece === y.pieces[i] && x.orientation[i] === y.orientation[i];
      if (kind === 'oll') return (i < LL || piece === y.pieces[i]) && x.orientation[i] === y.orientation[i];
      // F2L: a first-two-layer piece where it was, the right way round; any last-layer piece in a last-layer piece's place.
      return y.pieces[i] < LL ? piece < LL : piece === y.pieces[i] && x.orientation[i] === y.orientation[i];
    });
  });
}

const FACE_TURN = /^[URFDLB]['2]?$/;
const lengths: Record<string, number[]> = {};
let slowest = 0;

function legal(kind: PracticeSetupKind, setup: string | null, target: KPattern, label: string): string[] {
  ok(setup !== null, `${label}: a setup`);
  const tokens = setup!.split(' ').filter(Boolean);
  ok(tokens.every((t) => FACE_TURN.test(t)), `${label}: face turns only (${setup})`);
  ok(tokens.length <= PRACTICE_SETUP_MAX_MOVES, `${label}: at most ${PRACTICE_SETUP_MAX_MOVES} moves (${setup})`);
  ok(sameCase(kind, solved.applyAlg(setup!), target), `${label}: ${setup} makes the case`);
  return tokens;
}

function check(kind: PracticeSetupKind, plain: string, label: string) {
  const target = solved.applyAlg(plain);
  for (const noise of [false, true]) {
    const started = performance.now();
    const setup = computePracticeSetup({ kind, setup: plain, noise });
    slowest = Math.max(slowest, performance.now() - started);
    const tokens = legal(kind, setup, target, `${label}, ${noise ? 'noisy' : 'exact'} setup of ${plain}`);
    // Without noise the exact state, whatever the kind.
    if (!noise) ok(sameCase('pll', solved.applyAlg(setup!), target), `${label}: exact state`);
    (lengths[`${kind}${noise ? ' random' : ''}`] ??= []).push(tokens.length);
  }
}

// Sample cases: a few of each kind, every AUF offset.
const PLLS = ['H', 'Z', 'Ua', 'Ub', 'T', 'Na', 'E', 'V'];
for (const id of PLLS) {
  const preset = PRESET_ALGORITHMS[id as keyof typeof PRESET_ALGORITHMS][0];
  const { auf, rest: algorithm } = splitAuf(preset);
  for (const offset of AUFS) check('pll', buildPracticeSetup({ algorithm, auf }, offset).scramble, `PLL ${id} ${preset} ${offset}`);
}
const OLLS = ['OLL-1', 'OLL-21', 'OLL-27', 'OLL-33', 'OLL-45', 'OLL-57'];
for (const id of OLLS) {
  for (const preset of OLL_PRESET_ALGORITHMS[id as keyof typeof OLL_PRESET_ALGORITHMS].slice(0, 3)) {
    const { auf, rest: algorithm } = splitAuf(preset);
    for (const offset of AUFS) check('oll', buildPracticeSetup({ algorithm, auf }, offset).scramble, `${id} ${preset} ${offset}`);
  }
}
const F2LS = ['F2L-1', 'F2L-3', 'F2L-10', 'F2L-25', 'F2L-37', 'F2L-41'];
for (const id of F2LS) {
  for (const preset of F2L_PRESET_ALGORITHMS[id as keyof typeof F2L_PRESET_ALGORITHMS].slice(0, 3)) {
    const { auf, rest: body } = splitF2LAuf(preset);
    for (const start of ['in-algorithm', 'pre-applied', 'random'] as const) {
      const plain = buildF2LSetup(id as never, { auf, body }, start, seededRandom(7)).scramble;
      check('f2l', plain, `${id} ${preset} ${start}`);
    }
  }
}

// Random practice.
const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1];
const plainLast = (id: string, preset: string, kind: 'pll' | 'oll'): Case => {
  const { auf, rest: algorithm } = splitAuf(preset);
  return { kind, caseId: id, setup: buildPracticeSetup({ algorithm, auf }, 'U0').scramble };
};
const every: Case[] = [
  ...Object.entries(PRESET_ALGORITHMS).map(([id, [preset]]) => plainLast(id, preset, 'pll')),
  ...Object.entries(OLL_PRESET_ALGORITHMS).map(([id, [preset]]) => plainLast(id, preset, 'oll')),
  ...Object.entries(F2L_DEFINITIONS).map(([id, { primaryAlg }]): Case => {
    const { auf, rest: body } = splitF2LAuf(primaryAlg);
    return { kind: 'f2l', caseId: id, setup: buildF2LSetup(id as never, { auf, body }, 'in-algorithm').scramble };
  }),
];
/** A setup as one reads it: opposite faces in a row turn at once, so L R and R L are the same. */
const read = (setup: string) => {
  const words = setup.split(' ');
  const axis = (word: string) => 'UDRLFB'.indexOf(word[0]) >> 1;
  for (let i = 1; i < words.length; i++) if (axis(words[i]) === axis(words[i - 1]) && words[i] < words[i - 1]) [words[i - 1], words[i]] = [words[i], words[i - 1]];
  return words.join(' ');
};
const LAST = 10;
const given = new Map<string, string[]>();
/** The case's next setup is legal, and none of its last ten. */
function next(one: Case, setup: string | null, label: string) {
  const tokens = legal(one.kind, setup, solved.applyAlg(one.setup), `${one.caseId}, ${label}`);
  const before = given.get(one.caseId) ?? [];
  const again = before.slice(-LAST).toReversed().indexOf(read(setup!));
  ok(again === -1, `${one.caseId}, ${label}: ${setup} came ${again + 1} before`);
  given.set(one.caseId, [...before, read(setup!)]);
  (lengths[`${one.kind} drawn`] ??= []).push(tokens.length);
}
const [part, parts] = (option('part') ?? '1/1').split('/').map(Number);
const some = process.argv.includes('--all') ? every : every.filter(({ kind, caseId }) => kind === 'pll' || [...OLLS, ...F2LS].includes(caseId));
const cases = some.filter((_, i) => i % parts === part - 1);
for (let i = 0; i < Number(option('draws') ?? 6); i++) for (const one of cases) next(one, await draw(one), `setup ${i + 1}`);

const H = every.find(({ caseId }) => caseId === 'H')!;
const T = every.find(({ caseId }) => caseId === 'T')!;
const SUNE = every.find(({ caseId }) => caseId === 'OLL-27')!;
storage.blocked = true;
for (let i = 0; i < 12; i++) next(T, await draw(T), 'nothing can be stored');
storage.blocked = false;
for (let i = 0; i < 3; i++) next(T, await draw(T), 'stored again');
const script = fileURLToPath(import.meta.url);
for (const one of [H, SUNE]) for (let i = 0; i < 3; i++) {
  const said = execFileSync(process.execPath, ['--no-warnings', '--import', './scripts/register-src-alias.mjs', script, '--reloaded', JSON.stringify([[...storage.kept], one])], { encoding: 'utf8' });
  const [setup, stored] = JSON.parse(said) as [string, [string, string][]];
  next(one, setup, 'after a reload');
  storage.kept = new Map(stored);
}

// A slow device: the search looks at the clock every 1024 positions, some 10 times a ms on a Mac. Here
// 2 ms pass between two looks (20 times slower), and for a PLL 11, more than one of its tries has.
const clock = Date.now;
let passed = 0;
for (const [one, ms] of [[H, 11], [SUNE, 2]] as const) {
  Date.now = () => clock() + (passed += ms);
  for (let i = 0; i < 12; i++) next(one, await draw(one), 'on a slow device');
}
Date.now = clock;

// Every short one of H's just given: there is always another, in reach of the 21 moves.
const spent = [...new Set(given.get('H'))];
for (let i = 0; i < 20; i++) {
  const setup = computePracticeSetup({ kind: 'pll', setup: H.setup, noise: true, avoid: spent });
  legal('pll', setup, solved.applyAlg(H.setup), 'H, many given');
  ok(!spent.includes(setup!), `H: ${setup}, not one of ${spent.length} given before`);
  spent.push(setup!);
}

for (const [kind, list] of Object.entries(lengths)) {
  const mean = list.reduce((a, b) => a + b, 0) / list.length;
  console.log(`${kind}: ${list.length} setups, mean ${mean.toFixed(1)} moves, longest ${Math.max(...list)}`);
}
console.log(`Slowest setup: ${slowest.toFixed(0)} ms (tables included).`);
console.log(`Verified ${checks} practice setup checks.`);
