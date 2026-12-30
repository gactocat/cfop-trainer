// A solve's result judged against the solver's own recent solves of its
// kind (Full Solve, Cross, F2L and LL each apart): how its time placed,
// how its recognition's share placed, which stage figures stood out, and
// its ao5 / ao12 as of that solve, and whether its time, ao5, ao12, moves
// or TPS is its best yet (SolveResult). A record opened later is tagged
// Best only while it is still the best of all its kind's (`now`), and a
// personal best since beaten has no time judgement at all; other placings
// (the time's look, Fast, Slow) stay as they were then. Everything is read from the
// records as shown (shown-solve.ts),
// so developer mode's time scale applies as it does to every figure. Pure.

import { CFOP_STAGES, ROUX_STAGES, solveTps, type SolveStage } from '@/lib/solve/cfop-split';
import { modeMoveCount, modeRecordStages } from '@/lib/solve/mode-record';
import { recogExec } from '@/lib/solve/recog-exec';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { recordStageKinds } from '@/lib/solve/stage-case';
import { recordSkips } from '@/lib/solve/stage-skips';
import { averageOf, bestAverageOf, countedMs, DNF } from '@/lib/solve/solve-stats';
import { solvePersonalBest } from '@/lib/personal-best';
import type { EvaluationPreview } from '@/lib/dev-mode/dev-mode-settings';

/** The rules' numbers, first values, in one place. */
export const EVALUATION = {
  /** How many solves before this one it is compared with. */
  window: 50,
  /** Nothing is judged with fewer than this many to compare with. */
  minimum: 20,
  /** The time: fewer than this share of the solves compared were as fast or faster. */
  timeGood: 0.25,
  timeGreat: 0.1,
  /** Recognition's share of the solve: fewer than this share were as low or lower. */
  recogShareLow: 0.2,
  /** A stage's figure: fewer than this share were as good (or as bad) or more so. */
  stageGood: 0.1,
  stageBad: 0.1,
  /** At most this many good and this many bad stage figures on one solve, the most extreme first. */
  stageGoodMax: 2,
  stageBadMax: 2,
} as const;

/**
 * How the stages table's marks are drawn (SolveStages.tsx): each judged
 * figure's sticker (Best, Fast or Slow) pops in after the time's moment,
 * one after another.
 */
export const STAGE_TAG_LOOK = {
  /** The first sticker pops in this long after the time's Best tag would (smallTagDelay). */
  afterMs: 120,
  /** Each next sticker this much later. */
  staggerMs: 90,
} as const;

/**
 * How a judged time is drawn (SolveEvaluation.tsx), in one place: its
 * moment as a result first shows (the whole time's glow, a personal best's
 * confetti), after which the tags pop in.
 */
export const EVALUATION_LOOK = {
  /** The moment starts this long after the result shows, once the time has landed. */
  leadMs: 350,
  /** The time's glow: it lifts and glows, settles and fades. */
  glowMs: 2200,
  /** A small value's Best tag pops in this long after the lead, once the glow has settled. */
  tagsAfterMs: 1150,
  /** A personal best's confetti: pieces, how far they fly sideways and up at most (px), how long they last. */
  confetti: 36,
  confettiSpreadPx: 190,
  confettiRisePx: 150,
  confettiMs: 1200,
  /** A small value's Best tag pops in this long. */
  tagPopMs: 280,
} as const;

/** The stages judged one by one, each against the same stage of earlier solves: CFOP's and Roux's, not a layer of LBL / M2L. */
const JUDGED_STAGES: readonly SolveStage[] = [...CFOP_STAGES, ...ROUX_STAGES];

/** A figure's place among those compared: `rank` from the better (or worse) end, of `of`. */
export interface Placing {
  rank: number;
  of: number;
}

export type TimeLook = 'good' | 'great' | 'best';

export interface TimeJudgement extends Placing {
  look: TimeLook;
}

export type StageMeasure = 'time' | 'tps' | 'recog';
/** Which end a placing counts from: the fastest, slowest, highest or lowest. */
export type PlacingEnd = 'fastest' | 'slowest' | 'highest' | 'lowest';

export interface StageMark extends Placing {
  stage: SolveStage;
  measure: StageMeasure;
  tone: 'good' | 'bad';
  end: PlacingEnd;
  /**
   * A good mark better than every earlier cube solve with stages has had
   * for this stage (its time faster or its TPS higher, strictly; DNFs left
   * out): that stage's best so far, tagged Best rather than Fast.
   */
  best?: boolean;
}

export interface Average {
  ms: number;
  /** Better than every average of as many before it. */
  best: boolean;
  /** The best average of as many before it (null with none). */
  previous: number | null;
}

