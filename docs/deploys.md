# Deploys and open tabs

Every push to `main` deploys a new build to cfop.app, several times a day.
A tab opened before a deploy keeps running the earlier build's code.

## The problem

Turbopack names chunks by their content and gives each module an id that
stays the same across builds. When an open tab moves to another page,
Next.js fetches that page's RSC payload from the new build and decodes it,
which starts loading the chunks it names, and only then compares build ids
(`fetch-server-response.js` and `segment-cache/cache.js` in
`next/dist/esm/client/components/`, `flightResponse.b` against
`getNavigationBuildId()`). On a mismatch it loads the page whole, but by
then the new build's modules may be registered beside the earlier build's,
and code of one calls the other: `(0 , o.colourRotation) is not a function`
on 2026-12-10, a function removed by that day's deploy. Setting
`deploymentId` does not help: it only changes where the server's id is read
from (the `x-nextjs-deployment-id` header instead of the payload), and the
comparison still comes after the decoding. Vercel's Skew Protection, which
keeps the earlier build's files reachable, is not used.

The same happens in a tab of the current build when the payload it decodes
is an earlier build's. The service worker used to answer the router's RSC
requests (`?_rsc=`) stale-while-revalidate: their URLs stay the same across
deploys, so a prefetch got the cached payload of an earlier deploy, loaded
that deploy's chunks (also cached) and registered its modules first. The
case page then ran an earlier `PllDetail` or `OLLDetail` (from before they
passed `presets`) against the current `CaseDetail` and threw
`Cannot read properties of undefined (reading 'map')`: on /oll/OLL-10 on
2026-12-11 and on /pll/Ua on 2026-12-12, both in tabs loaded on the current
build, so deploy-watch could not see it, and Try again did not help (the
modules stay until a full load). `public/sw.js` now leaves RSC requests to
the network and never caches them (`scripts/verify-sw-rsc.mts`), and its
new cache name drops what the earlier one kept.

### An earlier worker outlives its fix

That fix is in the new worker, and a device has the new worker only once it
has been back. On its first load after the fix the page is of the build out
now, but the worker in charge is still the earlier one, however long ago that
was, and it goes on until the page has been quiet (below). So on 2026-12-29,
16 days after the fix, `/f2l` threw `createCaseSelectionHook is not a function`:
most likely a device last here before 2026-12-13, whose worker answered the
prefetches with an earlier build's payloads. Turbopack gives several modules
one factory, and a new module took the one an earlier build's module had
registered, which did not have it. More often nothing throws, and an earlier
list is shown until the next full load.

A script in `<head>` (`lib/old-caches.ts`), before the others, deletes the
caches of those workers, `pll-manager-v1` to `v11`, when the device is online;
the worker then finds nothing and asks the network.
`scripts/verify-returning-worker.mts` opens the site with the worker of then
and checks that nothing of the earlier build comes into the page.

What it costs: the copy of the page that worker has just kept goes too. Without
a connection in the first seconds of that visit, before the new worker has taken
over, a reload fails; from then on the pages open offline as ever.

The same holds for every fix in `public/sw.js`: until each device has been back
once, the page has to be right with every earlier worker, not only the last.

### Pages kept ahead

The pages kept ahead for offline use may be an earlier build's, up to a day
or until the next visit. Each has all its own files, and offline a link is a
full page load, so they do not mix with the current ones either
(`docs/offline.md`, After a deploy).

## What the app does

`lib/deploy-watch.ts`, started by `components/DeployWatch.tsx`:

- Each build has an id, `NEXT_PUBLIC_BUILD_ID` (Vercel's deployment id, else
  the commit and the build time; `next.config.ts`). `/api/build` returns
  the deployed build's id as plain text; it is made at build time, so it
  costs no function call.
- The tab asks for it when it comes back to the front (at most once a
  minute) and, while it is used (a pointer or a key), at most every five
  minutes. A click on a link while the answer is on its way waits for it,
  a second at most. Moving between pages otherwise asks nothing. A check
  that gets no answer (the network not back yet after a sleep) is asked
  again on the next use instead of five minutes later.
