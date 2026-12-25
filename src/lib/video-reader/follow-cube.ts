// The cube followed while it is being scrambled: from whatever cube it is, as
// read from its sides (read-state.ts), one frame at a time, which turns have
// certainly been made. The scramble's guide goes by these (camera-guide.ts), so a turn is told only once every state
// that is still likely came through it, a little late and not taken back.
// A turn off the plan is told only after a look at every state along the plan
// and near it says so too. Lost, the cube is looked for in the same way and
// read afresh besides, and told again only when it is certain.
//
// The beam is the live tracker's (state-beam.ts). Pure.

import { CELL_FACELET, CELLS, COLOURS, COMPOSE, FACELETS, SOLVED_FACELETS, STANDINGS, TURN_FROM, turnFace, turnFacelets, turnQuarters, TURNS } from '@/lib/video-reader/cube-tables';
import { FRAMES_PER_SECOND } from '@/lib/video-frames/frame-source';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { soften } from '@/lib/video-reader/read-colours';
import { createStateReader } from '@/lib/video-reader/read-state';
import { tellAnew, type RedOrange } from '@/lib/video-reader/red-orange';
import { createBeam, type KeptStates } from '@/lib/video-reader/state-beam';
import { looksSolved, SOLVED_FACES } from '@/lib/video-reader/track-cube';

/** The states kept: fewer than the solve's, whose plan nobody knows. */
const KEPT = 800;
/** What being on the plan is worth, in the likelihoods' unit: less than a turn costs, so a turn still has to be seen. */
const ON_PLAN = 3;
/** Every state this near the best must agree on a turn. */
const CERTAIN = 5;
/** A cell of the likeliest state this far below its likeliest colour, over LOST_FACES faces: it is another cube than the one followed. */
const MISFIT = 0.75;
const FIT_FACES = 24;
/** Found by a search: this near, over this many faces, and the fit as good as this. The cube may be none of the states looked at, and one of them look like it from a side: that fits a little worse, and is told by seeing the other sides. */
const CERTAIN_FOUND = 9;
const FOUND_FACES = 20;
const FOUND_FIT = 0.16;
/** From all sides. */
const FOUND_ROUND_FIT = 0.25;
/** As good as this while followed. */
const GOOD_FIT = 0.45;
/** A facelet is doubted when its last looks are this far off on average; this many doubted, and the state is not the cube's. */
const DOUBTED = 0.8;
const DOUBT_LOOKS = 20;
const MOST_DOUBTED = 3;
/** Frames without a face after which nothing is sure any more: a third of a second. */
const UNSEEN_FRAMES = 5;
/** Fewer looks tell that one colour is taken for another. */
const MISTAKEN_LOOKS = 8;
/** Found off the plan, this many of the cube's faces must have been seen, this often each: a state near the plan can look the same from one side. */
const SIDES = 5;
/** On the plan. */
const PLAN_SIDES = 3;
const SIDE_LOOKS = 4;
/** Faces looked at without being certain, after which the search begins afresh. */
const SEARCH_FACES = 90;
/** Frames left out in a row that a turn each is allowed for. */
const MOST_MISSED = 4;
const UNSEEN = new Int8Array(MOST_SEEN).fill(-1);

/** Sequences of turns, each told once: where two states part is what is not certain yet. */
interface Path {
  parent: Path | null;
  turn: number;
  depth: number;
  facelets: Uint8Array;
  /** Frames before it was first on the likeliest way. */
  since: number | null;
  next: Map<number, Path>;
}
const pathFrom = (facelets: Uint8Array, parent: Path | null = null, turn = -1): Path => ({ parent, turn, depth: parent ? parent.depth + 1 : 0, facelets, since: null, next: new Map() });
function after(path: Path, turn: number): Path {
  let next = path.next.get(turn);
  if (!next) path.next.set(turn, next = pathFrom(turnFacelets(path.facelets, turn), path, turn));
  return next;
}
function meeting(a: Path, b: Path): Path | null {
  let [x, y]: (Path | null)[] = [a, b];
  while (x && y && x !== y) {
    if (x.depth >= y.depth) x = x.parent;
    else y = y.parent;
  }
  return x && y ? x : null;
}

