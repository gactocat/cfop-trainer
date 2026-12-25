// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-drills.mts
//
// The drills' readings (lib/drills/): the F2L lookahead drill groups a
// cube's quarter turns into moves (a half turn, a slice) on the page's
// clock, scores them against beats or for stops, and writes them by pair
// (the notation turned on a cube makes the pairs, with every move, stop and
// empty beat once and in its place), with the cube at each stop and where
// the next pair was, against a sticker cube turned from solved; the PLL two-side
// drill's looks are the case asked, whatever the AUFs and the side it is
// held from, and a case's algorithm turned on a cube (with AUFs, from
// another side, in another holding) reads as that case.
import assert from 'node:assert/strict';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { apply, solved, stickerAt, type Vec } from '@/lib/flat-cube';
import { cornerPlace, edgePlace, FLAT_VIEWS, seenFrom, stateStickers } from '@/lib/flat-state';
import { drillParts, stopScene, type DrillItem, type DrillPart } from '@/lib/drills/lookahead-moves';
import { drillMoves, readLookahead, readMetronome, beatTolerance, type DrillMove, type TimedQuarter } from '@/lib/drills/lookahead';
import { ANSWER_ROWS, caseSetup, turnedCase, twoSideState, pickCase, caseWeights, sessionSummary } from '@/lib/drills/pll-two-side';
import { colourFace, colourFrame, holdingFrame, holdingOf, turnedDown, type CubeColour } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { applyTurn, stateEquals, type Face } from '@/lib/smart-cube/cube-state';
import { cfopLevel, OPPOSITE } from '@/lib/solve/cfop-split';
import { modeCubeSolve } from '@/lib/solve/mode-record';
import { generateModeScramble, scrambleCrossFace } from '@/lib/solve/mode-scramble';
import { scrambleState } from '@/lib/solve/scramble';
import { recordFrame, type SolveRecord } from '@/lib/solve/solve-record';
import { recordStageColours } from '@/lib/solve/stage-colours';
import { solveCfop } from '@/lib/solver/cfop-solver';
import { seeded } from './drill-solves.mjs';
import { pllCaseOf } from '@/lib/solve/stage-case';
import { PLL_IDS } from '@/types/pll';

let checks = 0;
const eq = (actual: unknown, expected: unknown, message: string) => { assert.deepEqual(actual, expected, message); checks++; };

// --- Lookahead: moves

const q = (face: Face, cubeTime: number, delay = 0): TimedQuarter => ({ face, cubeTime, hostTime: cubeTime + 1000 + delay });
// R, U2 (two quarters 60 ms apart), M (R and L 10 ms apart), F: four moves; the page clock is the cube's + 1000 (the least delay).
const moves = drillMoves([q('R', 0), q('U', 1000, 90), q('U', 1060), q('R', 2000), q('L', 2010, 70), q('F', 3000)]);
eq(moves.map((m) => [m.at, m.end]), [[1000, 1000], [2000, 2060], [3000, 3010], [4000, 4000]], 'half turn and slice are one move each, on the page clock');

// --- Lookahead: a metronome at 60 BPM, beats every second from 1000

