// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-solve-stop.mts
//
// When a solve in front of the camera is over (createStopWatch in
// lib/video-reader/track-cube.ts), on made-up looks at a cube: a solved one
// stops the clock, dated from when it was first seen; one with a sticker
// wrong, seen from two sides, or solved for a moment does not.
import assert from 'node:assert/strict';
import { applyFaceTurns, SOLVED } from '@/lib/smart-cube/cube-state';
import { CELL_FACELET, CELLS, COLOURS, COMPOSE, SOLVED_FACELETS } from '@/lib/video-reader/cube-tables';
import { faceletsOf } from '@/lib/video-reader/reader';
import { createStopWatch } from '@/lib/video-reader/track-cube';

/** Three faces round a corner, as they face the camera, and how far a cell is from its likeliest colour. */
const CORNER = [...Array(24).keys()].flatMap((a) => [...Array(24).keys()].flatMap((b) => [...Array(24).keys()].map((c) => [a, b, c])))
  .find((faces) => new Set(faces.map((face) => Math.floor(CELL_FACELET[COMPOSE[face] * CELLS] / CELLS))).size === 3)!;
const LOST = -99, TRACKED = 5;

/** `finger`: cells that read as another colour a little; `faces` seen of the three. */
function look(facelets: Uint8Array, { faces = 3, finger = 0 }: { faces?: number; finger?: number } = {}) {
  const facing = Int8Array.from(CORNER, (face, place) => (place < faces ? face : -1)), likelihoods = new Float32Array(3 * CELLS * COLOURS).fill(-2.5);
  for (let place = 0; place < 3; place++) for (let cell = 0; cell < CELLS; cell++) {
    const at = (place * CELLS + cell) * COLOURS, colour = facelets[CELL_FACELET[COMPOSE[CORNER[place]] * CELLS + cell]];
    likelihoods[at + colour] = 0;
    // The same cells of a face stay under the finger.
    if (cell % 3 === 0 && finger) likelihoods[at + ((colour + 1) % COLOURS)] = finger;
  }
  return [facing, likelihoods] as const;
}
const solved = Uint8Array.from(SOLVED_FACELETS), turned = (moves: string) => faceletsOf(applyFaceTurns(SOLVED, moves));
/** Seconds until it stops, and what it is dated. */
function until(seconds: number, at: (frame: number) => { margin: number; look: ReturnType<typeof look> }, fps = 15): { told: number; dated: number } | null {
  const watch = createStopWatch();
  for (let frame = 0; frame < seconds * fps; frame++) {
    const { margin, look: seen } = at(frame), stop = watch.next(margin, ...seen, frame / fps);
    if (stop) return { told: frame / fps, dated: stop.time };
  }
  return null;
}

let checks = 0;
const check = (name: string, got: unknown, is: boolean) => { assert.ok(is, `${name}: ${JSON.stringify(got)}`); checks++; };
for (const fps of [5, 10, 15]) {
  const tracked = until(5, () => ({ margin: TRACKED, look: look(solved) }), fps);
  check(`solved, ${fps} frames a second`, tracked, !!tracked && tracked.told >= 1 && tracked.told <= 1.5 && tracked.dated === 0);
  const lost = until(5, () => ({ margin: LOST, look: look(solved) }), fps);
  check(`solved, the tracker lost, ${fps} frames a second`, lost, !!lost && lost.told >= 1.5 && lost.told <= 2 && lost.dated === 0);
}
const fingers = until(5, () => ({ margin: LOST, look: look(solved, { finger: 0.45 }) }));
check('solved, under fingers', fingers, !!fingers && fingers.told <= 2);
const two = until(5, () => ({ margin: TRACKED, look: look(solved, { faces: 2 }) }));
check('solved, two sides seen and the tracker sure', two, !!two && two.told <= 1.5);
check('two sides that look solved, the tracker lost', null, until(10, () => ({ margin: LOST, look: look(solved, { faces: 2 }) })) === null);
check('the tracker sure of it, not the frames', null, until(10, () => ({ margin: TRACKED, look: look(turned('R')) })) === null);
check('solved for half a second', null, until(10, (frame) => ({ margin: TRACKED, look: look(frame % 30 < 8 ? solved : turned('U')) })) === null);

// Every way one sticker seen can be another colour: it was one corner's that ended a solve.
for (const margin of [LOST, TRACKED]) for (let facelet = 0; facelet < 54; facelet++) {
  const [facing] = look(solved);
  if (![...facing].some((face) => Math.floor(CELL_FACELET[COMPOSE[face] * CELLS] / CELLS) === Math.floor(facelet / CELLS))) continue;
  const wrong = Uint8Array.from(solved, (colour, i) => (i === facelet ? (colour + 2) % COLOURS : colour));
  const stop = until(10, () => ({ margin, look: look(wrong) }));
  check(`sticker ${facelet} wrong`, stop, stop === null);
}
// Then put right: dated from when it was.
const after = until(10, (frame) => ({ margin: frame < 45 ? LOST : TRACKED, look: look(frame < 45 ? turned('U') : solved) }));
check('the last turn after 3 s', after, !!after && after.dated === 3 && after.told <= 4.5);
console.log(`verify-solve-stop: ${checks} checks passed`);