/** A figure that beat every earlier one of its kind (fewest moves, highest TPS): the best before it. */
export interface FigureBest {
  previous: number;
}

export interface SolveEvaluation {
  time: TimeJudgement | null;
  /** Recognition's share among the lowest. */
  recogShare: Placing | null;
  stages: StageMark[];
  ao5: Average | null;
  ao12: Average | null;
  /** Fewer moves than every earlier solve with a count. */
  moves: FigureBest | null;
  /** A higher TPS than every earlier solve with one. */
  tps: FigureBest | null;
}

export const NO_EVALUATION: SolveEvaluation = { time: null, recogShare: null, stages: [], ao5: null, ao12: null, moves: null, tps: null };

/**
 * `value`'s place among `others` counted from the good end (`lower` is
 * better or not): a share of those as good or better, ties against it, so a
 * figure every solve shares (a cross with no recognition) never stands
 * out; its rank counts only those strictly better.
 */
function place(value: number, others: readonly number[], lower: boolean): { share: number; rank: number } {
  let asGood = 0;
  let better = 0;
  for (const other of others) {
    if (lower ? other <= value : other >= value) asGood++;
    if (lower ? other < value : other > value) better++;
  }
  return { share: asGood / others.length, rank: better + 1 };
}

interface StageFigures {
  ms: number;
  tps: number | null;
  recognitionMs: number;
  /** An XCross's or a ZBLL's name (recordStageKinds): compared with the same only, a cross alone and an OLL with none. */
  kind?: string;
}
interface SolveFigures {
  stages: Partial<Record<SolveStage, StageFigures>>;
  recogShare: number | null;
}

const figuresOf = new WeakMap<SolveRecord, SolveFigures | null>();

/** A cube solve's stage figures, skips left out, and recognition's share (null for one timed by hand or without stages), read once. */
function solveFigures(record: SolveRecord): SolveFigures | null {
  if (figuresOf.has(record)) return figuresOf.get(record)!;
  const stages = record.timer === 'cube' && record.penalty !== 'dnf' ? modeRecordStages(record) : null;
  let figures: SolveFigures | null = null;
  if (stages && stages.length > 0) {
    const split = recogExec(stages);
    // A skip (a PLL's AUF alone too) is no figure of its stage's: never marked, never compared with.
    const skips = recordSkips(record);
    const kinds: Partial<Record<SolveStage, string>> = recordStageKinds(record);
    figures = {
      stages: Object.fromEntries(stages.filter((s) => !skips.has(s.stage) && JUDGED_STAGES.includes(s.stage))
        .map((s) => [s.stage, { ms: s.ms, tps: s.tps, recognitionMs: s.recognitionMs, kind: kinds[s.stage] }])),
      recogShare: split ? split.recognitionMs / (split.recognitionMs + split.executionMs) : null,
    };
  }
  figuresOf.set(record, figures);
  return figures;
}

const countOf = new WeakMap<SolveRecord, number | null>();

/** A solve's move count as its figures show it, read once; null for one without (timed by hand) or a DNF. */
function moveCount(record: SolveRecord): number | null {
  if (countOf.has(record)) return countOf.get(record)!;
  const moves = record.penalty === 'dnf' ? undefined : modeMoveCount(record);
  const count = moves === undefined || moves <= 0 ? null : moves;
  countOf.set(record, count);
  return count;
}

const tpsOf = (record: SolveRecord): number | null => {
  const moves = moveCount(record);
  return moves === null ? null : solveTps(moves, record.ms);
};

/** Whether a solve's figures are read, so that judging another against it reads nothing more. */
export const readForEvaluation = (record: SolveRecord): boolean => figuresOf.has(record) && countOf.has(record);

/**
 * Read a solve's figures ahead of a result judged against it. They are kept
 * by the record itself: one changed since (a penalty, another device's) is
 * another record, read anew.
 */
export function readAhead(record: SolveRecord): void {
  solveFigures(record);
  moveCount(record);
}

/** Whether `value` beats every one of `before` (fewer, or more with `higher`), strictly; never with none before. */
function figureBest(value: number | null, before: readonly (number | null)[], higher: boolean): FigureBest | null {
  if (value === null) return null;
  const known = before.filter((v): v is number => v !== null);
  if (known.length === 0) return null;
  const previous = higher ? Math.max(...known) : Math.min(...known);
  return (higher ? value > previous : value < previous) ? { previous } : null;
}

/**
 * Whether `value` is still the best now: as good as every one of `others`
 * (the kind's other solves, before and after it), a tie counting; never
 * with nothing to compare with.
 */
