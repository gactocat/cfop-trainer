// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-drills-weakness.mts
//
// The F2L four-slot drill's reading and the Drills advice (lib/drills/):
// 1. Every F2L case set up in every slot of a cube held any of the 24 ways
//    leaves the cross and the other slots solved; its algorithm renamed for
//    the slot puts the pair there; the same algorithm turned for another
//    slot (after a U turn that brings the pair over) puts it in that one,
//    read as a wrong slot.
// 2. Regrips: a tilt under 60° is none, a y is one, turning back another.
// 3. The advice from solves made with known pauses: each solve's F2L stops
//    and PLL recognition are the ones put in, two back and two front pairs,
//    the means and the quickest quarter as worked out here, the strongest
//    weakness first; too few solves ask for more; practice times name the
//    slow cases; a drill with no page is never offered.
import assert from 'node:assert/strict';
import { ALL_F2LS } from '@/data/f2l-definitions';
import {
  backOverFront, crossHome, placeFigures, regripCounter, slotHome, slotPlan, SLOT_ORDER, turnedBy, wrongSlotOf, type Quaternion,
} from '@/lib/drills/f2l-slots';
import {
  type Advice, ADVICE_MIN_SOLVES, adviceFromPractice, adviceFromSolves, adviceHref, drillAdvice, quarter, recentCubeSolves, solveWeakFacts,
} from '@/lib/drills/weakness';
import { buildF2LSetup } from '@/lib/f2l-scramble';
import { algorithmInPlace } from '@/lib/f2l-slot';
import { ALL_HOLDINGS, holdingFrame } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { SOLVED } from '@/lib/smart-cube/cube-state';
import { makeSolve, seeded } from './drill-solves.mjs';

let checks = 0;
const ok = (value: boolean, message: string) => { assert.ok(value, message); checks++; };
const eq = (actual: unknown, expected: unknown, message: string) => { assert.deepEqual(actual, expected, message); checks++; };

// --- 1. Slots

const turn = (state: typeof SOLVED, alg: string, frame: ReturnType<typeof holdingFrame>) => {
  const plan = planSetup(alg, frame);
  assert.ok(plan, `readable: ${alg}`);
  return applyPlan(state, plan);
};
for (const holding of ALL_HOLDINGS) {
  const frame = holdingFrame(holding);
  for (const def of ALL_F2LS) {
    const algorithm = def.primaryAlg;
    const setup = buildF2LSetup(def.id, { auf: 'U0', body: algorithm }, 'pre-applied');
    for (const place of SLOT_ORDER) {
      const state = turn(SOLVED, algorithmInPlace(setup.scramble, place), frame);
      ok(crossHome(state, frame), `${holding} ${def.id} ${place}: cross kept`);
      for (const other of SLOT_ORDER) if (other !== place) ok(slotHome(state, frame, other), `${holding} ${def.id} ${place}: ${other} kept`);
      ok(!slotHome(state, frame, place), `${holding} ${def.id} ${place}: its own slot open`);
      ok(wrongSlotOf(state, frame, place) === null, `${holding} ${def.id} ${place}: not in another slot at the start`);
      const solved = ['', 'U', 'U2', "U'"].map((u) => turn(state, `${u} ${algorithmInPlace(algorithm, place)}`, frame)).find((s) => slotHome(s, frame, place));
      ok(!!solved && wrongSlotOf(solved, frame, place) === null, `${holding} ${def.id} ${place}: its algorithm puts the pair in`);
      // Pieces in the top layer only: a U turn brings the pair over another slot, whose algorithm puts it there.
      if (holding !== 'yellow-blue' || def.category === 'pieces-in-slot' || def.category === 'corner-in-slot' || def.category === 'edge-in-slot') continue;
      for (const other of SLOT_ORDER.filter((p) => p !== place)) {
        const found = ['', 'U', 'U2', "U'"].some((u) => wrongSlotOf(turn(state, `${u} ${algorithmInPlace(algorithm, other)}`, frame), frame, place) === other);
        ok(found, `${def.id} for ${place} into ${other}: read as the wrong slot`);
      }
    }
  }
}
// A session: three rounds of four places, each round one case.
const plan = slotPlan(['F2L-1', 'F2L-2'] as const, seeded(1));
eq(plan.length, 12, 'twelve attempts');
for (let r = 0; r < 3; r++) {
  const round = plan.slice(r * 4, r * 4 + 4);
  eq([...round.map((p) => p.place)].sort(), [...SLOT_ORDER].sort(), `round ${r + 1}: every place once`);
  ok(new Set(round.map((p) => p.caseId)).size === 1, `round ${r + 1}: one case`);
  if (r > 0) ok(round[0].caseId !== plan[r * 4 - 1].caseId, 'not the round before\'s case');
}
const figures = placeFigures([
  { place: 'FR', ms: 1000, correct: true, moveCount: 4, stops: 0 }, { place: 'FR', ms: 3000, correct: false },
  { place: 'BL', ms: 2000, correct: true, moveCount: 8, stops: 1 }, { place: 'BR', ms: 3000, correct: true },
]);
eq(figures.map((f) => [f.place, f.count, f.right, f.ms, f.moves]), [['FR', 2, 1, 1000, 4], ['FL', 0, 0, null, null], ['BR', 1, 1, 3000, null], ['BL', 1, 1, 2000, 8]], 'means over the right ones');
eq(backOverFront([{ place: 'FR', ms: 1000, correct: true }, { place: 'BL', ms: 1500, correct: true }]), { ms: 500, share: 0.5 }, 'back over front');

