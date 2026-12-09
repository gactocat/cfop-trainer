// A solve stage's stickering for the 3D cube: the pieces the stage is about
// in colour, every other piece grey ('ignored'), as a case's page shows its
// case (f2l-stickering-mask.ts, oll-stickering-mask.ts).
//   cross: the cross's four edges and the six centres;
//   F2L:   the pair going in (its corner and edge), the pairs already in
//          their slots (`filled`: no slot to use), the cross under it and the centres;
//   OLL:   the last layer's top colour only;
//   PLL:   the last layer whole and the centres.
//
// The mask follows pieces, named by where they sit solved in cubing.js's
// 3x3x3 (whose colours are FACE_COLOUR's: white U, green F, red R, ...),
// each piece's facelets in the order of its name:
//   CORNERS: UFR URB UBL ULF DRF DFL DLB DBR
//   EDGES:   UF UR UB UL DF DR DB DL FR FL BR BL
//   CENTERS: U L F R B D

import type { Face } from '@/lib/smart-cube/cube-state';

const OPPOSITE: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };

const CUBING_CORNERS = ['UFR', 'URB', 'UBL', 'ULF', 'DRF', 'DFL', 'DLB', 'DBR'] as const;
const CUBING_EDGES = ['UF', 'UR', 'UB', 'UL', 'DF', 'DR', 'DB', 'DL', 'FR', 'FL', 'BR', 'BL'] as const;
const CUBING_CENTERS = ['U', 'L', 'F', 'R', 'B', 'D'] as const;

/**
 * What a stage's cube shows in colour: `cross` is the face its cross is on,
 * `slot` an F2L pair's two side faces, `filled` those of each slot with its
 * pair in as the stage began.
 */
export type StageFocus =
  | { stage: 'cross'; cross: Face }
  | { stage: 'f2l'; cross: Face; slot: readonly Face[]; filled?: readonly (readonly Face[])[] }
  | { stage: 'oll' | 'pll'; cross: Face };

type Facelet = 'regular' | 'ignored';
const piece = (name: string, shown: (face: Face) => boolean) => ({
  facelets: [...name].map((face): Facelet => (shown(face as Face) ? 'regular' : 'ignored')),
});
const whole = (name: string, shown: boolean) => piece(name, () => shown);

/** The stage's pieces in colour, the rest grey. */
export function stageStickeringMask(focus: StageFocus) {
  const top = OPPOSITE[focus.cross];
  const has = (name: string, face: Face) => name.includes(face);
  // An F2L stage's slots in colour: the pair's and the filled ones.
  const inSlot = (name: string) => focus.stage === 'f2l' && [focus.slot, ...(focus.filled ?? [])].some((slot) => slot.every((f) => has(name, f)));
  const corner = (name: string) => {
    if (focus.stage === 'f2l') return whole(name, has(name, focus.cross) && inSlot(name));
    if (focus.stage === 'oll') return piece(name, (f) => has(name, top) && f === top);
    return whole(name, focus.stage === 'pll' && has(name, top));
  };
  const edge = (name: string) => {
    if (focus.stage === 'cross') return whole(name, has(name, focus.cross));
    if (focus.stage === 'f2l') return whole(name, has(name, focus.cross) || inSlot(name));
    if (focus.stage === 'oll') return piece(name, (f) => has(name, top) && f === top);
    return whole(name, has(name, top));
  };
  const centre = (name: string) => ({ facelets: Array<Facelet>(4).fill(focus.stage !== 'oll' || name === top ? 'regular' : 'ignored') });
  return {
    orbits: {
      CORNERS: { pieces: CUBING_CORNERS.map(corner) },
      EDGES: { pieces: CUBING_EDGES.map(edge) },
      CENTERS: { pieces: CUBING_CENTERS.map(centre) },
    },
  };
}
