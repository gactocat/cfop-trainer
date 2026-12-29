# The website without a connection

The website keeps the pages people start from on the device, so a tab opened
anew without a connection has them, also after a visit to one page only. The
iOS app has every page in it and runs none of this.

## What is kept

- `public/sw.js` keeps every page that was loaded whole, with its scripts,
  styles and workers, as it always did (cache `pll-manager-v12`). A page
  reached by a link is not loaded whole: only its RSC payload comes, which is
  never kept (`docs/deploys.md`).
- Beside them it keeps ahead the pages of `lib/offline-paths.ts`: the top
  page, the four timers, the three lists and their random practices (cache
  `cfop-offline-pages-v1`), in the language of the page shown and no other.
  About 4 MB on the device, about 0.5 MB on the line at a first visit.
- A page's files include the words of its own language and the reader's
  (`docs/i18n.md`, A visitor fetches one language). The other languages' words
  come last, about 20 kB each, so a language can be chosen offline; before
  that, a choice made offline waits for the connection.
- Each comes with what it loads later than its HTML names: the scramble worker
  and the 3D cube (cubing.js, three.js, the flat cube without WebGL).
  `lib/offline-files.ts` finds these among the build's files by what is
  written in them and writes `/_next/static/offline-files.json` (`next.config.ts`,
  after the compile). It says so in the build's log when it cannot find one,
  after an update of cubing.js for example, and
  `scripts/verify-offline-pages.mts` then fails. What a page can do without
  is left out: analytics, sharing, sign-in, developer mode, the Stats worker.
- A case's page is not kept ahead: there are 119, and a press on a case in a
  list offline leads to the top page, unless the case's page was loaded whole
  before. The same goes for Stats, records and the other pages.

## When

`lib/offline-pages.ts` says when, `keepNext` in `public/sw.js` does it, one
request for each word from the page:

- It begins once the page has been loaded for three seconds and then quiet for
  three more: no press, key, scroll or request of the app's own. So it does
  before each of its requests, all at low priority.
- A press, a key or a scroll ends the request on its way, and the three
  seconds begin again. Nothing is asked for while a solve or a practice is
  timed, a smart cube connects, the tab is hidden or the device offline.
- With Save-Data, or where the browser calls the line slower than 4G, nothing
  is fetched. Safari tells neither, so it also ends, until the next load, when
  none of the first four answers over the line began within 120 ms or a file
  of 50 kB or more comes at less than 2 Mbit/s, both as sent. One long wait
  does not end it: right after a deploy, files not yet at Vercel's edge take
  200 to 600 ms on any line. Answers from the browser's own cache say nothing
  of the line and are left out by the browser's word (resource timing), not by
  how quick they were: Safari's take up to 74 ms on a busy device, and once
  passed for a good line.
- What the device has is not fetched again: file names carry a hash of what
  is in them. A page is written only when all its files are there.

On Vercel every file's URL ends in `?dpl=<deployment>`, which no local build
has unless `NEXT_DEPLOYMENT_ID` is set. The files are kept and looked for by
name alone, and fetched by the URL the page itself uses, so the browser's own
cache answers for what the page just loaded. The first release of this
(e786443, taken back after a few minutes) did neither: it fetched those files
once more and could not find them offline.

## After a deploy

We deploy several times a day, and a deploy without a change to these pages
still renames the files the build's and the deployment's id reach (four
scripts, two styles, which every page loads itself) and changes all HTML. So a kept page is fetched again only for a newer
build **and** once it is a day old: at most once a day the eleven pages' HTML
(about 100 kB) and the files that changed. A visitor who comes back the same
day fetches nothing.

Until then a kept page is yesterday's, with yesterday's scripts, whole:

- A page and its files are one build's. A file is found by its name, which its
  content gives, so another build's never answers for it, and files no kept
  page names any more are deleted only after all pages are the new build's.
- The router's RSC requests are not kept, so offline a link between kept
  pages is a full page load: a tab never runs two builds' modules.
- A worker's loader keeps its name from build to build, and the worker reads
  its files' names after the `#` of its URL. Offline it is answered without a
  URL of its own, so the asking page's is taken (`offlineWorker`).
- Of a page loaded whole and the same one kept ahead, the later is shown; the
  loaded one only if all the files its HTML names are here.

`offlinePage` gives, in this order: the page asked for, its copy in another
language by a redirect, the page without some of its files, the top page.
Never one page under another's URL (`docs/i18n.md`).

Accounts' pages, `/auth/`, `/api/` and Supabase's answers are never kept.

## How an answer is read from the cache

With `matchAll`, never `match` (`inCache` in `public/sw.js`). For the URL a
service worker is answering, Chromium (seen in 159) sends what `match` found
through the worker, and drops it unfinished when the worker's garbage is
collected before the end: `net::ERR_ABORTED`, though the file is on the device
and the worker answered 200. A page then lost one to four of its scripts at
once ("Failed to load chunk"). Online it loads itself again
(`docs/deploys.md`); offline it stayed without its cube and timer until it was
opened again. What `matchAll` finds the browser reads by itself, as a stream
too, and compiled scripts are kept with it as before.

It was rare: 5 of 300 runs of "a deploy, never two builds in a page" on GitHub,
2 of 285 pages opened with garbage collected all the time. "the worker's memory
tidied up as it answers" in `scripts/verify-offline-pages.mts` makes it happen
to one page in five. A worker that is stopped as it answers looks the same to
the page, but was not what happened: it ran on in every failure. Load times and
the number of requests are the same either way.

## What it costs

Measured on 2026-12-26 with this and without, the top page at 390 px, five
runs each (twelve more for the presses on the slow line), medians, at normal
speed and with a processor 6 times slower on a 1.6 Mbit/s line with 150 ms:
first and largest paint, load, long tasks, layout shift and the time until a
press on Timer shows its scramble are the same within the noise, also for a
press while pages are being kept.

- A first visit fetches 856 kB before the page is quiet, 861 kB with this,
  and then 478 kB more. On the slow line it stops after 13 kB, and after
  39 kB at the next visit.
- A return visit the same day fetches nothing more at normal speed. On the
  slow line a press on Timer then takes 1.1 s instead of 2.4 s, as part of
  the timer is here already.
- Storage goes from 0.7 MB to 4.8 MB (1.5 MB on the slow line).
- A private window in Safari has no HTTP cache, so the page's own files are
  fetched once more there.

## Checking

`scripts/verify-offline-pages.mts` (in CI) runs all of this in Chromium and
WebKit, through a server of its own that can be slow and can serve a later
deploy. It needs a build with URLs like Vercel's:

```sh
NEXT_DEPLOYMENT_ID=dpl_check npm run build
NEXT_DEPLOYMENT_ID=dpl_check npm start
node --import ./scripts/register-src-alias.mjs scripts/verify-offline-pages.mts
```

To see it by hand, open the top page, wait ten seconds, stop the server, open
a new tab and press a timer. After a change to this, try it on cfop.app too.
