// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-solve-link.mts
//
// A solve's share link (lib/solve/solve-link.ts): solves of every kind,
// timed by the developer cube's CFOP (machine-paced and human-like) and by
// hand, written to a link and read back as the record they came from (turn
// times to 10 ms); the link's length by turns; and broken, cut, padded,
// oversized and other versions' data refused quickly without throwing.
import assert from 'node:assert/strict';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { applyTurn, FACES, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, CUBE_COLOURS, fitsTop, turnedDown, type ColourHolding, type CubeColour } from '@/lib/smart-cube/holding';
import { cubeSolveTurn, startCubeSolve } from '@/lib/smart-cube/solve-session';
import { generateModeScramble, scrambleCrossFace } from '@/lib/solve/mode-scramble';
import { modeCubeSolve, modeHandSolve, modeMoveCount, modeRecordStages, recordReplay } from '@/lib/solve/mode-record';
import { scrambleState } from '@/lib/solve/scramble';
import { modeGoal } from '@/lib/solve/solve-goal';
import type { SolveMode } from '@/lib/solve/solve-modes';
import { decodeSolveLink, encodeSolveLink, SOLVE_LINK_MAX, solveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { HUMAN_LEVELS, paceSolution, solveCfop, type HumanLevel } from '@/lib/solver/cfop-solver';
import { PACE_PRESETS } from '@/lib/test-cube-pace-store';

/** A repeatable source of numbers in [0, 1) (mulberry32). */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = seeded(20261203);
const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
const HOLDINGS: ColourHolding[] = CUBE_COLOURS.flatMap((top) => CUBE_COLOURS.filter((front) => fitsTop(top, front)).map((front) => ({ top, front })));
const OLL = Object.values(OLL_PRESET_ALGORITHMS);
const PLL = Object.values(PRESET_ALGORITHMS);
const PACES = Object.values(PACE_PRESETS);

/** A cube solve of `mode` as the developer cube makes one: scrambled, solved by CFOP at a pace, recorded where the goal is reached. */
function cubeSolve(mode: SolveMode, human: HumanLevel): SolveRecord {
  for (;;) {
    const scrambleHolding = pick(HOLDINGS);
    const frame = colourFrame(scrambleHolding)!;
    const cross: CubeColour = mode === 'cfop' || mode === 'cross' ? pick(CUBE_COLOURS) : pick(['white', 'yellow'] as const);
    const scramble = generateModeScramble(mode, scrambleCrossFace(scrambleHolding, cross) ?? 'U', random);
    const start = scrambleState(scramble, frame);
    const solution = solveCfop(start, { cross: colourFace(cross), frame: turnedDown(frame, cross).frame, until: 'solved', oll: OLL, pll: PLL, human, random });
    if (!solution) continue;
    const paced = paceSolution(start, solution, pick(PACES), random, human);
    let session = startCubeSolve(scramble, frame, start, modeGoal(mode, cross));
    let t = Math.round(100_000 + random() * 900_000);
    for (const { turn: [face, amount], waitMs } of paced) {
      if (session.phase === 'done') break;
      t += waitMs;
      session = cubeSolveTurn(session, { face, amount, cubeTime: t, state: applyTurn(session.state, face, amount) }).session;
    }
    if (session.phase !== 'done' || session.turns.length === 0) continue;
    return modeCubeSolve(mode, {
      scramble, scrambleHolding, cross, start, turns: session.turns,
      ...(random() < 0.7 ? { inspectionMs: Math.round(3000 + random() * 12_000) } : {}),
      ...(random() < 0.1 ? { penalty: pick(['plus2', 'dnf'] as const) } : {}),
    });
  }
}

function handSolve(mode: SolveMode): SolveRecord {
  const scramble = generateModeScramble(mode, 'U', random);
  const extra = {
    ...(random() < 0.5 ? { inspectionMs: Math.round(random() * 17_000) } : {}),
    ...(random() < 0.3 ? { penalty: pick(['plus2', 'dnf'] as const) } : {}),
  };
  return modeHandSolve(mode, scramble, Math.round(2000 + random() * 60_000), extra);
}

/** The record read back from its link is the one written, but for the id, date and star, and turn times to 10 ms. */
function sameSolve(a: SolveRecord, b: SolveRecord) {
  const strip = (record: SolveRecord) => {
    const rest: Partial<SolveRecord> = { ...record, turns: record.turns?.map(({ face, amount }) => ({ face, amount, t: 0 })) };
    delete rest.id;
    delete rest.recordedAt;
    delete rest.favorite;
    delete rest.moveCount;
    if (!rest.turns) delete rest.turns;
    return rest;
  };
  assert.deepEqual(strip(b), strip(a));
  a.turns?.forEach((turn, i) => assert.ok(Math.abs(b.turns![i].t - turn.t) <= 5, `turn ${i} time ${turn.t} → ${b.turns![i].t}`));
  // The screens' readings agree: the stages, the moves, a replay to step through.
  assert.equal(modeMoveCount(b), modeMoveCount(a));
  const [sa, sb] = [modeRecordStages(a), modeRecordStages(b)];
  assert.deepEqual(sb?.map((s) => [s.stage, s.moves, s.skipped, s.notation]), sa?.map((s) => [s.stage, s.moves, s.skipped, s.notation]));
  sa?.forEach((s, i) => assert.ok(Math.abs(sb![i].ms - s.ms) <= 10, `${s.stage} ${s.ms} → ${sb![i].ms}`));
  assert.equal(!!recordReplay(b), !!recordReplay(a));
}

// --- Round trips

const MODES: SolveMode[] = ['cfop', 'cross', 'f2l', 'll'];
const lengths: { mode: SolveMode; turns: number; chars: number; human: string }[] = [];
let example = '';
for (const mode of MODES) {
  for (const human of HUMAN_LEVELS) {
    for (let i = 0; i < (mode === 'cfop' ? 8 : 4); i++) {
      const record = cubeSolve(mode, human);
      const data = encodeSolveLink(record);
      assert.ok(data, `${mode} ${human}: a link`);
      const back = decodeSolveLink(data);
      assert.ok(back, `${mode} ${human}: read back`);
      sameSolve(record, back);
      // Written again from what was read, it is the same link.
      assert.equal(encodeSolveLink(back), data);
      lengths.push({ mode, turns: record.turns!.length, chars: data.length, human });
      if (mode === 'cfop' && human === 'mild' && !example) example = solveLink(record, 'https://cfop.app')!;
    }
  }
  for (let i = 0; i < 12; i++) {
    const record = handSolve(mode);
    const data = encodeSolveLink(record)!;
    const back = decodeSolveLink(data);
    assert.ok(back, `${mode} hand: read back`);
    sameSolve(record, back);
    lengths.push({ mode, turns: 0, chars: data.length, human: 'hand' });
  }
}
// An older record's holding by name, and a scramble that is not face moves alone, are written too.
{
  const record = { ...handSolve('cfop'), scramble: "R U R' U' r M' x2 y" };
  const back = decodeSolveLink(encodeSolveLink(record));
  assert.equal(back?.scramble, record.scramble);
  const cube = cubeSolve('cfop', 'off');
  const named = { ...cube, holding: 'white-green' as const };
  delete (named as Partial<SolveRecord>).scrambleHolding;
  const data = encodeSolveLink(named);
  if (data) assert.equal(decodeSolveLink(data)?.holding, 'white-green');
}

// Long solves: wasted turns first (a person lost), then the developer cube's CFOP, at 80-400 ms a turn.
for (const target of [150, 200]) {
  for (;;) {
    const scrambleHolding = pick(HOLDINGS);
    const frame = colourFrame(scrambleHolding)!;
    const scramble = generateModeScramble('cfop', 'U', random);
    const scrambled = scrambleState(scramble, frame);
    let state = scrambled;
    const turns: { face: Face; amount: 1 | 3; cubeTime: number; state: CubeState }[] = [];
    let t = 50_000;
    const turn = (face: Face, amount: 1 | 3) => {
      t += Math.round(80 + random() * 320);
      state = applyTurn(state, face, amount);
      turns.push({ face, amount, cubeTime: t, state });
    };
    const solution = (() => {
      for (let i = 0; i < target - 70; i++) turn(pick(FACES), pick([1, 3] as const));
      return solveCfop(state, { cross: 'D', frame: turnedDown(frame, 'yellow').frame, until: 'solved', oll: OLL, pll: PLL, random });
    })();
    if (!solution) continue;
    for (const stage of solution.stages) for (const [face, amount] of stage.turns) turn(face, amount);
    const record = modeCubeSolve('cfop', { scramble, scrambleHolding, start: scrambled, turns });
    const data = encodeSolveLink(record);
    if (!data) continue;
    sameSolve(record, decodeSolveLink(data)!);
    lengths.push({ mode: 'cfop', turns: record.turns!.length, chars: data.length, human: 'long' });
    break;
  }
}

console.log('Link lengths (characters of d):');
for (const mode of MODES) {
  for (const human of ['hand', ...HUMAN_LEVELS, 'long']) {
    const rows = lengths.filter((l) => l.mode === mode && l.human === human);
    if (!rows.length) continue;
    const text = rows.map((r) => (r.turns ? `${r.turns}t ${r.chars}` : `${r.chars}`)).join(', ');
    console.log(`  ${mode} ${human}: ${text}`);
  }
}
const cube = lengths.filter((l) => l.turns > 0);
const perTurn = cube.reduce((sum, l) => sum + l.chars, 0) / cube.reduce((sum, l) => sum + l.turns, 0);
console.log(`  about ${perTurn.toFixed(2)} characters a turn overall`);
console.log(`Example: ${example}`);

// --- Data that is not a solve

const good = encodeSolveLink(cubeSolve('cfop', 'strong'))!;
const refused = (data: string) => {
  const start = performance.now();
  const record = decodeSolveLink(data);
  const ms = performance.now() - start;
  assert.ok(ms < 200, `read in ${ms.toFixed(0)} ms`);
  return record === null;
};
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const randomText = (n: number) => Array.from({ length: n }, () => pick([...ALPHABET])).join('');
assert.ok(refused(''), 'empty');
assert.ok(refused('A'), 'one character');
assert.ok(refused('AQ'), 'a version and nothing else');
assert.ok(refused(good + '!'), 'a character outside base64url');
assert.ok(refused(good + 'AAAA'), 'padded with zeros');
assert.ok(refused('Ag' + good.slice(2)), 'version 2');
assert.ok(refused('AA' + good.slice(2)), 'version 0');
assert.ok(refused('A'.repeat(SOLVE_LINK_MAX + 1)), 'too long');
assert.ok(refused('_'.repeat(SOLVE_LINK_MAX)), 'all ones');
let cut = 0;
for (let n = 1; n < good.length; n++) if (refused(good.slice(0, n))) cut++;
console.log(`Cut short: ${cut} of ${good.length - 1} refused (the rest read as other solves that hold together)`);
let flipped = 0;
let flips = 0;
for (let i = 0; i < 3000; i++) {
  const at = Math.floor(random() * good.length);
  const changed = good.slice(0, at) + pick([...ALPHABET].filter((c) => c !== good[at])) + good.slice(at + 1);
  const record = (() => {
    const start = performance.now();
    const r = decodeSolveLink(changed);
    assert.ok(performance.now() - start < 200);
    return r;
  })();
  flips++;
  if (!record) flipped++;
}
console.log(`One character changed: ${flipped} of ${flips} refused`);
let noise = 0;
for (let i = 0; i < 5000; i++) if (refused(randomText(1 + Math.floor(random() * 600)))) noise++;
console.log(`Random data: ${noise} of 5000 refused`);
assert.ok(noise >= 4990, 'random data is refused');
// Many turns: the longest data reads in time.
{
  const start = performance.now();
  decodeSolveLink('AW' + randomText(SOLVE_LINK_MAX - 2));
  assert.ok(performance.now() - start < 200);
}
console.log('solve link: ok');
