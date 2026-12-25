// Which drill to do next, read from the user's own records (docs/drills.md):
// the smart cube's Full Solves of the last 30 days (each stage's time and
// moves, and the time of every turn), and without enough of them, the
// practice times of each case. Nothing new is recorded and nothing is sent.
//
// Each weakness is measured on the user's own solves and set against the
// user's own better solves, not against a number from elsewhere: how much a
// solve would gain if that part went as it does in the user's fastest
// quarter of solves for it (its mean less its 25th percentile), or for the
// back slots, what they take beyond the front ones. The one or two that
// would gain the most are offered, each with the figure behind it.
//
// Pure: no React, no storage. See scripts/verify-drills-weakness.mts.

import { isSolvedUpToLastLayerTurn, stateEquals, SOLVED, type Face } from '@/lib/smart-cube/cube-state';
import { OPPOSITE, slotsInPlace } from '@/lib/solve/cfop-split';
import { modeRecordStages, readModeRecord, recordStageSpans } from '@/lib/solve/mode-record';
import { bySmartCube, replayRecord, type SolveRecord } from '@/lib/solve/solve-record';
import { recordSkips } from '@/lib/solve/stage-skips';

/** The drills a weakness can lead to; one is offered only when its page exists. */
export type AdviceDrill = 'cross-plan' | 'f2l-lookahead' | 'f2l-slots' | 'pll-2side' | 'auf' | 'alg-repeat';

/** Smart cube solves looked at: the last 30 days, at most the newest 100. */
export const ADVICE_DAYS = 30;
export const ADVICE_MAX_SOLVES = 100;
/** Fewer smart cube solves than this give no advice from solves. */
export const ADVICE_MIN_SOLVES = 5;
/** A gap between turns this long (ms) is a stop, as the lookahead drill counts one. */
export const ADVICE_STOP_MS = 1000;
/** Advice only for what would gain at least this much a solve (ms). */
export const ADVICE_MIN_GAIN_MS = 250;
/** Practice: cases with at least this many times, and at least this many such cases. */
const MIN_TIMES = 3;
const MIN_CASES = 6;
/** Practice: a case this much slower than the median case is slow. */
const SLOW_RATIO = 1.2;
const RECENT_TIMES = 10;

/** What one Full Solve shows of each weakness. */
export interface SolveWeakFacts {
  id: string;
  /** Gaps of a stop's length between turns from the cross done to F2L done: how many, and their time. */
  f2lStops: number;
  f2lStopMs: number;
  /** The PLL's recognition (ms); absent for a PLL skip (an AUF alone too). */
  pllRecogMs?: number;
  /** Each pair's time (ms) and whether its slot was at the back as the cube was held to solve. */
  pairs: { back: boolean; ms: number }[];
  /** The cross's moves and time (ms). */
  crossMoves: number;
  crossMs: number;
  /** The gap (ms) before the last turns of the top when they were the AUF after PLL; absent without one. */
  aufGapMs?: number;
}

/**
 * The gap before the AUF that ends a solve: the last turns all of the top,
 * the cube solved but for them before them, and something else turned
 * before them in PLL (a PLL skip's AUF is its recognition). Undefined when
 * the solve ends otherwise.
 */
export function finalAufGap(turns: readonly { face: Face; t: number }[], states: readonly CubeSolveState[], top: Face, pllStart: number): number | undefined {
  let k = turns.length - 1;
  if (k < 0 || turns[k].face !== top) return undefined;
  while (k > 0 && turns[k - 1].face === top) k--;
  if (k <= pllStart) return undefined;
  const before = states[k - 1];
  if (!isSolvedUpToLastLayerTurn(before, top) || stateEquals(before, SOLVED)) return undefined;
  return turns[k].t - turns[k - 1].t;
}
type CubeSolveState = Parameters<typeof isSolvedUpToLastLayerTurn>[0];

