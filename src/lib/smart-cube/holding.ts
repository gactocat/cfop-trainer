// How the user holds the cube, relative to the smart cube's own frame (white
// on U, green on F). A frame maps each position the user sees to the cube face
// sitting there; face turns keep their direction under any rotation.

import type { Amount, Face } from '@/lib/smart-cube/cube-state';

/**
 * How a practice's cube is held, by its top and front colours: any top
 * colour with any front colour beside it, 24 in all (F2L's top is the one
 * opposite its cross, OLL's and PLL's is the last layer). Versions before
 * kept only yellow or white on top (CUBE_HOLDINGS), and before that only
 * yellow-blue, yellow-green and white-green.
 */
export type CubeColour = 'white' | 'yellow' | 'green' | 'blue' | 'red' | 'orange';
const OPPOSITE_COLOUR: Record<CubeColour, CubeColour> = { white: 'yellow', yellow: 'white', green: 'blue', blue: 'green', red: 'orange', orange: 'red' };

export type CubeHolding = `${CubeColour}-${CubeColour}`;
/** The holdings with yellow or white on top, in the order links number them (practice-link.ts, solve-link.ts). */
export const CUBE_HOLDINGS: readonly CubeHolding[] = [
  'yellow-blue', 'yellow-green', 'yellow-red', 'yellow-orange',
  'white-green', 'white-blue', 'white-red', 'white-orange',
];
/** Yellow on top, blue in front: the orientation of the app's 3D views (x2). */
export const DEFAULT_HOLDING: CubeHolding = 'yellow-blue';

export type Frame = Readonly<Record<Face, Face>>;

// Written out (colourFrame, below, builds them from rotations defined later
// in this module): each is colourFrame of its top and front colours. The
// other holdings are built by colourFrame on first use.
const HOLDING_FRAMES: Partial<Record<CubeHolding, Frame>> = {
  'yellow-blue': { U: 'D', R: 'R', F: 'B', D: 'U', L: 'L', B: 'F' },
  'yellow-green': { U: 'D', R: 'L', F: 'F', D: 'U', L: 'R', B: 'B' },
  'yellow-red': { U: 'D', R: 'F', F: 'R', D: 'U', L: 'B', B: 'L' },
  'yellow-orange': { U: 'D', R: 'B', F: 'L', D: 'U', L: 'F', B: 'R' },
  'white-green': { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' },
  'white-blue': { U: 'U', R: 'L', F: 'B', D: 'D', L: 'R', B: 'F' },
  'white-red': { U: 'U', R: 'B', F: 'R', D: 'D', L: 'F', B: 'L' },
  'white-orange': { U: 'U', R: 'F', F: 'L', D: 'D', L: 'B', B: 'R' },
};

/** The holding's frame; an unknown name reads as the default holding. */
export function holdingFrame(holding: CubeHolding): Frame {
  const known = HOLDING_FRAMES[holding];
  if (known) return known;
  const [top, front] = holding.split('-') as [CubeColour, CubeColour];
  const frame = colourFrame({ top, front }) ?? HOLDING_FRAMES[DEFAULT_HOLDING]!;
  HOLDING_FRAMES[holding] = frame;
  return frame;
}

/** Every holding: those with yellow or white on top first, as links number them, then the others. */
export const ALL_HOLDINGS: readonly CubeHolding[] = [
  ...CUBE_HOLDINGS,
  ...(['green', 'blue', 'red', 'orange'] as const).flatMap((top) =>
    (['white', 'yellow', 'green', 'blue', 'red', 'orange'] as const)
      .filter((front) => front !== top && front !== OPPOSITE_COLOUR[top])
      .map((front): CubeHolding => `${top}-${front}`)),
];

export const isCubeHolding = (value: unknown): value is CubeHolding => ALL_HOLDINGS.includes(value as CubeHolding);

/** The holding with these colours; null when the front does not sit beside the top. */
export function holdingOf({ top, front }: ColourHolding): CubeHolding | null {
  const name = `${top}-${front}`;
  return isCubeHolding(name) ? name : null;
}

/** A named holding's frame, or a frame as it is. */
export const toFrame = (holding: CubeHolding | Frame): Frame => (typeof holding === 'string' ? holdingFrame(holding) : holding);

/**
 * The rotation that shows cubing.js's default cube (white U, green F) in this
 * holding, for a player's setup: yellow-blue matches the app's 3D views.
 */
export function displayRotation(holding: CubeHolding): string {
  return frameRotation(holdingFrame(holding));
}

/** The cube face that is the last layer (the face on top) when held this way. */
export const lastLayerFace = (holding: CubeHolding): Face => holdingFrame(holding).U;

// --- Holdings by colour: any top colour with any front colour beside it.

export const CUBE_COLOURS: readonly CubeColour[] = ['white', 'yellow', 'green', 'blue', 'red', 'orange'];
/** The colour of each of the cube's own faces (white U, green F). */
export const FACE_COLOUR: Readonly<Record<Face, CubeColour>> = { U: 'white', R: 'red', F: 'green', D: 'yellow', L: 'orange', B: 'blue' };
const COLOUR_FACE = Object.fromEntries(Object.entries(FACE_COLOUR).map(([face, colour]) => [colour, face])) as Record<CubeColour, Face>;
const OPPOSITE_FACE: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };

export interface ColourHolding {
  top: CubeColour;
  front: CubeColour;
}

/** The cube's own face with this colour (white U, green F). */
export const colourFace = (colour: CubeColour): Face => COLOUR_FACE[colour];

export const oppositeColour = (colour: CubeColour): CubeColour => FACE_COLOUR[OPPOSITE_FACE[COLOUR_FACE[colour]]];

