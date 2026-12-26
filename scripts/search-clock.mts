// The clock the two-phase search looks at (Date.now, once in 1024 nodes),
// set by hand, so that what a check sees does not hang on how fast or how
// busy the machine is.

import type { CubeState } from '@/lib/smart-cube/cube-state';

async function withClock<T>(clock: (start: number) => () => number, work: () => T | Promise<T>): Promise<T> {
  const now = Date.now;
  Date.now = clock(now());
  try { return await work(); } finally { Date.now = now; }
}

/** Runs `work` on a clock that goes with the search's work, about as fast as a Mac does it (8 looks a millisecond), whatever this machine does. */
export const atMacSpeed = <T,>(work: () => T | Promise<T>): Promise<T> => withClock((start) => { let looks = 0; return () => start + Math.floor(looks++ / 8); }, work);

/** Runs `work` on a device so slow that every time limit is up at its first look at the clock. */
export const outOfTime = <T,>(work: () => T | Promise<T>): Promise<T> => withClock((start) => { let at = start; return () => (at += 60_000); }, work);

/**
 * What `make` makes, the states drawn for it and how many there were. A state
 * not solved in time is thrown away and the next drawn, so what is made is
 * for the last one: the same seed draws them again, as many as took all the
 * numbers `make` took.
 */
export async function madeFor<T>(source: () => () => number, draw: (random: () => number) => CubeState, make: (random: () => number) => T | Promise<T>): Promise<{ made: T; drawn: CubeState; draws: number }> {
  const counted = () => { const random = source(); const count = { taken: 0, random: () => { count.taken++; return random(); } }; return count; };
  const making = counted();
  const made = await make(making.random);
  const again = counted();
  let drawn: CubeState, draws = 0;
  do { drawn = draw(again.random); draws++; } while (again.taken < making.taken);
  if (again.taken !== making.taken) throw new Error('numbers were taken for something else than the states drawn');
  return { made, drawn, draws };
}
