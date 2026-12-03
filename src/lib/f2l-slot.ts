import type { CubeColour } from '@/lib/smart-cube/holding';

// Where the F2L list and case pages draw a case's pair: the slot's two
// colours and its place on the cube, with yellow on top as always.
//
// Every case is defined in the front-right slot of a cube held yellow up,
// blue front (x2 on cubing.js's cube). A colour turns the cube by y before
// the case is set up, so another pair goes into front-right; a place turns
// it by y after, so the slot moves round the cube with its colours. The
// algorithm played in that place is the case's own, conjugated by the same
// y: each move renamed for the face it lands on (R U R' at front-left is
// F U F'), one move for one, so a row's moves still follow the playback.

/** A slot's colours, left then right as seen facing the slot from outside it (as a solve's stages show a pair). */
export type F2LSlotColours = 'blue-red' | 'red-green' | 'green-orange' | 'orange-blue';
export const F2L_SLOT_COLOURS: readonly F2LSlotColours[] = ['blue-red', 'red-green', 'green-orange', 'orange-blue'];

/** A slot's place: front-right (the cases' own), back-right, front-left or back-left. */
export type F2LSlotPlace = 'FR' | 'BR' | 'FL' | 'BL';
export const F2L_SLOT_PLACES: readonly F2LSlotPlace[] = ['FR', 'BR', 'FL', 'BL'];

export interface F2LSlot { colours: F2LSlotColours; place: F2LSlotPlace }
export const DEFAULT_F2L_SLOT: F2LSlot = { colours: 'blue-red', place: 'FR' };

export const isF2LSlotColours = (value: unknown): value is F2LSlotColours => F2L_SLOT_COLOURS.includes(value as F2LSlotColours);
export const isF2LSlotPlace = (value: unknown): value is F2LSlotPlace => F2L_SLOT_PLACES.includes(value as F2LSlotPlace);

export const slotColours = (colours: F2LSlotColours) => colours.split('-') as [CubeColour, CubeColour];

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