- Once the id differs, the next move the person makes, a link or back and
  forward, is a full page load (`location.assign`, `location.reload`) from
  the start. Until then, and with the same build, moves are client-side as
  before.
- It never reloads by itself. While a solve or practice is timed
  (`timer-focus.ts`) or a save is on its way (`lib/leave-guard.ts`: the
  account's data or solves not yet on the server, an IndexedDB write not
  finished), a move is left to Next.js.
- While a smart cube is connected (also while it is connecting or trying to
  reconnect, and the developers' test cube), a move is left to Next.js too
  (`addLinkGuard` in `lib/smart-cube-store.ts`). A full page load ends a Web
  Bluetooth connection, and on 2026-12-15, with nine deploys in an hour, a
  user timing solves on a cube had to connect it again seven times, once
  with a 2-second solve timed by hand just after the cube dropped. The first
  move after the cube is disconnected (by the person, or after the app gives
  up reconnecting) is a full page load as before.
- A chunk that fails to load (`ChunkLoadError`) reloads the page, at most
  once per build in a tab (`sessionStorage`), and not while a solve is
  timed or a save is on its way. A connected cube does not hold it: the
  page is broken, and loading it whole is the way out. `/api/build` is asked
  first. With a newer build the file is gone, and the page is loaded at once.
  With the same one it was lost on the way, or Safari stopped it: Safari ends
  all that a page still loads as soon as the person goes on to another page,
  and tells the page so while the next one is awaited. A reload then took them
  back. So the page is loaded only if it is still there five seconds later,
  and never once `beforeunload` has come (iPhone's Safari does not send it).
  With a link pressed whose page has not come yet, that page is loaded instead
  (`docs/links.md`, The site's own moves).

## A deploy that changes the service worker

A browser looks for a new `public/sw.js` at a full page load, and installs one
that differs beside the one in charge. It used to take over at once
(`skipWaiting()`), about 200 ms after the page's `load`. Chromium first lets
the earlier worker finish what it is answering; Safari closes it, and every
file still on its way fails ("Service Worker context closed"). Two visitors on
iPhones lost the 3D cube's scripts so on 2026-12-27, minutes after a deploy
that changed the file, on their first full load since: no cube until the page
loaded itself again five seconds later.

So a new worker waits when another is in charge. The page tells it to take
over (`take-over`, `lib/offline-pages.ts`) once the page has been quiet as for
the pages kept ahead (`docs/offline.md`, When) and every script it asked for
has come, also when it is found later (Chromium looks some seconds after the
load); or the browser puts it in charge once the last tab is closed. The
new worker decides this, so it holds from the deploy that brought it on. A
first visit has no earlier worker, and its new one takes over at once.

Until then, some seconds into the first page after a deploy, the earlier
worker goes on: `sw.js` must work with a page of the next build, and a page
with the earlier `sw.js`. What is not known to the page is a file only a Web
Worker still loads: on a very slow line it could still be cut off.
`scripts/verify-offline-pages.mts` ("a deploy with another service worker")
checks it in both browsers.

While new workers still took over at once, "a deploy, never two builds in a
page" now and then failed on GitHub in Chromium: a second tab, opened as the
new worker took over, never got its page. This is Playwright's doing, not the
app's. One test page that opens tabs around a take-over lost 14 of 38 with
Playwright attached and none of 109 in the same browser without it. It has not
come back since new workers wait (0 of 468 on GitHub).

The iOS app carries its own files (`webDir: 'out'`, no `server.url`), so
its code never mixes; nothing of this runs there, and `/api/build` is not
in its export.

## Analytics

A full page load ends the page's PostHog session and its replay recording
(both are in memory only) and the next page starts new ones, as a reload
does. Visitors are still counted by PostHog's cookie-less hash and
`visitor_type` from the device's first-visit day, so their numbers do not
change; a page view is sent for the new page as for a client-side move.