/** The turns from one to the other; null when it did not come through that. */
function turnsFrom(start: Path, end: Path): Path[] | null {
  const turns: Path[] = [];
  let at: Path | null = end;
  for (; at && at !== start; at = at.parent) turns.unshift(at);
  return at ? turns : null;
}

export const stateKey = (facelets: Uint8Array): string => String.fromCharCode(...facelets);

export type Following =
  /** Which cube it is, is not known yet. */
  | 'reading'
  | 'following'
  /** Followed until it no longer fitted what is seen; being looked for. */
  | 'lost';

/** `after`: seconds from the first frame it was likely on. */
export interface FollowedTurn { turn: number; facelets: Uint8Array; after: number }

export interface Followed {
  phase: Following;
  /** Certain, as of the last turn told; null before the cube was known. */
  facelets: Uint8Array | null;
  /** The turns told on this frame. */
  turns: FollowedTurn[];
  /** The cube was found, or found again, on this frame: `facelets` did not come by `turns`. */
  found: boolean;
  /** The likeliest state is the certain one, and fits what is seen. */
  sure: boolean;
  /** While the cube is not known, or lost: its colours as far as they were read, `UNKNOWN` elsewhere. */
  read: Uint8Array | null;
}

/** What the state's reader goes by: a frame's logs as the network gave them, and its hues (read-colours.ts). */
export interface SeenColours { logs: Float32Array; hues: Float32Array }

/** A colour that is read as another on several stickers. */
export interface Mistaken { colour: number; as: number }

/**
 * How each facelet of the state followed was seen: one that is wrong stays
 * wrong however often it is looked at, where a finger or a glare passes. A
 * state that is not the cube's differs in three facelets or more.
 */
function createDoubts() {
  let off = new Float32Array(FACELETS), looks = new Float32Array(FACELETS), read = new Int8Array(FACELETS);
  return {
    clear() {
      off.fill(0);
      looks.fill(0);
    },
    turned(turn: number) {
      const at = (_: number, i: number) => TURN_FROM[turn * FACELETS + i];
      const from = Array.from({ length: FACELETS }, at);
      off = Float32Array.from(from, (i) => off[i]);
      looks = Float32Array.from(from, (i) => looks[i]);
      read = Int8Array.from(from, (i) => read[i]);
    },
    look(facelets: Uint8Array, standing: number, facing: Int8Array, likelihoods: Float32Array) {
      eachCell(facelets, standing, facing, likelihoods, (facelet, error, colour) => {
        read[facelet] = colour;
        const part = 1 / Math.min(DOUBT_LOOKS, ++looks[facelet]);
        off[facelet] += (error - off[facelet]) * part;
      });
    },
    count: () => off.reduce((count, error, i) => count + Number(looks[i] >= DOUBT_LOOKS && error > DOUBTED), 0),
    /** What most of the doubted ones have in common, if they do. */
    mistaken(facelets: Uint8Array): Mistaken | null {
      const pairs = new Map<number, number>();
      let doubted = 0;
      for (let i = 0; i < FACELETS; i++) {
        if (looks[i] < MISTAKEN_LOOKS || off[i] <= DOUBTED) continue;
        doubted++;
        const pair = facelets[i] * COLOURS + read[i];
        pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
      }
      const [pair, count] = [...pairs].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
      return count >= MOST_DOUBTED && count >= doubted * 0.7 ? { colour: Math.floor(pair / COLOURS), as: pair % COLOURS } : null;
    },
    /** Faces of the cube looked at often enough. */
    faces: () => Array.from({ length: 6 }, (_, face) => looks.subarray(face * CELLS, (face + 1) * CELLS)).filter((cells) => cells.every((count) => count >= SIDE_LOOKS)).length,
  };
}

/** How far below its likeliest colours a state is on one frame, a cell; null without a face. */
function misfit(facelets: Uint8Array, standing: number, facing: Int8Array, likelihoods: Float32Array): number | null {
  let sum = 0, cells = 0;
  eachCell(facelets, standing, facing, likelihoods, (_, error) => {
    sum += error;
    cells++;
  });
  return cells ? sum / cells : null;
}

