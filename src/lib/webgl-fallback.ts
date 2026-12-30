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
// less (the page hidden, code still loading, a loss that mends) turns that
// one cube flat and no other.

interface FollowedCube {
  /** Whether WebGL has drawn it: a refusal then leaves it as it is. */
  drawn: () => boolean;
  /** Told once it is shown flat. */
  onFlat: () => void;
  stop: (() => void) | null;
  flat: 'no' | 'loading' | 'shown';
}

const cubes = new Map<HTMLElement, FollowedCube>();
let gone = false;

/** Whether this page has no WebGL (refused, or lost for good): cubes made now are flat from the start. */
export const webglGone = () => gone;

/** Whether `player` is drawn flat in place of its 3D drawing. */
export const isFlatPlayer = (player: HTMLElement) => cubes.get(player)?.flat === 'shown';

/**
 * Whether an error is three.js's for a context it could not make, or one
 * already lost as it was made (its shader precision then reads as null), and
 * not, say, its code failing to load.
 */
export const isRefusal = (error: unknown) => error instanceof Error && /creating WebGL context|\bprecision\b/i.test(error.message);

/** Draws `player` flat from now on (drawOnPage's players only), `onShown` told once it is. */
export function showFlat(player: HTMLElement, onShown?: () => void) {
  const cube = cubes.get(player);
  if (!cube || cube.flat !== 'no') return;
  cube.flat = 'loading';
  void import('./flat-player').then(({ drawFlat }) => {
    if (cubes.get(player) !== cube) return;
    cube.stop = drawFlat(player, () => {
      cube.flat = 'shown';
      cube.onFlat();
      onShown?.();
    });
  }).catch(() => {
    // Its code did not load (offline): asked again when the player is next made (usePlayerWatch).
    cube.flat = 'no';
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

/** Follows a 3D cube made by drawOnPage; returns the way to stop. */
export function followCube(player: HTMLElement, drawn: () => boolean, onFlat: () => void): () => void {
  const cube: FollowedCube = { drawn, onFlat, stop: null, flat: 'no' };
  cubes.set(player, cube);
  if (gone) showFlat(player);
  return () => {
    cube.stop?.();
    cubes.delete(player);
  };
}
