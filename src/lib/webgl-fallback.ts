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
// (usePlayerWatch) turns flat too, alone.

interface FollowedCube {
  /** Whether WebGL has drawn it: a refusal then leaves it as it is. */
  drawn: () => boolean;
  /** Told once it is shown flat. */
  onFlat: () => void;
  stop: (() => void) | null;
  flat: 'no' | 'loading' | 'shown';
}

const cubes = new Map<HTMLElement, FollowedCube>();
let refused = false;

/** Whether this page was refused WebGL. */
export const webglRefused = () => refused;

/** Whether `player` is drawn flat in place of its 3D drawing. */
export const isFlatPlayer = (player: HTMLElement) => cubes.get(player)?.flat === 'shown';

/**
 * Whether an error is three.js's for a context it could not make, or one
 * already lost as it was made (its shader precision then reads as null), and
 * not, say, its code failing to load.
 */
export const isRefusal = (error: unknown) => error instanceof Error && /creating WebGL context|\bprecision\b/i.test(error.message);

/** Draws `player` flat from now on (drawOnPage's players only). */
export function showFlat(player: HTMLElement) {
  const cube = cubes.get(player);
  if (!cube || cube.flat !== 'no') return;
  cube.flat = 'loading';
  void import('./flat-player').then(({ drawFlat }) => {
    if (cubes.get(player) !== cube) return;
    cube.stop = drawFlat(player, () => {
      cube.flat = 'shown';
      cube.onFlat();
    });
  }).catch(() => {
    // Its code did not load (offline): asked again when the player is next made (usePlayerWatch).
    cube.flat = 'no';
  });
}

/**
 * WebGL was refused with `error`: the cubes not drawn yet turn flat. The
 * error goes on, once a page load, as the uncaught one it is, so error
 * tracking still tells why.
 */
export function noteRefusal(error: unknown) {
  if (refused) return;
  refused = true;
  void Promise.reject(error);
  for (const [player, cube] of cubes) if (!cube.drawn()) showFlat(player);
}

/** Follows a 3D cube made by drawOnPage; returns the way to stop. */
export function followCube(player: HTMLElement, drawn: () => boolean, onFlat: () => void): () => void {
  const cube: FollowedCube = { drawn, onFlat, stop: null, flat: 'no' };
  cubes.set(player, cube);
  if (refused) showFlat(player);
  return () => {
    cube.stop?.();
    cubes.delete(player);
  };
}