// --- 2. Regrips

const about = (axis: [number, number, number], degrees: number): Quaternion => {
  const h = (degrees * Math.PI) / 360;
  return { w: Math.cos(h), x: axis[0] * Math.sin(h), y: axis[1] * Math.sin(h), z: axis[2] * Math.sin(h) };
};
ok(Math.abs(turnedBy(about([0, 1, 0], 0), about([0, 1, 0], 90)) - 90) < 1e-6, 'a y is 90°');
ok(Math.abs(turnedBy(about([1, 0, 0], 30), about([1, 0, 0], -30)) - 60) < 1e-6, 'any axis');
const counter = regripCounter();
eq(counter.count, null, 'nothing sent: not measured');
for (const d of [0, 10, 25, 40, 20, 0]) counter.add(about([0, 0, 1], d));
eq(counter.count, 0, 'tilts are not regrips');
for (const d of [45, 90]) counter.add(about([0, 1, 0], d));
eq(counter.count, 1, 'a y');
counter.add(about([0, 1, 0], 0));
eq(counter.count, 2, 'and back');

// --- 3. The advice

const random = seeded(20261215);
const now = new Date('2026-12-15T12:00:00Z');
const day = (n: number) => new Date(now.getTime() - n * 86_400_000);
const available = new Set(['f2l-lookahead', 'pll-2side', 'f2l-slots']);
const empty = { pllTimes: {}, f2lTimes: {} };

