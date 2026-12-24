// Step 1: the cube's faces in a frame. The network looks at one square of
// the frame; the square follows the cube from frame to frame, and the whole
// frame is searched when the cube is not known or has been lost.

import { FIND_GRID, FIND_SIDE, type Networks } from '@/lib/video-reader/networks';
import { cutBox, type Box, type Picture } from '@/lib/video-reader/picture';

/** A face seen: how sure, and its corners in order round it (x, y four times). */
export interface FoundFace {
  score: number;
  corners: Float64Array;
}

/** Faces kept of one look, the likeliest first. */
export const MOST_FACES = 4;
/** The score a face needs while following the cube, and while searching. */
const FOLLOW_SCORE = 0.25;
const SEARCH_SCORE = 0.35;
/** The three best scores together that count as seeing the cube. */
const SEEN_SCORE = 0.5;
/** Frames without seeing it after which the whole frame is searched. */
const LOST_FRAMES = 8;
/** Then every this many frames: a search costs as much as 28 looks. */
const SEARCH_EVERY = 5;
/** The square's side over the extent of the faces, and how much of its last side it keeps. */
const ROOM = 1.4;
const KEEP_SIDE = 0.7;
/** The squares searched, as parts of the frame's height, a third of a side apart. */
const SEARCH_SIDES = [0.3, 0.45, 0.7];
/** Those of a large picture, in its pixels: a cube small in a wide view must fill its square as well. */
const LARGE_SIDES = [280, 560, 1000];
/** Faces that fill less than this of the square count less in a search. */
const SEARCH_FILL = 0.35;

const CELL = FIND_SIDE / FIND_GRID;

/** The area inside four corners, either way round. */
export function quadArea(corners: ArrayLike<number>): number {
  let twice = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    twice += corners[i * 2] * corners[j * 2 + 1] - corners[j * 2] * corners[i * 2 + 1];
  }
  return Math.abs(twice) / 2;
}

/** The faces in the network's output, corners in the pixels of its input. */
export function facesIn(output: Float32Array, threshold: number): FoundFace[] {
  const G = FIND_GRID, N = G * G;
  const peaks: { at: number; raw: number }[] = [];
  const lowest = Math.log(threshold / (1 - threshold));
  for (let at = 0; at < N; at++) {
    const raw = output[at];
    if (!(raw > lowest)) continue;
    const x = at % G, y = Math.floor(at / G);
    let highest = true;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(G - 1, y + 1); yy++) {
      for (let xx = Math.max(0, x - 1); xx <= Math.min(G - 1, x + 1); xx++) if (output[yy * G + xx] > raw) highest = false;
    }
    if (highest) peaks.push({ at, raw });
  }
  peaks.sort((a, b) => b.raw - a.raw);
  const found: (FoundFace & { x: number; y: number; size: number })[] = [];
  for (const { at, raw } of peaks) {
    const corners = new Float64Array(8);
    for (let i = 0; i < 4; i++) {
      corners[i * 2] = (output[(1 + i * 2) * N + at] + (at % G) + 0.5) * CELL;
      corners[i * 2 + 1] = (output[(2 + i * 2) * N + at] + Math.floor(at / G) + 0.5) * CELL;
    }
    const x = (corners[0] + corners[2] + corners[4] + corners[6]) / 4, y = (corners[1] + corners[3] + corners[5] + corners[7]) / 4;
    const size = Math.sqrt(quadArea(corners)) + 1;
    // Two peaks this close are one face.
    if (size <= 6 || found.some((f) => Math.hypot(f.x - x, f.y - y) <= 0.35 * Math.max(size, f.size))) continue;
    found.push({ score: 1 / (1 + Math.exp(-raw)), corners, x, y, size });
    if (found.length === MOST_FACES) break;
  }
  return found.map(({ score, corners }) => ({ score, corners }));
}

const best3 = (faces: readonly FoundFace[]) => faces.slice(0, 3);
const seen = (faces: readonly FoundFace[]) => best3(faces).reduce((sum, face) => sum + face.score, 0);

/** The faces with their corners in the frame rather than in the square. */
const inFrame = (faces: FoundFace[], box: Box): FoundFace[] => faces.map(({ score, corners }) => ({
  score,
  corners: corners.map((v, i) => v * (box.side / FIND_SIDE) + (i % 2 ? box.y : box.x) - box.side / 2),
}));

