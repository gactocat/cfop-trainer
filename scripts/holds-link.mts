// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/holds-link.mts <solve.json> [--origin https://cfop.app]
//
// A solve read from a video (its scramble, turns and holds; the input is
// described under "A solve from a video" in docs/solve.md) as a version 2
// share link, printed on its own line. What the app reads of it (each
// stage's moves) goes to stderr, to check it before the link is sent.
import { readFileSync } from 'node:fs';
import { applyTurn, FACES, SOLVED, stateEquals, type Face } from '@/lib/smart-cube/cube-state';
import { colourFrame, frameColours } from '@/lib/smart-cube/holding';
import { HOLD_MOVE_MS, parseHolding, parseHolds, type Hold } from '@/lib/smart-cube/holds';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { modeRecordStages, readModeRecord } from '@/lib/solve/mode-record';
import { cubeSolve, recordHoldPlan, type SolveRecord } from '@/lib/solve/solve-record';
import { solveLink } from '@/lib/solve/solve-link';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--origin');
const origin = (option('--origin') ?? 'https://cfop.app').replace(/\/$/, '');
const fail = (message: string): never => {
  console.error(`holds-link: ${message}`);
  process.exit(1);
};
if (!file) fail('usage: holds-link.mts <solve.json> [--origin https://cfop.app]');

const input = JSON.parse(readFileSync(file!, 'utf8')) as Record<string, unknown>;
if (typeof input.scramble !== 'string') fail('`scramble` must be a string');
const scramble = (input.scramble as string).trim().split(/\s+/).join(' ');
const scrambleHolding = input.scrambleHolding === undefined ? { top: 'white', front: 'green' } as const : parseHolding(input.scrambleHolding);
if (!scrambleHolding) fail('`scrambleHolding` must be a top and front colour beside it');

// Turns: a face, 1 (clockwise), 3 or -1 (counter-clockwise) or 2 (two quarters at once), and a time.
if (!Array.isArray(input.turns) || input.turns.length === 0) fail('`turns` must be a list of turns');
const turns: { face: Face; amount: 1 | 3; t: number }[] = [];
for (const [i, turn] of (input.turns as Record<string, unknown>[]).entries()) {
  const { face, amount, t } = turn ?? {};
  if (!FACES.includes(face as Face) || typeof t !== 'number' || !Number.isFinite(t)) fail(`turn ${i}: needs a face (U R F D L B) and a time`);
  const quarters = amount === 1 ? [1] : amount === 3 || amount === -1 ? [3] : amount === 2 ? [1, 1] : fail(`turn ${i}: amount must be 1, 3, -1 or 2`);
  for (const q of quarters) turns.push({ face: face as Face, amount: q as 1 | 3, t: t as number });
}
turns.sort((a, b) => a.t - b.t);
const holds = parseHolds(input.holds);
if (!holds) fail('`holds` must be a list of { t, holding: { top, front } }, times in order');

// The solve starts at its first turn (0 on its clock) and ends at the turn
// that solves the cube; later turns are left out.
const start = (() => {
  const plan = planSetup(scramble, colourFrame(scrambleHolding!)!);
  return plan ? applyPlan(SOLVED, plan) : fail('the scramble cannot be read');
})();
const t0 = turns[0].t;
let state = start;
const made: Parameters<typeof cubeSolve>[0]['turns'][number][] = [];
for (const turn of turns) {
  state = applyTurn(state, turn.face, turn.amount);
  made.push({ face: turn.face, amount: turn.amount, cubeTime: Math.round(turn.t - t0), state });
  if (stateEquals(state, SOLVED)) break;
}
if (made.length < turns.length) console.error(`holds-link: the cube is solved after turn ${made.length - 1}; the ${turns.length - made.length} after it are left out`);
if (!stateEquals(state, SOLVED)) console.error('holds-link: the turns do not solve the cube from the scramble; the link keeps the stages reached');

// How it was held from just before the first turn (a change that close may
// be the first move's, a wide turn's), then each change after.
const from = t0 - HOLD_MOVE_MS;
let first = holds![0];
const changes: Hold[] = [];
for (const hold of holds!.slice(1)) {
  if (hold.t <= from) first = hold;
  else changes.push({ t: Math.round(hold.t - t0), holding: hold.holding });
}
const shifted: Hold[] = [{ t: Math.min(0, changes[0]?.t ?? 0), holding: first.holding }, ...changes];

const solve = cubeSolve({ scramble, scrambleHolding: scrambleHolding!, start, turns: made });
const record: SolveRecord = { ...solve, holds: shifted };
const plan = recordHoldPlan(record);
if (plan) record.holding = frameColours(plan.frames[0]);
const link = solveLink(record, origin);
if (!link) fail('the solve cannot be written as a link (its turns do not replay to its stages)');
for (const stage of modeRecordStages(record) ?? []) console.error(`${stage.stage.padEnd(5)} ${String(stage.moves).padStart(3)}  ${stage.notation}`);
console.error(`cross ${readModeRecord(record)?.split.cross}, ${record.turns!.length} turns, ${shifted.length - 1} changes of holding, ${link!.length} characters`);
console.log(link);
