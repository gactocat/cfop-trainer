// How a move between pages is drawn: the header and iPhone Duo's side strip
// stay, the page's content fades and shifts a little (forward from the
// right, back from the left), and a case's picture grows from its card into
// the case's page (and back; F2L's page shows its card's drawing until its 3D
// cube, made once the move is drawn, takes its place: F2L3DPlayer). Everything else changes at once, as
// it did before: a move not drawn here (a page that replaces itself, a
// refresh), any move while timing (data-timer-focus) or with Reduce Motion
// on, every move where the browser has no view transitions, and a swipe back
// or forward that the browser has drawn itself (iOS's edge swipe:
// hasUAVisualTransition), which drawing again would show twice.
//
// Two ways in, drawn the same:
// - A link: Next.js moves in a React transition, which React draws as a
//   view transition of the main element (PageTransition) and of a case's
//   picture (CaseMorph); their callbacks draw the motion here (takeMove).
//   A link is a step forward, or back for the header's back, home and logo
//   (data-nav="back").
// - A step through history (the header's back steps back when it can,
//   useUpLink): Next.js draws it in one synchronous render, which React
//   never draws as a view transition. The step is held here (popstate,
//   before Next.js's listener), and a view transition started whose update
//   hands it on to Next.js and waits for the page to be drawn.
// The browser does not put the page back where it was scrolled on such a
// step (history.scrollRestoration is manual): the old page would be scrolled
// before it is captured. The place is kept per entry and put back as the
// page is drawn (pageDrawn).

import { isUnderWay, moveOver, opensSoon } from '@/lib/move-under-way';

export type Move = 'forward' | 'back';

/**
 * The old page's content fades out quickly, and the new one comes in just
 * as it is gone (ms), so the two are never seen over each other. The new
 * page starts no later than before; it takes longer to settle.
 */
const PAGE_OUT_MS = 90;
const PAGE_IN_DELAY_MS = 70;
const PAGE_IN_MS = 280;
/** A case's picture moving between its card and its page (ms). */
const MORPH_MS = 310;
/** How far the new content shifts in (px): enough to be seen, not to be watched. */
const SHIFT_IN_PX = 28;
/** How far the old content shifts out (px): it is gone too soon for more. */
const SHIFT_OUT_PX = 12;
/** Close to UIKit's default curve: a quick start that settles softly. */
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
/** A mark older than this is a press that led nowhere (a page that took this long changes at once). */
const MARK_TTL_MS = 3000;
/** The longest a step through history waits for its page before it is drawn anyway (ms). */
const STEP_WAIT_MS = 1000;

/** Whether the browser draws view transitions and the person has not asked for less motion. */
export function motionAllowed(): boolean {
  if (typeof document === 'undefined' || !('startViewTransition' in document)) return false;
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const timing = () => document.documentElement.hasAttribute('data-timer-focus');
const drawn = (move: Move | null) => (move && !timing() && motionAllowed() ? move : null);

// A link pressed: the move React's transition draws, once it starts.
let mark: { move: Move | null; at: number } | null = null;
// The move taken by the transition now starting, for each of its parts
// (the page, a case's picture), which React tells one after another.
let taken: Move | null = null;
let takenSoon = false;

/** The move of the link pressed last, still to be drawn. */
const markedMove = () => (mark && performance.now() - mark.at <= MARK_TTL_MS ? mark.move : null);

/** The move the React transition now starting draws: null draws it at once. */
export function takeMove(): Move | null {
  if (takenSoon) return taken;
  taken = markedMove();
  mark = null;
  takenSoon = true;
  setTimeout(() => { takenSoon = false; taken = null; }, 0);
  return taken;
}

// The tab's history as this page has seen it, with where each page was
// scrolled, to tell a step forward from a step back (popstate says neither)
// and to put the page back. A page that replaces itself is taken as a new
// entry, which at worst draws one step forward as a step back.
const entries: { href: string; y: number }[] = [];
let index = -1;
// The place to put the page back to once it is drawn (a step through history).
let restoreTo: number | null = null;
// A step through history held for its view transition, waiting for its page.
let waiting: (() => void) | null = null;

const keepPlace = () => { if (entries[index]) entries[index].y = window.scrollY; };

function stepOf(href: string): Move {
  if (entries[index + 1]?.href === href) {
    index += 1;
    return 'forward';
  }
  if (entries[index - 1]?.href === href) index -= 1;
  else if (index >= 0) entries[index] = { href, y: 0 };
  return 'back';
}

/**
 * The route has been drawn (a layout effect, before it is painted): a new
 * page is noted, a page stepped back or forward to is put back where it was
 * scrolled, and a held step's view transition goes on.
 */
export function pageDrawn(href: string) {
  if (entries[index]?.href !== href) {
    // Not for the page loaded: it is told of late at times, with a link already pressed.
    if (index >= 0) moveOver();
    entries.length = index + 1;
    entries.push({ href, y: 0 });
    index = entries.length - 1;
  }
  if (restoreTo !== null) {
    window.scrollTo(0, restoreTo);
    restoreTo = null;
  }
  waiting?.();
}

/** The page a step back in this tab's history leads to, as this page has seen it; undefined where it has not. */
export const pageBefore = (): string | undefined => entries[index - 1]?.href;

/** The page shown gets another URL in place (its language's, LocaleUrl): the same entry, where it was scrolled, and nothing drawn. */
export function pageRenamed(href: string) {
  moveOver();
  mark = null;
  if (entries[index]) entries[index].href = href;
}

/** Gives the page another URL in place: the same history entry, no request, and nothing mounted again (Next.js takes it on: its docs, Native History API). */
export function renamePage(to: string) {
  pageRenamed(new URL(to, location.href).href);
  window.history.replaceState(null, '', to);
}

/** The link of the app a click follows in this tab. */
function linkOf(event: MouseEvent): HTMLAnchorElement | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = (event.target as Element | null)?.closest?.('a[href]');
  if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== '_self') || link.hasAttribute('download')) return null;
  return link.origin === location.origin ? link : null;
}