function eachCell(facelets: Uint8Array, standing: number, facing: Int8Array, likelihoods: Float32Array, tell: (facelet: number, error: number, colour: number) => void) {
  for (let place = 0; place < MOST_SEEN; place++) {
    if (facing[place] < 0) continue;
    const face = COMPOSE[standing * STANDINGS + facing[place]] * CELLS;
    for (let cell = 0; cell < CELLS; cell++) {
      const at = (place * CELLS + cell) * COLOURS;
      let likeliest = 0;
      for (let colour = 1; colour < COLOURS; colour++) if (likelihoods[at + colour] > likelihoods[at + likeliest]) likeliest = colour;
      const facelet = CELL_FACELET[face + cell];
      tell(facelet, likelihoods[at + likeliest] - likelihoods[at + facelets[facelet]], likeliest);
    }
  }
}

/** Where all the states within `near` of the best came through (null when they share no start), and the best. */
function agreed({ score, count }: KeptStates, paths: readonly Path[], onPlan: ReadonlySet<string>, near: number): { path: Path | null; best: number } {
  const worth = (i: number) => score[i] + (onPlan.has(stateKey(paths[i].facelets)) ? ON_PLAN : 0);
  let best = 0;
  for (let i = 0; i < count && score[i] > -ON_PLAN; i++) if (worth(i) > worth(best)) best = i;
  const least = worth(best) - near;
  let path: Path | null = paths[best];
  for (let i = 0; i < count && score[i] >= least - ON_PLAN && path; i++) if (paths[i] !== path && worth(i) >= least) path = meeting(path, paths[i]);
  return { path, best };
}

const facesIn = (facing: Int8Array) => facing.reduce((count, face) => count + (face < 0 ? 0 : 1), 0);

/** The beam with the path each state kept came by. */
function createPaths() {
  const beam = createBeam(SOLVED_FACELETS, KEPT);
  let paths: Path[] = [];
  return {
    kept: () => ({ kept: beam.kept(), paths }),
    from(path: Path) {
      beam.seed(Array.from({ length: STANDINGS }, (_, standing) => ({ facelets: path.facelets, standing, score: 0 })));
      paths = Array<Path>(STANDINGS).fill(path);
    },
    /** The likeliest of these on one frame, each a start of its own. */
    among(states: Iterable<Near>, onPlan: ReadonlySet<string>, facing: Int8Array, likelihoods: Float32Array) {
      // Thousands of states, each standing 24 ways: where the cells seen are on each, once for all.
      const cells: number[] = [], at: number[][] = Array.from({ length: STANDINGS }, () => []);
      for (let place = 0; place < MOST_SEEN; place++) {
        if (facing[place] < 0) continue;
        for (let cell = 0; cell < CELLS; cell++) {
          cells.push((place * CELLS + cell) * COLOURS);
          at.forEach((facelets, standing) => facelets.push(CELL_FACELET[COMPOSE[standing * STANDINGS + facing[place]] * CELLS + cell]));
        }
      }
      const seen = cells.length, facelet = Uint8Array.from(at.flat());
      const all: { path: Path; facelets: Uint8Array; standing: number; score: number }[] = [];
      for (const { facelets, away } of states) {
        const path = pathFrom(facelets), worth = onPlan.has(stateKey(facelets)) ? 0 : -ON_PLAN * away;
        for (let standing = 0; standing < STANDINGS; standing++) {
          let score = worth;
          for (let k = 0; k < seen; k++) score += likelihoods[cells[k] + facelets[facelet[standing * seen + k]]];
          all.push({ path, facelets, standing, score });
        }
      }
      const likeliest = all.sort((a, b) => b.score - a.score).slice(0, KEPT);
      beam.seed(likeliest);
      paths = likeliest.map(({ path }) => path);
    },
    step(facing: Int8Array, likelihoods: Float32Array) {
      const { from, turn } = beam.step(facing, likelihoods, 0, { relative: true });
      paths = Array.from(from, (i, k) => (turn[k] < 0 ? paths[i] : after(paths[i], turn[k])));
    },
  };
}

/** A state to look for, and how many turns nobody asked for lead to it. */
interface Near { facelets: Uint8Array; away: number }

