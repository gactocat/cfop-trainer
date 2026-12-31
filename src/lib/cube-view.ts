// SAMPLE, this branch only: a cube turned by dragging (cubing.js's own drag,
// with its momentum) goes back to its standard view, white on top and green in
// front, in one smooth turn. Nothing here runs, and no frame is drawn, for a
// cube nobody dragged.

interface Orbit { latitude: number; longitude: number }

export interface OrbitModel {
  orbitCoordinates: { get(): Promise<Orbit> };
  orbitCoordinatesRequest: { get(): Promise<Orbit | 'auto'>; set(orbit: Orbit | 'auto'): void };
}

/** The way back: done before a hold is long enough to start the timer (HOLD_MS). */
const BACK_MS = 240;
/** cubing.js lets a drag run on this long after it is let go; until then it would turn the view again. */
const MOMENTUM_MS = 520;

const ease = (u: number) => 1 - (1 - u) ** 3;

/** Follows the drags on `host`; `back` turns the view back if one was made, `stop` leaves off. */
export function followView(host: HTMLElement, model: OrbitModel) {
  let home: Promise<Orbit> | null = null;
  let dragged = false;
  let lifted = 0;
  /** The way back now under way; another drag, or another way back, ends it. */
  let run = 0;
  const down = () => {
    run++;
    // Asked before the first drag moves the view: the standard one.
    home ??= model.orbitCoordinates.get();
    dragged = true;
  };
  const up = () => { lifted = performance.now(); };
  host.addEventListener('pointerdown', down, true);
  host.addEventListener('pointerup', up, true);
  host.addEventListener('pointercancel', up, true);

  const back = async () => {
    if (!dragged || !home) return;
    dragged = false;
    const own = ++run;
    const [to, from, asked] = await Promise.all([home, model.orbitCoordinates.get(), model.orbitCoordinatesRequest.get()]);
    // A press that turned nothing.
    if (asked === 'auto' || own !== run) return;
    const start = performance.now();
    const until = lifted + MOMENTUM_MS;
    const ms = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.max(BACK_MS, until - start);
    // The shorter way round.
    const around = ((((from.longitude - to.longitude) % 360) + 540) % 360) - 180;
    const step = () => {
      if (own !== run) return;
      const now = performance.now();
      const u = ms <= 0 ? 1 : Math.min(1, (now - start) / ms);
      if (u < 1) {
        const left = 1 - ease(u);
        model.orbitCoordinatesRequest.set({ latitude: to.latitude + (from.latitude - to.latitude) * left, longitude: to.longitude + around * left });
      } else {
        model.orbitCoordinatesRequest.set('auto');
        if (now >= until) return;
      }
      requestAnimationFrame(step);
    };
    step();
  };
  return {
    back: () => { void back(); },
    stop: () => {
      run++;
      host.removeEventListener('pointerdown', down, true);
      host.removeEventListener('pointerup', up, true);
      host.removeEventListener('pointercancel', up, true);
    },
  };
}
