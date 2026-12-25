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
 * mark. No smart cube timed it, turns or not.
 */
export function countedSolve(record: SolveRecord): SolveRecord {
  const counted: SolveRecord = { ...record, timer: 'hand' };
  delete counted.videoFit;
  return counted;
}

/**
 * The first build whose camera solves are timed by hand came to the phone
 * then; in those kept before it the camera decided the time.
 */
const HAND_TIMED_FROM = Date.parse('2026-12-25T06:43:00+09:00');
/** Whether a solve kept uncounted from the camera may be counted after all (CountCameraSolve.tsx). */
export const canBeCounted = (record: SolveRecord) => isVideoSolve(record) && record.readFrom === 'camera' && Date.parse(record.recordedAt) >= HAND_TIMED_FROM;
/** The id of an uncounted solve once it counts: always the same, so it is never there twice, and another, so the one deleted is not the one added. */
export const countedId = (id: string) => (parseInt(id[0], 16) ^ 8).toString(16) + id.slice(1);

/** What reading adds to a solve timed by hand. */
const READ = ['holding', 'scrambleHolding', 'crossColour', 'turns', 'holds', 'moveCount', 'split'] as const;

/**
 * A record timed by hand with the turns read, on the scramble they start
 * from. Its time stays, and the last turn lasts until it. Unless they are
 * `sure` (video-reader/sureness.ts), it says so: nothing else differs, it
 * counts as before.
 */
export function withReadTurns(record: SolveRecord, read: SolveRecord, sure: boolean): SolveRecord {
  const last = read.turns!.length - 1, timed = { ...record };
  delete timed.turnsUnsure;
  return {
    ...timed, ...(!sure && { turnsUnsure: true as const }), scramble: read.scramble, ...Object.fromEntries(READ.filter((key) => read[key] !== undefined).map((key) => [key, read[key]])),
    turns: read.turns!.map((turn, i) => ({ ...turn, t: i === last ? record.ms : Math.min(turn.t, record.ms) })),
  };
}

/** The same without them again, on the scramble shown. */
export function withoutReadTurns(record: SolveRecord, scramble: string): SolveRecord {
  const time = { ...record, scramble };
  delete time.turnsUnsure;
  for (const key of READ) delete time[key];
  return time;
}

/** Its turns told to be right, by the reader or by who made them. */
export function withSureTurns(record: SolveRecord): SolveRecord {
  const sure = { ...record };
  delete sure.turnsUnsure;
  return sure;
}

/** Whether a solve is marked as read from a video or the camera, counted or not. */
export const isFilmed = (record: Pick<SolveRecord, 'videoFit' | 'readFrom'>) => isVideoSolve(record) || record.readFrom === 'camera';
/** Its mark in the records, and whether its turns are sure, in Japanese only as all of it is. */
export const videoSolveMark = ({ readFrom, turnsUnsure }: Pick<SolveRecord, 'readFrom' | 'turnsUnsure'>) => `${readFrom === 'camera' ? 'カメラ' : '動画'}${turnsUnsure ? '・未確認' : ''}`;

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