const beats = Array.from({ length: 12 }, (_, i) => 1000 + i * 1000);
const steady = readMetronome(moves, beats, 60, true);
eq([steady.onBeatShare, steady.missedCount, steady.passed, steady.beats.length], [1, 0, true, 4], 'four moves on four beats: passed');
eq(steady.stops.length, 0, 'a move a second has no stop (gaps under a second)');
// A move 200 ms late is off the beat with a clock (150 ms), on it without one (250 ms).
const late = drillMoves([q('R', 0), q('U', 1200), q('F', 2000)]);
eq(readMetronome(late, beats, 60, true).onBeat, [true, false, true], 'late by 200 ms: off the beat');
eq(readMetronome(late, beats, 60, true).missedCount, 1, 'and its beat missed');
eq(readMetronome(late, beats, 60, false).onBeat, [true, true, true], 'without a cube clock: allowed');
eq([beatTolerance(60, true), beatTolerance(120, true), beatTolerance(60, false), beatTolerance(180, false)], [150, 100, 250, 100], 'tolerances');
// A stop: two beats with nothing.
const stopped = drillMoves([q('R', 0), q('U', 1000), q('F', 4000), q('R', 5000)]);
const reading = readMetronome(stopped, beats, 60, true);
eq([reading.onBeatShare, reading.missedCount, reading.passed], [1, 2, false], 'two beats empty: not passed');
eq([reading.stops.length, reading.longestGapMs, reading.ms, reading.moveCount], [1, 3000, 5000, 4], 'one stop of 3 s');
// Two moves on one beat: one of them is off.
const doubled = drillMoves([q('R', 0), q('U', 900), q('F', 1000), q('R', 2000)]);
eq(readMetronome(doubled, beats, 60, true).onBeat.filter(Boolean).length, 3, 'two moves on a beat: one counts');
// Flow: TPS and stops.
const flow = readLookahead(drillMoves([q('R', 0), q('U', 400), q('F', 800), q('R', 2400), q('U', 2800)]));
eq([flow.stops.length, flow.longestGapMs, flow.moveCount, Number(flow.tps.toFixed(3))], [1, 1600, 5, Number((5 / 2.8).toFixed(3))], 'flow: one stop, TPS over first to last move');

// --- Lookahead: the moves in notation, by pair

const WCA = { top: 'white', front: 'green' } as const;
const WCA_FRAME = colourFrame(WCA)!;
type Made = { face: Face; amount: 1 | 3; cubeTime: number };
/** An F2L Solve's record of these turns from `scramble`, and the drill's reading of them. */
function attemptOf(scramble: string, made: readonly Made[], beatTimes: readonly number[] | null, bpm = 60, cross: CubeColour = 'white') {
  let state = scrambleState(scramble, WCA_FRAME)!;
  const start = state;
  const turns = made.map((turn) => ({ ...turn, state: (state = applyTurn(state, turn.face, turn.amount)) }));
  const record = modeCubeSolve('f2l', { scramble, scrambleHolding: WCA, cross, start, turns });
  const moves = drillMoves(made.map((turn) => q(turn.face, turn.cubeTime)));
  const reading = beatTimes ? readMetronome(moves, beatTimes, bpm, true) : readLookahead(moves);
  return { start, turns, record, moves, reading, parts: drillParts(record, moves, reading)! };
}
const textsOf = (items: readonly DrillItem[]) => items.flatMap((item) => (item.kind === 'move' ? [item.text] : []));