function onClick(event: MouseEvent) {
  const link = linkOf(event);
  if (!link) return;
  keepPlace();
  restoreTo = null;
  mark = { move: drawn(link.dataset.nav === 'back' ? 'back' : 'forward'), at: performance.now() };
}

let replaying = false;

function onPopState(event: PopStateEvent) {
  if (replaying) return;
  // Without a state only what comes after the '#' was changed (Supabase takes a session out of the address so): Next.js goes on with its move.
  if (event.state !== null) moveOver();
  keepPlace();
  const step = stepOf(location.href);
  restoreTo = entries[index]?.y ?? 0;
  // Next.js's own entries only: it reloads for others, or leaves them alone.
  const state: unknown = event.state;
  const ours = typeof state === 'object' && state !== null && '__NA' in state;
  const move = event.hasUAVisualTransition || !ours ? null : drawn(step);
  if (!move) return;
  event.stopImmediatePropagation();
  stepWithTransition(move, () => {
    replaying = true;
    try { window.dispatchEvent(new PopStateEvent('popstate', { state })); }
    finally { replaying = false; }
  });
}

// --- A step through history's view transition -----------------------------

const MORPH_ATTR = 'data-case-morph';
const main = () => document.querySelector<HTMLElement>('[data-ui="AppMain"]');

function setName(element: HTMLElement | null | undefined, name: string, kind?: string) {
  if (!element) return;
  element.style.setProperty('view-transition-name', name);
  if (kind) element.style.setProperty('view-transition-class', kind);
}
function clearName(element: HTMLElement | null | undefined) {
  element?.style.removeProperty('view-transition-name');
  element?.style.removeProperty('view-transition-class');
}

/** Takes off the names React gave the page's parts for a view transition it was refused. */
function unnameParts() {
  for (const part of [main(), ...document.querySelectorAll<HTMLElement>(`[${MORPH_ATTR}]`)]) clearName(part);
}

/** A group's pseudo-elements, by name: the same handles React gives its callbacks. */
function partsOf(name: string): TransitionParts {
  const part = (pseudo: string): Pseudo => {
    const pseudoElement = `::view-transition-${pseudo}(${name})`;
    return {
      animate: (keyframes, options) => document.documentElement.animate(keyframes, { ...(typeof options === 'number' ? { duration: options } : options), pseudoElement }),
      getAnimations: () => document.documentElement.getAnimations({ subtree: true }).filter((animation) => (animation.effect as KeyframeEffect | null)?.pseudoElement === pseudoElement),
    };
  };
  return { group: part('group'), imagePair: part('image-pair'), old: part('old'), new: part('new') };
}

