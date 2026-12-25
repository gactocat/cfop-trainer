// What came of the clock of a solve in front of the camera, for the phone's
// own report (docs/camera-solve.md, "What the phone says"): how long it ran,
// whether the scramble was read before it, and where the picture stood still.
// No picture.

import type { ReadProblem } from '@/lib/video-reader/read-error';
import type { LiveLook, LiveSolve } from '@/lib/video-reader/live-reader';

/** A picture that stands still for longer (s). */
const GAP = 0.3;

export function createSolveLog() {
  /** By the frames' clock, s from the start. */
  let started: number | null = null, frames = 0, last: { time: number; got: number } | null = null;
  const report: Record<string, unknown> & { gaps: object[]; troubles: string[] } = { gaps: [], troubles: [] };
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
    began(time: number, scrambled: boolean) {
      started = time;
      report.scrambled = scrambled;
    },
    look(time: number, { trouble }: LiveLook) {
      if (started === null) return;
      const words = typeof trouble === 'string' ? trouble : trouble ? 'colours' : '';
      if (words && !report.troubles.at(-1)?.endsWith(` ${words}`)) report.troubles.push(`${at(time)} ${words}`);
    },
    stopped(time: number) {
      report.ms = Math.round((time - (started ?? time)) * 1000);
    },
    settled(more: { rate: number; between: { held: number; lost: number } | null; left: number; heldBytes: number; seconds: number; problem: ReadProblem | 'fault' | null }, read: LiveSolve | null) {
      Object.assign(report, more, read && { read: { ms: read.turns.length ? read.turns.at(-1)!.t - read.turns[0].t : null, fit: read.fit, turns: read.turns.length, searches: read.searches } });
    },
    report: () => ({ ...report, frames }),
  };
}