// The cube at each stop, against flat-cube.ts' stickers: solved, scrambled,
// turned over and turned as written up to the stop. Sticker for sticker the
// same, and the two pieces marked are the ones that are in their slot when
// the row's moves are done and were not when it began.
const COLOUR_OF = { U: 'yellow', D: 'white', F: 'blue', B: 'green', R: 'red', L: 'orange' } as const;
const met = { before: 0, inside: 0, last: 0, hidden: 0, bottom: 0, layers: 0 };
const key = (v: Vec) => v.join();
function checkStops(scramble: string, cross: CubeColour, attempt: { record: SolveRecord; moves: DrillMove[]; parts: DrillPart[] }) {
  const { record, moves, parts } = attempt;
  let cube = apply(solved(), `x2 ${scramble} ${turnedDown(WCA_FRAME, cross).rotation}`);
  for (const part of parts) {
    const began = cube;
    const done = apply(cube, textsOf(part.items).join(' '));
    part.items.forEach((item, i) => {
      if (item.kind === 'move') { cube = apply(cube, item.text); return; }
      if (item.kind !== 'stop') return;
      const scene = stopScene(record, moves, item.before, part.stage);
      assert.ok(scene, 'a cube for every stop');
      const drawn = stateStickers(scene.state, scene.frame);
      assert.equal(new Set(drawn.map((s) => `${key(s.pos)}/${key(s.normal)}`)).size, 54, 'every sticker once');
      for (const sticker of drawn) assert.equal(sticker.colour, COLOUR_OF[stickerAt(cube, sticker.pos, sticker.normal).face], `${scramble}: the sticker at ${key(sticker.pos)}`);
      checks++;
      if (!part.stage.startsWith('f2l')) { assert.equal(scene.pair, null, 'no one pair in a layer'); met.layers++; return; }
      const places = [cornerPlace(scene.pair!.corner, scene.frame), edgePlace(scene.pair!.edge, scene.frame)];
      assert.deepEqual(places.map((p) => p.filter((v) => v !== 0).length), [3, 2], 'a corner and an edge');
      // The same stickers later and earlier: apply keeps their order. In place: each beside a centre of its colour.
      const home = (state: ReturnType<typeof solved>, place: Vec) => cube.every((s, n) => key(s.pos) !== key(place) || stickerAt(state, state[n].normal, state[n].normal).face === s.face);
      assert.ok(places.every((place) => home(done, place)), 'the marked pair is in at its row’s end');
      assert.ok(!places.every((place) => home(began, place)), 'and was not at its start');
      const slot = places.map((place) => done[cube.findIndex((s) => key(s.pos) === key(place))].pos);
// Beside the cross: at the bottom, but where a slice left it.
      const down = done.find((s) => s.pos.filter((v) => v !== 0).length === 1 && COLOUR_OF[s.face] === cross)!.pos;
      assert.equal(key(slot[0]), key(slot[1].map((v, axis) => v + down[axis]) as Vec), 'the corner beside the edge, one slot');
      assert.ok(places.every((place) => seenFrom('front', place) || seenFrom('back', place)), 'seen in one view at least');
      met[i === 0 ? 'before' : 'inside']++;
      if (part.stage === 'f2l4') met.last++;
      if (places.some((place) => !seenFrom('front', place))) met.hidden++;
      if (places.some((place) => place[1] === -1)) met.bottom++;
      checks++;
    });
  }
}
// The two views' sides are all six, once.
eq(new Set([...FLAT_VIEWS.front.sides, ...FLAT_VIEWS.back.sides].map(key)).size, 6, 'every side in one view');
eq([seenFrom('front', [-1, 0, -1]), seenFrom('back', [-1, 0, -1]), seenFrom('front', [1, 1, 1]), seenFrom('back', [1, 1, 1])], [false, true, true, false], 'the edge at the back left is out of sight from the front, the corner in front out of sight from behind');