function stepWithTransition(move: Move, step: () => void) {
  const content = main();
  // A case's page has one picture to shrink back into its card; a list has many, none of them to grow.
  const pictures = document.querySelectorAll<HTMLElement>(`[${MORPH_ATTR}]`);
  const from = pictures.length === 1 ? pictures[0] : null;
  const name = from?.getAttribute(MORPH_ATTR) ?? null;
  let to: HTMLElement | null = null;
  setName(content, 'page');
  if (from && name) setName(from, name, 'case-morph');
  // Put back down the page, the new header would be placed off screen on iOS: the old one stays (globals.css).
  const scrolls = Math.abs((restoreTo ?? 0) - window.scrollY) > 1;
  if (scrolls) document.documentElement.dataset.navHeader = 'old';
  stepping = true;
  const transition = document.startViewTransition(() => new Promise<void>((resolve) => {
    const timer = setTimeout(() => finish(), STEP_WAIT_MS);
    function finish() {
      clearTimeout(timer);
      waiting = null;
      to = name ? document.querySelector<HTMLElement>(`[${MORPH_ATTR}="${CSS.escape(name)}"]`) : null;
      if (to && to !== from && name) setName(to, name, 'case-morph');
      resolve();
    }
    waiting = finish;
    step();
  }));
  stepping = false;
  transition.ready.then(() => {
    animatePage(partsOf('page'), move);
    if (!name) return;
    const morph = partsOf(name);
    // Its card is gone (the list's selection hides it): it leaves with the page.
    if (!to) fadeOut(morph);
    else timeMorph(morph);
  }, () => {});
  transition.finished.finally(() => {
    if (scrolls) delete document.documentElement.dataset.navHeader;
    clearName(content);
    clearName(from);
    clearName(to);
  });
}

// --- Drawing ----------------------------------------------------------------

interface Pseudo {
  animate: (keyframes: Keyframe[], options?: number | KeyframeAnimationOptions) => Animation;
  getAnimations: () => Animation[];
}

/** A view transition group's pseudo-elements, as React's callbacks hand them over. */
export interface TransitionParts {
  group: Pseudo;
  imagePair: Pseudo;
  old: Pseudo;
  new: Pseudo;
}

const allOf = (parts: TransitionParts) => [parts.group, parts.imagePair, parts.old, parts.new].flatMap((part) => part.getAnimations());

/** Ends the browser's own animations of a group at once: drawn at its end. */
export function settle(parts: TransitionParts) {
  for (const animation of allOf(parts)) animation.finish();
}

/** A case's picture moving between its card and its page, timed as the page. */
export function timeMorph(parts: TransitionParts) {
  for (const animation of allOf(parts)) animation.effect?.updateTiming({ duration: MORPH_MS, easing: EASE });
}

function fadeOut(parts: TransitionParts) {
  settle(parts);
  parts.old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: PAGE_OUT_MS, easing: 'ease-out', fill: 'forwards' });
}

/**
 * Where the group's own animation starts, from where it ends (px), and how
 * wide it starts: the old page's place relative to the new one's, and its
 * size (a page drawn larger, as a solve's on a large window, is wider).
 */
function groupStart(group: Pseudo): { x: number; y: number; width: string | null } {
  for (const animation of group.getAnimations()) {
    const frames = (animation.effect as KeyframeEffect | null)?.getKeyframes() ?? [];
    const first = frames[0];
    const last = frames[frames.length - 1];
    const width = typeof first?.width === 'string' ? first.width : null;
    if (typeof first?.transform !== 'string' || typeof last?.transform !== 'string') return { x: 0, y: 0, width };
    try {
      const a = new DOMMatrixReadOnly(first.transform);
      const b = new DOMMatrixReadOnly(last.transform);
      return { x: a.e - b.e, y: a.f - b.f, width };
    } catch {
      return { x: 0, y: 0, width };
    }
  }
  return { x: 0, y: 0, width: null };
}

/**
 * Draws the page's content leaving and coming in (`move`). The content is
 * one group for both pages (the main element stays), which the browser
 * would slide and stretch from the old page's place to the new one's (the
 * old one scrolled down a list, the new one at its top): the group is put
 * at the new place at once, and the old page kept where it was, at its
 * size. Returns the cancel React calls once it is over.
 */
