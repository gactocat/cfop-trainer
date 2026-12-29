# A link pressed while its page is on its way

A move to another page needs the page's RSC payload and its scripts. Next.js
fetches both ahead for the links in sight (production builds only), so a press
usually opens the page at once. A press before they have come asks for the page
itself and waits for one answer from the server. What was pressed stays pressed
until then.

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
- As the page comes, React hears no press until its view transition has captured
  the old page, a few frames, or some 100 ms on a slow device. The browser then
  followed a link itself: pressed once more in that moment, the page was loaded
  whole. `onClickWhileStarting` in `lib/page-motion.ts` drops such a press. One
  on another link still goes there, by a full page load.
- An answer can be lost for good. After 6 s a press asks again, and that move
  is left alone for twice as long. Before, a second press asked again at once,
  which was quicker in this one case.

## Pressed until the page opens

While a move waits for the network, what was pressed keeps its own pressed look
(`data-pressed`, `lib/pressed-look.ts`): the tint, the fade of words
(`press-dim`) or the tile a little smaller (`press-shrink`), as under a finger.
There is no other sign, and nothing around it moves.

- A page that is here already opens in a few frames without a request. Such a
  move looks as before: the look goes as the mouse lifts, or after the moment a
  tap is shown for.
- A page the router has asked for, for the move or ahead of it, and has no
  answer about: the look stays on from the press. Taken off as the finger lifts
  and put back after 0.3 s, it was off for 190 to 300 ms and seen as a second
  flash. Which kind a move is, only the router's requests tell, so
  `lib/move-under-way.ts` follows them through `window.fetch`. An answer within
  0.3 s shows as a press that lasts until the page opens; the old page's picture
  in the page transition is taken without it.
- A move slow for another reason (its scripts, a busy phone) shows it after
  0.3 s.
- It goes when the page is drawn, with a step through history, when the page's
  URL is replaced in place, when the page is left (so not on one the browser
  kept to come back to), and when a page load is stopped. Safari does not say
  that a load was stopped; there the look goes with the next move, or after a
  minute. Another link pressed takes it over; the same one pressed again keeps
  it, also past the 6 s.

It holds for whatever moves through `Link`, `useRouter` or a full page load
after a deploy, also while such a load waits for `/api/build`. Not for:

- back and forward through history (the header's back steps back where it can):
  the page is still in memory and opens at once, without a request;
- moves nobody pressed for (a redirect, the URL following the language) and
  going up after a record is deleted, whose button is gone with its dialog;
- a link pressed before React has the page, which the browser follows itself;
- links out of the app, and Google's and Apple's sign-in.

The iOS app follows no requests: its pages are files of its own. Only the 0.3 s
hold there.

## The site's own moves

The site also moves by itself once an answer has come, and Next.js then dropped
the move of a link pressed meanwhile: the press did nothing. What a person
pressed wins. Each of these asks `moveUnderWay` (`lib/move-under-way.ts`) first
and leaves the way to it, and a new one has to:

| Move | Waits for | With a link pressed |
|---|---|---|
| The URL in the reader's language (`LocaleUrl`) | the account's data, a sign-in or sign-out, the language's words, its copy's answer, the connection | the URL follows on the page pressed |
| Away from a page for developers, or a sample's record that is gone (`useRedirect`) | whether this is a developer, the records | not made |
| The page loaded anew after a lost script or words (`lib/deploy-watch.ts`) | `/api/build` | the page pressed is loaded, not this one |

In the first a press on anything else counts too, from the page's first moment
and not only once the data is here: the page is not put in anew, so what the
press began stays (`docs/i18n.md`).

When Supabase takes a session out of the address (`location.hash = ''`), it
looks like a step through history, and the app forgot the move under way, which
Next.js goes on with. A step has a state, this has none. The same goes for a
step back to an entry without one: the link stays pressed until its page opens.

These cannot lose a press: the address after the account dialog closes (the page
under it cannot be pressed until then, and a link in it closes it first),
Google's return (its page has nothing to press), developer mode's reset (its
dialog cannot be left), a new account's start (no move; the language it may bring
is the first row), and redirects of old addresses (the server's, before there is
a page). A tab or a range chosen in Reports and Stats replaces the URL too, but
by a press, the later one.

`scripts/verify-press-wins.mts` (in CI) holds the answers back and lets them go
in the order that lost the press.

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

It also reads in every frame what looks pressed. WebKit tells a page of no frame
while a page load is on its way, though it draws them, so there it is read by a
timer.

The iOS app has its pages in it, so an answer is a file read and takes no time
that is noticed.