const random = seeded(56);
let stopsBeforePair = 0;
let missedOutside = 0;
let layered = 0;
for (let n = 0; n < 60; n++) {
  const scramble = generateModeScramble('f2l', 'U', random);
  const start = scrambleState(scramble, WCA_FRAME)!;
  // Pairs, and now and then a layer at a time (many more moves).
  const method = n % 10 === 9 ? 'lbl' as const : 'f2l' as const;
  const solution = solveCfop(start, { cross: colourFace('white'), frame: turnedDown(WCA_FRAME, 'white').frame, until: 'f2l', oll: [], pll: [], method });
  assert.ok(solution, `solved: ${scramble}`);
  // Turned to a 60 BPM beat: mostly on it, some moves late or early, some beats passed, some long stops.
  let beat = 0;
  const made: Made[] = [];
  for (const stage of solution.stages) {
    let from = 0;
    for (const end of stage.moveEnds) {
      const roll = random();
      beat += roll < 0.06 ? 2 + Math.floor(random() * 5) : 1;
      const at = beat * 1000 + (roll > 0.85 ? 200 + Math.floor(random() * 250) : roll > 0.78 ? -250 : Math.floor(random() * 80));
      stage.turns.slice(from, end + 1).forEach(([face, amount], i) => made.push({ face, amount, cubeTime: at + i * 60 }));
      from = end + 1;
    }
  }
  const beatTimes = Array.from({ length: beat + 4 }, (_, i) => 1000 + i * 1000);
  const attempt = attemptOf(scramble, made, beatTimes);
  const { record, moves: drill, reading: scored, parts } = attempt;
  checkStops(scramble, 'white', attempt);
  const metro = scored as ReturnType<typeof readMetronome>;
  const items = parts.flatMap((part) => part.items);
  const shown = items.flatMap((item) => (item.kind === 'move' ? [item] : []));
  // Every scored move once, in order, judged as the figures count them.
  assert.deepEqual(shown.map((m) => m.index), drill.map((_, i) => i), 'every move once, in order');
  assert.equal(shown.length, metro.moveCount);
  assert.deepEqual(shown.map((m) => m.onBeat), metro.onBeat, 'on and off the beat');
  // Every stop, its length, between the moves it was between.
  items.forEach((item, i) => {
    if (item.kind !== 'stop') return;
    const next = items[i + 1];
    assert.ok(next.kind === 'move', 'a stop is before the move it held up');
    assert.equal(item.ms, drill[next.index].at - drill[next.index - 1].end, 'its seconds, move to move');
  });
  assert.deepEqual(items.flatMap((item) => (item.kind === 'stop' ? [item.ms] : [])), metro.stops.map((s) => s.to - s.from), 'every stop');
  stopsBeforePair += parts.slice(1).filter((part) => part.items[0]?.kind === 'stop').length;
  // Every empty beat outside the stops, between the moves either side of it in time.
  const inStop = (b: number) => metro.stops.some((s) => { const k = drill.findIndex((m) => m.at === s.to); return b > drill[k - 1].at && b < s.to; });
  assert.deepEqual(items.flatMap((item) => (item.kind === 'missed' ? [item.beat] : [])), metro.beats.filter((b, i) => metro.missed[i] && !inStop(b)), 'every empty beat outside the stops');
  let last = -1;
  for (const item of items) {
    if (item.kind === 'move') last = item.index;
    else if (item.kind === 'missed') {
      assert.ok(last < 0 || drill[last].at < item.beat, 'after the move before it');
      assert.ok(last + 1 >= drill.length || item.beat < drill[last + 1].at, 'before the move after it');
      missedOutside++;
    }
  }
  // Turned as written, held as the record says: each pair in at its row's end, all of them at the last.
  let state = start;
  const frame = recordFrame(record);
  const pairs = parts.every((part) => part.stage.startsWith('f2l'));
  if (!pairs) layered++;
  parts.forEach((part, i) => {
    const plan = planSetup(textsOf(part.items).join(' ') || "U U'", frame);
    assert.ok(plan, 'notation that can be followed');
    state = applyPlan(state, plan);
    if (pairs) assert.ok(cfopLevel(state, record.split!.cross) >= i + 2, `pair ${i + 1} in at the end of its row`);
    if (i > 0) assert.equal(part.from, parts[i - 1].to, 'each row from where the one before ended');
  });
  assert.equal(cfopLevel(state, record.split!.cross), 5, 'F2L done as written');
  assert.equal(parts[0].from, drill[0].at);
  assert.equal(parts[parts.length - 1].to, drill[drill.length - 1].end);
  if (pairs) assert.deepEqual(parts.map((p) => p.stage), ['f2l1', 'f2l2', 'f2l3', 'f2l4']);
  if (pairs) for (const part of parts) assert.equal(!!recordStageColours(record)[part.stage as 'f2l1'], part.items.length > 0, 'a slot for each pair turned');
  checks += 10;
}
assert.ok(stopsBeforePair > 3 && missedOutside > 10 && layered > 0, `the cases met: ${stopsBeforePair} stops before a pair, ${missedOutside} beats, ${layered} by layers`);