function extent(faces: readonly FoundFace[]) {
  const xs = faces.flatMap(({ corners }) => [corners[0], corners[2], corners[4], corners[6]]);
  const ys = faces.flatMap(({ corners }) => [corners[1], corners[3], corners[5], corners[7]]);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

/** How good a square of the search is: its faces' scores, less when they are small in it (over both axes, as the thresholds were set). */
export function searchScore(faces: readonly FoundFace[]): number {
  if (!faces.length) return 0;
  const { left, right, top, bottom } = extent(best3(faces));
  const span = Math.max(right, bottom) - Math.min(left, top);
  return seen(faces) * Math.min(1, span / FIND_SIDE / SEARCH_FILL);
}

/** The squares a search looks at. */
export function searchBoxes(width: number, height: number, sides: readonly number[] = SEARCH_SIDES.map((part) => part * height)): Box[] {
  const boxes: Box[] = [];
  const places = (length: number, side: number) => Array.from({ length: Math.max(0, Math.ceil((length - side + 1) / (side / 3))) }, (_, i) => side / 2 + (i * side) / 3);
  for (const side of sides) {
    for (const y of places(height, side)) for (const x of places(width, side)) boxes.push({ x, y, side });
  }
  return boxes;
}

/** Live, a square with this score ends the search. */
const FOUND_SCORE = 1.2;
/** In a large picture so does a lesser one with nothing better in this many squares after it: all of them take 5 s. */
const LIKELY_SCORE = 0.7;
const LIKELY_MORE = 10;
/** Seen on this many frames in a row, the cube was there. */
const HELD_FRAMES = 10;

/**
 * Follows the cube through a video's frames, given in order. A search looks
 * at `atOnce` squares a frame: all of them for a video, a few for a camera,
 * whose next frames do not wait. `near` is where a search begins.
 */
export function createFaceFinder(networks: Pick<Networks, 'find'>, atOnce = Infinity, near: { x: number; y: number } | null = null) {
  const input = new Float32Array(3 * FIND_SIDE * FIND_SIDE);
  let box: Box | null = null;
  let unseen = 0;
  let sinceSearch = SEARCH_EVERY;
  /** A search under way: the next square, and the best so far with its frame's number in the search. */
  let search: { at: number; frame: number; best: { score: number; faces: FoundFace[]; frame: number; at: number } } | null = null;
  /** Whether a search may end at a likely square: not after one that was not the cube. */
  let hasty = true, held = 0;

  const look = async (picture: Picture, at: Box, threshold: number) => {
    cutBox(picture, at, FIND_SIDE, 'rgb', input);
    return facesIn(await networks.find(input), threshold);
  };

  /** The best faces of a whole search, once it is through; `now` when they are this frame's. */
  const searchOn = async (picture: Picture): Promise<{ faces: FoundFace[]; now: boolean } | null> => {
    search ??= { at: 0, frame: 0, best: { score: 0, faces: [], frame: 0, at: 0 } };
    const { best } = search;
    const boxes = searchBoxes(picture.width, picture.height, picture.half && LARGE_SIDES);
    // A large picture has more squares than a camera's frames wait for: from where the cube was last seen outwards.
    if (picture.half && atOnce < boxes.length) {
      const { x, y } = box ?? near ?? { x: picture.width / 2, y: picture.height / 2 };
      const away = (at: Box) => Math.hypot(at.x - x, at.y - y);
      boxes.sort((a, b) => away(a) - away(b));
    }
    const until = Math.min(boxes.length, search.at + atOnce);
    while (search.at < until) {
      const at = boxes[search.at++];
      const faces = await look(picture, at, SEARCH_SCORE);
      const score = searchScore(faces);
      if (score > best.score) Object.assign(best, { score, faces: inFrame(faces, at), frame: search.frame, at: search.at });
      if (atOnce < boxes.length && score > FOUND_SCORE) search.at = boxes.length;
      else if (atOnce < boxes.length && picture.half && hasty && best.score > LIKELY_SCORE && search.at - best.at >= LIKELY_MORE) {
        search.at = boxes.length;
        hasty = false;
      }
    }
    if (search.at < boxes.length) {
      search.frame++;
      return null;
    }
    const now = best.frame === search.frame;
    search = null;
    return { faces: best.faces, now };
  };

  return {
    /** The next frame's faces, and the square looked at (null when the whole frame was searched, or left out while lost). */
    async next(picture: Picture): Promise<{ faces: FoundFace[]; box: Box | null }> {
      const at = unseen > LOST_FRAMES ? null : box;
      if (!at && !search && ++sinceSearch < SEARCH_EVERY) return { faces: [], box: null };
      const found = at ? { faces: inFrame(await look(picture, at, FOLLOW_SCORE), at), now: true } : await searchOn(picture);
      if (!found) return { faces: [], box: null };
      const { faces, now } = found;
      if (!at) [sinceSearch, held] = [0, 0];
      if (seen(faces) > SEEN_SCORE) {
        const { left, right, top, bottom } = extent(best3(faces));
        const side = Math.max(right - left, bottom - top) * ROOM;
        box = { x: (left + right) / 2, y: (top + bottom) / 2, side: at ? KEEP_SIDE * at.side + (1 - KEEP_SIDE) * side : side };
        unseen = 0;
        if (at && ++held >= HELD_FRAMES) hasty = true;
      } else if (++unseen > LOST_FRAMES && at) {
        sinceSearch = SEARCH_EVERY;
      }
      return { faces: now ? faces : [], box: at };
    },
    /** The square the next frame is looked at in, null when the cube is not known. */
    following: (): Box | null => (unseen > LOST_FRAMES ? null : box),
    /** A frame out of turn, looked at in a square already known; the square followed stays as it is. */
    async lookIn(picture: Picture, at: Box): Promise<FoundFace[]> {
      return inFrame(await look(picture, at, FOLLOW_SCORE), at);
    },
  };
}
