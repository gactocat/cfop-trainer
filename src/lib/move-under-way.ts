// A move to another page that is still on its way: a press on its link again
// meanwhile, and the link's pressed look (docs/links.md).
//
// Next.js drops the move under way for the new one, also when
// both lead to the same page: what was asked for is thrown away as it comes and
// asked for once more, so on a slow line every press put the page off by a
// whole answer (13 presses on a link that takes 3.5 s to answer: 14 s). So a
// press for the page already on its way does nothing, and one for another page
// goes there instead, as ever.
//
// A request can also be lost for good on the way. After RETRY_MS a press asks
// again, and that one is given twice as long, so a line slower than this still
// gets there however often it is pressed.
//
// What was pressed stays pressed until the page opens, so the press is seen to
// have been taken. A move that needs nothing from the network is over in a few
// frames and looks as if none of this were here. One that does keeps the look
// from the press on: taken away as the finger lifts and put back a moment
// later, it is seen as a second flash. Which of the two it is, only the
// router's requests tell, so they are followed (window.fetch). A move that is
// slow for another reason (its scripts, a busy phone) shows it after SHOW_MS.
//
// The move is over once its page is drawn, the history is stepped through, the
// page's URL is replaced in place (which Next.js drops it for) or the page is
// left: lib/page-motion.ts says so.

import { controlAt, keepPress } from '@/lib/pressed-look';

/** The first move to a page is left alone for this long. */
const RETRY_MS = 6000;
/** A move that takes longer than this keeps its link pressed. */
const SHOW_MS = 300;
/** Nothing has come of a move by now, nor any word that it failed: its link is let go. */
const LOST_MS = 60_000;

let under: { href: string; since: number; patience: number } | null = null;

/** What was pressed for the move under way, and whether it is kept pressed by now. */
let pressed: Element | null = null;
let shown = false;
let soon: ReturnType<typeof setTimeout> | undefined;
let lost: ReturnType<typeof setTimeout> | undefined;

/** The page an address is of; the iOS app's end in a slash, its links do not. */
const pageOf = ({ pathname, search }: URL | Location) => `${pathname.replace(/\/$/, '')}${search}`;

function show() {
  clearTimeout(soon);
  shown = true;
  keepPress(pressed);
}

/** `control` was pressed for a move: kept pressed from now on (`now`), or once the move has taken SHOW_MS. Null: nothing is. */
export function keepPressed(control: Element | null, now: boolean) {
  clearTimeout(soon);
  clearTimeout(lost);
  pressed = control;
  shown = false;
  if (now) show();
  else keepPress(null);
  if (!control) return;
  if (!now) soon = setTimeout(show, SHOW_MS);
  lost = setTimeout(moveOver, LOST_MS);
}

/** What the click being handled is on. */
function clicked(): Element | null {
  const { event } = window;
  return event?.type === 'click' && event.target instanceof Element ? controlAt(event.target) : null;
}

/**
 * Whether a move to `href` is to begin (and is noted as under way): not while
 * the same one is. `by` is what was pressed for it, `whole` a full page load.
 */
export function startsMove(href: string, by = clicked(), whole = false): boolean {
  const to = new URL(href, location.href);
  // This page itself, or a place on it: nothing to wait for.
  if (to.origin !== location.origin || pageOf(to) === pageOf(location)) {
    moveOver();
    return true;
  }
  const again = under?.href === to.href ? under : null;
  const starts = !again || performance.now() - again.since >= again.patience;
  if (starts) under = { href: to.href, since: performance.now(), patience: again ? again.patience * 2 : RETRY_MS };
  // Pressed again, the look goes on, on what was pressed last.
  if (!again || by) keepPressed(by, whole || asked.has(to.pathname) || (!!again && shown));
  return starts;
}

/** Whether the move under way leads to `href`. */
export const isUnderWay = (href: string) => under?.href === new URL(href, location.href).href;

/**
 * The move's page is here and about to be drawn. Where it took no longer than a
 * press is seen for, the old page is pictured without the look, as after any press.
 */
export function opensSoon() {
  if (!under || !shown || performance.now() - under.since >= SHOW_MS) return;
  keepPressed(null, false);
}

/** No move is under way any more. */
export function moveOver() {
  under = null;
  keepPressed(null, false);
}

// --- The router's requests --------------------------------------------------

/** The pages the router is waiting for an answer about, fetched ahead or for a move, by path, and how many each. */
const asked = new Map<string, number>();

function followRequests() {
  const send = window.fetch;
  window.fetch = function (...args) {
    const answer = send.apply(this, args);
    // Next.js names its requests so, and passes a URL (fetch-server-response.js).
    const page = args[0] instanceof URL && args[0].searchParams.has('_rsc') ? args[0].pathname : null;
    if (page !== null) {
      asked.set(page, (asked.get(page) ?? 0) + 1);
      const done = () => {
        const left = asked.get(page)! - 1;
        if (left) asked.set(page, left);
        else asked.delete(page);
      };
      answer.then(done, done);
      if (under && pressed && !shown && new URL(under.href).pathname === page) show();
    }
    return answer;
  };
}

// The iOS app reads its pages from its own files: nothing to wait for.
if (typeof window !== 'undefined' && process.env.NEXT_PUBLIC_NATIVE_APP !== '1') followRequests();