/** A cube-timed Full Solve that finished, read for the advice; null for one that cannot be read. */
export function solveWeakFacts(record: SolveRecord): SolveWeakFacts | null {
  if (record.event !== 'cfop' || !bySmartCube(record) || record.penalty === 'dnf' || !record.turns) return null;
  const reading = readModeRecord(record);
  const stages = modeRecordStages(record);
  // Pair by pair only (LBL, M2L and Roux have no pairs to read), the whole solve read.
  if (!reading || !stages || reading.layers || reading.roux || reading.split.ends.length < 7) return null;
  const turns = record.turns;
  const [crossEnd, , , , f2lEnd] = reading.split.ends;
  let f2lStops = 0;
  let f2lStopMs = 0;
  for (let i = Math.max(1, crossEnd + 1); i <= f2lEnd; i++) {
    const gap = turns[i].t - turns[i - 1].t;
    if (gap >= ADVICE_STOP_MS) {
      f2lStops++;
      f2lStopMs += gap;
    }
  }
  const pll = stages.find((s) => s.stage === 'pll');
  const pairs: SolveWeakFacts['pairs'] = [];
  const spans = recordStageSpans(record);
  if (spans) {
    const back: Face = reading.frame.B;
    for (const stage of ['f2l1', 'f2l2', 'f2l3', 'f2l4'] as const) {
      const span = spans.spans[stage];
      const figures = stages.find((s) => s.stage === stage);
      if (!span || !figures || figures.skipped) continue;
      const before = slotsInPlace(span.start, spans.cross);
      const made = slotsInPlace(span.end, spans.cross).filter((s) => !before.some((b) => b.corner === s.corner));
      // One pair made in the stage (two at once say nothing of either).
      if (made.length !== 1) continue;
      pairs.push({ back: made[0].sides.includes(back), ms: figures.ms });
    }
  }
  const cross = stages.find((s) => s.stage === 'cross');
  const replay = replayRecord(record);
  const aufGapMs = replay && replay.states.length === turns.length
    ? finalAufGap(turns, replay.states, OPPOSITE[reading.split.cross], reading.split.ends[5] + 1) : undefined;
  return {
    id: record.id, f2lStops, f2lStopMs,
    ...(pll && !recordSkips(record).has('pll') ? { pllRecogMs: pll.recognitionMs } : {}),
    pairs,
    crossMoves: cross?.moves ?? 0, crossMs: cross?.ms ?? 0,
    ...(aufGapMs !== undefined ? { aufGapMs } : {}),
  };
}

const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;
/** The 25th percentile (the lower of the two values around it). */
export function quarter(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * 0.25)];
}
const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** One piece of advice: the drill, what it would gain a solve (ms, for ordering), the figures to say why, and what to pass to it. */
export type Advice =
  | { drill: 'cross-plan'; from: 'solves'; gainMs: number; overMoves: number; moves: number; fewest: number; solves: number }
  | { drill: 'auf'; from: 'solves'; gainMs: number; gapMs: number; bestQuarterMs: number; count: number; solves: number }
  | { drill: 'alg-repeat'; from: 'practice'; gainMs: number; set: 'pll' | 'oll' | 'f2l'; cases: { id: string; ms: number }[]; medianMs: number }
  | { drill: 'f2l-lookahead'; from: 'solves'; gainMs: number; stopsPerSolve: number; stopMsPerSolve: number; solves: number }
  | { drill: 'pll-2side'; from: 'solves'; gainMs: number; recogMs: number; bestQuarterMs: number; solves: number }
  | { drill: 'f2l-slots'; from: 'solves'; gainMs: number; backMs: number; frontMs: number; backPairs: number; frontPairs: number; solves: number }
  | { drill: 'pll-2side'; from: 'practice'; gainMs: number; cases: { id: string; ms: number }[]; medianMs: number }
  | { drill: 'f2l-slots'; from: 'practice'; gainMs: number; cases: { id: string; ms: number }[]; medianMs: number };

export interface AdviceInput {
  /** Full Solves, any order. */
  solves: readonly SolveRecord[];
  /** Each case's practice times (seconds, oldest first), all its algorithms together. */
  pllTimes: Readonly<Record<string, readonly { seconds: number; recordedAt: string }[]>>;
  f2lTimes: Readonly<Record<string, readonly { seconds: number; recordedAt: string }[]>>;
  ollTimes?: Readonly<Record<string, readonly { seconds: number; recordedAt: string }[]>>;
  /** Fewest moves to each solve's cross, by its id, as the Stats page reads them (stats-client.ts); those not read yet are left out. */
  crossFewest?: ReadonlyMap<string, number>;
  /** The drills there are pages for. */
  available: ReadonlySet<string>;
  now: Date;
}

