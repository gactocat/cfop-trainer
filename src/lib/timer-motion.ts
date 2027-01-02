// How a timer's frame (TimerFrame) goes from one state to the next: what is there
// before and after moves from its old place and size to the new ones, what is there on
// one side only fades, a short way from where it belongs, and what says something else
// in the same place fades over to it. Used through components/TimerMotion.tsx, which
// reads the places just before React changes the page and plays the way to the new ones
// just after, in the same frame.
//
// Transforms and opacities alone, as the browser's own animations: the page is laid out
// once, as without motion, and the page's thread has no part in what follows. A 3D cube
// is scaled as the picture it is; its canvas has its new size from the first frame on.
// Nothing waits for a motion: a press ends the one under way at once. A change that comes by itself meanwhile (a
// scramble made, a cube's battery read) is played beside it.

/** All of a timer's motion is tuned here. solve-timer.css has the same values from `motionStyle`. */
export const MOTION = {
  /** One easing for the whole screen, the digits' own. */
  easing: 'ease-out',
  /** From the old place to the new, and the digits' growing as the time starts and back as it stops. */
  moveMs: 220,
  /** Going out. */
  outMs: 80,
  /** What comes in begins so much later, as what was there has all but gone, so two things in one place are never read at once; with nothing to go, at once. */
  afterMs: 60,
  /** Coming in. */
  inMs: 150,
  /** What comes in follows what came before it by this, three times at most: in all 60 + 150 + 3 x 20 ms. */
  stepMs: 20,
  /** Where the time crosses the screen to another column, what it passes over comes in so much later, all at once. */
  passedMs: 130,
  /** There it goes up later than across, so round the cube's corner and not over the cube. */
  aroundEasing: 'cubic-bezier(0.65, 0, 0.35, 1)',
  /** How far from its place a thing comes in. */
  wayPx: 10,
} as const;

export const motionStyle = { '--motion-move': `${MOTION.moveMs}ms`, '--motion-in': `${MOTION.inMs}ms`, '--motion-out': `${MOTION.outMs}ms`, '--motion-ease': MOTION.easing } as Record<string, string>;

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Part {
  name: string;
  at: string;
  /** The side it comes in from, -1 over its place. */
  from?: 1 | -1;
  /** Its turn among what comes in, 0 to 3. */
  turn?: number;
  /** Drawn larger or smaller on its way: by its width, or by its letters' height. */
  scales?: 'width' | 'height';
  /** It grows from its right end, which is what stays or moves. */
  ends?: boolean;
  /** What is measured in it, where that is not all of it. */
  of?: string;
  /** What it says: where that changes, the old fades over to the new. */
  says?: (element: HTMLElement) => string;
  /** It goes with this part, and by itself only where that one stays. */
  within?: string;
  /** Kept by React as what it says changes, so a copy of it fades out. */
  kept?: 'always' | 'result';
  /** Also as the stage alone changes (a press, the time starting), where little else does. */
  quick?: boolean;
}
const text = (element: HTMLElement) => element.textContent ?? '';

/** The parts, those others go with first. */
const PARTS: readonly Part[] = [
  { name: 'line', at: ':scope > .tc-when', from: -1, turn: 1 },
  { name: 'head', at: ':scope > .tc-head:not(.tc-away)', from: -1, turn: 1, scales: 'width' },
  { name: 'title', at: '.tc-head h2', within: 'head', says: text, kept: 'always' },
  { name: 'action', at: '.tc-head h2 + * > *', within: 'head', says: (element) => element.dataset.ui ?? text(element), kept: 'always' },
  { name: 'chip', at: '.tc-head [data-ui="CubeConnection"]', within: 'action', says: text, kept: 'always' },
  {
    name: 'moves', at: '.tc-head :is(.tc-moves, [data-ui="ScrambleHead.moves"], [data-ui="PracticeTimer.later"])', within: 'head', kept: 'always',
    says: (element) => `${element.classList.contains('tc-moves')} ${element.querySelector<HTMLElement>('[data-moves]')?.dataset.moves ?? text(element)}`,
  },
  { name: 'cube', at: '.tc-cube-box', scales: 'width' },
  { name: 'digits', at: '.tc-digits, .tc-time', of: '[data-ui="TimerDigits"]', scales: 'height', says: text, kept: 'result' },
  { name: 'over', at: '.tc-over > :not(.sr-only), .tc-time-over', from: -1, turn: 0, quick: true },
  { name: 'words', at: '.tc-line > *', from: 1, turn: 0, says: text, quick: true },
  { name: 'averages', at: '.tc-average', from: 1, turn: 0, says: text, kept: 'result' },
  { name: 'penalty', at: '.tc-penalty', from: -1, turn: 1, ends: true },
  { name: 'table', at: '.tc-table', from: 1, turn: 1 },
  { name: 'buttons', at: '.tc-buttons', from: 1, turn: 2 },
  { name: 'next', at: '.tc-next', from: 1, turn: 2 },
  { name: 'replay', at: '.tc-replay', from: 1, turn: 2 },
  { name: 'stages', at: '.tc-side > :not(.tc-timer, .tc-replay)', from: 1, turn: 3 },
];