export function animatePage(parts: TransitionParts, move: Move): () => void {
  const start = groupStart(parts.group);
  settle(parts);
  const way = move === 'forward' ? 1 : -1;
  const at = `translate(${start.x}px, ${start.y}px)`;
  const size = start.width ? { width: start.width } : {};
  const out = parts.old.animate(
    [{ opacity: 1, transform: at, ...size }, { opacity: 0, transform: `${at} translateX(${-way * SHIFT_OUT_PX}px)`, ...size }],
    { duration: PAGE_OUT_MS, easing: 'ease-out', fill: 'forwards' },
  );
  const into = parts.new.animate(
    [{ opacity: 0, transform: `translateX(${way * SHIFT_IN_PX}px)` }, { opacity: 1, transform: 'none' }],
    { duration: PAGE_IN_MS, delay: PAGE_IN_DELAY_MS, easing: EASE, fill: 'both' },
  );
  return () => { out.cancel(); into.cancel(); };
}

// --- Start ------------------------------------------------------------------

// The view transition being started, from the moment it is asked for until
// it is drawn. React drops its transition when anything renders in between
// (a flushSync from an observer, say), so such work waits for it.
let starting: ViewTransition | null = null;
// The view transition being drawn, until it has finished.
let running: ViewTransition | null = null;
// A step through history is starting its own, not React.
let stepping = false;
let watching = false;

function watchTransitions() {
  if (watching || !('startViewTransition' in document)) return;
  watching = true;
  const start = document.startViewTransition;
  document.startViewTransition = function (this: Document, ...args: Parameters<Document['startViewTransition']>) {
    // React asks for one whenever a transition of its own changes the page: a
    // part that comes in as the page loads, its move to its language's URL
    // (LocaleUrl), and not only a link's move, the one kind drawn. From then
    // until the old page is captured React hears no press at all, and the new
    // page can no longer be called off. So it gets one for a link's move only:
    // refused, it puts the page in at once, as where the browser has none.
    if (!stepping && !markedMove()) {
      // Once React has put it in, and any step still being drawn is over.
      queueMicrotask(() => { afterTransition(unnameParts); });
      throw new DOMException('No move to draw', 'InvalidStateError');
    }
    opensSoon();
    const transition = start.apply(this, args);
    starting = transition;
    const done = () => { if (starting === transition) starting = null; };
    transition.ready.then(done, done);
    running = transition;
    const over = () => { if (running === transition) running = null; };
    transition.finished.then(over, over);
    // After React's callbacks: a page group not drawn by them (a render
    // that is not a move, such as the first one) is put in place at once.
    transition.ready.then(() => queueMicrotask(() => {
      for (const animation of partsOf('page').group.getAnimations()) animation.finish();
    }), () => {});
    return transition;
  } as Document['startViewTransition'];
}

/** Runs `work` now, or once the view transition being started is drawn (or dropped). */
export function afterTransitionStart(work: () => void) {
  if (!starting) {
    work();
    return;
  }
  starting.ready.then(work, work);
}

/**
 * Runs `work` now, or once the view transition being drawn has finished:
 * work too heavy to share its frames (a 3D cube's first drawing). Returns
 * the way to call it off.
 */
export function afterTransition(work: () => void): () => void {
  let off = false;
  const run = () => { if (!off) work(); };
  if (running) running.finished.then(run, run);
  else run();
  return () => { off = true; };
}

// --- A press while a move is drawn ------------------------------------------

// While a view transition is drawn, the browser hit-tests its picture, not
// the page: every press lands on the root and is lost, so right after a step
// back another card could not be pressed for the move's length (~0.4 s).
// Such a press ends the move (as a new move would) and its click goes on to
// what is under it: at once when the new page is in place under the picture
// (from `ready`), else once it is. The same place pressed again (a double tap
// on a card or the back button) is still lost, as before, so it does not act
// twice.

/** A press this close to the last one, this soon after it, is the same press again. */
const AGAIN_PX = 24;
const AGAIN_MS = 600;

let lastDown: { x: number; y: number; at: number } | null = null;
// The move a press has ended (or will, once its page is in place): the press's click is handed on.
let through: ViewTransition | null = null;

function onPointerDownWhileDrawn(event: PointerEvent) {
  const last = lastDown;
  lastDown = { x: event.clientX, y: event.clientY, at: event.timeStamp };
  through = null;
  const transition = running;
  if (!transition || event.target !== document.documentElement) return;
  const again = last && event.timeStamp - last.at < AGAIN_MS && Math.hypot(event.clientX - last.x, event.clientY - last.y) < AGAIN_PX;
  if (again) return;
  through = transition;
  // Synchronous when the page is in place: it is hit-tested again before anything else sees the press (press-feedback).
  whenDrawn(transition, () => transition.skipTransition());
}

