// What came of following a scramble (follow-cube.ts): the numbers for the
// measurements, and a line for each thing that happened, for the phone's own
// report (docs/camera-solve.md, "What the phone says"). No picture.

import { CELLS, FACELET_FACES, turnFace, turnQuarters } from '@/lib/video-reader/cube-tables';
import { UNKNOWN } from '@/lib/video-reader/read-state';
import type { LiveLook } from '@/lib/video-reader/live-reader';
import { spreadOf, type Spread } from '@/lib/video-reader/live-measures';

export interface ScramblingMeasures {
  /** ms until the cube was first seen, and until its state was known. */
  seenAfter: number | null;
  foundAfter: number | null;
  /** Turns told, and ms from the frame each was first the likeliest on. */
  turns: number;
  late: Spread | null;
  /** How often it was lost, ms until found again (all of them), and the ms it was not certain. */
  lost: number;
  lostFor: number;
  unsureFor: number;
  /** Frames read, passed over, and read a second. */
  frames: number;
  missed: number;
  perSecond: number;
  /** The cube's longer side (px). */
  size: Spread | null;
}
export interface ScrambleReport extends ScramblingMeasures { seconds: number; trouble: Record<string, number>; log: string[] }

/** The last ones are kept. */
const LINES = 120;
const turnName = (turn: number) => FACELET_FACES[turnFace(turn)] + ['', '2', "'"][turnQuarters(turn) - 1];

export function createScrambleLog(now: () => number = () => performance.now()) {
  const begun = now();
  const log: string[] = [], late: number[] = [], sizes: number[] = [], trouble: Record<string, number> = {};
  let seenAfter: number | null = null, foundAfter: number | null = null, turns = 0, lost = 0, lostFor = 0, unsureFor = 0, frames = 0, missed = 0, waited = 0;
  let ready = false, was: LiveLook['cube']['phase'] = 'reading', lastTime: number | null = null, lastTrouble = '', known = '', ended: number | null = null;
  const say = (line: string) => {
    log.push(`${((now() - begun) / 1000).toFixed(1)} ${line}`);
    if (log.length > LINES) log.shift();
  };
  const measures = (): ScramblingMeasures => ({
    seenAfter, foundAfter, turns, late: late.length ? spreadOf(late) : null, lost, lostFor, unsureFor, frames, missed,
    perSecond: waited ? ((frames - 1) * 1000) / waited : 0, size: sizes.length ? spreadOf(sizes) : null,
  });
  return {
    say,
    missed: () => { missed++; },
    look({ time, look: { phase, faces, size, cube, trouble: why } }: { time: number; look: LiveLook }) {
      if (ended !== null) return;
      if ((phase === 'ready') !== ready) {
        ready = phase === 'ready';
        say(ready ? 'the scramble is read' : 'turned on from the scramble');
      }
      if (ready) return;
      frames++;
      const passed = lastTime === null ? 0 : (time - lastTime) * 1000;
      lastTime = time;
      waited += passed;
      if (faces) seenAfter ??= now() - begun;
      if (size !== null) sizes.push(size);
      if (cube.phase === 'lost') lostFor += passed;
      else if (cube.phase === 'following' && !cube.sure) unsureFor += passed;
      if (cube.phase === 'lost' && was !== 'lost') {
        lost++;
        say('lost');
      }
      was = cube.phase;
      if (cube.read) {
        // How much of it is read, whenever another side is.
        const sides = Array.from({ length: 6 }, (_, face) => cube.read!.subarray(face * CELLS, (face + 1) * CELLS).filter((colour) => colour !== UNKNOWN).length);
        const now = sides.map((count) => Number(count > CELLS / 2)).join('');
        if (now !== known) say(`read ${sides.map((count, face) => `${FACELET_FACES[face]}${count}`).join(' ')}`);
        known = now;
      }
      if (cube.found) {
        foundAfter ??= now() - begun;
        say('found');
      }
      for (const { turn, after } of cube.turns) {
        turns++;
        late.push(after * 1000);
        say(`${turnName(turn)} after ${Math.round(after * 1000)} ms`);
      }
      const words = why === null ? '' : typeof why === 'string' ? why : `${FACELET_FACES[why.colour]} as ${FACELET_FACES[why.as]}`;
      if (words) trouble[words] = (trouble[words] ?? 0) + 1;
      if (words !== lastTrouble && words) say(words);
      lastTrouble = words;
    },
    started() {
      ended ??= now();
      say('running');
    },
    measures,
    report: (): ScrambleReport => ({ seconds: ((ended ?? now()) - begun) / 1000, ...measures(), trouble, log: [...log] }),
  };
}
