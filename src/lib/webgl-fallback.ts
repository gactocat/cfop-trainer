// What a cube does where WebGL cannot be had (turned off by a policy, a
// blocked graphics driver, a browser that gave up on its GPU process): its
// player is drawn flat (flat-player.ts, loaded only then), in the same place
// and view, from the same player's model, so Play, the steps, a guide and a
// smart cube's turns all go on working.
//
// WebGL is never asked about ahead of time: a probe would cost everyone else
// a context. The first cube asks for it as it always has; once that is
// refused (cube-look.ts hands the error here), the page asks no more, every
// cube on it not drawn yet turns flat and those made later are flat from the
// start, without three.js.
//
// A cube whose drawing is lost and still empty after being made again
// (usePlayerWatch) turns flat too. Where none of the cubes made for it ever
// showed and WebGL, asked once more, still draws nothing (drawsNothing in
// player-watch.ts), it is gone for the page: later cubes all share one
// renderer, and once its context is lost for good each of them would be
// empty for seconds, with no error. From then on it is as if refused, until
// the page is loaded again; a cube drawn already is left as it is. Anything
// less (the page hidden, a loss that mends) turns that one cube flat and no other.
//
// While three.js, the largest file, is still on its way (a slow line, a request
// that stalls), a cube is shown flat as well, but only until its 3D drawing
// has its first frame (the stand-in below), and is never made again for it
// (waitsForCode in player-watch.ts): a new one would wait for the same file.

interface FollowedCube {
  /** Whether WebGL has drawn it: a refusal then leaves it as it is. */
  drawn: () => boolean;
  /** Told once it is shown flat. */
  onFlat: () => void;
  stop: (() => void) | null;
  flat: 'no' | 'loading' | 'shown';
  /** Flat only until its 3D drawing is there. */
  standsIn: boolean;
}

/** A cube whose 3D code is not here this long after it was made is shown flat meanwhile. */
const STAND_IN_MS = 1000;
const STAND_IN_AGAIN_MS = 4000;
/** three.js is here: a cube still empty now has another reason. */
let codeHere = false;
/** The 3D code has loaded (warmCube3D, which every 3D cube's screen calls). */
export const noteCubeCode = () => { codeHere = true; };
/** Whether `player`'s 3D drawing still waits for its code. */
export const waitsForCode = (player: HTMLElement) => !codeHere && cubes.has(player);

const cubes = new Map<HTMLElement, FollowedCube>();
let gone = false;

/** Whether this page has no WebGL (refused, or lost for good): cubes made now are flat from the start. */
export const webglGone = () => gone;

/** Whether `player` is drawn flat in place of its 3D drawing, for good. */
export const isFlatPlayer = (player: HTMLElement) => isFlatForGood(cubes.get(player));
const isFlatForGood = (cube?: FollowedCube) => cube?.flat === 'shown' && !cube.standsIn;

/**
 * Whether an error is three.js's for a context it could not make, or one
 * already lost as it was made (its shader precision then reads as null), and
 * not, say, its code failing to load.
 */
export const isRefusal = (error: unknown) => error instanceof Error && /creating WebGL context|\bprecision\b/i.test(error.message);

/** Draws `player` flat from now on (drawOnPage's players only), `onShown` told once it is. */
export function showFlat(player: HTMLElement, onShown?: () => void) {
  const cube = cubes.get(player);
  if (!cube) return;
  const stoodIn = cube.standsIn && cube.flat === 'shown';
  cube.standsIn = false;
  if (stoodIn) onShown?.();
  else drawFlatNow(player, cube, onShown);
}

/** Whether `player` is flat (or about to be) only until its 3D drawing is there. */
export const standsIn = (player: HTMLElement) => cubes.get(player)?.standsIn === true;

/** The stand-in goes as its 3D drawing, which has just had its first frame, is shown in its place. */
export function endStandIn(player: HTMLElement) {
  const cube = cubes.get(player);
  if (!cube?.standsIn) return;
  cube.stop?.();
  cube.stop = null;
  cube.standsIn = false;
  cube.flat = 'no';
}

function drawFlatNow(player: HTMLElement, cube: FollowedCube, onShown?: () => void) {
  if (cube.flat !== 'no') return;
  cube.flat = 'loading';
  void import('./flat-player').then(({ drawFlat }) => {
    // Gone, or a stand-in whose 3D drawing came first.
    if (cubes.get(player) !== cube || cube.flat !== 'loading') return;
    cube.stop = drawFlat(player, () => {
      cube.flat = 'shown';
      cube.onFlat();
      onShown?.();
    });
  }).catch(() => {
    // Its code did not load (offline): asked again when the player is next made (usePlayerWatch), or, standing in, in a while.
    cube.flat = 'no';
    if (cube.standsIn) setTimeout(() => standInFor(player, cube), STAND_IN_AGAIN_MS);
  });
}

/** No more WebGL on this page: the cubes not drawn yet turn flat, and those made from now on are. */
export function giveUpWebGL() {
  if (gone) return;
  gone = true;
  for (const [player, cube] of cubes) if (!cube.drawn()) showFlat(player);
}

/**
 * WebGL was refused with `error`: the page gives it up. The error goes on,
 * once a page load, as the uncaught one it is, so error tracking still tells
 * why.
 */
export function noteRefusal(error: unknown) {
  if (gone) return;
  void Promise.reject(error);
  giveUpWebGL();
}

/** Shows `player` flat until its 3D drawing is there, if its code still is not. */
function standInFor(player: HTMLElement, cube: FollowedCube) {
  if (codeHere || cubes.get(player) !== cube || cube.flat !== 'no') return;
  cube.standsIn = true;
  drawFlatNow(player, cube);
}

/** Follows a 3D cube made by drawOnPage (`standIn`: shown flat while its code is on its way); returns the way to stop. */
export function followCube(player: HTMLElement, drawn: () => boolean, onFlat: () => void, standIn: boolean): () => void {
  const cube: FollowedCube = { drawn, onFlat, stop: null, flat: 'no', standsIn: false };
  cubes.set(player, cube);
  if (gone) showFlat(player);
  const timer = gone || codeHere || !standIn ? undefined : setTimeout(() => standInFor(player, cube), STAND_IN_MS);
  return () => {
    clearTimeout(timer);
    cube.stop?.();
    cubes.delete(player);
  };
}