// Crosses of the other colours, with a stop before every fourth move.
for (const cross of ['yellow', 'green', 'blue', 'red', 'orange'] as CubeColour[]) {
  for (let n = 0; n < 4; n++) {
    const scramble = generateModeScramble('f2l', scrambleCrossFace(WCA, cross)!, random);
    const solution = solveCfop(scrambleState(scramble, WCA_FRAME)!, { cross: colourFace(cross), frame: turnedDown(WCA_FRAME, cross).frame, until: 'f2l', oll: [], pll: [] })!;
    let t = 0;
    const made = solution.stages.flatMap((stage) => stage.turns).map(([face, amount], i): Made => ({ face, amount, cubeTime: (t += i % 4 === n ? 2500 : 300) }));
    const attempt = attemptOf(scramble, made, null, 60, cross);
    assert.ok(attempt.parts.some((part) => part.items.some((item) => item.kind === 'stop')), 'stops to look at');
    checkStops(scramble, cross, attempt);
  }
}
console.log('stops looked at:', JSON.stringify(met));
assert.ok(Object.values(met).every((count) => count > 2), `stops of every kind met: ${JSON.stringify(met)}`);

// The drill's own moves: two U a beat apart are two, a slice turns the cube
// for what follows, both sides at once are one, U U' in one motion is written as turned.
{
  const scramble = generateModeScramble('f2l', 'U', random);
  const { D } = turnedDown(WCA_FRAME, 'white').frame;
  const top = OPPOSITE[D];
  const made = (list: [Face, 1 | 3, number][]): Made[] => list.map(([face, amount, cubeTime]) => ({ face, amount, cubeTime }));
  const first = made([
    [top, 1, 0], [top, 1, 1000], // U, U
    ['R', 1, 2000], ['L', 3, 2010], // M: held yellow top, blue front, the cube's R and L are the user's L and R
    ['F', 1, 3000], // the cube's F, no longer at the back after the slice
    [top, 1, 4000], [top, 3, 4080], // back again in one motion
    ['R', 1, 5000], ['L', 1, 5100], // both sides at once, no slice
  ]);
  eq(drillMoves(first.map((turn) => q(turn.face, turn.cubeTime))).length, 6, 'six moves for the drill');
  // Then F2L from there, for a whole attempt.
  const after = first.reduce((state, turn) => applyTurn(state, turn.face, turn.amount), scrambleState(scramble, WCA_FRAME)!);
  const rest = solveCfop(after, { cross: colourFace('white'), frame: turnedDown(WCA_FRAME, 'white').frame, until: 'f2l', oll: [], pll: [] })!;
  let t = 6000;
  const attempt = attemptOf(scramble, [...first, ...rest.stages.flatMap((stage) => stage.turns).map(([face, amount], i): Made => ({ face, amount, cubeTime: (t += i % 5 ? 400 : 1500) }))], null);
  const { parts, moves: drill, turns } = attempt;
  const texts = parts.flatMap((part) => textsOf(part.items));
  eq(texts.length, drill.length, 'every move written');
  eq(texts.slice(0, 2), ['U', 'U'], 'two U a beat apart stay two');
  assert.ok(/^M/.test(texts[2]), `a slice: ${texts[2]}`);
  assert.ok(/^[UD]/.test(texts[3]), `read held as the slice left it: ${texts[3]}`);
  assert.ok(/^(\w)'? \1'?$/.test(texts[4]), `turned and taken back: ${texts[4]}`);
  eq(texts[5].split(' ').length, 2, 'both sides at once: one move of two turns');
  const written = applyPlan(scrambleState(scramble, WCA_FRAME)!, planSetup(texts.join(' '), turnedDown(WCA_FRAME, 'white').frame)!);
  assert.ok(stateEquals(written, turns[turns.length - 1].state), 'the notation makes the same cube');
  // Its first moves are stops apart too (a second), the slice and the turn taken back among them: the cube at each as held then.
  assert.ok(parts[0].items.filter((item) => item.kind === 'stop').length >= 3, 'stops around the slice');
  checkStops(scramble, 'white', attempt);
  // A turn the cube left out (resynced): the stages do not replay, so no cube is drawn.
  const broken = { ...attempt.record, turns: attempt.record.turns!.map((turn, i) => (i === 7 ? { ...turn, face: turn.face === 'F' ? 'B' as const : 'F' as const } : turn)) };
  eq(stopScene(broken, drill, 1, parts[0].stage), null, 'no cube when the turns do not replay');
  eq(parts.flatMap((p) => p.items).filter((i) => i.kind === 'move' && i.onBeat !== null).length, 0, 'no beat without a metronome');
}