export type AdviceResult =
  | { kind: 'advice'; advice: Advice[]; solves: number }
  /** Too few smart cube solves to read, and nothing from practice either. */
  | { kind: 'more'; solves: number; needed: number }
  /** Enough to read, and nothing stands out. */
  | { kind: 'none'; solves: number };

/** The recent cube-timed Full Solves the advice reads. */
export function recentCubeSolves(solves: readonly SolveRecord[], now: Date): SolveRecord[] {
  const since = now.getTime() - ADVICE_DAYS * 86_400_000;
  return solves
    .filter((s) => s.event === 'cfop' && bySmartCube(s) && s.turns && s.penalty !== 'dnf' && Date.parse(s.recordedAt) >= since)
    .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt))
    .slice(0, ADVICE_MAX_SOLVES);
}

/** What the solves say, strongest first. */
export function adviceFromSolves(facts: readonly SolveWeakFacts[], crossFewest: ReadonlyMap<string, number> = new Map()): Advice[] {
  const out: Advice[] = [];
  const n = facts.length;
  if (n < ADVICE_MIN_SOLVES) return out;

  const stopMs = facts.map((f) => f.f2lStopMs);
  const stopMean = mean(stopMs);
  out.push({
    drill: 'f2l-lookahead', from: 'solves', gainMs: stopMean - quarter(stopMs),
    stopsPerSolve: mean(facts.map((f) => f.f2lStops)), stopMsPerSolve: stopMean, solves: n,
  });

  const recog = facts.flatMap((f) => (f.pllRecogMs === undefined ? [] : [f.pllRecogMs]));
  if (recog.length >= ADVICE_MIN_SOLVES) {
    const recogMean = mean(recog);
    const best = quarter(recog);
    // A PLL skip gains nothing, so the gain is over the solves that had one.
    out.push({ drill: 'pll-2side', from: 'solves', gainMs: (recogMean - best) * (recog.length / n), recogMs: recogMean, bestQuarterMs: best, solves: n });
  }

  const back = facts.flatMap((f) => f.pairs.filter((p) => p.back).map((p) => p.ms));
  const front = facts.flatMap((f) => f.pairs.filter((p) => !p.back).map((p) => p.ms));
  if (back.length >= ADVICE_MIN_SOLVES && front.length >= ADVICE_MIN_SOLVES) {
    const backMs = mean(back);
    const frontMs = mean(front);
    out.push({
      drill: 'f2l-slots', from: 'solves', gainMs: (backMs - frontMs) * (back.length / n),
      backMs, frontMs, backPairs: back.length, frontPairs: front.length, solves: n,
    });
  }
  // The cross: its moves over the fewest, worth the time a cross move takes.
  const crosses = facts.flatMap((f) => {
    const fewest = crossFewest.get(f.id);
    return fewest === undefined || f.crossMoves <= 0 ? [] : [{ over: Math.max(0, f.crossMoves - fewest), moves: f.crossMoves, fewest, ms: f.crossMs }];
  });
  if (crosses.length >= ADVICE_MIN_SOLVES) {
    const over = crosses.map((c) => c.over);
    const msPerMove = mean(crosses.map((c) => c.ms)) / mean(crosses.map((c) => c.moves));
    out.push({
      drill: 'cross-plan', from: 'solves', gainMs: (mean(over) - quarter(over)) * msPerMove,
      overMoves: mean(over), moves: mean(crosses.map((c) => c.moves)), fewest: mean(crosses.map((c) => c.fewest)), solves: n,
    });
  }

  // The AUF after PLL: the gap before it.
  const auf = facts.flatMap((f) => (f.aufGapMs === undefined ? [] : [f.aufGapMs]));
  if (auf.length >= ADVICE_MIN_SOLVES) {
    const best = quarter(auf);
    out.push({ drill: 'auf', from: 'solves', gainMs: (mean(auf) - best) * (auf.length / n), gapMs: mean(auf), bestQuarterMs: best, count: auf.length, solves: n });
  }
  return out.sort((a, b) => b.gainMs - a.gainMs);
}

/** Each case's mean over its last times, for the cases with enough of them. */
function caseMeans(times: AdviceInput['pllTimes']): { id: string; ms: number }[] {
  return Object.entries(times).flatMap(([id, list]) => {
    if (list.length < MIN_TIMES) return [];
    const recent = [...list].sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt)).slice(-RECENT_TIMES);
    return [{ id, ms: mean(recent.map((t) => t.seconds * 1000)) }];
  });
}

