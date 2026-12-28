// A move to another page that is still on its way, and a press on its link
// again meanwhile. Next.js drops the move under way for the new one, also when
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
// The move is over once its page is drawn, the history is stepped through or
// the page's URL is replaced in place (which Next.js drops it for):
// lib/page-motion.ts says so.

/** The first move to a page is left alone for this long. */
const RETRY_MS = 6000;

let under: { href: string; since: number; patience: number } | null = null;

/** The page an address is of; the iOS app's end in a slash, its links do not. */
const pageOf = ({ pathname, search }: URL | Location) => `${pathname.replace(/\/$/, '')}${search}`;

/** Whether a move to `href` is to begin (and is noted as under way): not while the same one is. */
export function startsMove(href: string): boolean {
  const to = new URL(href, location.href);
  // This page itself, or a place on it: nothing to wait for.
  if (to.origin !== location.origin || pageOf(to) === pageOf(location)) {
    under = null;
    return true;
  }
  const again = under?.href === to.href ? under : null;
  if (again && performance.now() - again.since < again.patience) return false;
  under = { href: to.href, since: performance.now(), patience: again ? again.patience * 2 : RETRY_MS };
  return true;
}

/** No move is under way any more. */
export function moveOver() {
  under = null;
}
