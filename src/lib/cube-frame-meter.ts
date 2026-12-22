// Study only (branch study/cube-texture): how smoothly the cube's last
// animation ran, for the look picker's readout (StudyLookPicker), so a feel
// on a real device comes with a number.
//
// cube-look.ts calls noteCubeFrame from the cube's scene as three.js draws
// it. A run starts with a draw and ends after two frames without one (the
// cube draws only while something moves); each frame of a run is the time
// between two animation frames, so it holds whatever else the page did then.
// A run's figures are told every half second or so while it lasts (a case
// page's algorithm plays round and round) and at its end. Per frame it
// costs a counter and one requestAnimationFrame callback, and nothing at all
// while no cube moves.

/** A frame that long missed at least one 60 Hz refresh. */
const LONG_FRAME_MS = 25;
/** Fewer frames than this are a redraw (a theme, a resize), not an animation. */
const LEAST_FRAMES = 6;
/** How often a long run's figures are told, in frames. */
const TELL_EVERY = 30;

export interface FrameReading {
  frames: number;
  /** Frames longer than LONG_FRAME_MS, and the longest, in ms. */
  dropped: number;
  worst: number;
}

type Listener = (reading: FrameReading) => void;

let reading: FrameReading | null = null;
let run: FrameReading | null = null;
let draws = 0;
let idle = 0;
let last = 0;
const listeners = new Set<Listener>();

export function noteCubeFrame() {
  draws++;
  if (run) return;
  run = { frames: 0, dropped: 0, worst: 0 };
  idle = 0;
  last = 0;
  requestAnimationFrame(tick);
}

function tell(of: FrameReading) {
  if (of.frames < LEAST_FRAMES) return;
  reading = { ...of, worst: Math.round(of.worst) };
  for (const listener of listeners) listener(reading);
}

function tick(now: number) {
  if (!run) return;
  if (draws === 0) {
    if (++idle >= 2) {
      tell(run);
      run = null;
      return;
    }
  } else {
    idle = 0;
    if (last) {
      const frame = now - last;
      run.frames++;
      if (frame > LONG_FRAME_MS) run.dropped++;
      if (frame > run.worst) run.worst = frame;
      if (run.frames % TELL_EVERY === 0) tell(run);
    }
  }
  draws = 0;
  last = now;
  requestAnimationFrame(tick);
}

/** Calls `listener` with the last reading now (if there is one) and with each one told after. */
export function watchFrameReading(listener: Listener) {
  listeners.add(listener);
  if (reading) listener(reading);
  return () => { listeners.delete(listener); };
}