/** Not in the column the time crosses to. */
const beside = (part: Part) => part.name === 'line' || part.name === 'head' || part.name === 'replay';

interface Seen { element: HTMLElement; box: DOMRect; says: string; /** How far it has come in, where it still is. */ clear: number; copy?: HTMLElement; /** All of it, where `box` is of what is measured in it. */ all?: DOMRect; /** The panel's inside, which its parts fit themselves to. */ room?: DOMRect }
export interface Places { seen: Map<string, Seen>; zoom: number; timing: boolean; count: boolean }

/** How many of the boxes' pixels one of the page's is in `frame` (its CSS zoom, where the boxes have it). */
function zoomOf(frame: HTMLElement): number {
  const width = Number.parseFloat(getComputedStyle(frame).width);
  return width > 0 ? frame.getBoundingClientRect().width / width : 1;
}

const inView = (box: DOMRect) => box.width > 0 && box.bottom > 0 && box.top < window.innerHeight;

function look(frame: HTMLElement, { quick, count }: { quick: boolean; count: boolean }, copies: ((part: Part) => boolean) | null, clear?: ReadonlyMap<Element, number>): Map<string, Seen> {
  const seen = new Map<string, Seen>();
  for (const part of PARTS) {
    if (quick && !part.quick && !(count && part.name === 'digits')) continue;
    if (part.within && !seen.has(part.within)) continue;
    const element = frame.querySelector<HTMLElement>(part.at);
    if (!element) continue;
    const box = (part.of ? [...element.querySelectorAll(part.of)].at(-1) ?? element : element).getBoundingClientRect();
    // What is under the window's foot neither moves nor fades: nobody sees it.
    if (!inView(box)) continue;
    seen.set(part.name, {
      element, box, clear: clear?.get(element) ?? 1, says: part.says ? part.says(part.of ? ([...element.querySelectorAll<HTMLElement>(part.of)].at(-1) ?? element) : element) : '',
      ...(copies?.(part) ? { copy: element.cloneNode(true) as HTMLElement } : {}),
      ...(part.of ? { all: element.getBoundingClientRect() } : {}),
      ...(part.within && copies ? { room: frame.querySelector('.tc-head h2')?.parentElement?.getBoundingClientRect() } : {}),
    });
  }
  return seen;
}

/** Where everything is, just before a change. `quick`: of the stage alone; `count`: of that, the inspection's count comes in the digits' place. `same`: the result stays, and is changed. */
export function placesOf(frame: HTMLElement, { quick, count, same, clear }: { quick: boolean; count: boolean; same: boolean; clear?: ReadonlyMap<Element, number> }): Places {
  return {
    seen: look(frame, { quick, count }, quick ? (count ? (part) => part.name === 'digits' : null) : (part) => part.kept === 'always' || (same && part.kept === 'result'), clear),
    zoom: quick ? 1 : zoomOf(frame), timing: frame.dataset.stage === 'timing', count,
  };
}

/** The motion under way in one frame. */
export class TimerMotionRun {
  private running: { name: string; animation: Animation; at: number }[] = [];
  private over: ReturnType<typeof setTimeout> | undefined;
  /** When what went last has all but gone (performance.now()). */
  private gone = 0;

