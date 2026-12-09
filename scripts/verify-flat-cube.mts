// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-flat-cube.mts
//
// The flat drawing's cube (lib/flat-cube.ts, which draws the lists' cases)
// reads every preset algorithm as cubing.js does, groups and amounts
// included, and turns the cube right: each case's setup and its solution
// leave the cube solved (held any way), in both AUF displays and every AUF,
// and each F2L preset solves the first two layers.
import assert from 'node:assert/strict';
import { Alg, Move } from 'cubing/alg';
import { F2L_DEFINITIONS } from '@/data/f2l-definitions';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { buildLastLayerSetup } from '@/lib/last-layer-setup';
import { apply, parseAlg, solved, type Face } from '@/lib/flat-cube';
import { AUFS } from '@/types/pll';

let checks = 0;

// As cubing.js expands it: one move after another, wide moves as lower case.
function cubingMoves(alg: string): string[] {
  const out: string[] = [];
  for (const node of new Alg(alg).experimentalExpand()) {
    const move = node.as(Move);
    assert.ok(move, `${alg}: ${node.toString()} is not a move`);
    const family = move.family.endsWith('w') ? move.family[0].toLowerCase() : move.family;
    out.push(`${family}${(((move.amount % 4) + 4) % 4)}`);
  }
  return out;
}

function checkParse(alg: string) {
  const ours = parseAlg(alg).map((m) => `${m.letter}${(((m.turns % 4) + 4) % 4)}`);
  assert.deepEqual(ours, cubingMoves(alg), `read as cubing.js does: ${alg}`);
  checks++;
}

function checkSolved(setup: string, solution: string, what: string) {
  checkParse(setup);
  checkParse(solution);
  const state = apply(apply(solved(), setup), solution);
  // Solved, held any way (a setup may end with a rotation): each side one colour.
  const sides = new Map<string, Set<Face>>();
  for (const s of state) sides.set(s.normal.join(','), (sides.get(s.normal.join(',')) ?? new Set()).add(s.face));
  assert.ok([...sides.values()].every((faces) => faces.size === 1), `${what}: not solved by ${solution} after ${setup}`);
  checks++;
}

const lastLayer: [string, Record<string, readonly string[]>][] = [['PLL', PRESET_ALGORITHMS], ['OLL', OLL_PRESET_ALGORITHMS]];
for (const [kind, presets] of lastLayer) {
  for (const [id, algs] of Object.entries(presets)) {
    for (const preset of algs) {
      const { auf, rest } = splitAuf(preset);
      for (const display of ['cube', 'prefix'] as const) for (const offset of AUFS) {
        const setup = buildLastLayerSetup({ algorithm: rest, auf }, display, offset);
        checkSolved(setup.scramble, setup.solution, `${kind} ${id} (${display}, ${offset})`);
      }
    }
  }
}

// F2L: the case as its list shows it, solved but for the last layer.
for (const [id, algs] of Object.entries(F2L_PRESET_ALGORITHMS)) {
  const { setupAlg } = F2L_DEFINITIONS[id as keyof typeof F2L_DEFINITIONS];
  checkParse(setupAlg);
  for (const preset of algs) {
    checkParse(preset);
    const state = apply(apply(solved(), setupAlg), preset);
    // Held any way about the vertical: the two layers below the top each side's one colour, the top's pieces all the last layer's.
    const sides = new Map<string, Set<Face>>();
    for (const s of state) if (s.pos[1] < 1) sides.set(s.normal.join(','), (sides.get(s.normal.join(',')) ?? new Set()).add(s.face));
    const good = () => [...sides.values()].every((faces) => faces.size === 1) && state.every((s) => s.ll === (s.pos[1] === 1));
    assert.ok(good(), `F2L ${id}: ${preset} leaves the first two layers unsolved`);
    checks++;
  }
}

console.log(`flat cube: ${checks} checks passed`);