/**
 * Runs `work` once `transition` is drawn (or dropped). A skip before then
 * rejects `ready` with an AbortError, which React reports as an error.
 */
function whenDrawn(transition: ViewTransition, work: () => void) {
  if (starting !== transition) work();
  else transition.ready.then(work, work);
}

function onClickWhileDrawn(event: MouseEvent) {
  const transition = through;
  through = null;
  if (!transition || event.target !== document.documentElement) return;
  // The click went to the root (the press began on the picture): send it on.
  event.stopImmediatePropagation();
  event.preventDefault();
  const init: MouseEventInit = {
    bubbles: true, cancelable: true, composed: true, view: window, detail: event.detail,
    screenX: event.screenX, screenY: event.screenY, clientX: event.clientX, clientY: event.clientY,
    button: event.button, buttons: event.buttons,
    ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey,
  };
  const send = () => {
    transition.skipTransition();
    const under = document.elementFromPoint(init.clientX!, init.clientY!);
    if (under && under !== document.documentElement) under.dispatchEvent(new MouseEvent('click', init));
  };
  whenDrawn(transition, send);
}

/**
 * From a move's view transition being asked for until the old page is
 * captured, React hears no press, so the browser follows a link itself: pressed
 * again as its page came, the page was loaded whole, from the start (on a slow
 * phone or a busy computer, where that takes a while). Such a press does nothing.
 * One on another link still goes there, by a full page load.
 */
function onClickWhileStarting(event: MouseEvent) {
  if (!starting) return;
  const link = linkOf(event);
  if (!link || !isUnderWay(link.href)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}

/** What a press is on: under it, when the press began over a move's picture (aimed at the root). */
export function pressedElement(event: PointerEvent): Element | null {
  const target = event.target as Element | null;
  if (target !== document.documentElement) return target;
  return document.elementFromPoint(event.clientX, event.clientY) ?? target;
}

// Kept 'auto' for a reload (the page is put back where it was) and for
// whatever comes after leaving: set on the entry being left.
// Nothing stays pressed on it either, should the browser keep it to come back to.
const autoOnLeave = () => { history.scrollRestoration = 'auto'; moveOver(); };
const manualAgain = (event: PageTransitionEvent) => {
  if (!event.persisted) return;
  history.scrollRestoration = 'manual';
  moveOver();
};

// A page load called off (the browser's Stop) leaves the page as it is. One
// called off for another begins that right after. Safari does not say.
const navigation = () => (window as Window & { navigation?: EventTarget }).navigation;
let loads = 0;
const onLoadBegins = () => { loads += 1; };
const onLoadEnds = () => {
  const before = loads;
  setTimeout(() => { if (loads === before) moveOver(); });
};

/** Follows presses and steps through history for the moves to draw. Returns its stop. */
export function startPageMotion(): () => void {
  watchTransitions();
  history.scrollRestoration = 'manual';
  // Before the app's own handlers (capture), which may step back instead (useUpLink).
  document.addEventListener('click', onClick, true);
  // Before Next.js's listener (capture listeners come first on the window).
  window.addEventListener('popstate', onPopState, true);
  window.addEventListener('pagehide', autoOnLeave);
  window.addEventListener('pageshow', manualAgain);
  navigation()?.addEventListener('navigate', onLoadBegins);
  navigation()?.addEventListener('navigateerror', onLoadEnds);
  // On the window (capture): before the document's listeners (press-feedback, the app's own).
  window.addEventListener('pointerdown', onPointerDownWhileDrawn, true);
  window.addEventListener('click', onClickWhileDrawn, true);
  window.addEventListener('click', onClickWhileStarting, true);
  return () => {
    window.removeEventListener('pointerdown', onPointerDownWhileDrawn, true);
    window.removeEventListener('click', onClickWhileDrawn, true);
    window.removeEventListener('click', onClickWhileStarting, true);
    document.removeEventListener('click', onClick, true);
    window.removeEventListener('popstate', onPopState, true);
    window.removeEventListener('pagehide', autoOnLeave);
    window.removeEventListener('pageshow', manualAgain);
    navigation()?.removeEventListener('navigate', onLoadBegins);
    navigation()?.removeEventListener('navigateerror', onLoadEnds);
    history.scrollRestoration = 'auto';
  };
}

/** A case's picture, shared by its card in the list and its page: one name per case. */
export const caseMorphName = (practice: string, caseId: string) => `case-${practice}-${caseId}`.replace(/[^A-Za-z0-9_-]/g, '_');
export { MORPH_ATTR };
