// A solve's result judged against the solver's own recent solves of its
// kind (Full Solve, Cross, F2L and LL each apart): how its time placed,
// how its recognition's share placed, which stage figures stood out, and
// its ao5 / ao12 as of that solve. Developer mode only for now
// (SolveResult). Everything is read from the records as shown (shown-solve.ts),
// so developer mode's time scale applies as it does to every figure. Pure.

import type { SolveStage } from '@/lib/solve/cfop-split';
import { modeRecordStages } from '@/lib/solve/mode-record';
import { recogExec } from '@/lib/solve/recog-exec';
import type { SolveRecord } from '@/lib/solve/solve-record';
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

/** The stages judged one by one: CFOP's, not a layer of LBL / M2L. */
const JUDGED_STAGES: readonly SolveStage[] = ['cross', 'f2l1', 'f2l2', 'f2l3', 'f2l4', 'oll', 'pll'];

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
}

export interface Average {
  ms: number;
  /** Better than every average of as many before it. */
  best: boolean;
}

export interface SolveEvaluation {
  time: TimeJudgement | null;
  /** Recognition's share among the lowest. */
  recogShare: Placing | null;
  stages: StageMark[];
  ao5: Average | null;
  ao12: Average | null;
}

export const NO_EVALUATION: SolveEvaluation = { time: null, recogShare: null, stages: [], ao5: null, ao12: null };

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
}
interface SolveFigures {
  stages: Partial<Record<SolveStage, StageFigures>>;
  recogShare: number | null;
}

const figuresOf = new WeakMap<SolveRecord, SolveFigures | null>();

/** A cube solve's stage figures and recognition's share (null for one timed by hand or without stages), read once. */
function solveFigures(record: SolveRecord): SolveFigures | null {
  if (figuresOf.has(record)) return figuresOf.get(record)!;
  const stages = record.timer === 'cube' && record.penalty !== 'dnf' ? modeRecordStages(record) : null;
  let figures: SolveFigures | null = null;
  if (stages && stages.length > 0) {
    const split = recogExec(stages);
    figures = {
      stages: Object.fromEntries(stages.filter((s) => !s.skipped && JUDGED_STAGES.includes(s.stage))
        .map((s) => [s.stage, { ms: s.ms, tps: s.tps, recognitionMs: s.recognitionMs }])),
      recogShare: split ? split.recognitionMs / (split.recognitionMs + split.executionMs) : null,
    };
  }
  figuresOf.set(record, figures);
  return figures;
}

/**
 * The solve `record` judged against `solves`, its kind's solves newest first
 * (with or without it: one just recorded may not be kept yet), the solves
 * before it compared.
 */
