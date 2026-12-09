// A cross's stickering for the 3D cube: the cross's four edges and the six
// centres in colour, every other piece grey ('ignored').
//
// The mask follows pieces, named by where they sit solved in cubing.js's
// 3x3x3 (whose colours are FACE_COLOUR's: white U, green F, red R, ...):
//   EDGES:   UF UR UB UL DF DR DB DL FR FL BR BL
//   CENTERS: U L F R B D

import { colourFace, type CubeColour } from '@/lib/smart-cube/holding';

const CUBING_EDGES = ['UF', 'UR', 'UB', 'UL', 'DF', 'DR', 'DB', 'DL', 'FR', 'FL', 'BR', 'BL'] as const;

const piece = (facelets: number, shown: boolean) => ({ facelets: Array<string>(facelets).fill(shown ? 'regular' : 'ignored') });

/** The cross of `colour` (its four edges) and the centres in colour, the rest grey. */
export function crossStickeringMask(colour: CubeColour) {
  const face = colourFace(colour);
  return {
    orbits: {
      CORNERS: { pieces: Array.from({ length: 8 }, () => piece(3, false)) },
      EDGES: { pieces: CUBING_EDGES.map((name) => piece(2, name.includes(face))) },
      CENTERS: { pieces: Array.from({ length: 6 }, () => piece(4, true)) },
    },
  };
}