function stillBest(value: number | null, others: readonly (number | null)[], higher: boolean): boolean {
  if (value === null || value === DNF) return false;
  const known = others.filter((v): v is number => v !== null && v !== DNF);
  return known.length > 0 && known.every((v) => (higher ? value >= v : value <= v));
}

/**
 * The solve `record` judged against `solves`, its kind's solves newest first
 * (with or without it: one just recorded may not be kept yet), the solves
 * before it compared. Its Best tags are as of the solve (`then`, a result
 * just recorded: better than every one before it) or as of `now` (a record
 * opened later: as good as every other solve kept, later ones too, so one
 * since beaten has none and a tie has it on both).
 */
export function evaluateSolve(solves: readonly SolveRecord[], record: SolveRecord, asOf: 'then' | 'now' = 'then'): SolveEvaluation {
  const at = solves.findIndex((s) => s.id === record.id);
  const all = at >= 0 ? [...solves.slice(0, at), record, ...solves.slice(at + 1)] : [record, ...solves];
  const index = at >= 0 ? at : 0;
  const before = all.slice(index + 1);
  const others = [...all.slice(0, index), ...before];
  const recent = before.slice(0, EVALUATION.window);
  const now = asOf === 'now';

  // The averages as of this solve, and whether each beats every one before it (or, now, is the best of all).
  const times = all.map(countedMs);
  const averageAt = (n: number): Average | null => {
    const ms = averageOf(times, n, index);
    if (ms === null) return null;
    const best = bestAverageOf(times.slice(index + 1), n);
    const isBest = now
      ? stillBest(ms, all.map((_, i) => (i === index ? null : averageOf(times, n, i))), false)
      : ms !== DNF && best !== null && best !== DNF && ms < best;
    return { ms, best: isBest, previous: best === DNF ? null : best };
  };

  const evaluation: SolveEvaluation = { ...NO_EVALUATION, ao5: averageAt(5), ao12: averageAt(12) };
  if (record.penalty === 'dnf') return evaluation;

  // Moves and TPS, against every earlier solve with them (now: every other), DNFs left out.
  const figure = (value: number | null, of: (r: SolveRecord) => number | null, higher: boolean): FigureBest | null => {
    if (!now) return figureBest(value, before.map(of), higher);
    if (!stillBest(value, others.map(of), higher)) return null;
    const earlier = before.map(of).filter((v): v is number => v !== null);
    return { previous: earlier.length ? (higher ? Math.max(...earlier) : Math.min(...earlier)) : value! };
  };
  evaluation.moves = figure(moveCount(record), moveCount, false);
  evaluation.tps = figure(tpsOf(record), tpsOf, true);

  // The time, against the finished solves of the last 50.
  const finished = recent.map(countedMs).filter((t) => t !== DNF);
  if (finished.length >= EVALUATION.minimum) {
    const { share, rank } = place(countedMs(record), finished, true);
    const pb = solvePersonalBest(all, record.id).includes('single');
    const best = now ? stillBest(countedMs(record), others.map(countedMs), false) : pb;
    // A personal best since beaten has no judgement now, not even the look its placing would have.
    const look: TimeLook | null = best ? 'best' : pb ? null : share < EVALUATION.timeGreat ? 'great' : share < EVALUATION.timeGood ? 'good' : null;
    if (look) evaluation.time = { look, rank, of: finished.length };
  }

  // Recognition's share and the stages, against the last 50 cube solves with stages.
  const own = solveFigures(record);
  if (!own) return evaluation;
  const everStaged = before.map(solveFigures).filter((f): f is SolveFigures => f !== null);
  const otherStaged = now ? others.map(solveFigures).filter((f): f is SolveFigures => f !== null) : everStaged;
  const staged = everStaged.slice(0, EVALUATION.window);
  const shares = staged.map((f) => f.recogShare).filter((s): s is number => s !== null);
  if (own.recogShare !== null && shares.length >= EVALUATION.minimum) {
    const { share, rank } = place(own.recogShare, shares, true);
    if (share < EVALUATION.recogShareLow) evaluation.recogShare = { rank, of: shares.length };
  }

  const good: { mark: StageMark; share: number; now?: boolean }[] = [];
  const bad: { mark: StageMark; share: number; now?: boolean }[] = [];
  for (const stage of JUDGED_STAGES) {
    const mine = own.stages[stage];
    if (!mine) continue;
    const sameKind = (f: SolveFigures) => { const s = f.stages[stage]; return s?.kind === mine.kind ? s : undefined; };
    const others = staged.map(sameKind).filter((s): s is StageFigures => !!s);
    if (others.length < EVALUATION.minimum) continue;
    const judge = (measure: StageMeasure, value: number | null, values: (number | null)[], lower: boolean, tone: 'good' | 'bad', end: PlacingEnd) => {
      const compared = values.filter((v): v is number => v !== null);
      if (value === null || compared.length < EVALUATION.minimum) return;
      const { share, rank } = place(value, compared, lower);
      if (share < (tone === 'good' ? EVALUATION.stageGood : EVALUATION.stageBad)) {
        const mark: StageMark = { stage, measure, tone, end, rank, of: compared.length };
        // A good figure that beats every earlier one of the stage's, not the last 50 only: its best so far
        // (now: as good as every other solve's, later ones too; the marks shown are still chosen as then).
        let stillNow: boolean | undefined;
        if (tone === 'good') {
          const figure = (f: SolveFigures) => { const s = sameKind(f); return s ? (measure === 'tps' ? s.tps : s.ms) : null; };
          if (figureBest(value, everStaged.map(figure), measure === 'tps')) mark.best = true;
          if (now) stillNow = stillBest(value, otherStaged.map(figure), measure === 'tps');
        }
        (tone === 'good' ? good : bad).push({ mark, share, now: stillNow });
      }
    };
    judge('time', mine.ms, others.map((s) => s.ms), true, 'good', 'fastest');
    judge('tps', mine.tps, others.map((s) => s.tps), false, 'good', 'highest');
    judge('time', mine.ms, others.map((s) => s.ms), false, 'bad', 'slowest');
    judge('recog', mine.recognitionMs, others.map((s) => s.recognitionMs), false, 'bad', 'slowest');
  }
  // The most extreme first, a stage's best before every other.
  const extreme = (list: { mark: StageMark; share: number; now?: boolean }[], max: number) =>
    list.sort((a, b) => Number(!!b.mark.best) - Number(!!a.mark.best) || a.share - b.share || a.mark.rank - b.mark.rank).slice(0, max)
      .map(({ mark, now: best }) => {
        if (best === undefined) return mark;
        const shown: StageMark = { ...mark };
        if (best) shown.best = true;
        else delete shown.best;
        return shown;
      });
  evaluation.stages = [...extreme(good, EVALUATION.stageGoodMax), ...extreme(bad, EVALUATION.stageBadMax)];
  return evaluation;
}