/** Looks for the cube among some states, over as many frames as it takes. */
function createSearch(states: () => Iterable<Near>) {
  const beam = createPaths();
  const doubts = createDoubts();
  let faces = 0, fit = 0, likeliest: Path | null = null;
  return {
    /** Null until one state, turned or not since, is certain. `sides`: how many of its faces were seen. */
    next(facing: Int8Array, likelihoods: Float32Array, onPlan: ReadonlySet<string>): { facelets: Uint8Array; sides: number } | null {
      const seen = facesIn(facing);
      if (!faces) {
        if (seen < 2) return null;
        beam.among(states(), onPlan, facing, likelihoods);
      } else beam.step(facing, likelihoods);
      const { kept, paths } = beam.kept();
      const { path, best } = agreed(kept, paths, onPlan, CERTAIN_FOUND);
      const { facelets } = paths[best];
      if (paths[best] !== likeliest) {
        // What was seen of the other sides stays so through a turn.
        const turns = likeliest && turnsFrom(likeliest, paths[best]);
        if (turns) for (const { turn } of turns) doubts.turned(turn);
        else doubts.clear();
        likeliest = paths[best];
      }
      if (seen >= 2) doubts.look(facelets, kept.standing[best], facing, likelihoods);
      const error = misfit(facelets, kept.standing[best], facing, likelihoods);
      faces += seen;
      if (error !== null) fit += (error - fit) * (seen / Math.min(FIT_FACES, faces));
      if (path === paths[best] && faces >= FOUND_FACES && fit < FOUND_ROUND_FIT) {
        const sides = doubts.faces();
        if (fit < FOUND_FIT || sides >= SIDES) return { facelets, sides };
      }
      if (faces > SEARCH_FACES) faces = 0;
      return null;
    },
  };
}

