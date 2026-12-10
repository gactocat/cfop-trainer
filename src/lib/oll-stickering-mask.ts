// OLL views are held with the list's top (x2 for yellow U, blue F, red R).
// Stickering follows physical pieces, so the top colour's facelets are
// shown wherever that colour's face is on cubing.js's puzzle. Side colours
// carry no information for OLL recognition.
type Facelet = 'regular' | 'ignored';
interface PieceMask { facelets: Facelet[] }
const ignored = (count: number): PieceMask => ({ facelets: Array<Facelet>(count).fill('ignored') });

// cubing.js's pieces by the faces they sit on when solved, facelets in the order of the name.
const CORNER_NAMES = ['UFR', 'URB', 'UBL', 'ULF', 'DRF', 'DFL', 'DLB', 'DBR'];
const EDGE_NAMES = ['UF', 'UR', 'UB', 'UL', 'DF', 'DR', 'DB', 'DL', 'FR', 'FL', 'BR', 'BL'];
const CENTER_NAMES = ['U', 'L', 'F', 'R', 'B', 'D'];
const topColour = (name: string, lastLayer: string): PieceMask => ({ facelets: [...name].map((face): Facelet => (face === lastLayer ? 'regular' : 'ignored')) });

/**
 * Show only the last layer's top colour, given which face of cubing.js's
 * puzzle (white U, green F) it is: D (yellow) when yellow is on top, U
 * (white) when white is, any face for another top.
 */
export function ollStickeringMask(lastLayer: 'U' | 'R' | 'F' | 'D' | 'L' | 'B') {
  const piece = (name: string) => (name.includes(lastLayer) ? topColour(name, lastLayer) : ignored(name.length));
  return {
    orbits: {
      CORNERS: { pieces: CORNER_NAMES.map(piece) },
      EDGES: { pieces: EDGE_NAMES.map(piece) },
      CENTERS: { pieces: CENTER_NAMES.map((name) => (name === lastLayer ? { facelets: ['regular' as Facelet] } : ignored(1))) },
    },
  };
}

export const OLL_STICKERING_MASK = ollStickeringMask('D');