  /** What goes is drawn in `ghosts`, over the frame. */
  constructor(private readonly ghosts: HTMLElement) {}

  /** Everything is in its place at once. */
  finish = () => {
    if (this.over === undefined) return;
    clearTimeout(this.over);
    this.over = undefined;
    this.gone = 0;
    window.removeEventListener('pointerdown', this.finish, true);
    window.removeEventListener('keydown', this.finish, true);
    for (const { animation } of this.running) animation.cancel();
    this.running = [];
    this.ghosts.replaceChildren();
  };

  /** While the places are read for the next change: all of what is under way at its end, for no frame to see. How far what comes in has come. */
  park(): ReadonlyMap<Element, number> {
    const clear = new Map<Element, number>();
    this.running = this.running.filter(({ animation }) => animation.playState !== 'finished' && animation.playState !== 'idle' && Number(animation.currentTime) < Number(animation.effect!.getComputedTiming().endTime));
    for (const { animation } of this.running) {
      const element = (animation.effect as KeyframeEffect).target!;
      if (!this.ghosts.contains(element) && !clear.has(element)) clear.set(element, Number(getComputedStyle(element).opacity));
    }
    for (const one of this.running) {
      one.at = Number(one.animation.currentTime);
      one.animation.currentTime = Number(one.animation.effect!.getComputedTiming().endTime);
    }
    return clear;
  }

  /** And on from where it was, but for the parts `changed`. */
  private resume(changed: ReadonlySet<string>) {
    this.running = this.running.filter((one) => {
      if (changed.has(one.name)) one.animation.cancel();
      else {
        one.animation.currentTime = one.at;
        one.animation.play();
      }
      return !changed.has(one.name);
    });
  }

  private animate(name: string, element: HTMLElement, frames: Keyframe[], duration: number, delay = 0, easing: string = MOTION.easing) {
    // What goes stays as it ends, until it is taken away.
    this.running.push({ name, at: 0, animation: element.animate(frames, { duration, delay, easing, fill: name === 'gone' ? 'both' : 'backwards' }) });
  }