/** `was`: the cube as it was last known, before this: one look that agrees is enough, and any other is read. */
export function createCubeFollower(was: Uint8Array | null = null) {
  const beam = createPaths();
  const doubts = createDoubts();
  let phase: Following = 'reading';
  /** The last one told. */
  let told: Path = pathFrom(was ?? SOLVED_FACELETS);
  let known = false;
  /** The plan's states, how far along it the cube is, and those from there on. */
  let plan: string[] = [];
  let states: Uint8Array[] = [];
  let along = 0;
  let onPlan = new Set<string>();
  let solvedFaces = 0;
  /** The fit over the last faces, falling off. */
  let fit = 0, fitted = 0;
  let unseen = 0;
  /** Frames so far, those left out too. */
  let frame = 0;
  let mistaken: Mistaken | null = null;
  /** While the cube is not known: its state read from nothing. */
  let reader = createStateReader(was), read: Uint8Array | null = null;
  /** Red and orange as this cube has them, where the network takes one for the other. */
  let border: RedOrange | null = null;

  /** The last one told is `path`: from there on the plan goes. */
  const tell = (path: Path) => {
    told = path;
    const key = stateKey(path.facelets), at = plan.indexOf(key, along);
    along = at >= 0 ? at : Math.max(0, plan.lastIndexOf(key), along * Number(!plan.includes(key)));
    onPlan = new Set(plan.slice(along));
  };
  const from = (path: Path) => {
    beam.from(path);
    tell(path);
    phase = 'following';
    known = true;
    search = null;
    [fit, fitted] = [0, 0];
    doubts.clear();
  };
  const since = (path: Path) => turnsFrom(told, path);
  /** Along the plan and a turn off it, and up to three turns from what was told. */
  const nearby = (): Iterable<Near> => {
    const all = new Map<string, Near>();
    const add = (facelets: Uint8Array, away: number) => {
      const key = stateKey(facelets), was = all.get(key);
      if (was) was.away = Math.min(was.away, away);
      else all.set(key, { facelets, away });
      return !was;
    };
    const turned = (state: Uint8Array) => Array.from({ length: TURNS }, (_, turn) => turnFacelets(state, turn));
    let edge = [told.facelets];
    add(told.facelets, 1);
    for (let turns = 1; turns <= 3; turns++) edge = edge.flatMap(turned).filter((state) => add(state, turns));
    for (const state of states) for (const near of [state, ...turned(state)]) add(near, 1);
    return all.values();
  };

  /** While lost, or while a turn off the plan is not certain yet. */
  let search: ReturnType<typeof createSearch> | null = null;

  return {
    /** The states of the scramble still to make, in order; turns to them are expected. */
    expect(next: readonly Uint8Array[]): void {
      states = [...next];
      plan = states.map(stateKey);
      along = 0;
      tell(told);
    },

    /** Nothing is known of the cube any more, but what it is where that was found otherwise. */
    restart(state: Uint8Array | null = null): void {
      phase = 'reading';
      known = false;
      solvedFaces = 0;
      search = null;
      mistaken = null;
      reader = createStateReader();
      border = null;
      if (state) from(pathFrom(state));
    },
    /** A frame's colours as the cube is followed by. */
    likelihoodsOf: (facing: Int8Array, colours: SeenColours): Float32Array => soften(border ? tellAnew({ facing, ...colours }, border) : colours.logs),
    /** A colour taken for another on the cube followed; for one not yet known, `solvedMistaken`. */
    mistaken: () => mistaken,

    /** The next frame, as createCubeTracker's; `likelihoods` are `likelihoodsOf` it. */
    next(facing: Int8Array, likelihoods: Float32Array, colours: SeenColours, missed = 0): Followed {
      const seen = facesIn(facing);
      frame += 1 + missed;
      unseen = seen ? 0 : unseen + 1 + missed;
      const answer = (turns: Path[], found: boolean, sure: boolean): Followed => ({
        phase, facelets: known ? told.facelets : null, turns: turns.map(({ turn, facelets, since }) => ({ turn, facelets, after: (frame - (since ?? frame)) / FRAMES_PER_SECOND })), found, sure,
        read: phase === 'following' ? null : read,
      });

      // A solved cube, whatever was thought before.
      if (seen >= 2) solvedFaces = looksSolved(facing, likelihoods) ? solvedFaces + seen : 0;
      if (solvedFaces >= SOLVED_FACES && (phase !== 'following' || stateKey(told.facelets) !== stateKey(SOLVED_FACELETS))) {
        solvedFaces = 0;
        from(pathFrom(SOLVED_FACELETS));
        return answer([], true, true);
      }

      // A solved cube held in the fingers is what it looks like, whatever they cover.
      const solved = solvedFaces > 0 && stateKey(told.facelets) === stateKey(SOLVED_FACELETS);
      const lost = () => {
        mistaken = doubts.mistaken(told.facelets);
        phase = 'lost';
        search = createSearch(nearby);
        reader = createStateReader(told.facelets);
        read = null;
        return answer([], false, false);
      };
      if (phase !== 'following') {
        const reading = reader.next(facing, colours.logs, colours.hues);
        read = reading.seen;
        const found = search?.next(facing, likelihoods, onPlan);
        const near = found && (found.sides >= SIDES || (onPlan.has(stateKey(found.facelets)) && found.sides >= PLAN_SIDES)) ? found.facelets : null;
        const facelets = near ?? reading.facelets;
        if (!facelets) return answer([], false, false);
        if (!near) ({ border } = reading);
        from(pathFrom(facelets));
        return answer([], true, true);
      }

      for (let i = Math.min(missed, MOST_MISSED); i > 0; i--) beam.step(UNSEEN, likelihoods);
      beam.step(facing, likelihoods);
      const { kept, paths } = beam.kept();
      const { path, best } = agreed(kept, paths, onPlan, CERTAIN);
      for (let at: Path | null = paths[best]; at && at.since === null; at = at.parent) at.since = frame;
      const error = misfit(paths[best].facelets, kept.standing[best], facing, likelihoods);
      if (error !== null) {
        fitted += seen;
        fit += (error - fit) * (seen / Math.min(FIT_FACES, fitted));
      }
      if (fitted >= FIT_FACES && fit > MISFIT) return lost();
      const turns = path && since(path);
      // The likeliest came another way than what was told.
      if (!turns) return since(paths[best]) ? answer([], false, false) : lost();

      // A face turned again is doubted too, asked for or not, but for the second quarter of a half turn: most often it is the last one told being taken back.
      let made = turns.findIndex(({ facelets, turn, parent }) => !onPlan.has(stateKey(facelets)) || (parent!.turn >= 0 && turnFace(turn) === turnFace(parent!.turn) && (turn !== parent!.turn || turnQuarters(turn) === 2)));
      if (made < 0) {
        made = turns.length;
        search = null;
      } else {
        search ??= createSearch(nearby);
        const found = search.next(facing, likelihoods, onPlan);
        if (found) {
          const key = stateKey(found.facelets);
          const at = turns.findLastIndex(({ facelets }) => stateKey(facelets) === key);
          // One turn nobody asked for (a half turn may be two quarters) is likely enough to be told from a side; more of them are not.
          const unasked = turns.slice(0, at + 1).filter(({ turn, facelets }, i) => !onPlan.has(stateKey(facelets)) && !(i && turns[i - 1].turn === turn && turnQuarters(turn) !== 2)).length;
          search = null;
          if (at >= 0 && (unasked <= 1 || found.sides >= SIDES)) made = at + 1;
          else if (found.sides >= SIDES || (onPlan.has(key) && found.sides >= PLAN_SIDES)) {
            from(pathFrom(found.facelets));
            return answer([], true, true);
          }
        }
      }
      const certain = turns.slice(0, made);
      for (const { turn } of certain) doubts.turned(turn);
      if (certain.length) tell(certain[certain.length - 1]);
      if (paths[best] === told && seen >= 2) doubts.look(told.facelets, kept.standing[best], facing, likelihoods);
      if (doubts.count() >= MOST_DOUBTED && !solved) return lost();
      // A turn not told yet can look like one colour taken for another.
      mistaken = paths[best] === told ? doubts.mistaken(told.facelets) : null;
      return answer(certain, false, paths[best] === told && fit < GOOD_FIT && unseen < UNSEEN_FRAMES);
    },
  };
}

