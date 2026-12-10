import {
  colourFrame, FACE_COLOUR, fitsTop, frontFor, holdingColours, holdingOf, oppositeColour,
  type CubeColour, type CubeHolding,
} from '@/lib/smart-cube/holding';

// Which slot an F2L case's pair goes into: the slot's two colours (the F2L
// list, its case pages and practice) and, in practice only, its place on
// the cube as it is held. The cube's bottom (the cross) is chosen with them,
// and the top, opposite it, is the one setting the list and practice share
// (practice-settings-store.ts, tops).
//
// Every case is defined in the front-right slot of a cube held yellow up,
// blue front (x2 on cubing.js's cube). The list holds the cube with the
// chosen top and the slot's colours in front-right (caseHolding); in
// practice the cube is turned about that top so that the slot's colours sit
// at its place (practiceHolding), and the case is set up there by its setup
// conjugated by y: each move renamed for the face it lands on (R U R' at
// front-left is F U F'), one move for one, and the algorithm shown is
// renamed the same way.

/**
 * A slot's colours, left then right as seen facing the slot from outside it
 * with the cross down (as a solve's stages show a pair): in front-right, the
 * front colour then the right one.
 */
export type F2LSlotColours = `${CubeColour}-${CubeColour}`;

/** A slot's place as the cube is held: front-right (the cases' own), back-right, front-left or back-left. */
export type F2LSlotPlace = 'FR' | 'BR' | 'FL' | 'BL';
export const F2L_SLOT_PLACES: readonly F2LSlotPlace[] = ['FR', 'BR', 'FL', 'BL'];

export interface F2LSlot { colours: F2LSlotColours; place: F2LSlotPlace }

export const isF2LSlotPlace = (value: unknown): value is F2LSlotPlace => F2L_SLOT_PLACES.includes(value as F2LSlotPlace);

export const slotColours = (colours: F2LSlotColours) => colours.split('-') as [CubeColour, CubeColour];

/** The colour on the side `face` (R, F, L or B) of a cube held this way. */
function colourAt(holding: CubeHolding, face: 'R' | 'F' | 'L' | 'B'): CubeColour {
  return FACE_COLOUR[colourFrame(holdingColours(holding))![face]];
}

/** The pair in front-right with this top and front. */
const pairAt = (top: CubeColour, front: CubeColour): F2LSlotColours =>
  `${front}-${colourAt(holdingOf({ top, front })!, 'R')}`;

/**
 * The four slots round a cube with this top, each turn of y after the one
 * before: with yellow on top (a white cross) blue-red, red-green,
 * green-orange, orange-blue.
 */
export function slotPairs(top: CubeColour): F2LSlotColours[] {
  const pairs: F2LSlotColours[] = [];
  let front = frontFor(top, 'blue');
  for (let i = 0; i < 4; i++) {
    const pair = pairAt(top, front);
    pairs.push(pair);
    front = slotColours(pair)[1];
  }
  return pairs;
}

/** Two colours that can share a slot (beside each other on the cube); a slot of some top. */
export function isF2LSlotColours(value: unknown): value is F2LSlotColours {
  if (typeof value !== 'string') return false;
  const [a, b, ...rest] = value.split('-');
  const colours: readonly string[] = ['white', 'yellow', 'green', 'blue', 'red', 'orange'];
  return rest.length === 0 && colours.includes(a) && colours.includes(b) && fitsTop(a as CubeColour, b as CubeColour);
}

/**
 * `colours` as a slot round this top: as they are when they are one; read
 * the other way round (saved by versions that named every pair as with
 * yellow on top, a slot of a white top among them); else the slot that
 * keeps one of them in the same side, or the first.
 */
export function slotFor(top: CubeColour, colours: F2LSlotColours): F2LSlotColours {
  const pairs = slotPairs(top);
  const [left, right] = slotColours(colours);
  return pairs.find((pair) => pair === colours)
    ?? pairs.find((pair) => pair === `${right}-${left}`)
    ?? pairs.find((pair) => slotColours(pair)[0] === left)
    ?? pairs.find((pair) => slotColours(pair)[1] === right)
    ?? pairs[0];
}

/** The slot in front-right of a cube with this top and front, so a slot never chosen keeps practice as it was. */
export function defaultF2LSlot(top: CubeColour, front: CubeColour): F2LSlot {
  return { colours: pairAt(top, frontFor(top, front)), place: 'FR' };
}

/** The cross's colour for a top, and the top for a cross. */
export const bottomOf = (top: CubeColour): CubeColour => oppositeColour(top);

/** The two sides each place sits between. */
const PLACE_SIDES: Record<F2LSlotPlace, ['F' | 'B', 'R' | 'L']> = { FR: ['F', 'R'], BR: ['B', 'R'], FL: ['F', 'L'], BL: ['B', 'L'] };

/**
 * How an F2L practice holds the cube: the chosen top, turned about it so
 * that the slot's colours sit at the slot's place. The list holds it with
 * the slot in front-right (caseHolding).
 */
export function practiceHolding(top: CubeColour, slot: F2LSlot): CubeHolding {
  const pair = slotColours(slotFor(top, slot.colours));
  const [a, b] = PLACE_SIDES[slot.place];
  for (const front of (['green', 'red', 'blue', 'orange', 'white', 'yellow'] as const).filter((front) => fitsTop(top, front))) {
    const turned = holdingOf({ top, front })!;
    if (pair.includes(colourAt(turned, a)) && pair.includes(colourAt(turned, b))) return turned;
  }
  return holdingOf({ top, front: pair[0] })!;
}

/** How the F2L list and case pages hold the cube: the chosen top, the slot's colours in front-right. */
export const caseHolding = (top: CubeColour, colours: F2LSlotColours): CubeHolding =>
  practiceHolding(top, { colours, place: 'FR' });

/** y turns that take the front-right slot to each place (y takes the front to the left). */
const PLACE_TURNS: Record<F2LSlotPlace, number> = { FR: 0, FL: 1, BL: 2, BR: 3 };

const Y = ['', 'y', 'y2', "y'"] as const;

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
