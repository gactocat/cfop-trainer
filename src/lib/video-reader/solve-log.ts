// What came of the clock of a solve in front of the camera, for the phone's
// own report (docs/camera-solve.md, "What the phone says"): when it started
// and stopped and by what, and where the picture stood still. No picture.

import type { ReadProblem } from '@/lib/video-reader/read-error';
import type { LiveLook, LiveSolve } from '@/lib/video-reader/live-reader';

export type StoppedBy = 'cube' | 'tap' | 'space';

/** A picture that stands still for longer (s). */
const GAP = 0.3;
/** Seconds between two looks at the tracker. */
const MARGIN_EVERY = 5;

export function createSolveLog() {
  /** By the frames' clock, s from the first turn. */
  let started: number | null = null, frames = 0, last: { time: number; got: number } | null = null;
  const report: Record<string, unknown> & { gaps: object[]; margins: string[]; troubles: string[] } = { gaps: [], margins: [], troubles: [] };
  const at = (time: number) => Math.round((time - (started ?? time)) * 100) / 100;
  return {
    /** A frame came to the page: its own time, and the page's (s). */
    frame(time: number, got: number, running: boolean) {
      if (last && running) {
        // Taken late, or handed on late: the camera stood still, or the page did.
        const taken = time - last.time, came = got - last.got;
        if (taken > GAP || came > GAP) report.gaps.push({ at: at(last.time), taken: Math.round(taken * 100) / 100, came: Math.round(came * 100) / 100 });
      }
      if (running) frames++;
      last = { time, got };
    },
    failed(message: string) { report.gaps.push({ at: last && at(last.time), failed: message }); },
    began(time: number, by: 'turn' | 'hand') {
      started = time;
      report.startedBy = by;
    },
    look(time: number, { margin, stop, refused, trouble, faces }: LiveLook) {
      if (started === null) return;
      if (margin !== null && at(time) >= report.margins.length * MARGIN_EVERY) report.margins.push(`${at(time)}: ${margin.toFixed(1)}, ${faces} faces`);
      const words = typeof trouble === 'string' ? trouble : trouble ? 'colours' : '';
      if (words && !report.troubles.at(-1)?.endsWith(` ${words}`)) report.troubles.push(`${at(time)} ${words}`);
      if (stop) report.stop = { ...stop, time: at(stop.time), told: at(time) };
      // Looked solved and was not.
      report.refused = refused.map((one) => ({ ...one, time: at(one.time) }));
    },
    stopped(time: number, by: StoppedBy) {
      report.stoppedBy = by;
      report.ms = Math.round((time - (started ?? time)) * 1000);
    },
    settled(more: { left: number; heldBytes: number; seconds: number; problem: ReadProblem | 'fault' | null }, read: LiveSolve | null) {
      Object.assign(report, more, read && { read: { ms: read.turns.length ? read.turns.at(-1)!.t - read.turns[0].t : null, fit: read.fit, turns: read.turns.length, searches: read.searches } });
    },
    report: () => ({ ...report, frames }),
  };
}
