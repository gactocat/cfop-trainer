// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-prepare-result.mts
//
// What a solve's first result works out, made ahead on the scramble screen
// (lib/solve/result-work.ts, lib/prepare-result.ts):
//
// - The first result finds it all: counted by the algorithms and scrambles it
//   plans (planSetup), in a process of its own for each way, as it is made
//   once while the app is open. Made ahead, left off anywhere on the way, or
//   not begun, it says the same.
// - Older solves changed after the preparing (a new one, one deleted, +2,
//   DNF, a star, another device's change, another account) are judged as they
//   are now, only the changed ones read again.
// - When it runs, on a clock of this script's own: after a quiet moment, the
//   cube drawn, in short pieces; a turn in the middle stops it until the
//   solve and its result are over, a press until it is quiet again.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { register } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SolveRecord } from '@/lib/solve/solve-record';

// planSetup counted: what naming a case or reading a solve plans anew.
const guide = new URL('../src/lib/smart-cube/setup-guide.ts', import.meta.url).href;
const counting = `data:text/javascript,${encodeURIComponent(`
  import { planSetup as real } from '${guide}?real';
  export * from '${guide}?real';
  export const planSetup = (...args) => { globalThis.plans = (globalThis.plans ?? 0) + 1; return real(...args); };
`)}`;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if (specifier === '@/lib/smart-cube/setup-guide') return { url: ${JSON.stringify(counting)}, shortCircuit: true };
    return next(specifier, context);
  }
`)}`);
const plans = () => (globalThis as { plans?: number }).plans ?? 0;

const { evaluateSolve, readForEvaluation } = await import('@/lib/solve/solve-evaluation');
const { modeMoveCount } = await import('@/lib/solve/mode-record');
const { recordStageCases } = await import('@/lib/solve/stage-case');
const { recordLastLayer } = await import('@/lib/solve/stage-algorithm');
const { resultWork, resultWorkLeft } = await import('@/lib/solve/result-work');

type Fixtures = { cfop: SolveRecord[]; cross: SolveRecord[] };
const INTL = 'ja-JP';
const needs = (history: readonly SolveRecord[], mode: 'cfop' | 'cross' | 'f2l' | 'll' = 'cfop') => ({ mode, history, intl: INTL });
/** Do `steps` of the work (all without), and how many there were. */
function prepare(history: readonly SolveRecord[], steps = Infinity, mode: 'cfop' | 'cross' | 'f2l' | 'll' = 'cfop'): number {
  const work = resultWork(needs(history, mode));
  let done = 0;
  while (done < steps && !work.next().done) done++;
  return done;
}

const [, , as, file, count] = process.argv;
if (as === '--first-result') {
  // The first result of an app just opened, after `count` steps made ahead.
  const { cfop } = JSON.parse(readFileSync(file, 'utf8')) as Fixtures;
  const [solve, ...history] = cfop;
  const steps = prepare(history, Number(count));
  const before = plans();
  const cases = recordStageCases(solve);
  const named = plans() - before;
  const evaluation = evaluateSolve(history, solve);
  const judged = plans() - before - named;
  console.log(JSON.stringify({ steps, named, judged, answer: { cases, evaluation, lastLayer: recordLastLayer(solve) } }));
  process.exit(0);
}

let checks = 0;
const check = (what: string, ok: unknown, detail: unknown = '') => { assert.ok(ok, `${what}${detail === '' ? '' : `: ${JSON.stringify(detail)}`}`); checks++; };

