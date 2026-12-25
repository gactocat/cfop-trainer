// A cube's state as stickers in space, held a given way, for drawing it
// flat (flat-cube.ts' axes: x right, y up, z front, as the user sees it)
// with the piece each sticker is on, so one can be marked wherever it is.
// Pure.

import type { CubeState, Face } from '@/lib/smart-cube/cube-state';
import { FACE_COLOUR, userFace, type CubeColour, type Frame } from '@/lib/smart-cube/holding';
import { CORNER_FACES, EDGE_FACES } from '@/lib/solve/cfop-split';
import type { Vec } from '@/lib/flat-cube';

export interface StateSticker {
  /** Its piece's place, each axis -1, 0 or 1, and the side it faces. */
  pos: Vec;
  normal: Vec;
  colour: CubeColour;
}

const NORMAL: Record<Face, Vec> = { U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] };

/** Where the place between these cube faces is, as held. */
const placeOf = (faces: readonly Face[], frame: Frame): Vec => {
  const pos: Vec = [0, 0, 0];
  for (const face of faces) NORMAL[userFace(frame, face)].forEach((v, i) => { pos[i] += v; });
  return pos;
};

/** Where the corner place `corner` or the edge place `edge` (cube-state.ts' numbers) is on a cube held this way. */
export const cornerPlace = (corner: number, frame: Frame): Vec => placeOf(CORNER_FACES[corner], frame);
export const edgePlace = (edge: number, frame: Frame): Vec => placeOf(EDGE_FACES[edge], frame);

/** The cube's 54 stickers, held this way. */
export function stateStickers(state: CubeState, frame: Frame): StateSticker[] {
  const out: StateSticker[] = (Object.keys(NORMAL) as Face[]).map((side) => ({ pos: NORMAL[side], normal: NORMAL[side], colour: FACE_COLOUR[frame[side]] }));
  const add = (places: readonly Face[][], pieces: readonly number[], turned: readonly number[]) => places.forEach((faces, at) => {
    const pos = placeOf(faces, frame);
    places[pieces[at]].forEach((face, n) => {
      out.push({ pos, normal: NORMAL[userFace(frame, faces[(n + turned[at]) % faces.length])], colour: FACE_COLOUR[face] });
    });
  });
  add(CORNER_FACES, state.cp, state.co);
  add(EDGE_FACES, state.ep, state.eo);
  return out;
}

/** The two views that show every side between them: the 3D player's (top, front, right) and the one from the corner opposite (bottom, back, left). */
export const FLAT_VIEWS = {
  front: { latitude: 35, longitude: 30, sides: [[0, 1, 0], [0, 0, 1], [1, 0, 0]] as Vec[] },
  back: { latitude: -35, longitude: 210, sides: [[0, -1, 0], [0, 0, -1], [-1, 0, 0]] as Vec[] },
} as const;
export type FlatView = keyof typeof FLAT_VIEWS;

/** Whether a piece at this place shows a sticker in the view. */
export const seenFrom = (view: FlatView, place: Vec): boolean =>
  FLAT_VIEWS[view].sides.some((side) => side.reduce((sum, v, i) => sum + v * place[i], 0) === 1);