/**
 * A solved cube one of whose colours is read as another: every face seen has
 * one colour, and together they are no cube's. Null for any other cube.
 */
export function solvedMistaken(facing: Int8Array, likelihoods: Float32Array): Mistaken | null {
  const faces: { facing: number; colour: number }[] = [];
  for (let place = 0; place < MOST_SEEN; place++) {
    if (facing[place] < 0) continue;
    const count = new Uint8Array(COLOURS);
    for (let cell = 0; cell < CELLS; cell++) {
      const at = (place * CELLS + cell) * COLOURS;
      let likeliest = 0;
      for (let colour = 1; colour < COLOURS; colour++) if (likelihoods[at + colour] > likelihoods[at + likeliest]) likeliest = colour;
      count[likeliest]++;
    }
    const colour = count.indexOf(Math.max(...count));
    if (count[colour] < CELLS - 1) return null;
    faces.push({ facing: facing[place], colour });
  }
  if (faces.length < MOST_SEEN) return null;
  // Where all but one fit, that one is the mistake.
  for (let standing = 0; standing < STANDINGS; standing++) {
    const off = faces.map(({ facing: face, colour }) => ({ colour: SOLVED_FACELETS[CELL_FACELET[COMPOSE[standing * STANDINGS + face] * CELLS + 4]], as: colour })).filter(({ colour, as }) => colour !== as);
    if (!off.length) return null;
    if (off.length === 1 && NEAR_COLOURS.has(off[0].colour * COLOURS + off[0].as)) return off[0];
  }
  return null;
}
/** Red and orange, orange and yellow, white and yellow, either way: as lights change them. */
const NEAR_COLOURS = new Set([[1, 4], [4, 3], [0, 3]].flatMap(([a, b]) => [a * COLOURS + b, b * COLOURS + a]));

/**
 * What to show of a cube followed by the live tracker (track-cube.ts), whose
 * likeliest state changes from frame to frame: the last that stood out, and
 * whether it still does and fits what is seen.
 */
export function createShownCube(start: Uint8Array) {
  const doubts = createDoubts();
  let facelets = start, unsure = 0, wrong = false;
  return {
    next(best: Uint8Array, standing: number, ahead: number, facing: Int8Array, likelihoods: Float32Array): { facelets: Uint8Array; sure: boolean } {
      const same = stateKey(best) === stateKey(facelets);
      const certain = ahead >= CERTAIN && facesIn(facing) > 0;
      unsure = certain ? 0 : unsure + 1;
      if (certain) {
        if (!same) {
          const turn = Array.from({ length: TURNS }, (_, i) => i).find((i) => stateKey(turnFacelets(facelets, i)) === stateKey(best));
          if (turn === undefined) doubts.clear();
          else doubts.turned(turn);
          facelets = best;
        }
        if (facesIn(facing) >= 2) doubts.look(best, standing, facing, likelihoods);
        wrong = doubts.count() >= MOST_DOUBTED;
      }
      return { facelets, sure: !wrong && unsure < UNSEEN_FRAMES };
    },
  };
}