export function evaluateSolve(solves: readonly SolveRecord[], record: SolveRecord): SolveEvaluation {
  const at = solves.findIndex((s) => s.id === record.id);
  const all = at >= 0 ? [...solves.slice(0, at), record, ...solves.slice(at + 1)] : [record, ...solves];
  const index = at >= 0 ? at : 0;
  const before = all.slice(index + 1);
  const recent = before.slice(0, EVALUATION.window);

  // The averages as of this solve, and whether each beats every one before it.
  const times = all.map(countedMs);
  const averageAt = (n: number): Average | null => {
    const ms = averageOf(times, n, index);
    if (ms === null) return null;
    const best = bestAverageOf(times.slice(index + 1), n);
    return { ms, best: ms !== DNF && best !== null && best !== DNF && ms < best };
  };

  const evaluation: SolveEvaluation = { ...NO_EVALUATION, ao5: averageAt(5), ao12: averageAt(12) };
  if (record.penalty === 'dnf') return evaluation;

  // The time, against the finished solves of the last 50.
  const finished = recent.map(countedMs).filter((t) => t !== DNF);
  if (finished.length >= EVALUATION.minimum) {
    const { share, rank } = place(countedMs(record), finished, true);
    const best = solvePersonalBest(all, record.id).includes('single');
    const look: TimeLook | null = best ? 'best' : share < EVALUATION.timeGreat ? 'great' : share < EVALUATION.timeGood ? 'good' : null;
    if (look) evaluation.time = { look, rank, of: finished.length };
  }

  // Recognition's share and the stages, against the last 50 cube solves with stages.
  const own = solveFigures(record);
  if (!own) return evaluation;
  const staged = before.map(solveFigures).filter((f): f is SolveFigures => f !== null).slice(0, EVALUATION.window);
  const shares = staged.map((f) => f.recogShare).filter((s): s is number => s !== null);
  if (own.recogShare !== null && shares.length >= EVALUATION.minimum) {
    const { share, rank } = place(own.recogShare, shares, true);
    if (share < EVALUATION.recogShareLow) evaluation.recogShare = { rank, of: shares.length };
  }

  const good: { mark: StageMark; share: number }[] = [];
  const bad: { mark: StageMark; share: number }[] = [];
  for (const stage of JUDGED_STAGES) {
    const mine = own.stages[stage];
    if (!mine) continue;
    const others = staged.map((f) => f.stages[stage]).filter((s): s is StageFigures => !!s);
    if (others.length < EVALUATION.minimum) continue;
    const judge = (measure: StageMeasure, value: number | null, values: (number | null)[], lower: boolean, tone: 'good' | 'bad', end: PlacingEnd) => {
      const compared = values.filter((v): v is number => v !== null);
      if (value === null || compared.length < EVALUATION.minimum) return;
      const { share, rank } = place(value, compared, lower);
      if (share < (tone === 'good' ? EVALUATION.stageGood : EVALUATION.stageBad)) {
        (tone === 'good' ? good : bad).push({ mark: { stage, measure, tone, end, rank, of: compared.length }, share });
      }
    };
    judge('time', mine.ms, others.map((s) => s.ms), true, 'good', 'fastest');
    judge('tps', mine.tps, others.map((s) => s.tps), false, 'good', 'highest');
    judge('time', mine.ms, others.map((s) => s.ms), false, 'bad', 'slowest');
    judge('recog', mine.recognitionMs, others.map((s) => s.recognitionMs), false, 'bad', 'slowest');
  }
  const extreme = (list: { mark: StageMark; share: number }[], max: number) =>
    list.sort((a, b) => a.share - b.share || a.mark.rank - b.mark.rank).slice(0, max).map((m) => m.mark);
  evaluation.stages = [...extreme(good, EVALUATION.stageGoodMax), ...extreme(bad, EVALUATION.stageBadMax)];
  return evaluation;
}

/**
 * `evaluation` with the preview's look put on it: the time's look (with a
 * placing to match), or two good and two bad stage figures and a low
 * recognition share on a cube solve's stages (as many as it has).
 */
export function previewEvaluation(evaluation: SolveEvaluation, record: SolveRecord, preview: EvaluationPreview): SolveEvaluation {
  if (preview === 'none' || record.penalty === 'dnf') return evaluation;
  const of = EVALUATION.window;
  if (preview !== 'stages') {
    const rank = preview === 'best' ? 1 : preview === 'great' ? 3 : 9;
    return { ...evaluation, time: { look: preview, rank, of } };
  }
  const own = solveFigures(record);
  if (!own) return evaluation;
  const stages = JUDGED_STAGES.filter((s) => own.stages[s]);
  const marks: StageMark[] = [];
  const add = (stage: SolveStage | undefined, measure: StageMeasure, tone: 'good' | 'bad', end: PlacingEnd, rank: number) => {
    if (stage) marks.push({ stage, measure, tone, end, rank, of });
  };
  add(stages[0], 'time', 'good', 'fastest', 2);
  add(stages[1], 'tps', 'good', 'highest', 3);
  add(stages[stages.length - 1], 'time', 'bad', 'slowest', 2);
  add(stages[stages.length - 2], 'recog', 'bad', 'slowest', 4);
  return { ...evaluation, stages: marks, recogShare: own.recogShare === null ? null : { rank: 3, of } };
}

/** Percent of `of` a rank stands at, from 1 (a rank in the top 1 %, rounded up). */
export const placingPercent = ({ rank, of }: Placing): number => Math.max(1, Math.round((rank / of) * 100));
