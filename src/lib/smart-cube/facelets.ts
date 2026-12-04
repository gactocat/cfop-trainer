// A facelets string (Kociemba order: U R F D L B, nine each, every face read
// with U or F on top as in toKociembaFacelets) back to the cubie arrays the
// FACELETS event carries. For cubes that report stickers instead of pieces.

import { CORNER_FACELET_MAP, EDGE_FACELET_MAP, toKociembaFacelets } from '@/lib/smart-cube/gan-gen4';

const FACES = 'URFDLB';

export interface CubieArrays {
  CP: number[];
  CO: number[];
  EP: number[];
  EO: number[];
}

/** The cubie arrays of a facelets string; null when the stickers are not a cube's. */
export function cubieFromFacelets(facelets: string): CubieArrays | null {
  if (facelets.length !== 54) return null;
  const face = (i: number) => FACES[Math.floor(i / 9)];
  const CP: number[] = [], CO: number[] = [], EP: number[] = [], EO: number[] = [];
  for (let i = 0; i < 8; i++) {
    let found = false;
    for (let j = 0; j < 8 && !found; j++) {
      for (let o = 0; o < 3 && !found; o++) {
        if ([0, 1, 2].every((p) => facelets[CORNER_FACELET_MAP[i][(p + o) % 3]] === face(CORNER_FACELET_MAP[j][p]))) {
          CP.push(j);
          CO.push(o);
          found = true;
        }
      }
    }
    if (!found) return null;
  }
  for (let i = 0; i < 12; i++) {
    let found = false;
    for (let j = 0; j < 12 && !found; j++) {
      for (let o = 0; o < 2 && !found; o++) {
        if ([0, 1].every((p) => facelets[EDGE_FACELET_MAP[i][(p + o) % 2]] === face(EDGE_FACELET_MAP[j][p]))) {
          EP.push(j);
          EO.push(o);
          found = true;
        }
      }
    }
    if (!found) return null;
  }
  if (new Set(CP).size !== 8 || new Set(EP).size !== 12) return null;
  // The centres must be where the string says.
  if ([4, 13, 22, 31, 40, 49].some((c, f) => facelets[c] !== FACES[f])) return null;
  return toKociembaFacelets(CP, CO, EP, EO) === facelets ? { CP, CO, EP, EO } : null;
}
