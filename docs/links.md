# A link pressed while its page is on its way

A move to another page needs the page's RSC payload and its scripts. Next.js
fetches both ahead for the links in sight (production builds only), so a press
usually opens the page at once. A press before they have come asks for the page
itself and waits for one answer from the server. Nothing on the page shows it
yet.

## Pressed again

Next.js keeps one move at a time and drops the one under way for a newer one,
also when both lead to the same page (`dispatchAction` in
`next/dist/esm/client/components/app-router-instance.js`): the first answer is
thrown away as it comes, and the page is asked for anew. On a line where an
answer takes 3.5 s, one press opened the page after 3.7 s and 13 presses in a
row after 11 to 14 s: one answer after the last press.

`lib/move-under-way.ts` lets a press for the page already on its way do
nothing. The app's `Link` (`LocaleLink`), its `useRouter` and the full page
loads after a deploy (`lib/deploy-watch.ts`) all ask it first, so use those and
not `next/link` or `next/navigation`. A press on a link to another page goes
there instead, as before.

- The move is over once its page is drawn, history is stepped through, or the
  page's URL is replaced in place, for which Next.js drops the move too.
  `lib/page-motion.ts` says so: replace a URL with its `renamePage`, or call
  `pageRenamed` first, never `history.replaceState` alone.
- An answer can be lost for good. After 6 s a press asks again, and that move
  is left alone for twice as long. Before, a second press asked again at once,
  which was quicker in this one case.

## What is fetched ahead first

Next.js has four such requests under way at a time and takes the links' routes
first, then their parts, the link that asked last first. On a case's page the
cases before and after came last, behind the practice's page and the header's
links. `CaseNeighbours` asks for them by name: the same requests, in another
order. With answers of 0.4 s they are there after 1.7 s instead of 4.3 s.

The top page's links are fetched as Next.js does it: 35 small requests, 26 kB.

## Checking

`scripts/verify-link-press.mts` (in CI) runs it in Chromium and WebKit, through
a server of its own that holds the answers back and counts what is asked for.

The iOS app has its pages in it, so an answer is a file read and takes no time
that is noticed.
