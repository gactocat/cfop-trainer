// A solve read from a video (docs/solve.md, "A solve from a video"): its
// turns and holds as a solve's record, and how the app keeps one. It is a
// kind of its own in the store, `cfop-video`, so nothing that counts Full
// Solve's records (ao5, a personal best, Stats, goals) counts it, and a
// version from before it was kept never asks for it. On screen it is Full
// Solve's record with `videoFit` set, which is how the two are told apart.

import { applyTurn, SOLVED, stateEquals, type Face } from '@/lib/smart-cube/cube-state';
import { colourFrame, frameColours, type ColourHolding } from '@/lib/smart-cube/holding';
import { HOLD_MOVE_MS, type Hold } from '@/lib/smart-cube/holds';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { measuredRecord } from '@/lib/solve/measured-record';
import { cubeSolve, parseSolveRecord, recordHoldPlan, type SolveRecord } from '@/lib/solve/solve-record';

/** A solve on one clock (ms, from anywhere), its turns outer turns in the centres' frame (white U, green F). */
export interface FilmedSolve {
  scramble: string;
  scrambleHolding: ColourHolding;
  turns: readonly { face: Face; amount: 1 | 3; t: number }[];
  /** The first is how it was held before. */
  holds: readonly Hold[];
  /**
   * When it started and ended, where that is known apart from its turns'
   * times; the first turn then takes its time from the start. By hand, the
   * turns keep their times on that clock, but the last lasts until the stop.
   * Seen on the frames, all are moved so that the last one ends then.
   */
  clock?: { from: number; to: number; byHand: boolean };
}

/**
 * The record of a filmed solve. It starts at its first turn (0 on its
 * clock), or where its clock says, and ends at the turn that solves the cube; later turns are left
 * out (`leftOut`). Null when the scramble cannot be read or nothing was
 * turned.
 */
export function filmedRecord({ scramble, scrambleHolding, turns, holds, clock }: FilmedSolve, now?: Date): { record: SolveRecord; leftOut: number; solved: boolean } | null {
  const plan = planSetup(scramble, colourFrame(scrambleHolding)!);
  const ordered = [...turns].sort((a, b) => a.t - b.t);
  if (!plan || !ordered.length || !holds.length) return null;
  const start = applyPlan(SOLVED, plan);
  // Where the solve starts, on the turns' clock.
  const t0 = !clock ? ordered[0].t : clock.byHand ? clock.from : clock.from - clock.to + ordered[ordered.length - 1].t;
  const all = clock ? Math.round(clock.to - clock.from) : Infinity;
  let state = start;
  const made: Parameters<typeof cubeSolve>[0]['turns'][number][] = [];
  for (const { face, amount, t } of ordered) {
    state = applyTurn(state, face, amount);
    made.push({ face, amount, cubeTime: clock ? Math.max(0, Math.min(all, Math.round(t - t0))) : Math.round(t - t0), state });
    if (stateEquals(state, SOLVED)) break;
  }
  if (clock?.byHand) made[made.length - 1].cubeTime = all;

  // How it was held from just before the first turn (a change that close may
  // be the first move's, a wide turn's), then each change after.
  let first = holds[0];
  const changes: Hold[] = [];
  for (const hold of holds.slice(1)) {
    if (hold.t <= ordered[0].t - HOLD_MOVE_MS) first = hold;
    else changes.push({ t: Math.round(hold.t - t0), holding: hold.holding });
  }
  const record: SolveRecord = {
    ...cubeSolve({ scramble, scrambleHolding, start, turns: made, ...(clock && { startedAt: 0 }), now }),
    holds: [{ t: Math.min(0, changes[0]?.t ?? 0), holding: first.holding }, ...changes],
  };
  const held = recordHoldPlan(record);
  if (held) record.holding = frameColours(held.frames[0]);
  return { record, leftOut: ordered.length - made.length, solved: stateEquals(state, SOLVED) };
}

/** Its kind in the store: IndexedDB's index, and the account's `solves` table. */
export const VIDEO_EVENT = 'cfop-video';
export type VideoSolveRecord = Omit<SolveRecord, 'event'> & { event: typeof VIDEO_EVENT };

export const isVideoSolve = (record: Pick<SolveRecord, 'videoFit'>) => record.videoFit !== undefined;
/**
 * A solve read in front of the camera as a Full Solve like any other: in the
 * records, the averages and Best. It keeps what it was read from, and its
 * mark. A version from before this shows it as a smart cube's.
 */
export function countedSolve(record: SolveRecord): SolveRecord {
  const counted = { ...record };
  delete counted.videoFit;
  return counted;
}

/** Whether a solve is marked as read from a video or the camera, counted or not. */
export const isFilmed = (record: Pick<SolveRecord, 'videoFit' | 'readFrom'>) => isVideoSolve(record) || record.readFrom === 'camera';
/** Its mark in the records, in Japanese only as all of it is. */
export const videoSolveMark = (record: Pick<SolveRecord, 'readFrom'>) => (record.readFrom === 'camera' ? 'カメラ' : '動画');

/** As it is kept: the record measured, under its own kind. */
export const keptVideoSolve = (record: SolveRecord): VideoSolveRecord => ({ ...measuredRecord(record), event: VIDEO_EVENT });

/** As the screens read it: Full Solve's, with `videoFit`. */
export const shownVideoSolve = (record: VideoSolveRecord): SolveRecord => ({ ...record, event: 'cfop', videoFit: record.videoFit ?? 0 });

export function parseVideoSolve(raw: unknown): VideoSolveRecord | null {
  if (!raw || typeof raw !== 'object' || (raw as { event?: unknown }).event !== VIDEO_EVENT) return null;
  const record = parseSolveRecord({ ...raw, event: 'cfop' });
  if (!record) return null;
  if (typeof record.videoFit !== 'number' || !Number.isFinite(record.videoFit)) delete record.videoFit;
  return { ...record, event: VIDEO_EVENT };
}