// F2L stops: three solves of three pauses, three of one, two of none; PLL read in 0.6 s.
const pausesOf = [[1500, 1200, 2000], [1300, 1100, 1800], [1600, 1400, 1250], [1200], [1700], [1100], [], []];
const stopsSet = pausesOf.map((p, i) => makeSolve(random, day(i + 1), { f2lPauses: p, pllRecogMs: 600 }));
const facts = stopsSet.map((m) => solveWeakFacts(m.record)!);
facts.forEach((f, i) => {
  eq(f.f2lStops, pausesOf[i].length, `solve ${i}: its pauses are its stops`);
  eq(f.f2lStopMs, pausesOf[i].reduce((a, b) => a + b, 0), `solve ${i}: their time`);
  eq(f.pllRecogMs, 600, `solve ${i}: PLL recognition`);
  eq(f.pairs.length, 4, `solve ${i}: four pairs`);
  eq(f.pairs.filter((p) => p.back).length, 2, `solve ${i}: two of them at the back`);
});
const sums = pausesOf.map((p) => p.reduce((a, b) => a + b, 0));
const meanStops = pausesOf.reduce((a, p) => a + p.length, 0) / pausesOf.length;
const meanStopMs = sums.reduce((a, b) => a + b, 0) / sums.length;
const sorted = [...sums].sort((a, b) => a - b);
const fromStops = adviceFromSolves(facts);
eq(fromStops[0].drill, 'f2l-lookahead', 'stops first');
const look = fromStops[0] as Extract<(typeof fromStops)[number], { drill: 'f2l-lookahead' }>;
eq([look.stopsPerSolve, look.stopMsPerSolve, look.gainMs], [meanStops, meanStopMs, meanStopMs - sorted[Math.floor((sums.length - 1) / 4)]], 'the means and the gain over the quickest quarter');
const result = drillAdvice({ solves: stopsSet.map((m) => m.record), ...empty, available, now });
ok(result.kind === 'advice' && result.advice[0].drill === 'f2l-lookahead' && result.solves === 8, 'advice: lookahead from 8 solves');
// Without the lookahead's page, never it.
const without = drillAdvice({ solves: stopsSet.map((m) => m.record), ...empty, available: new Set(['pll-2side']), now });
ok(without.kind !== 'advice' || without.advice.every((a) => a.drill !== 'f2l-lookahead'), 'no page, no advice for it');

// PLL recognition: long on six solves, short on two; no pauses.
const recogs = [3200, 2800, 3500, 3000, 2600, 3100, 700, 800];
const recogSet = recogs.map((r, i) => makeSolve(random, day(i + 1), { pllRecogMs: r }));
const recogFacts = recogSet.map((m) => solveWeakFacts(m.record)!);
const fromRecog = adviceFromSolves(recogFacts);
eq(fromRecog[0].drill, 'pll-2side', 'PLL recognition first');
const two = fromRecog[0] as Extract<(typeof fromRecog)[number], { drill: 'pll-2side'; from: 'solves' }>;
eq(two.recogMs, recogs.reduce((a, b) => a + b, 0) / recogs.length, 'mean recognition');
eq(two.bestQuarterMs, quarter(recogs), 'quickest quarter');
eq(quarter(recogs), 800, 'the 25th percentile is the second of eight');

// Too few, too old.
const few = drillAdvice({ solves: recogSet.slice(0, 3).map((m) => m.record), ...empty, available, now });
eq(few, { kind: 'more', solves: 3, needed: 2 }, 'three solves: two more');
eq(recentCubeSolves([makeSolve(random, day(31)).record], now).length, 0, 'older than 30 days: left out');
eq(ADVICE_MIN_SOLVES, 5, 'five solves');

// Practice: eight PLL cases, Gb and Ga slow.
const times = (seconds: number[]) => seconds.map((s, i) => ({ seconds: s, recordedAt: day(10 - i).toISOString() }));
const pllTimes = {
  T: times([1.5, 1.6, 1.4]), Ua: times([1.2, 1.3, 1.1]), Ub: times([1.4, 1.2, 1.3]), H: times([1.6, 1.5, 1.7]),
  Z: times([1.8, 1.7, 1.6]), Aa: times([1.9, 1.7, 1.8]), Gb: times([2.6, 2.4, 2.5]), Ga: times([2.2, 2.3, 2.4]),
};
const practice = adviceFromPractice({ pllTimes, f2lTimes: {} });
eq(practice.map((a) => a.drill).sort(), ['alg-repeat', 'pll-2side'], 'PLL\'s slow cases, and the slowest to repeat');
const slow = practice.find((a) => a.drill === 'pll-2side') as Extract<(typeof practice)[number], { drill: 'pll-2side'; from: 'practice' }>;
eq(slow.cases.map((c) => c.id), ['Gb', 'Ga'], 'the slow cases, slowest first');
ok(Math.abs(slow.medianMs - 1650) < 1e-6, 'median of the eight cases\' means');
eq(adviceHref(slow, (d) => `/drills/${d}`), '/drills/pll-2side?cases=Gb,Ga', 'the cases passed on');
const fromPractice = drillAdvice({ solves: [], pllTimes, f2lTimes: {}, available, now });
ok(fromPractice.kind === 'advice' && fromPractice.solves === 0, 'no solves: advice from practice');

