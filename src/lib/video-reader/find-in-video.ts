// Follows the cube through the frames of a video's file, as find-faces.ts
// does before a camera. A video can be long: between two solves the cube is
// out of sight for many seconds, other cubes stand on the desk, and a search
// of the whole frame takes seconds. What the solver turns is what moves. So
// once a cube was seen, one is looked for only where the picture changed, or
// near where it was; and while the one followed stands still, there too, as
// it may be another that stands in the background.

import {
  FOLLOW_SCORE, FOUND_SCORE, facesIn, inFrame, LOST_FRAMES, SEARCH_EVERY, SEARCH_SCORE, searchBoxes, searchScore, seen, SEEN_SCORE, squareRound, type FoundFace,
} from '@/lib/video-reader/find-faces';
import { FIND_SIDE, type Networks } from '@/lib/video-reader/networks';
import { cutBox, type Box, type Picture } from '@/lib/video-reader/picture';

/** A search in vain waits twice as long for the next, up to so many frames. */
const LONGEST_WAIT = 30;
/** At most this many squares are looked at in one, those that moved most. */
const MOST_SQUARES = 16;
/** A cube in the picture of which less than this part changed lately stands still; after so many frames of that, another is looked for. */
const STILL = 0.1;
const STILL_FRAMES = 20;

export interface InVideo { faces: FoundFace[]; box: Box | null; /** Hardly anything changed there lately. */ still: boolean }

export function createVideoFinder(networks: Pick<Networks, 'find'>) {
  const input = new Float32Array(3 * FIND_SIDE * FIND_SIDE);
  const moving = createMotion();
  let box: Box | null = null, unseen = 0;
  let sinceSearch = SEARCH_EVERY, inVain = 0;
  /** For how many frames the cube followed has stood still. */
  let still = 0;

  const look = async (picture: Picture, at: Box, threshold: number) => {
    cutBox(picture, at, FIND_SIDE, 'rgb', input);
    return facesIn(await networks.find(input), threshold);
  };

  /** The faces of the best of some squares; the first that is a cube for certain ends it, where `hasty`. */
  const search = async (picture: Picture, boxes: readonly Box[], hasty: boolean): Promise<{ faces: FoundFace[]; score: number }> => {
    let best = { faces: [] as FoundFace[], score: 0 };
    for (const at of boxes) {
      const faces = await look(picture, at, SEARCH_SCORE), score = searchScore(faces);
      if (score > best.score) best = { faces: inFrame(faces, at), score };
      if (hasty && score > FOUND_SCORE) break;
    }
    return best;
  };
  /** Squares where something moved, most of all first. */
  const moved = (picture: Picture, not: (at: Box) => boolean) => searchBoxes(picture.width, picture.height)
    .filter((at) => !not(at)).map((at) => ({ at, share: moving.share(at) })).filter(({ share }) => share > 0.1)
    .sort((a, b) => b.share - a.share).slice(0, MOST_SQUARES).map(({ at }) => at);
  const found = (faces: FoundFace[]): InVideo => ({ faces, box, still: !!box && moving.share(box) < STILL });
  const due = () => ++sinceSearch >= Math.min(SEARCH_EVERY * 2 ** inVain, LONGEST_WAIT);

  return {
    /** The next frame's faces, and the square round them. */
    async next(picture: Picture): Promise<InVideo> {
      moving.next(picture);
      const at = unseen > LOST_FRAMES ? null : box;
      if (at) {
        const faces = inFrame(await look(picture, at, FOLLOW_SCORE), at);
        if (seen(faces) > SEEN_SCORE) {
          box = squareRound(faces, at);
          unseen = 0;
          if (moving.share(box) < STILL) still++;
          else [still, inVain, sinceSearch] = [0, 0, 0];
        } else if (++unseen > LOST_FRAMES) [sinceSearch, inVain, still] = [SEARCH_EVERY, 0, 0];
        if (still < STILL_FRAMES || !due()) return found(faces);
        const here = box!, other = await search(picture, moved(picture, (square) => Math.hypot(square.x - here.x, square.y - here.y) < here.side / 2), true);
        sinceSearch = 0;
        // Its square can have the one that stands still in it too.
        const centre = other.score > FOUND_SCORE ? squareRound(other.faces, null) : null;
        if (!centre || Math.hypot(centre.x - here.x, centre.y - here.y) < here.side / 2) {
          inVain++;
          return found(faces);
        }
        [box, still, inVain] = [centre, 0, 0];
        return found(other.faces);
      }
      if (!due()) return { faces: [], box: null, still: false };
      sinceSearch = 0;
      const last = box, near = (square: Box) => !!last && Math.hypot(square.x - last.x, square.y - last.y) < last.side / 2;
      const all = searchBoxes(picture.width, picture.height);
      const { faces } = await search(picture, last ? [...all.filter(near), ...moved(picture, near)] : all, !!last);
      if (seen(faces) > SEEN_SCORE) [box, unseen, inVain, still] = [squareRound(faces, null), 0, 0, 0];
      else inVain++;
      return found(faces);
    },
  };
}