  /** From `before` to the places things have now. */
  play(frame: HTMLElement, before: Places, quick: boolean) {
    const old = this.running;
    this.running = [];
    const calm = reduced();
    const { count } = before;
    const now = look(frame, { quick, count }, null);
    const zoom = zoomOf(frame);
    const ground = this.ghosts.getBoundingClientRect();
    const way = calm ? 0 : MOTION.wayPx;
    const shift = (y: number) => (y ? `translateY(${y}px)` : 'none');
    // As a part stands at the start of its way, from where it is now.
    const moved = (part: Part, was: Seen, is: Seen) => {
      const x = part.ends ? was.box.right - is.box.right : was.box.left + was.box.width / 2 - is.box.left - is.box.width / 2;
      const scale = part.scales === 'width' ? was.box.width / is.box.width : part.scales === 'height' ? was.box.height / is.box.height : 1;
      const y = part.name === 'head' ? was.box.top - is.box.top : was.box.top + was.box.height / 2 - is.box.top - is.box.height / 2;
      const still = Math.abs(x) < 0.5 && Math.abs(y) < 0.5 && Math.abs(scale - 1) < 0.004;
      return calm || still ? null : { x: x / zoom, y: y / zoom, scale };
    };
    const headWas = before.seen.get('head');
    const headIs = now.get('head');
    const headMoved = headWas && headIs ? moved(PARTS[1], headWas, headIs) : null;
    /** Draws `was` where it was, fading, on the way its place goes. */
    const leave = (part: Part, was: Seen, to: ReturnType<typeof moved>, out = 0) => {
      const node = was.copy ?? (was.element.isConnected ? null : was.element);
      if (!node || was.clear < 0.05) return;
      this.gone = performance.now() + MOTION.afterMs;
      const size = before.zoom / zoom;
      const place = (element: HTMLElement, box: DOMRect, origin: DOMRect | { left: number; top: number }) => Object.assign(element.style, {
        zoom: origin === ground && Math.abs(size - 1) > 0.004 ? String(size) : '',
        left: `${(box.left - origin.left) / before.zoom}px`, top: `${(box.top - origin.top) / before.zoom}px`, width: `${box.width / before.zoom}px`, height: `${box.height / before.zoom}px`,
      });
      const box = was.all ?? was.box;
      node.dataset.goes = part.name;
      if (was.room) {
        // The panel's parts fit themselves to its inside.
        const room = document.createElement('div');
        room.className = '@container';
        place(room, was.room, ground);
        place(node, box, was.room);
        room.append(node);
        this.ghosts.append(room);
      } else {
        place(node, box, ground);
        this.ghosts.append(node);
      }
      const along = to ? `translate(${-to.x}px, ${-to.y}px) scale(${1 / to.scale})` : 'none';
      if (to) this.animate('gone', node, [{ transform: 'none' }, { transform: along }], MOTION.moveMs);
      else if (out) this.animate('gone', node, [{ transform: 'none' }, { transform: shift(out) }], MOTION.outMs);
      this.animate('gone', node, [{ opacity: was.clear }, { opacity: 0 }], MOTION.outMs);
    };

    const after = () => Math.max(0, Math.round(this.gone - performance.now()));
    const changed = new Set<string>();
    const coming: [Part, Seen][] = [];
    let crossing = false;
    for (const part of PARTS) {
      if (quick && !part.quick && !(count && part.name === 'digits')) continue;
      const was = before.seen.get(part.name);
      const is = now.get(part.name);
      // With what it is in, which comes, goes or says something else as a whole.
      if (part.within && (!before.seen.has(part.within) || !now.has(part.within) || changed.has(part.within))) {
        changed.add(part.name);
        continue;
      }
      if (was && is) {
        // A time that stops is the time that ran, though its last frame was some thousandths before.
        const other = was.says !== is.says && !(part.name === 'digits' && before.timing);
        const path = part.within ? null : moved(part, was, is);
        const across = part.name === 'digits' && path !== null && Math.hypot(path.x, path.y) * zoom > 1.5 * is.box.height;
        // Another time far from the last one is no time that went there: each fades in its own place.
        const from = across && other ? null : path;
        crossing ||= across && !other;
        if (part.name === 'head') is.element.style.transformOrigin = '50% 0';
        if (from) this.animate(part.name, is.element, [{ transform: `translate(${from.x}px, ${across ? 0 : from.y}px) scale(${from.scale})` }, { transform: 'none' }], MOTION.moveMs);
        if (from && across) this.animate(part.name, is.element, [{ translate: `0 ${from.y}px` }, { translate: '0 0' }], MOTION.moveMs, 0, MOTION.aroundEasing);
        if (!other) continue;
        changed.add(part.name);
        leave(part, was, part.within ? headMoved : from, -way / 2);
        this.animate(part.name, is.element, [{ opacity: 0 }, { opacity: 1 }], MOTION.inMs, after());
        if (!from && way) this.animate(part.name, is.element, [{ transform: shift(way / 2) }, { transform: 'none' }], MOTION.inMs, after());
      } else if (is) coming.push([part, is]);
      else if (was && part.name !== 'head') leave(part, was, null);
    }
    const first = after();
    for (const [part, { element }] of coming) {
      this.animate(part.name, element, [{ opacity: 0, transform: shift((part.from ?? 0) * way) }, { opacity: 1, transform: 'none' }], MOTION.inMs, crossing && !beside(part) ? Math.max(first, MOTION.passedMs) : first + (quick || calm ? 0 : (part.turn ?? 0) * MOTION.stepMs));
    }
    const made = this.running;
    this.running = old;
    this.resume(new Set([...made.map(({ name }) => name), ...changed].filter((name) => name !== 'gone')));
    this.running.push(...made);
    if (this.running.length === 0) return;
    clearTimeout(this.over);
    this.over = setTimeout(this.finish, Math.max(MOTION.moveMs, MOTION.afterMs + MOTION.inMs + 3 * MOTION.stepMs) + 40);
    window.addEventListener('pointerdown', this.finish, true);
    window.addEventListener('keydown', this.finish, true);
  }
}