/** The practice's slow cases: those 20 % or more over the median case, slowest first. */
export function slowCases(times: AdviceInput['pllTimes'], limit: number): { cases: { id: string; ms: number }[]; medianMs: number } | null {
  const means = caseMeans(times);
  if (means.length < MIN_CASES) return null;
  const medianMs = median(means.map((m) => m.ms));
  const cases = means.filter((m) => m.ms >= medianMs * SLOW_RATIO).sort((a, b) => b.ms - a.ms).slice(0, limit);
  return cases.length ? { cases, medianMs } : null;
}

/**
 * What the practice times say: the slow PLL cases to recognise from two
 * sides, the slowest F2L case in every slot, and the slowest case of all
 * (against its list's median) to repeat.
 */
export function adviceFromPractice(input: Pick<AdviceInput, 'pllTimes' | 'f2lTimes' | 'ollTimes'>): Advice[] {
  const out: Advice[] = [];
  const slowest = (['pll', 'oll', 'f2l'] as const).flatMap((set) => {
    const found = slowCases(set === 'pll' ? input.pllTimes : set === 'oll' ? input.ollTimes ?? {} : input.f2lTimes, 1);
    return found ? [{ set, ...found, gainMs: found.cases[0].ms - found.medianMs }] : [];
  }).sort((a, b) => b.gainMs - a.gainMs)[0];
  const pll = slowCases(input.pllTimes, 3);
  if (pll) out.push({ drill: 'pll-2side', from: 'practice', gainMs: pll.cases[0].ms - pll.medianMs, ...pll });
  const f2l = slowCases(input.f2lTimes, 1);
  if (f2l) out.push({ drill: 'f2l-slots', from: 'practice', gainMs: f2l.cases[0].ms - f2l.medianMs, ...f2l });
  // Last, so a tie leaves the line naming every slow case first (the sort keeps the order of equals).
  if (slowest) out.push({ drill: 'alg-repeat', from: 'practice', ...slowest });
  return out.sort((a, b) => b.gainMs - a.gainMs);
}

/**
 * The advice to show: from the solves when there are enough of them, else
 * from practice; at most two, each for a drill there is a page for and
 * worth at least ADVICE_MIN_GAIN_MS.
 */
export function drillAdvice(input: AdviceInput, facts: readonly SolveWeakFacts[] = recentCubeSolves(input.solves, input.now).flatMap((s) => solveWeakFacts(s) ?? [])): AdviceResult {
  const usable = (list: Advice[]) => pickTwo(list.filter((a) => input.available.has(a.drill) && a.gainMs >= ADVICE_MIN_GAIN_MS));
  if (facts.length >= ADVICE_MIN_SOLVES) {
    const advice = usable(adviceFromSolves(facts, input.crossFewest));
    return advice.length ? { kind: 'advice', advice, solves: facts.length } : { kind: 'none', solves: facts.length };
  }
  const practice = usable(adviceFromPractice(input));
  if (practice.length) return { kind: 'advice', advice: practice, solves: facts.length };
  return { kind: 'more', solves: facts.length, needed: ADVICE_MIN_SOLVES - facts.length };
}

/** The cases a piece of advice passes on (none from solves). */
const adviceCases = (advice: Advice): string[] => ('cases' in advice ? advice.cases.map((c) => c.id) : []);

/**
 * At most two, strongest first, the second of another drill and of none of
 * the first's cases (two lines on one case say the same thing twice).
 */
export function pickTwo(list: readonly Advice[]): Advice[] {
  const out: Advice[] = [];
  for (const advice of list) {
    if (out.length === 2) break;
    const clash = out.some((a) => a.drill === advice.drill || adviceCases(a).some((id) => adviceCases(advice).includes(id)));
    if (!clash) out.push(advice);
  }
  return out;
}

/** The drill's address, with what the advice passes on to it (the cases to drill). */
export function adviceHref(advice: Advice, hrefOf: (drill: AdviceDrill) => string): string {
  const href = hrefOf(advice.drill);
  if (advice.from !== 'practice') return href;
  if (advice.drill === 'alg-repeat') return `${href}?set=${advice.set}&case=${advice.cases[0].id}`;
  return advice.drill === 'pll-2side'
    ? `${href}?cases=${advice.cases.map((c) => c.id).join(',')}`
    : `${href}?case=${advice.cases[0].id}`;
}