/** A cube still on this part of its frames and not for so many seconds is not the one being solved: no solve is made in less. */
const MOSTLY = 0.4;
const TOUCHED = 2.5;

/**
 * The frames that show another cube, one that only stands there: found away
 * from where the last one was, and hardly touched until the next was. None where that is all there is. `places`
 * are the squares round the faces, null where none was seen; `second` is a second's frames.
 */
export function framesOfOthers(places: readonly (Pick<InVideo, 'still'> & { box: Box } | null)[], second: number): number[] {
  const tracks: { frames: number[]; still: number; last: Box }[] = [];
  places.forEach((place, frame) => {
    if (!place) return;
    const { box, still } = place;
    let track = tracks.at(-1);
    if (!track || Math.hypot(box.x - track.last.x, box.y - track.last.y) >= track.last.side) tracks.push(track = { frames: [], still: 0, last: box });
    track.frames.push(frame);
    track.still += Number(still);
    track.last = box;
  });
  const others = tracks.filter(({ frames, still }) => still >= MOSTLY * frames.length && frames.length - still < TOUCHED * second);
  return others.length < tracks.length ? others.flatMap(({ frames }) => frames) : [];
}

/** Pixels of a block, one in so many of which is looked at each way, and how much lighter or darker (of 255) they get on the mean when something moves there. */
const BLOCK = 16;
const EVERY = 4;
const CHANGED = 5;
/** What moved within so many frames still counts: a search is not made on every one. */
const LATELY = 10;

/** Which parts of the picture changed lately. */
function createMotion() {
  let before: Uint8Array | null = null, across = 0, frame = 0;
  let last = new Int32Array(0);
  return {
    next({ width, height, data }: Picture): void {
      frame++;
      const columns = Math.floor(width / EVERY), rows = Math.floor(height / EVERY), per = BLOCK / EVERY;
      const now = new Uint8Array(columns * rows);
      for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < columns; x++, i++) {
        const at = (y * EVERY * width + x * EVERY) * 4;
        now[i] = (data[at] + 2 * data[at + 1] + data[at + 2]) >> 2;
      }
      across = Math.floor(columns / per);
      const down = Math.floor(rows / per);
      if (last.length !== across * down) [last, before] = [new Int32Array(across * down).fill(-LATELY), null];
      if (before) {
        for (let by = 0; by < down; by++) for (let bx = 0; bx < across; bx++) {
          let change = 0;
          for (let y = by * per; y < (by + 1) * per; y++) for (let x = bx * per; x < (bx + 1) * per; x++) change += Math.abs(now[y * columns + x] - before[y * columns + x]);
          if (change > CHANGED * per * per) last[by * across + bx] = frame;
        }
      }
      before = now;
    },
    /** The part of a square that did. */
    share({ x, y, side }: Box): number {
      const from = (v: number) => Math.max(0, Math.floor((v - side / 2) / BLOCK)), down = last.length / (across || 1);
      let changed = 0, all = 0;
      for (let by = from(y); by < Math.min(down, (y + side / 2) / BLOCK); by++) for (let bx = from(x); bx < Math.min(across, (x + side / 2) / BLOCK); bx++, all++) if (frame - last[by * across + bx] < LATELY) changed++;
      return all ? changed / all : 0;
    },
  };
}
