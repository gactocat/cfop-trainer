// When the work of a solve's first result (solve/result-work.ts) is done
// ahead: on the scramble screen, with nobody turning, pressing or timing, in
// pieces short enough that nothing on the screen waits for one.
//
// - It begins once the screen has been quiet for a moment, its 3D cube drawn,
//   and goes on in the page's idle moments. Where those are rare (Android's
//   WebView gave three a second) a piece no longer waits for one after a
//   moment, so all is made within a few seconds.
// - A piece ends at the next step when a press or a key waits to be heard.
// - A press or a key stops it; with no solve begun by it, it goes on once
//   quiet again (a press on the smart cube's button begins none).
// - A turn of the cube stops it until the solve it leads to and its result
//   are over: the scramble is being made. So does whatever leaves the
//   scramble screen (the inspection, the timer, the result).
//
// What is not made by then the result makes itself.

/** A piece ends with the step at which it has taken this long. */
const PIECE_MS = 6;
/** Without a press, a key or a turn for this long, the screen is quiet. */
const QUIET_MS = 500;
/** The longest wait for the screen's 3D cube to be drawn. */
const DRAWN_MS = 10_000;

export interface PrepareEnv {
  now(): number;
  /** Run `work` after `ms`; returns how to call it off. */
  after(ms: number, work: () => void): () => void;
  /** Run `work` once the page has nothing else to do, or after a moment without that, with how long it has; returns how to call it off. */
  idle(work: (remaining: () => number) => void): () => void;
  /** The screen has drawn what it shows. */
  drawn(): boolean;
  /** A press or a key waits for the page, as far as the browser tells. */
  pressWaits(): boolean;
}

/** What holds it off. */
export type PrepareStop = 'a turn' | 'a press' | 'the screen left';

/** What a check or a log is told. */
export interface PrepareWatch {
  /** The scramble screen is on. */
  opened?(): void;
  /** The first step was done, or the first since it was stopped. */
  began?(): void;
  /** A piece is over, `ms` long. */
  piece?(ms: number): void;
  /** Each turn and press, and the screen left, whether or not there was anything to stop. */
  stopped?(by: PrepareStop): void;
  /** All is made. */
  ended?(): void;
}

export class ResultPreparer {
  private readonly env: PrepareEnv;
  private readonly watch: PrepareWatch;
  /** On the scramble screen, nobody timing. */
  private open = false;
  private turned = false;
  /** A finger or a key is down. */
  private held = false;
  private work: (() => Iterator<void>) | null = null;
  private left: Iterator<void> | null = null;
  private calledOff: (() => void) | null = null;
  private working = false;
  private shownAt = 0;

  constructor(env: PrepareEnv, watch: PrepareWatch = {}) {
    this.env = env;
    this.watch = watch;
  }

  /** The scramble screen is on, with a scramble and nobody timing; or no longer. */
  setOpen(open: boolean) {
    if (open === this.open) return;
    this.open = open;
    if (!open) { this.stop('the screen left'); return; }
    this.turned = false;
    this.held = false;
    this.shownAt = this.env.now();
    this.watch.opened?.();
    this.wait();
  }

  /** What there is to do (null: not known yet), begun anew as it changes: what is made already takes no step. */
  setWork(work: (() => Iterator<void>) | null) {
    this.work = work;
    this.left = null;
    this.calledOff?.();
    this.calledOff = null;
    this.wait();
  }

  turn() {
    if (!this.open) return;
    this.turned = true;
    this.stop('a turn');
  }

  press() {
    if (!this.open) return;
    this.held = true;
    this.stop('a press');
  }

  release() {
    this.held = false;
    this.calledOff?.();
    this.calledOff = null;
    this.wait();
  }

  private stop(by: PrepareStop) {
    this.calledOff?.();
    this.calledOff = null;
    this.working = false;
    this.watch.stopped?.(by);
  }

  private wait() {
    if (!this.open || this.turned || this.held || !this.work || this.calledOff) return;
    this.calledOff = this.env.after(QUIET_MS, () => {
      this.calledOff = null;
      if (this.env.drawn() || this.env.now() - this.shownAt > DRAWN_MS) this.next();
      else this.wait();
    });
  }

  private next() {
    this.calledOff = this.env.idle((remaining) => {
      this.calledOff = null;
      // Once heard it holds this off itself; had it been nothing for it, the next piece comes as soon.
      if (this.env.pressWaits()) this.next();
      else this.piece(remaining());
    });
  }

  private piece(room: number) {
    const began = this.env.now();
    const until = began + Math.min(PIECE_MS, room);
    this.left ??= this.work!();
    let done = this.left.next().done;
    // Nothing to do: nothing began.
    if (!done && !this.working) {
      this.working = true;
      this.watch.began?.();
    }
    while (!done && this.env.now() < until && !this.env.pressWaits()) done = this.left.next().done;
    if (!this.working) return;
    this.watch.piece?.(this.env.now() - began);
    if (!done) { this.next(); return; }
    this.working = false;
    this.watch.ended?.();
  }
}