/**
 * `evaluation` with the preview's look put on it: the time's look (with a
 * placing to match), or two good (the first a stage's best) and two bad
 * stage figures and a low recognition share on a cube solve's stages (as
 * many as it has), so every sticker shows at once.
 */
export function previewEvaluation(evaluation: SolveEvaluation, record: SolveRecord, preview: EvaluationPreview): SolveEvaluation {
  if (preview === 'none' || record.penalty === 'dnf') return evaluation;
  const of = EVALUATION.window;
  if (preview !== 'stages') {
    const rank = preview === 'best' ? 1 : preview === 'great' ? 3 : 9;
    const time: TimeJudgement = { look: preview, rank, of };
    if (preview !== 'best') return { ...evaluation, time };
    // A personal best shows every Best at once: its averages, moves and TPS as well (as far as it has them).
    const average = (a: Average | null): Average | null => a && a.ms !== DNF ? { ...a, best: true, previous: a.previous ?? a.ms + 500 } : a;
    const moves = moveCount(record);
    const tps = tpsOf(record);
    return {
      ...evaluation, time, ao5: average(evaluation.ao5), ao12: average(evaluation.ao12),
      moves: moves === null ? null : evaluation.moves ?? { previous: moves + 4 },
      tps: tps === null ? null : evaluation.tps ?? { previous: Math.max(0, tps - 0.4) },
    };
  }
  const own = solveFigures(record);
  if (!own) return evaluation;
  const stages = JUDGED_STAGES.filter((s) => own.stages[s]);
  const marks: StageMark[] = [];
  const add = (stage: SolveStage | undefined, measure: StageMeasure, tone: 'good' | 'bad', end: PlacingEnd, rank: number) => {
    if (stage) marks.push({ stage, measure, tone, end, rank, of });
  };
  add(stages[0], 'time', 'good', 'fastest', 1);
  if (marks[0]) marks[0].best = true;
  add(stages[1], 'tps', 'good', 'highest', 3);
  add(stages[stages.length - 1], 'time', 'bad', 'slowest', 2);
  add(stages[stages.length - 2], 'recog', 'bad', 'slowest', 4);
  return { ...evaluation, stages: marks, recogShare: own.recogShare === null ? null : { rank: 3, of } };
}

/** Percent of `of` a rank stands at, from 1 (a rank in the top 1 %, rounded up). */
export const placingPercent = ({ rank, of }: Placing): number => Math.max(1, Math.round((rank / of) * 100));
