// The cube as the video reader sees it: 54 facelets in the order U R F D L B
// (each face row by row, as Kociemba writes them), its turns as permutations
// of them, and the 24 ways a cube can stand. Axes: x to R, y to U, z to F.
// Everything is worked out once, when first imported. Pure.

import type { Face } from '@/lib/smart-cube/cube-state';
import { apply3, multiply3, sameness, transpose3, type Mat3, type Vec3 } from '@/lib/video-reader/linear';

/** The faces in facelet order; a colour is the index of the face it belongs to. */
export const FACELET_FACES: readonly Face[] = ['U', 'R', 'F', 'D', 'L', 'B'];
export const FACELETS = 54;
export const CELLS = 9;
export const COLOURS = 6;
/** Facelets of the solved cube. */
export const SOLVED_FACELETS = Uint8Array.from({ length: FACELETS }, (_, i) => Math.floor(i / CELLS));

/** Out of each face, in facelet order. */
export const FACE_AXIS: readonly Vec3[] = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
/** The face opposite each. */
export const OPPOSITE = [3, 4, 5, 0, 1, 2] as const;

const key = (p: Vec3, n: Vec3) => `${p}|${n}`;

/** Where each facelet sits: the centre of its cubie, and the way it faces. */
export const FACELET_AT: readonly { cubie: Vec3; normal: Vec3 }[] = FACELET_FACES.flatMap((face, f) => (
  Array.from({ length: CELLS }, (_, i) => {
    const a = (i % 3) - 1, b = 1 - Math.floor(i / 3);
    const cubie: Record<Face, Vec3> = { U: [a, 1, -b], R: [1, b, -a], F: [a, b, 1], D: [a, -1, b], L: [-1, b, a], B: [-a, b, -1] };
    return { cubie: cubie[face], normal: FACE_AXIS[f] };
  })
));
const faceletIndex = new Map(FACELET_AT.map(({ cubie, normal }, i) => [key(cubie, normal), i]));

/** A quarter turn, `times` over, right-handed about x, y or z (0 to 2). */
function quarterTurns(axis: number, times: number): Mat3 {
  const [c, s] = [[1, 0], [0, 1], [-1, 0], [0, -1]][((times % 4) + 4) % 4];
  const i = (axis + 1) % 3, j = (axis + 2) % 3;
  const m = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  m[i * 3 + i] = c;
  m[j * 3 + j] = c;
  m[i * 3 + j] = -s;
  m[j * 3 + i] = s;
  return m;
}

// --- Turns: face * 3 + (quarters - 1), so U U2 U' R R2 R' F ...

export const TURNS = 18;
export const turnIndex = (face: number, quarters: number) => face * 3 + quarters - 1;
export const turnFace = (turn: number) => Math.floor(turn / 3);
/** Clockwise quarter turns, 1 to 3. */
export const turnQuarters = (turn: number) => (turn % 3) + 1;
export const inverseTurn = (turn: number) => turnIndex(turnFace(turn), 4 - turnQuarters(turn));
export const TURN_SUFFIX = ['', '', '2', "'"] as const;

/** After a turn, facelet i shows what TURN_FROM[turn * 54 + i] showed before. */
export const TURN_FROM = new Uint8Array(TURNS * FACELETS);
for (let turn = 0; turn < TURNS; turn++) {
  const axisVector = FACE_AXIS[turnFace(turn)];
  const axis = axisVector.findIndex((v) => v !== 0);
  // Clockwise seen from outside is left-handed about the way the face points.
  const m = quarterTurns(axis, -axisVector[axis] * turnQuarters(turn));
  FACELET_AT.forEach(({ cubie, normal }, from) => {
    const moves = cubie[axis] === axisVector[axis];
    const to = moves ? faceletIndex.get(key(apply3(m, cubie), apply3(m, normal)))! : from;
    TURN_FROM[turn * FACELETS + to] = from;
  });
}