/** A front colour can be any colour but the top one and its opposite. */
export const fitsTop = (top: CubeColour, front: CubeColour) => front !== top && front !== oppositeColour(top);

/** The named holding as colours, e.g. yellow-blue is yellow top, blue front. */
export function holdingColours(holding: CubeHolding): ColourHolding {
  return frameColours(holdingFrame(holding));
}

/**
 * The front colour for a top: `preferred` when it sits beside the top, else
 * blue (the default holding's front), else red (its right).
 */
export const frontFor = (top: CubeColour, preferred: CubeColour): CubeColour =>
  fitsTop(top, preferred) ? preferred : fitsTop(top, 'blue') ? 'blue' : 'red';

/** A frame's top and front colours. */
export const frameColours = (frame: Frame): ColourHolding => ({ top: FACE_COLOUR[frame.U], front: FACE_COLOUR[frame.F] });

// The 24 ways to hold the cube, each reached from the cube's own frame by
// rotations. Built on first use (rotateFrame's table is defined below).
let allFrames: readonly Frame[] | null = null;
function everyFrame(): readonly Frame[] {
  const identity: Frame = { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' };
  const tops: ['x' | 'z', number][] = [['x', 0], ['x', 1], ['x', 2], ['x', 3], ['z', 1], ['z', 3]];
  allFrames ??= tops.flatMap(([axis, times]) => [0, 1, 2, 3].map((y) => rotateFrame(rotateFrame(identity, axis, times), 'y', y)));
  return allFrames;
}

/** The frame for a top and front colour; null when they do not fit together. */
export function colourFrame({ top, front }: ColourHolding): Frame | null {
  if (!fitsTop(top, front)) return null;
  return everyFrame().find((frame) => frame.U === COLOUR_FACE[top] && frame.F === COLOUR_FACE[front]) ?? null;
}

// Where each position takes its content from when the whole cube is rotated
// once: x follows R (F moves up), y follows U (R moves to F), z follows F (U moves right).
const SOURCE: Record<'x' | 'y' | 'z', Partial<Record<Face, Face>>> = {
  x: { U: 'F', F: 'D', D: 'B', B: 'U' },
  y: { F: 'R', R: 'B', B: 'L', L: 'F' },
  z: { U: 'L', L: 'D', D: 'R', R: 'U' },
};

export function rotateFrame(frame: Frame, axis: 'x' | 'y' | 'z', times: number): Frame {
  let cur: Record<Face, Face> = { ...frame };
  for (let i = 0; i < ((times % 4) + 4) % 4; i++) {
    const next = { ...cur };
    for (const [pos, from] of Object.entries(SOURCE[axis]) as [Face, Face][]) next[pos] = cur[from];
    cur = next;
  }
  return cur;
}

const IDENTITY: Frame = { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' };
const ROTATION_SUFFIX = ['', '', '2', "'"];
const sameFrame = (a: Frame, b: Frame) => a.U === b.U && a.F === b.F;
type Rotation = readonly (readonly ['x' | 'y' | 'z', number])[];
let shortest: readonly Rotation[] | null = null;
// Every rotation, shortest first: none, one, or a turn about x or z then one about y.
function rotationsByLength(): readonly Rotation[] {
  const turns = (axis: 'x' | 'y' | 'z') => [1, 2, 3].map((times) => [axis, times] as const);
  shortest ??= [[], ...[...turns('x'), ...turns('y'), ...turns('z')].map((r) => [r]),
    ...[...turns('x'), ...turns('z')].flatMap((r) => turns('y').map((y) => [r, y]))];
  return shortest;
}

/** The shortest whole-cube rotation from holding the cube in `from` to holding it in `to`, e.g. "z" or "x2 y". */
export function rotationBetween(from: Frame, to: Frame): string {
  const rotation = rotationsByLength().find((r) => sameFrame(r.reduce((f, [axis, times]) => rotateFrame(f, axis, times), from), to)) ?? [];
  return rotation.map(([axis, times]) => `${axis}${ROTATION_SUFFIX[times]}`).join(' ');
}

/**
 * The cube turned over from `from` so that the `down` colour is at the
 * bottom, by the fewest whole-cube rotations: none when it is there already,
 * x2 from the top, x' from the front, x from the back, z from the right and
 * z' from the left. White top, green front with a white cross turns x2 to
 * yellow top, blue front.
 */
export function turnedDown(from: Frame, down: CubeColour): { frame: Frame; rotation: string } {
  const face = COLOUR_FACE[down];
  for (const rotation of rotationsByLength()) {
    const frame = rotation.reduce((f, [axis, times]) => rotateFrame(f, axis, times), from);
    if (frame.D === face) return { frame, rotation: rotation.map(([axis, times]) => `${axis}${ROTATION_SUFFIX[times]}`).join(' ') };
  }
  return { frame: from, rotation: '' };
}

/** The rotation that shows the cube held in `frame`, from its own (white U, green F; cubing.js's default view). */
export const frameRotation = (frame: Frame): string => rotationBetween(IDENTITY, frame);

/** The user-frame face currently showing cube face `face`. */
export function userFace(frame: Frame, face: Face): Face {
  return (Object.keys(frame) as Face[]).find((pos) => frame[pos] === face)!;
}

const SUFFIX: Record<Amount, string> = { 1: '', 2: '2', 3: "'" };

/** A cube-frame turn written in the user's notation for this frame, e.g. "R'". */
export function userNotation(frame: Frame, face: Face, amount: Amount): string {
  return `${userFace(frame, face)}${SUFFIX[amount]}`;
}