// --- PLL two-side: every look is its case

const tops: CubeColour[] = ['yellow', 'white'];
for (const caseId of PLL_IDS) {
  for (const top of tops) {
    for (const front of ['green', 'red', 'blue', 'orange'] as CubeColour[]) {
      const holding = holdingOf({ top, front })!;
      const frame = holdingFrame(holding);
      for (let before = 0; before < 4; before++) {
        for (let after = 0; after < 4; after++) {
          const { state, frame: shown } = twoSideState({ caseId, holding, setup: caseSetup(caseId, before, after) });
          // Shown as held after the setup: the top as asked, the last layer up.
          assert.equal(shown.U, frame.U, `${caseId} ${holding}: held with its top up`);
          const met = pllCaseOf(state, shown.D);
          assert.ok(met && 'id' in met && met.id === caseId, `${caseId} ${holding} U${before} U${after}: read as ${JSON.stringify(met)}`);
          checks++;
        }
      }
    }
  }
}
eq(ANSWER_ROWS.flat().sort(), [...PLL_IDS].sort(), 'the answers are the 21 cases, once each');

// --- PLL two-side: a case's algorithm turned on a cube reads as that case

/** Quarter turns in the cube's frame, as a cube in `holding` reports `moves`. */
function cubeTurns(moves: string, holding: Parameters<typeof holdingFrame>[0]): { face: Face; amount: number }[] {
  const plan = planSetup(moves, holding)!;
  return plan.steps.flatMap((step) => (Object.entries(step.turns) as [Face, number][]).map(([face, amount]) => ({ face, amount })));
}
for (const caseId of PLL_IDS) {
  for (const algorithm of PRESET_ALGORITHMS[caseId].slice(0, 3)) {
    for (const holding of ['yellow-blue', 'white-green', 'yellow-red'] as const) {
      const frame = holdingFrame(holding);
      eq(turnedCase(cubeTurns(algorithm, holding), frame.D), caseId, `${caseId} "${algorithm}" in ${holding}`);
      // The AUFs on the top as held (a rotation inside the algorithm is the hands', not the cube's).
      eq(turnedCase([...cubeTurns('U', holding), ...cubeTurns(algorithm, holding), ...cubeTurns('U2', holding)], frame.D), caseId, `${caseId} with AUFs in ${holding}`);
    }
  }
}
eq(turnedCase(cubeTurns("R U R'", 'yellow-blue'), 'U'), null, 'not a PLL: null');

// --- PLL two-side: picking and the session's figures

const at = '2026-12-15T00:00:00.000Z';
const history = [
  { id: '1', session: 's', at, way: 'quiz' as const, caseId: 'T' as const, answer: 'F' as const, correct: false, ms: 3000 },
  { id: '2', session: 's', at, way: 'quiz' as const, caseId: 'Ua' as const, answer: 'Ua' as const, correct: true, ms: 1000 },
  { id: '3', session: 's', at, way: 'quiz' as const, caseId: 'Gc' as const, answer: 'Gc' as const, correct: true, ms: 4000 },
];
const weights = caseWeights(PLL_IDS, history);
assert.ok(weights.get('T')! > weights.get('Ua')!, 'a missed case weighs more');
assert.ok(weights.get('Gc')! > weights.get('Ua')!, 'a slow case weighs more');
checks += 2;
for (let i = 0; i < 200; i++) assert.notEqual(pickCase(PLL_IDS, weights, ['T']), 'T', 'never the case just asked');
eq(pickCase(['T'], weights, ['T']), 'T', 'unless it is the only one');
const summary = sessionSummary(history);
eq([summary.count, Number(summary.share.toFixed(3)), summary.medianMs, summary.missed, summary.slow.map((a) => a.caseId)], [3, 0.667, 2500, ['T'], ['Gc', 'Ua']], 'summary');

console.log(`verify-drills: ${checks} checks passed`);