export function turnFacelets(state: Uint8Array, turn: number): Uint8Array {
  const out = new Uint8Array(FACELETS);
  for (let i = 0; i < FACELETS; i++) out[i] = state[TURN_FROM[turn * FACELETS + i]];
  return out;
}

/** The facelets as they look in a mirror (left for right), which no turning makes: MIRRORED[i] is what i shows there. */
const MIRRORED = FACELET_AT.map(({ cubie, normal }) => {
  const flip = ([x, y, z]: Vec3): Vec3 => [x === 0 ? 0 : -x, y, z];
  return faceletIndex.get(key(flip(cubie), flip(normal)))!;
});
export const mirrorFacelets = (state: Uint8Array): Uint8Array => state.map((_, i) => state[MIRRORED[i]]);

// --- The 24 ways to stand

export const STANDINGS = 24;
/** Each as a rotation matrix. The first is upright. */
export const ROTATION: readonly Mat3[] = (() => {
  const found = new Map<string, Mat3>();
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) for (let c = 0; c < 4; c++) {
    const m = multiply3(multiply3(quarterTurns(0, a), quarterTurns(1, b)), quarterTurns(2, c));
    if (!found.has(String(m))) found.set(String(m), m);
  }
  return [...found.values()];
})();
const rotationIndex = new Map(ROTATION.map((m, i) => [String(m), i]));
/** The index of a rotation matrix that is one of the 24 but for rounding. */
export const standingOf = (m: Mat3): number => rotationIndex.get(String(m.map(Math.round)))!;

/** ROTATION[COMPOSE[a * 24 + b]] is ROTATION[a] times ROTATION[b]. */
export const COMPOSE = Uint8Array.from({ length: STANDINGS * STANDINGS }, (_, i) => standingOf(multiply3(ROTATION[Math.floor(i / STANDINGS)], ROTATION[i % STANDINGS])));
export const compose = (a: number, b: number) => COMPOSE[a * STANDINGS + b];
export const INVERSE = Uint8Array.from(ROTATION, (m) => standingOf(transpose3(m)));
/** Whether two of them are more than a quarter turn about one axis apart. */
export const isFar = (a: number, b: number) => sameness(ROTATION[a], ROTATION[b]) < 1;

/**
 * A face's frame is ROTATION[s] with columns right, up and out of the face:
 * CELL_FACELET[s * 9 + cell] is the facelet seen at that cell, row by row.
 */
export const CELL_FACELET = Uint8Array.from({ length: STANDINGS * CELLS }, (_, i) => {
  const m = ROTATION[Math.floor(i / CELLS)], cell = i % CELLS;
  return faceletIndex.get(key(apply3(m, [(cell % 3) - 1, 1 - Math.floor(cell / 3), 1]), apply3(m, [0, 0, 1])))!;
});

/** How a face standing so stands in a mirror (left for right); its cells are then read from the right. */
export const MIRRORED_STANDING = Uint8Array.from(ROTATION, (m) => standingOf(m.map((v, i) => (Math.floor(i / 3) === 0) !== (i % 3 === 0) ? -v : v) as unknown as Mat3));

/** The face a rotation of the cube carries `face` to. */
export function carriedTo(standing: number, face: number): number {
  const to = String(apply3(ROTATION[standing], FACE_AXIS[face]));
  return FACE_AXIS.findIndex((axis) => String(axis) === to);
}

/** The rotation of the whole cube by clockwise quarter turns seen from R, U or F (0 to 2), as x, y and z are written. */
export const wholeTurn = (axis: number, quarters: number): number => standingOf(quarterTurns(axis, -quarters));
/** Each of the 24 as x, y or z (axis 0 to 2) and its clockwise quarters; null when it takes two. */
export const AXIS_TURN: readonly ({ axis: number; quarters: number } | null)[] = ROTATION.map((_, standing) => {
  for (let axis = 0; axis < 3; axis++) for (let quarters = 1; quarters < 4; quarters++) if (wholeTurn(axis, quarters) === standing) return { axis, quarters };
  return null;
});