// The AUF after PLL: a long wait before it on six solves, short on two.
const aufGaps = [900, 1100, 1300, 800, 1000, 1200, 200, 250];
const aufSet = aufGaps.map((g, i) => makeSolve(random, day(i + 1), { aufGapMs: g }));
const aufFacts = aufSet.map((m) => solveWeakFacts(m.record)!);
eq(aufFacts.map((f) => f.aufGapMs), aufGaps, 'the gap before each AUF');
const fromAuf = adviceFromSolves(aufFacts);
eq(fromAuf[0].drill, 'auf', 'the AUF first');
const aufAdvice = fromAuf[0] as Extract<(typeof fromAuf)[number], { drill: 'auf' }>;
eq([aufAdvice.gapMs, aufAdvice.bestQuarterMs, aufAdvice.count], [aufGaps.reduce((a, b) => a + b, 0) / 8, 250, 8], 'its mean and quickest quarter');
ok(fromStops.every((a) => a.drill !== 'auf' || a.gainMs === 0), 'no AUF wait: nothing to gain');

// The cross: three moves over the fewest on most solves.
const crossFacts = facts.map((f) => ({ ...f }));
const fewest = new Map(crossFacts.map((f, i) => [f.id, f.crossMoves - (i < 6 ? 3 : 0)]));
const fromCross = adviceFromSolves(crossFacts, fewest).find((a) => a.drill === 'cross-plan') as Extract<Advice, { drill: 'cross-plan' }>;
ok(!!fromCross, 'cross advice with the fewest known');
eq(fromCross.overMoves, 18 / 8, 'moves over the fewest');
const msPerMove = crossFacts.reduce((a, f) => a + f.crossMs, 0) / crossFacts.reduce((a, f) => a + f.crossMoves, 0);
ok(Math.abs(fromCross.gainMs - (18 / 8 - 0) * msPerMove) < 1e-6, 'gain: the moves over, less the quickest quarter\'s, at a cross move\'s time');
eq(adviceFromSolves(crossFacts).some((a) => a.drill === 'cross-plan'), false, 'no fewest read: no cross advice');

// Practice: the slowest case of all to repeat, with its list and case passed on.
const ollTimes = { 'OLL-1': times([3, 3, 3]), 'OLL-2': times([1, 1, 1]), 'OLL-3': times([1, 1, 1]), 'OLL-4': times([1, 1, 1]), 'OLL-5': times([1, 1, 1]), 'OLL-6': times([1, 1, 1]) };
const repeat = adviceFromPractice({ pllTimes, f2lTimes: {}, ollTimes }).find((a) => a.drill === 'alg-repeat')!;
eq(adviceHref(repeat, (d) => `/drills/${d}`), '/drills/alg-repeat?set=oll&case=OLL-1', 'OLL 1, twice the median: the slowest');

// Two lines never on one case: PLL practice's slow Gb and Ga, and Gb the slowest to repeat, give one line.
const both = drillAdvice({ solves: [], pllTimes, f2lTimes: {}, available, now });
ok(both.kind === 'advice' && both.advice.length === 1, 'Gb once');
// With a slow F2L case too, the second line is of it.
const f2lTimes = Object.fromEntries(['F2L-1', 'F2L-2', 'F2L-3', 'F2L-4', 'F2L-5', 'F2L-6'].map((id, i) => [id, times(i === 0 ? [4, 4, 4] : [2, 2, 2])]));
const mixed = drillAdvice({ solves: [], pllTimes, f2lTimes, available, now });
ok(mixed.kind === 'advice' && mixed.advice.length === 2, 'two lines');
if (mixed.kind === 'advice') {
  const [a, b] = mixed.advice;
  const cases = (x: Advice) => ('cases' in x ? x.cases.map((c) => c.id) : []);
  ok(a.drill !== b.drill && !cases(a).some((id) => cases(b).includes(id)), `another drill and another case: ${mixed.advice.map((x) => `${x.drill} ${cases(x)}`)}`);
}

console.log(`verify-drills-weakness: ok (${checks} checks)`);