const { evaluationFixtures } = await import('./evaluation-solves.mjs');
const fixtures = evaluationFixtures();
{
  const dir = mkdtempSync(join(tmpdir(), 'prepare-result-'));
  const path = join(dir, 'solves.json');
  writeFileSync(path, JSON.stringify(fixtures));
  const first = (steps: number) => JSON.parse(execFileSync(process.execPath,
    ['--import', './scripts/register-src-alias.mjs', 'scripts/verify-prepare-result.mts', '--first-result', path, String(steps)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) as
    { steps: number; named: number; judged: number; answer: unknown };
  const cold = first(0);
  const ahead = first(1e9);
  check('nothing made ahead: the first result plans every algorithm and every older solve itself', cold.named > 500 && cold.judged >= fixtures.cfop.length - 1, cold);
  check('made ahead: it plans its own solve alone', ahead.named < 10 && ahead.judged < 3, { named: ahead.named, judged: ahead.judged });
  assert.deepEqual(ahead.answer, cold.answer, 'made ahead, the result says the same');
  checks++;
  // Left off in the middle of the algorithms, of the older solves, of the other crosses.
  for (const steps of [1, 200, 560, 1500]) {
    const half = first(steps);
    check(`left off after ${steps} steps: some of it is left to the result`, half.steps === steps && half.named + half.judged <= cold.named + cold.judged, half.named + half.judged);
    assert.deepEqual(half.answer, cold.answer, `left off after ${steps} steps, the result says the same`);
    checks++;
  }
  rmSync(dir, { recursive: true, force: true });
}

// --- Older solves changed after the preparing

const [solve, ...history] = fixtures.cfop;
const copy = <T,>(value: T): T => structuredClone(value);
let times = 0;
/** The judgement of copies under ids of their own, so nothing read before can answer for them. */
const afresh = (solves: readonly SolveRecord[]) => {
  times++;
  const own = (record: SolveRecord): SolveRecord => ({ ...copy(record), id: `${record.id} afresh ${times}` });
  return evaluateSolve(solves.map(own), own(solve));
};
check('nothing is left once it is made', prepare(history) > 0 && JSON.stringify(resultWorkLeft(needs(history))) === JSON.stringify({ date: false, crosses: [], solves: 0 }), resultWorkLeft(needs(history)));
check('... and nothing is made twice', prepare(history) === 0);
assert.deepEqual(evaluateSolve(history, solve), afresh(history), 'judged as prepared');

const fastest = history.reduce((a, b) => (b.ms < a.ms ? b : a));
const change = (id: string, made: (record: SolveRecord) => SolveRecord) => history.map((r) => (r.id === id ? made(r) : r));
const slower = (r: SolveRecord): SolveRecord => ({ ...r, ms: r.ms * 1.7, turns: r.turns!.map((turn) => ({ ...turn, t: turn.t * 1.7 })) });
const changes: [what: string, solves: SolveRecord[], read: number][] = [
  ['a new solve', [{ ...copy(solve), id: 'new', ms: 9000 }, ...history], 1],
  ['the fastest deleted', history.filter((r) => r.id !== fastest.id), 0],
  ['+2 on the fastest', change(fastest.id, (r) => ({ ...r, penalty: 'plus2' })), 1],
  ['the fastest a DNF', change(fastest.id, (r) => ({ ...r, penalty: 'dnf' })), 1],
  ['a star', change(history[3].id, (r) => ({ ...r, favorite: true })), 1],
  ['another device\'s change to a solve', change(fastest.id, slower), 1],
  ['every solve changed under its own id', history.map(slower), history.length],
  ['those with fewer moves than the result a DNF', history.map((r) => ((modeMoveCount(r) ?? 0) <= modeMoveCount(solve)! ? { ...r, penalty: 'dnf' } : r)),
    history.filter((r) => (modeMoveCount(r) ?? 0) <= modeMoveCount(solve)!).length],
  ['a sync: every record read anew from the server', copy(history), history.length],
  ['another account', copy(history).map((r, i) => ({ ...slower(r), id: `other-${i}` })), history.length],
  ['signed out, with no solves here', [], 0],
];
let differ = 0;
for (const [what, solves, unread] of changes) {
  check(`${what}: what is new is not taken as read`, solves.filter((r) => !readForEvaluation(r)).length === unread, solves.filter((r) => !readForEvaluation(r)).length);
  const expected = afresh(solves);
  if (JSON.stringify(expected) !== JSON.stringify(evaluateSolve(history, solve))) differ++;
  // Before the preparing goes on with it, and after.
  if (what !== 'a sync: every record read anew from the server') assert.deepEqual(evaluateSolve(solves, solve), expected, `${what}: the result at once`);
  prepare(solves);
  assert.deepEqual(evaluateSolve(solves, solve), expected, `${what}: the result after preparing again`);
  checks += 2;
}
check('those changes do change the judgement, so old data would show', differ >= 5, differ);

// A part on its own names only what it has.
check('a cross solve has no cases to prepare', resultWorkLeft(needs([], 'cross')).crosses.length === 0);

// --- When it runs

const { ResultPreparer } = await import('@/lib/prepare-result');

/** A page on a clock of its own: `run(ms)` lets that much time go by. */
function page({ step = 1, room = 50 } = {}) {
  let now = 0;
  let waiting: { at: number; work: () => void }[] = [];
  const pieces: { at: number; ms: number }[] = [];
  const events: string[] = [];
  const state = { drawn: true, left: 30, made: 0, pressAt: Infinity };
  const after = (ms: number, work: () => void) => {
    const entry = { at: now + ms, work };
    waiting.push(entry);
    return () => { waiting = waiting.filter((w) => w !== entry); };
  };
  const preparer = new ResultPreparer(
    { now: () => now, after, idle: (work) => after(5, () => work(() => room)), drawn: () => state.drawn, pressWaits: () => now >= state.pressAt },
    {
      opened: () => events.push('opened'), began: () => events.push(`began ${now}`), piece: (ms) => pieces.push({ at: now, ms }),
      stopped: (by) => events.push(`stopped by ${by}`), ended: () => events.push('ended'),
    },
  );
  // Work whose steps take `step` ms each; what is made stays made.
  const work = (total: number) => function* () { for (; state.made < total; state.made++) { now += step; yield; } };
  preparer.setWork(work(state.left));
  const run = (ms: number) => {
    const until = now + ms;
    for (;;) {
      const next = waiting.filter((w) => w.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      waiting = waiting.filter((w) => w !== next);
      now = Math.max(now, next.at);
      next.work();
    }
    now = Math.max(now, until);
  };
  return { preparer, pieces, events, state, run, work, now: () => now };
}

{
  const p = page();
  p.run(5000);
  check('nothing before the scramble screen', p.state.made === 0);
  p.preparer.setOpen(true);
  p.run(400);
  check('nothing as the screen has just come', p.state.made === 0);
  p.run(2000);
  check('then all of it', p.state.made === 30 && p.events.at(-1) === 'ended', p.events);
  check('in pieces of 6 ms, and one step more at most', p.pieces.length >= 5 && p.pieces.every(({ ms }) => ms <= 7), p.pieces);
  p.preparer.setOpen(false);
  p.preparer.setOpen(true);
  p.run(3000);
  check('made once: the next scramble finds nothing to do', p.events.filter((e) => e.startsWith('began')).length === 1, p.events);
}
{
  const p = page({ room: 2 });
  p.preparer.setOpen(true);
  p.run(3000);
  check('with little room before the next frame, a piece is as short', p.state.made === 30 && p.pieces.every(({ ms }) => ms <= 3), p.pieces);
}
{
  const p = page();
  p.state.drawn = false;
  p.preparer.setOpen(true);
  p.run(5000);
  check('the cube first', p.state.made === 0);
  p.state.drawn = true;
  p.run(2000);
  check('... then the preparing', p.state.made === 30);
}
{
  const p = page();
  p.preparer.setOpen(true);
  p.run(515);
  const made = p.state.made;
  check('under way', made > 0 && made < 30, made);
  p.preparer.turn();
  p.run(20_000);
  check('a turn in the middle: no further piece while the scramble is made', p.state.made === made, p.state.made);
  p.preparer.setWork(p.work(40));
  p.preparer.press();
  p.preparer.release();
  p.run(5000);
  check('... whatever a sync brings or is pressed meanwhile', p.state.made === made, p.state.made);
  p.preparer.setOpen(false);
  p.run(5000);
  check('... nor in the inspection, the solve and on its result', p.state.made === made);
  p.preparer.setOpen(true);
  p.run(5000);
  check('... and on the next scramble the rest', p.state.made === 40);
}
{
  const p = page();
  p.preparer.setOpen(true);
  p.run(515);
  const made = p.state.made;
  p.preparer.press();
  p.run(5000);
  check('a finger down: nothing until it is up', p.state.made === made);
  p.preparer.release();
  p.run(400);
  check('... and quiet', p.state.made === made);
  p.preparer.press();
  p.preparer.setOpen(false);
  p.preparer.release();
  p.run(5000);
  check('a press that begins the inspection or the timer: nothing', p.state.made === made);
  p.preparer.setOpen(true);
  p.run(5000);
  check('... until the scramble screen is back', p.state.made === 30);
}
{
  const p = page();
  p.preparer.setOpen(true);
  // In the middle of the first piece.
  p.state.pressAt = 507;
  p.run(507);
  const made = p.state.made;
  check('a press that waits to be heard ends the piece at its step', p.pieces.length === 1 && p.pieces[0].ms === 2, p.pieces);
  p.run(200);
  check('... and no other begins before it is', p.state.made === made && p.pieces.length === 1, p.pieces);
  p.preparer.press();
  p.state.pressAt = Infinity;
  p.preparer.release();
  p.run(400);
  check('... nor for a moment after', p.state.made === made);
  p.run(2000);
  check('... then the rest', p.state.made === 30 && p.events.at(-1) === 'ended', p.events);
}
{
  const p = page();
  p.preparer.setWork(null);
  p.preparer.setOpen(true);
  p.preparer.turn();
  p.preparer.setWork(p.work(30));
  p.run(5000);
  check('a turn while the older solves were loading counts too', p.state.made === 0);
}

console.log(`Preparing the first result: ${checks} checks passed.`);
