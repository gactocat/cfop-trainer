// The top rows of the back and left faces on a 3D cube that shows an algorithm.
//
// A last layer case is read from all four sides of the top layer, but the
// camera sees only the front and right. cubing.js can float a "hint" of every
// hidden sticker beside the cube; the app turns those off, except for the
// six stickers of the back and left faces' top rows on a cube that shows an
// OLL or PLL algorithm (a case page, a practice). An F2L case floats none
// (its last layer is grey), and the solve's cubes keep none.
//
// A stickering mask follows pieces, not places, so the mask is worked out
// again from the cube's pattern each time a move ends: the hint of whichever
// sticker now sits in those rows is shown, every other hint is hidden.
// Places are the screen's: a holding's rotation is part of the pattern, so
// "back", "left" and "top" are as the cube is drawn.
//
// An F2L practice whose slot is not front-right (f2l-slot.ts) floats the
// back and left faces whole, their middle and bottom rows too, so the slot
// the pair goes into can be seen.
//
// Piece and facelet order follow cubing.js's 3x3x3 KPuzzle (v0.63):
//   CORNERS: UFR, URB, UBL, ULF, DRF, DFL, DLB, DBR (facelets in the order of the name)
//   EDGES:   UF, UR, UB, UL, DF, DR, DB, DL, FR, FL, BR, BL

type FaceletMask = string | { mask: string; hintMask?: string };
interface PieceMask { facelets: (FaceletMask | null)[] }
export interface StickeringMask { orbits: Record<string, { pieces: (PieceMask | null)[] }> }

interface PatternOrbit { pieces: number[]; orientation: number[] }
interface PatternLike { patternData: Record<string, PatternOrbit> }

/** A hidden sticker's place: [orbit, place, facelet of that place that faces back or left]. */
type HiddenSticker = readonly [string, number, number];

/** The hidden top rows' places. */
const HIDDEN_TOP_ROWS: readonly HiddenSticker[] = [
  ['CORNERS', 1, 2], // URB, back
  ['EDGES', 2, 1], // UB
  ['CORNERS', 2, 1], // UBL, back
  ['CORNERS', 2, 2], // UBL, left
  ['EDGES', 3, 1], // UL
  ['CORNERS', 3, 1], // ULF, left
];

/** The back and left faces' middle and bottom rows (a centre's place shows it whatever its facelet). */
export const HIDDEN_SIDE_ROWS: readonly HiddenSticker[] = [
  ['EDGES', 10, 0], // BR, back
  ['CENTERS', 4, 0], // B
  ['EDGES', 11, 0], // BL, back
  ['CORNERS', 7, 1], // DBR, back
  ['EDGES', 6, 1], // DB, back
  ['CORNERS', 6, 2], // DLB, back
  ['EDGES', 11, 1], // BL, left
  ['CENTERS', 1, 0], // L
  ['EDGES', 9, 1], // FL, left
  ['CORNERS', 6, 1], // DLB, left
  ['EDGES', 7, 1], // DL, left
  ['CORNERS', 5, 2], // DFL, left
];

const FACELETS: Record<string, [pieces: number, facelets: number]> = { CORNERS: [8, 3], EDGES: [12, 2], CENTERS: [6, 4] };

const maskOf = (facelet: FaceletMask | null | undefined) => (facelet == null ? 'regular' : typeof facelet === 'string' ? facelet : facelet.mask);

/**
 * `base` with every hint hidden but those of the stickers in the back and
 * left top rows of `pattern` (or `places`), which look as `base` has
 * those stickers.
 */
export function hiddenTopRowsMask(base: StickeringMask | null, pattern: PatternLike, places: readonly HiddenSticker[] = HIDDEN_TOP_ROWS): StickeringMask {
  const shown = new Set<string>();
  for (const [orbit, place, facelet] of places) {
    const { pieces, orientation } = pattern.patternData[orbit];
    const count = FACELETS[orbit][1];
    if (orbit === 'CENTERS') {
      for (let f = 0; f < count; f++) shown.add(`${orbit}:${pieces[place]}:${f}`);
      continue;
    }
    // The sticker in a place's facelet f is its piece's facelet (f + orientation),
    // as cubing.js's 3D cube numbers them (checked on twisted corners).
    shown.add(`${orbit}:${pieces[place]}:${(facelet + orientation[place]) % count}`);
  }
  const orbits: StickeringMask['orbits'] = {};
  for (const [orbit, [pieceCount, faceletCount]] of Object.entries(FACELETS)) {
    orbits[orbit] = {
      pieces: Array.from({ length: pieceCount }, (_, piece) => ({
        facelets: Array.from({ length: faceletCount }, (_, facelet) => {
          const mask = maskOf(base?.orbits[orbit]?.pieces[piece]?.facelets[facelet]);
          return { mask, hintMask: shown.has(`${orbit}:${piece}:${facelet}`) ? mask : 'invisible' };
        }),
      })),
    };
  }
  return { orbits };
}

interface ShownPlayer {
  setAttribute(name: string, value: string): void;
  experimentalStickeringMaskOrbits: unknown;
  experimentalModel: {
    currentPattern: {
      addFreshListener(listener: (pattern: PatternLike) => void): void;
      removeFreshListener(listener: (pattern: PatternLike) => void): void;
    };
  };
}

/**
 * Shows the hidden top rows' hints on a 3D player, as `base` colours the
 * cube (null: every colour), from now on as the cube turns, with `more`
 * hidden stickers (HIDDEN_SIDE_ROWS). Returns the way to stop; the player keeps
 * its last mask.
 */
export function showHiddenTopRows(player: HTMLElement, base: StickeringMask | null, more: readonly HiddenSticker[] = []): () => void {
  const shown = player as unknown as ShownPlayer;
  const places = [...HIDDEN_TOP_ROWS, ...more];
  const follow = (pattern: PatternLike) => {
    shown.experimentalStickeringMaskOrbits = hiddenTopRowsMask(base, pattern, places);
  };
  shown.setAttribute('experimental-initial-hint-facelets-animation', 'none');
  shown.setAttribute('hint-facelets', 'floating');
  const pattern = shown.experimentalModel.currentPattern;
  pattern.addFreshListener(follow);
  return () => pattern.removeFreshListener(follow);
}
