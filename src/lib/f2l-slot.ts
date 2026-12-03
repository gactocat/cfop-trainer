import {
  colourFrame, FACE_COLOUR, fitsTop, holdingColours, holdingOf, type CubeColour, type CubeHolding,
} from '@/lib/smart-cube/holding';

// Which slot an F2L case's pair goes into: the slot's two colours (the F2L
// list, its case pages and practice) and, in practice only, its place on
// the cube as it is held.
//
// Every case is defined in the front-right slot of a cube held yellow up,
// blue front (x2 on cubing.js's cube). On the list, a colour turns the cube
// by y before the case is set up, so another pair goes into front-right.
// In practice the cube is held with the Practice orientation's top colour
// and turned (by y) so that the slot's colours sit at its place
// (practiceHolding); the case is set up there by its setup conjugated by
// y: each move renamed for the face it lands on (R U R' at front-left is
// F U F'), one move for one, and the algorithm shown is renamed the same way.

/** A slot's colours, left then right as seen facing the slot from outside it (as a solve's stages show a pair). */
export type F2LSlotColours = 'blue-red' | 'red-green' | 'green-orange' | 'orange-blue';
export const F2L_SLOT_COLOURS: readonly F2LSlotColours[] = ['blue-red', 'red-green', 'green-orange', 'orange-blue'];

/** A slot's place as the cube is held: front-right (the cases' own), back-right, front-left or back-left. */
export type F2LSlotPlace = 'FR' | 'BR' | 'FL' | 'BL';
export const F2L_SLOT_PLACES: readonly F2LSlotPlace[] = ['FR', 'BR', 'FL', 'BL'];

export interface F2LSlot { colours: F2LSlotColours; place: F2LSlotPlace }

/**
 * The slot in front-right of a cube held this way, its colours named as
 * with yellow on top: blue-red for yellow top, blue front (the default
 * holding), so a slot never chosen keeps practice as it was before.
 */
export function defaultF2LSlot(holding: CubeHolding): F2LSlot {
  const { front } = holdingColours(holding);
  const pair = F2L_SLOT_COLOURS.find((colours) => slotColours(colours).includes(front) &&
    slotColours(colours).includes(colourAt(holding, 'R')))!;
  return { colours: pair, place: 'FR' };
}

export const isF2LSlotColours = (value: unknown): value is F2LSlotColours => F2L_SLOT_COLOURS.includes(value as F2LSlotColours);
export const isF2LSlotPlace = (value: unknown): value is F2LSlotPlace => F2L_SLOT_PLACES.includes(value as F2LSlotPlace);

export const slotColours = (colours: F2LSlotColours) => colours.split('-') as [CubeColour, CubeColour];

/** The colour on the side `face` (R, F, L or B) of a cube held this way. */
function colourAt(holding: CubeHolding, face: 'R' | 'F' | 'L' | 'B'): CubeColour {
  const { top, front } = holdingColours(holding);
  return FACE_COLOUR[colourFrame({ top, front })![face]];
}

/** The two sides each place sits between. */
const PLACE_SIDES: Record<F2LSlotPlace, ['F' | 'B', 'R' | 'L']> = { FR: ['F', 'R'], BR: ['B', 'R'], FL: ['F', 'L'], BL: ['B', 'L'] };

/**
 * How an F2L practice holds the cube: the Practice orientation's top colour
 * (yellow or white), turned about it so that the slot's colours sit at the
 * slot's place. The orientation's front colour gives way to the slot.
 */
export function practiceHolding(holding: CubeHolding, slot: F2LSlot): CubeHolding {
  const { top } = holdingColours(holding);
  const pair = slotColours(slot.colours);
  const [a, b] = PLACE_SIDES[slot.place];
  const sides = (['green', 'red', 'blue', 'orange'] as const).filter((front) => fitsTop(top, front));
  for (const front of sides) {
    const turned = holdingOf({ top, front });
    if (turned && pair.includes(colourAt(turned, a)) && pair.includes(colourAt(turned, b))) return turned;
  }
  return holding;
}

/** y turns that bring each pair into front-right (with blue in front to start). */
const COLOUR_TURNS: Record<F2LSlotColours, number> = { 'blue-red': 0, 'red-green': 1, 'green-orange': 2, 'orange-blue': 3 };
/** y turns that take the front-right slot to each place (y takes the front to the left). */
const PLACE_TURNS: Record<F2LSlotPlace, number> = { FR: 0, FL: 1, BL: 2, BR: 3 };

const Y = ['', 'y', 'y2', "y'"] as const;

/** The rotation, before a case's setup, that puts the slot's pair in front-right. */
export const colourRotation = (colours: F2LSlotColours): string => Y[COLOUR_TURNS[colours]];
/** The rotation, after a case's setup, that takes its slot to its place. */
export const placeRotation = (place: F2LSlotPlace): string => Y[PLACE_TURNS[place]];

// What each letter becomes when its move is conjugated by one y (y' X y),
// and whether it then turns the other way: a face moves with the slot (R to
// F, F to L, ...), a slice or rotation follows its new face (M follows B,
// so S'). U, D, E, y and their wide forms are unchanged.
const ONE_Y: Record<string, [string, boolean]> = {
  R: ['F', false], F: ['L', false], L: ['B', false], B: ['R', false],
  r: ['f', false], f: ['l', false], l: ['b', false], b: ['r', false],
  M: ['S', true], S: ['M', false],
  x: ['z', false], z: ['x', true],
};

const flip = (suffix: string): string => {
  // "" <-> "'", "2" stays a half turn, "3" <-> "3'".
  if (suffix === '' || suffix === "'") return suffix ? '' : "'";
  return suffix.endsWith("'") ? suffix.slice(0, -1) : suffix === '2' ? suffix : `${suffix}'`;
};

/**
 * `algorithm` as it is turned in a slot `place` instead of front-right:
 * every move renamed, the rest of the text (groups, brackets) as written.
 */
export function algorithmInPlace(algorithm: string, place: F2LSlotPlace): string {
  const turns = PLACE_TURNS[place];
  if (turns === 0) return algorithm;
  return algorithm.replace(/([RLFBMSUDErlfbudxyz])(w?)(\d*'?)/g, (_, letter: string, wide: string, suffix: string) => {
    let out = letter;
    let inverted = false;
    for (let i = 0; i < turns; i++) {
      const next = ONE_Y[out];
      if (!next) break;
      out = next[0];
      inverted = inverted !== next[1];
    }
    return `${out}${wide}${inverted ? flip(suffix) : suffix}`;
  });
}
