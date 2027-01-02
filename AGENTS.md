# CFOP Trainer

Web app for managing CFOP F2L and PLL algorithms, recording solve times, and
training recognition with random cases. Guest data lives in `localStorage`.
Optional Supabase accounts (email/password; Google and Apple behind
`NEXT_PUBLIC_AUTH_GOOGLE` / `NEXT_PUBLIC_AUTH_APPLE`, `lib/oauth.ts`,
`docs/auth/google-apple-setup.md`; the app signs in natively in
`NativeBridge.swift` and hands Supabase the ID token) save user data to PostgreSQL through
Auth and an ownership-checked RPC, with a copy on the device until sign-out so
the app opens and works offline; a new account works on the device's data until
its start is chosen (`AccountChoice`, `docs/accounts.md`).
Next.js has eight API routes: `/api/supabase-keepalive`, a read-only request
that Vercel Cron (`vercel.json`) sends so the Free Supabase project does not
pause, `/api/dev-note`, which passes a developer-mode note on to a webhook,
`/api/inquiry`, which saves the contact form's inquiry and tells a webhook
(`docs/support.md`; the form shows only with `NEXT_PUBLIC_INQUIRY_FORM=1`),
`/api/share-image`, which draws a solve's share image,
`/api/solve-card`, a shared solve link's card image, `/api/share-link`, which keeps
a long share link so a short one is given (`docs/share-links.md`), `/api/reports`, the
admin console's daily reports and release pages (and their images) read from
a private GitHub repository (developers only, `docs/reports.md`), and `/api/build`, the
deployed build's id, which turns an open tab's next move into a full page
load after a deploy (`lib/deploy-watch.ts`, `docs/deploys.md`). Account deletion uses a Supabase Edge Function. Deployed on Vercel from `main` (https://cfop.app), installable as a PWA.

Stack: Next.js (App Router, every page prerendered at build time but a shared
solve's `/s` and `/s/<id>`), React 19,
TypeScript strict, Tailwind CSS v4, cubing.js for 3D / LL visualisation.
Capacitor 8 packages a separate static export for iOS 18+. See `docs/ios.md`.
Native guest data uses Preferences; session credentials use the Keychain.

<!-- BEGIN:nextjs-agent-rules -->
## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Commands

```bash
npm ci                # install (lockfile is the source of truth)
npm run dev           # http://localhost:3000
npm run lint          # eslint (next/core-web-vitals + typescript)
npm run typecheck     # tsc --noEmit
npm run build         # next build, prerenders every route
npm run check         # lint + typecheck + build, same as CI
npm run ios:sync      # static export + copy assets/plugins into iOS project
npm run ios:build     # sync and build the iOS simulator app (macOS/Xcode)
npm run ios:open      # open the native project in Xcode
npm run store:connect # what a release changes in App Store Connect; --apply makes it (docs/app-store/app-store-connect.md)
```

There is no test suite. Before finishing a change, run `npm run check` and
verify the affected screen in the browser; `npm run build` is what Vercel runs.
CI (`.github/workflows/ci.yml`) runs the same three steps on every PR and push
to main and the `scripts/verify-*.mts` checks, in ten jobs side by side. Which
check runs in which job is listed in `scripts/ci-jobs.mts` alone: add a new one
to a job there (`docs/ci.md`; `scripts/verify-ci-jobs.mts` fails on a check in no
job or in two). Among them are `verify-next-dev.mts` (`next dev` opens the app, which a
build does not tell) and `verify-solves-reach-account.mts` and
`verify-offline-account.mts` (also on the iOS web files, in Chromium and WebKit) and
`verify-share-link-browser.mts` (the Share dialog's short link, and one opened) and
`verify-account-start-browser.mts` (a new account whose start is not chosen: every
page works on the device's data and says so) on builds with a
stand-in Supabase (there too `verify-sample-data-browser.mts`: developer mode's sample data on
the screens that show it, and `verify-hold-timer-browser.mts`: holding to start
the timer, and the times saved, while the page's thread is blocked, and a finger that stops it and rests pressing nothing of the result, in Chromium and WebKit), and browser checks against the
built app (Playwright): `verify-list-header.mts` (the list pages' header
holding Random alone, and the row above the list what it shows and how it is
drawn, opened directly and from the top page),
`verify-result-first-view.mts` (right after a solve, by hand and with a smart cube, and a
practice attempt: the figures and Next in a phone's first view, the timer's cube still the
result's in its place, and no row to the solve before; with a cube the row with Share whole over the
replay, in Chromium and WebKit),
`verify-record-cube-browser.mts` (a solve's page and a practice time's, however come to: the cube is that
record's, never missing, one player kept from a record to the one beside, in Chromium and WebKit),
`verify-result-actions-browser.mts` (a result just made: +2 and DNF, opened by pressing its time, one at a
time and taken back, closed by a press elsewhere, the timer's motion short and ended by a press, nothing of the time's part over another, a
solve or an attempt deleted in no list and no average, and +2 and DNF on a saved solve timed by hand, and on no other record, followed
at once and after a reload by the list, the records beside it and Stats, in Chromium and WebKit),
`verify-cube-start-browser.mts` (a smart cube's start: how to start under the time until the first
turn, DNF from it on, an inspection too long, leaving before it with nothing saved, and all that is said
there on two lines at most in every language, in Chromium and WebKit),
`verify-case-labels.mts` (labels on cases given, chosen in a list, made and
deleted, a label's cases chosen there, and undone, in Chromium and WebKit),
`verify-solve-header.mts`, `verify-header-logo.mts` (the header's logo,
frame by frame, the same after a link, back and forward as on a load, and on
the random practices with a label chosen, in every language, and no error of the
page as its place or the title changes, in Chromium and WebKit),
`verify-header-labels.mts` (the words beside the icons of the header's links:
where they show at each width in every language, the logo and the title as
without them, and no frame of a load or a move in which they change), and
`verify-translated-page.mts` (the main screens used while the browser's
translation swaps the text for `<font>`, as Chrome's does),
`verify-sw-rsc.mts` (the service worker leaves RSC requests to the network),
`verify-returning-worker.mts` (a device whose service worker is from before
that mixes no earlier build into its first page back),
`verify-deploy-watch.mts` (after a deploy, a move is a full page load, but
not while a smart cube is connected; moving on while a page still loads gets
there in Safari too, and a page whose part does not load loads itself anew),
`verify-link-press.mts` (a link pressed again and again while its page's
answer is held back: asked for once, open with the first answer, what was pressed
pressed until then and never after, and the cases
before and after a case fetched first, in Chromium and WebKit),
`verify-card-images.mts` (every page and shared link names a card image,
and robots.txt lets crawlers fetch it; plain requests, no browser),
`verify-share-cube.mts` (the share images' cube is the page's 3D cube),
`verify-tap-after-back.mts --quick` (a press as a move starts ends it
without an error), `verify-cube-look.mts` (the 3D cubes' look: raised and
lit on a GPU, flat and unlit on a software renderer, each shader compiled
once, and the picture shown before it in its colours, in Chromium and
WebKit), `verify-flat-player.mts` (without WebGL a
3D cube is drawn flat, sticker for sticker the same as the 3D one after each
move, and WebGL asked for once; WebGL gone in the middle of a visit makes every
later cube flat at once, a passing blank none), `verify-case-playback.mts` (a case's 3D cube
stays, drawing nothing, where its algorithm ends or is stopped, and no frame
is empty as one takes the figure's or another's place),
`verify-replay-seek.mts` (a replay's timeline clicked, tapped, dragged and
swiped, in Chromium and WebKit: the knob, the clock and the cube at the time
under the pointer), `verify-replay-recog.mts` (each stage's recognition on that line, read from its
pixels: as long as the stages table's Recog, none where there is none, with holds too, in
Chromium and WebKit), `verify-guide-text.mts` (guiding text has one look on
the screens a guest comes to), `verify-hold-area-browser.mts` (a solve timed by hand
starts from a hold in the room under the cube alone, never on the cube, the scramble or
beside them, and stops anywhere, in Chromium and WebKit), `verify-turn-cube-browser.mts`
(the timer's cube turned by dragging, which starts nothing, and back in the
standard view before the time starts, in Chromium and WebKit), `verify-timer-places.mts`
(one column but in low windows on their side and for a smart cube's result; the digits and the cube keep
their places, by hand and with a smart cube, from waiting to the result, and a window resized all it shows, in Chromium and WebKit), `verify-steady-cube-browser.mts` (a solve's and a practice's 3D cube as the browser's bar goes and comes while
a page is scrolled: one size, never drawn for it, and fitted anew to a window really resized, in Chromium and WebKit),
`verify-prepare-result-browser.mts`
(what the first result works out is made ahead on the scramble screen, and stops for a turn of the cube until
that solve's result is over, in Chromium and WebKit), `verify-stats-records.mts`
(the Stats page's Records with 0 to 10,000 solves: the averages there are solves
enough for, and no other row, in Chromium and WebKit), `verify-stats-solves-browser.mts`
(Stats' card of solves, Full Solve's list behind it and the ways between them; the
panels in the page in the order they are seen, at every width, in Chromium and WebKit), `verify-activity-months.mts`
(the months over Stats' activity grid: one cut by the grid's edge is not shown,
wherever it is scrolled, in every language, and the latest weeks, or the week scrolled
back to, kept as the window's width changes, and a day pressed moving nothing, in Chromium and WebKit), `verify-stats-cases-browser.mts`
(Stats' F2L, OLL and PLL cases, every one of them, the solves one came up in and the way back, the Cross card's chart, the stages over time, CFOP's and Roux's, and, read from the pixels (`scripts/stage-pixels.mts`), recognition and execution in every bar of stages there and in the records list, in Chromium and WebKit), `verify-locale-pages.mts` (the pages under /de, /es,
/fr, /vi, /th, /ja, /zh-hans and /zh-hant: their language in their HTML, hreflang and the sitemap, and the URL
following the language shown; Japanese filling its lines),
`verify-language-change.mts` (after a change of language, in Chromium and
WebKit: offline a link or a load gives the page asked for, or the top page, never one
under another's URL; the URL follows after a press or once online, and the page
stays where it was scrolled,
and a press at any time during that move is heard and keeps the page pressed; a
language or theme chosen before React has the page is carried out),
`verify-one-language.mts` (a visitor fetches the words of one language, and
never sees another or a bare key when they come late or not at all), and
`verify-offline-pages.mts` (after one page opened online, in Chromium and
WebKit: offline a new tab opens the top page, the timers, the lists and the
random practices and they work, a deploy in between never mixing two builds;
no file lost as the worker's memory is tidied up; what is fetched for it, and when). On a build with a stand-in Supabase the
`accounts` job also runs `verify-catalog-browser.mts` (the component catalog: who
gets it, every variant drawn and pressed with nothing saved, a note's
names, and the session table's numbers apart on a narrow phone, in Chromium and
WebKit), `verify-dev-note-picture.mts` (a developer note's picture shows the part
chosen, and the outline stays on it, as the keyboard comes and goes, in Chromium
and WebKit) and `verify-press-wins.mts` (a link pressed before the account's data, or
whatever else the site moves for by itself, has come: its page opens, in Chromium
and WebKit).
The `sign-in` job runs `verify-google-sign-in.mts` (Google's return to
/auth/google with stand-ins for Google and Supabase: accounts, a deletion's
confirmation, every failure, the ID token in no request but the one to
Supabase with analytics on, and what PostHog is told of accounts made, in
Chromium and WebKit) on a build with the client
ID and, with `--off`, on one without.
On the first it also runs `verify-early-typing.mts` (what is typed into the
contact form before its scripts are here is kept and sent, in Chromium and WebKit)
and `verify-licenses-bundles.mts` (every package in the browser's files has an entry
on `/licenses`; also on the iOS web files, in `offline`).
A new check that presses in WebKit first calls `expectWorkingBrowser`
(`scripts/browser-state.mts`), which tells a browser that draws or presses
nothing on this machine from a fault of the app.
A press in a check waits for what it needs, never for a time (`docs/ci.md`, Rules):
React having the page (`live`), the scramble (`scripts/timer-keys.mts`).

## Layout

- `src/app/` — routes. `/` (home), `/pll`, `/pll/[id]`, `/f2l`, `/f2l/[id]`,
  `/oll`, `/oll/[id]`, the public pages' copies under `/de`, `/es`, `/fr`, `/vi`, `/th`, `/ja`,
  `/zh-hans` and `/zh-hant`
  (`src/app/[locale]/`, `lib/locale-path.ts`, `docs/i18n.md`), random practice at `/pll/random` (and OLL, F2L), an
  algorithm's practice at `/pll/[id]/practice?alg=<record id>`
  (`lib/practice-pages.ts`), each practice's session under it
  (`/pll/random/session`), a case's times (`/pll/[id]/times`) and one of them
  (`/pll/[id]/times/detail?id=<time id>`, its attempt as the result showed
  it; a cube-timed attempt is kept beside its time, `lib/practice-solve.ts`), `/random` (a redirect), `/account`,
  `/auth/google` (where Google's sign-in on the web returns to when
  `NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID` is set, `lib/google-return.ts`: a
  script in `<head>` takes the ID token out of the address before any reads it, and it goes to
  Supabase alone; `docs/auth/google-apple-setup.md`),
  `/solve/[mode]` (cfop, cross, f2l, ll) with its records
  (`/solve/cfop/records`), the Stats page (`/stats`, and `/solve/cfop/stats` from Full Solve, so the solve is kept behind it, `lib/stats-behind.ts`; `StatsPage`: Full
  Solve's figures, the practice by day, averages to ao10000, progress, the newest
  or best five solves with the way to all of them (`/solve/cfop/records`, under Stats) and the stages, over time too as the mean solve's stacked bars, `lib/solve/stage-trend.ts`, the crosses also on a chart by moves and time, `lib/solve/cross-chart.ts`; `lib/solve/solve-analysis.ts`, each solve read in a
  worker by `record-facts.ts` / `stats-client.ts`) with every F2L, OLL or PLL case met
  (`/stats/oll`) and the solves one came up in (`/stats/oll/solves?case=OLL-27`; `StatsCases`, `lib/stats-pages.ts`), `/cube-monitor` (developer mode), `/contact` (the contact form,
  `lib/inquiry/`), `/licenses` (the licences of the open source code and fonts we
  ship, from the support page's foot: anything new of others' needs an entry in
  `src/data/licenses/`, which also makes `THIRD_PARTY_NOTICES.md`,
  `docs/licenses.md`) and `/inquiries` (what it brings, developers only), one solve of them
  (`/solve/cfop/records/detail?id=<record id>`, `lib/solve/solve-pages.ts`;
  the old stage pages `…/stage` redirect to it in `next.config.ts`), a
  solve shared as a link (`/s?d=<the solve>`, `lib/solve/solve-link.ts`,
  drawn on request so its card shows the solve; `/s/<id>` is the same page for
  a short link, `lib/share-link/`), `manifest.ts`. A practice and a solve are their route's layout
  (`KeptScreen`), so they stay as they are behind those pages. Detail routes use
  `generateStaticParams`. The top page's groups and entries are data in
  `src/data/home-entries.ts`. Extra extensions limit where a route exists
  (`next.config.ts`): `page.dev.tsx` only under `next dev`, `route.web.ts`
  (server routes, `/api/supabase-keepalive`, `/api/dev-note`, `/api/inquiry`,
  `/api/share-image`, `/api/solve-card`, `/api/share-link`, `/api/reports`, `/api/build`) and
  `page.web.tsx` (`/s`, `/s/[id]`, `/reports`, `/auth/google`)
  everywhere but the iOS static export.
- `src/components/` — UI. Almost everything is a `'use client'` component.
  PLL and F2L have parallel component sets (`PllGrid` / `F2LGrid`,
  `RandomTrainer` / `F2LRandomTrainer`, ...); keep them in step when changing
  shared behaviour. Practice and solves share their screens: a case (or
  scramble), the timer and the result, built from `SolveScreens`
  (`PracticeScreens`, `ModeSolve`). The three case pages share one layout
  (`CaseDetail`, `AlgorithmRow`): the case as its list draws it, which a
  row's play button turns in place into a 3D cube playing that algorithm
  (what is on show stays until the new cube is drawn, then goes in one frame),
  which stays where it ends or is stopped (`CasePlayback`; cubing.js's own
  control panel is never shown). Between the
  case and its algorithms, links to the cases before and after, drawn small, step through the list's
  selection in the list's order, round from one end to the other (`CaseNeighbours`, `lib/case-order.ts`).
  A list's cases carry labels (`docs/case-labels.md`): Learning and Learned in
  every list, the fixed 2-Look ones, and the user's own (`lib/case-labels.ts`,
  `useCaseLabels`; the menus on a case's page and above the list in
  `CaseLabelMenus`, the icons on cards in `CaseLabelMarks`). What a list shows,
  Random and the neighbours is a label's cases, every case, or the selected
  cases, which have no label (`useCaseSelection`); a checkbox button beside the list's menu
  chooses any of these in the list (`useLabelPicking`). Labels are stored as the saved sets they once were.
  A solve's page and a practice time's page (not a result right after a solve) have, at their
  top, links to the records beside them in their list (older at the left,
  newer at the right, its order and favourites filter, no wrapping round;
  `RecordNeighbours`, `SolveNeighbours`). Links to an item's neighbours all
  carry `NeighbourIcon` (`ui.tsx`), used for nothing else. A solve's
  3D cube is stepped with `CubeSteps` (`StepButtons`), and a replay's timeline
  is pressed and dragged through `useReplaySeek` / `useSeekGesture`
  (`lib/replay-seek.ts`; measure a pointer against `getBoundingClientRect()`,
  never `clientWidth`: results are drawn with CSS `zoom`). Every cube has one
  look: the lists draw a case flat (`FlatCase`, `lib/flat-cube.ts`, no
  WebGL; an F2L case in the 3D player's view, `playerProjector`; `scripts/verify-flat-cube.mts` checks it reads algorithms as
  cubing.js does), and every 3D cube is set in the same look by `drawOnPage`
  (`lib/cube-colors.ts`, `lib/cube-look.ts`: stickers raised on a thin rim,
  pieces with flat faces and rounded edges, a zinc body for the theme, a soft
  light added to cubing.js's own shaders, twice the pixels on a 1x screen;
  flat and unlit on a software renderer, and on half of PowerVR's page loads
  while the two looks are compared in the field, `POWERVR_LOOK`; cubing is pinned to the version it
  was written against, `scripts/verify-cube-look.mts`); a share image's
  cube is that 3D cube too, put together on the server from pieces drawn
  once with WebGL (`lib/share-image/cube-pieces.ts`, `src/images/share-cube/`),
  seen as the app's icon is, a solve's with its top layer turned like the
  icon's and an F2L case's in line, both on purpose:
  after a change to the look, the colours or the angle, make them again
  (`scripts/make-share-cube.mts`, `docs/solve.md`).
- `src/app/components/`, `components/ComponentCatalog.tsx`, `components/catalog/` —
  the component catalog (`/components`, developers only, from the admin
  console): the app's own parts with sample data, each with its Japanese and
  code name, variants, rule and screens (`parts.ts` is the list). A note there
  carries the names. See `docs/dev-mode.md`, Component catalog.
- `src/hooks/` — React hooks that wrap a store (`useAlgorithms`,
  `useF2LAlgorithms`, `use*RandomSelection`, `use*RandomSolves`, settings
  toggles) plus `useSpacebar` and `useMounted`.
- `src/lib/` — stores and pure helpers. Stores follow one pattern: a module
  with `getSnapshot` / `getServerSnapshot` / `subscribe` / `mutate`, a cached
  value, and a `localStorage` key prefixed `pll-app:` with a `:v1` suffix.
  `persistence.ts` selects guest storage or account memory plus database writes;
  `account-copy.ts` keeps the account's copy on the device (IndexedDB) and
  `account-merge.ts` merges two devices' changes by record: a new key in the
  account document, or a new record shape, needs its rule there.
  Hooks consume them via `useSyncExternalStore`. Where PLL and F2L need the
  same store shape, build both from a factory (`selection-presets-store.ts`)
  instead of copying the module. Every case's preset algorithms are listed
  by `lib/algorithm-presets.ts` (once for a list from before; records carry
  `v`). Pure helpers (`invert-alg`, `f2l-auf`,
  `stale-weighted-pick`, `stats`) have no React dependency.
- `src/lib/smart-cube/` — smart cube support: protocols for GAN (Gen2, Gen3,
  Gen4), MoYu, QiYi, Giiker and GoCube, listed by advertised name in
  `protocols.ts` (each file names its source; MIT code keeps its license
  beside it, GPL code such as csTimer's is never used), a session shared by
  the Web Bluetooth transport and the iOS app's transport
  (`@capacitor-community/bluetooth-le`, loaded only in the app), cubie model,
  holdings, setup guide, the trainer state machine and the reading of
  reported turns as moves (`slice-moves.ts`: R and L' together are M), all
  pure except the transports. `smart-cube-store.ts` holds the connection;
  `smart-cube-settings-store.ts` keeps holding, MACs and the app's last cube
  in localStorage only
  (never the account); `smart-solve-store.ts` keeps cube-timed solves in
  IndexedDB, also device-only. See `docs/smart-cube.md`.
- `src/lib/solver/two-phase.ts` — Kociemba's two-phase solver on the smart
  cube's cubie model (written here, no library). `src/lib/solve/` builds on
  it: random-state scrambles made in a module worker, practice setups
  worked out the same way as face turns (`practice-setup.ts`, noisy in
  random practice), CFOP stage splits (pairs, or LBL / M2L layers read from
  the turns, `two-layer-method.ts`; a solve made with Roux shows FB, SB, CMLL and
  LSE instead, `roux-method.ts`, its M and r turns read by where its blocks are,
  `roux-holds.ts`, its CMLL case named by `cmll-case.ts`; in doubt CFOP; a cross with pairs in it named XCross, `x-cross.ts`, and a last layer made at once ZBLL T, `zbll.ts`, both judged and averaged apart),
  solve records, +2 / DNF, inspection and ao5 / ao12; `solve-library.ts`
  moves solves between the device (IndexedDB) and the account (the `solves`
  table, outside the account document), wired in `solve-store.ts`, which
  keeps case practice's cube-timed attempts the same way (`pll-practice`, ...);
  `smart-cube/solve-session.ts` guides a scramble on the cube. See
  `docs/solve.md`. What a page's first result works out once is made ahead on the scramble
  screen, in short pieces that give way to a turn or a press (`lib/prepare-result.ts`,
  `usePrepareResult`). A cross solve's result lists the shortest crosses
  (`lib/solver/optimal-cross.ts`, in the scramble worker); a solve's Cross
  row, pair rows, OLL and PLL rows open their fewest moves in a dialog from a
  hint mark at the end of the row's moves (a check, or an amber bulb and how many fewer) (`lib/solver/optimal-f2l.ts`,
  `optimal-ll.ts`: the case's presets, `stage-optimal.ts`, `StageOptimal.tsx`). An OLL or
  PLL made as one of the case's presets (any AUF, from any side) shows that
  algorithm in place of the fewest, and a face turned more than needed
  (`U U'`, `U U U`; a cube's `U U` is `U2`) is red and tagged Wasted in its
  moves, with a red mark by the hint mark (`lib/solve/stage-algorithm.ts`,
  `markSlips` in `slice-moves.ts`). A solve's share image (a PNG of its result as a card, square, 3:2 without stages, in the app's theme, to
  the share sheet) is drawn by the server (`/api/share-image`,
  `lib/share-image/`, Satori) from what `components/SolveShare.tsx` sends.
  Its Share dialog also copies the solve's link, which packs the solve into
  the URL (format in `docs/solve.md`); one over 60 characters is kept in the
  database and given as `/s/<id>`, the long one wherever that fails
  (`lib/share-link/`, `docs/share-links.md`). A short link's id never goes to
  analytics (`withoutShareLinkIds`).
  A record may also carry `holds`, how the cube was held in the hands (read
  from a video; none the app makes yet, `lib/smart-cube/holds.ts`): its
  turns are then read by them as wide turns, slices and rotations, the
  replay turns the cube as held, and its link is version 2 (`docs/solve.md`,
  A solve from a video; `scripts/holds-link.mts` makes one from JSON).
  A practice attempt's result (`components/PracticeResult.tsx`) is laid out
  as a solve's and shares the same way: its image and its link (`/s`, its
  first byte 2, `lib/practice-link.ts`); see `docs/solve.md`. A smart
  cube's attempt has its moves on a line in proportion to time, in runs
  between pauses under the pace (`PracticeRuns`, `lib/practice-runs.ts`,
  also drawn by the share image). A solve's result and page are judged
  against the solver's recent solves (`lib/solve/solve-evaluation.ts`,
  `SolveEvaluation.tsx`: the time's glow as it first shows, a personal
  best's confetti and Best tag, Best on ao5 / ao12 / Moves / TPS, the stages' Best / Fast /
  Slow, a skip never marked nor counted in a stage's figures (`stage-skips.ts`), the ao5 / ao12 line under the time); a practice attempt that beats
  its algorithm's best time gets the same glow, Best tag and confetti. A result
  that beats its kind's best single, ao5 or ao12 taps iOS's success haptic
  once (`lib/personal-best.ts`, `usePersonalBest`); its share image and post
  carry a PB chip.
- `src/data/` — static case definitions and preset algorithms.
  `f2l-definitions.ts` case numbering and orientation follow speedcubedb.
- `scripts/` — Node scripts run outside the app. They import app modules through
  the `@/` alias via `scripts/register-src-alias.mjs` and Node's built-in type
  stripping, so they need Node 24.
- `components/SolveTimer.tsx`, `PracticeTimer.tsx`, `drills/DrillTimer.tsx`,
  `TimerFace.tsx`, `CubeSlot.tsx`, `TimerMotion.tsx`, `lib/timer-motion.ts`, `solve-timer.css`, `lib/cube-view.ts` — the
  timer's one frame from the scramble to the result (`docs/solve.md`, The timer's
  frame): a hold in the room under the cube (or Space) alone starts, a press anywhere stops, the 3D cube is
  turned by dragging and stays the same player in its place, and the digits keep theirs. Its moment is on
  `data-stage` (`timerStageOf`), which the checks read.
- `src/fonts/` — the big timer's face (`TimerDigits`), a subset of DSEG made
  by `scripts/timer-font.py` (Python, fontTools); commit the output, never
  edit it.
- `src/types/` — shared types, including the `PllId` / `F2LId` unions and
  their `*_IDS` arrays.
- `public/sw.js` — hand-written service worker (network-first navigations and
  Web Workers, stale-while-revalidate assets; RSC requests never cached, as an
  earlier deploy's payload loads its modules, `docs/deploys.md`; a page is answered
  from a cache by `matchAll`, never `match`, `docs/offline.md`; offline a page
  it lacks is redirected to its copy in another language, else to the top page,
  `docs/i18n.md`). It also keeps the pages people start from ahead of a visit,
  once the page shown is quiet (`lib/offline-pages.ts`, `lib/offline-paths.ts`,
  the files they load later listed by the build, `lib/offline-files.ts`;
  `docs/offline.md`). Bump `CACHE_NAME` if you change what it caches.
  A script in `<head>` deletes what the workers of before 2026-12-13 kept
  (`lib/old-caches.ts`), as those outlive their fix on a device not back since.
  It leaves `/_vercel/` and scripts outside `/_next/` (Web Analytics, served
  from a per-project path on cfop.app) to the network.
- `src/components/WebAnalytics.tsx` — Vercel Web Analytics, page views only,
  with the query and hash dropped. It renders nothing in the iOS export
  (`NEXT_PUBLIC_NATIVE_APP`), which keeps the library out of the app and the
  App Store privacy answers unchanged; the privacy policy says so too.
- `src/lib/analytics.ts` — PostHog on the website, cookie-less, started from
  `WebAnalytics`. Every event the app sends is typed in `AnalyticsEvents` and
  listed in `docs/analytics.md`; send one with `track(name, properties)` and
  update both (and the privacy policy's `privacy.analytics.body` when it
  sends something new). Nothing goes out without `NEXT_PUBLIC_POSTHOG_KEY`,
  off cfop.app, from a developer, or from the iOS export, but the iOS app's
  errors from version 1.1 on (`native-error-tracking.ts`, `$exception` only,
  redacted the same way; `docs/app-store/1.1-privacy.md`). Never put an email
  address, account ID or smart cube name / MAC in an event. It also sends
  heatmaps and uncaught errors (through `redact`). Every event carries
  `visitor_type` (`lib/visitor-type.ts`: the first visit's day is the one
  thing kept on the device; a key a first visit writes by itself must be
  listed there so it is not taken for earlier use). Session replay is a second
  instance, `analytics-replay.ts`: recordings only, paused while a solve or
  practice is timed; mark text to show as stars with `data-private` and parts
  never to record with `data-replay-block`.
- `src/lib/dev-mode/`, `components/DevMode.tsx`, `DevNoteLayer.tsx`,
  `DevNotes.tsx` — developer mode: for accounts in the database's `dev_users`
  only (never name anyone in the code), switched on in the admin console
  (`/console`, `AdminConsole.tsx`, the settings' one developer row, with
  links to the services' dashboards: public URLs only), notes on a picked part or area of a
  screen with its `data-ui` marks and a screenshot, saved to `dev_notes` and
  passed to a webhook by `/api/dev-note`; the list at `/dev-notes`, with the
  replies the developers' bot writes through `scripts/reply-dev-note.mjs`
  (a token from the macOS Keychain; the database keeps only its hash). Its
  code loads only while it is on. A note also carries the screen's state and
  the fixes made without a word (a cube drawn again, `lib/player-watch.ts`),
  kept in developer mode only (`lib/dev-mode/diagnostics.ts`). It can show
  every time scaled for screenshots, Recog and Exec apart (`lib/shown-time.ts`;
  a solve's record through `useSolves` / `shownSolve`, saved as
  `measuredRecord`, linked and posted as shown by `solve/shown-link.ts`): write a time or TPS through the formatters or
  `formatTps`, never a bare `.toFixed` (`scripts/verify-shown-time.mts`). It can also
  show sample records in place of the real ones on Stats, Full Solve's records and
  their pages (`usePastSolves`, `lib/dev-mode/sample-data.ts`): read past solves for
  looking at through it, and for solving through `useSolves`; the console and
  those screens' titles (`SampleSwitch`) choose the sample. The cube
  monitor (`/cube-monitor`, `components/CubeMonitor.tsx`,
  `lib/dev-mode/cube-monitor.ts`) shows the connected smart cube's details,
  turns and packets, in memory only. See `docs/dev-mode.md`. The console's Reports
  (`/reports`, `components/Reports.tsx`, website only) show Cube Coach's
  daily reports and release pages, drawn from their JSON with the app's
  panels and charts (`ReportContent.tsx`, `ReportCharts.tsx`; an older one's
  HTML in a themed frame); comments on them are developer notes
  (`docs/reports.md`).
- `src/lib/drills/`, `components/drills/` — drills that repeat one skill,
  developer mode only for now (the top page's Drills group, `dev` in
  `home-entries.ts`): F2L lookahead to a metronome or without stops
  (`/drills/f2l-lookahead`, smart cube) and PLL two-side recognition
  (`/drills/pll-2side`, a quiz or a smart cube), AUF prediction
  (`/drills/auf`, a quiz or a smart cube), algorithm repeat
  (`/drills/alg-repeat`, a timer or a smart cube), cross planning blind and
  colour neutrality (`/drills/cross-plan`, `/drills/color-neutral`, one
  `CrossDrill`, a smart cube or by hand), F2L in each of the four slots
  without a regrip (`/drills/f2l-slots`, a timer or a smart cube, regrips
  from the gyro), kept on the device only (`cfop:drills:v1`). The group
  opens with the drills the user's own solves and practice times point to
  (`lib/drills/weakness.ts`, `DrillAdvice`), then a row per stage. See
  `docs/drills.md`.
- `components/SideStrip.tsx`, `lib/side-strip.ts` — iPhone Duo's side strip
  in the iOS app: home, back and forward in one capsule, and the page's
  own header icons in another, and the screen's primary button below them
  (a page puts one there with `StripPortal` when `useSideStrip()` is set), from what `NativeBridge.swift` reads
  (`docs/ios.md`). Without a strip nothing changes.
- `components/AppStoreBadge.tsx`, `appBanner` in `lib/page-metadata.ts` — the
  website's ways to the iOS app: Apple's badge at the end of the top page, and
  Safari's Smart App Banner on the top page, the lists and the cases, never on
  a timer; Apple's credit line ends the support page, and the top page's data for
  search engines names the App Store page (`sameAs`, `lib/app-json-ld.ts`; `docs/app-store/website.md`, `scripts/verify-app-store-ways.mts`).
- `public/app-config.json` — the versions the iOS app asks for: below the
  minimum it is closed off until updated, below the latest it tells once
  (`lib/app-update*.ts`, `AppUpdate.tsx`). Raise them only as
  `docs/app-store/updates.md` says.
- `ios/` — Capacitor project and native bridge. Generated public assets and
  config are ignored. Keep normal and native Next builds sequential.

## Conventions

- Hydration: stores return an empty server snapshot, so anything that depends
  on `localStorage` renders a neutral state on the server. Use `useMounted()`
  when markup must differ between SSR and client; do not add
  `useEffect(() => setState(...), [])`, the lint config rejects it
  (`react-hooks/set-state-in-effect`).
- First paint: pages are prerendered in English without a theme. A script in
  the root layout's `<head>` (`lib/display-init-script.ts`) sets `data-theme`
  and `lang` before anything is drawn, from a device-local hint of the last
  theme and language (`lib/display-hint.ts`, written by `ColorTheme` and
  `HtmlLang`), and hides the English until the client renders another
  language. Keep the script's storage keys in step with the stores.
- Before React has the page nothing in it is heard. The last choice in a
  `Select` or `Segmented` and the text of a field are noted by a head script and
  done again then (`lib/early-input.ts`, `docs/early-input.md`); a switch or a
  button that can be pressed that early loses its press.
- Persisted data is versioned by key (`...:v1`). When changing a record shape,
  add a migration in the store's read path (see `normalizeRecord` in
  `lib/storage.ts`) rather than breaking existing users' data.
- Algorithms are stored as move strings in standard notation; the AUF is kept
  as a separate `U0 | U | U2 | U'` field and joined for display with
  `prefixAuf`.
- Algorithms may contain rotations (`y'`, `d`, `r`). Anything derived from an
  algorithm that must leave the cube in its original orientation (a setup
  scramble, for example) goes through `rotationNeutral` in `lib/cube-rotation.ts`
  before being inverted.
- Styling is Tailwind utility classes inline, with `dark:` variants for every
  colour. No CSS modules. Controls come from `src/components/ui.tsx`
  (`buttonClass`, `iconButtonClass`, `Segmented` for a choice, `Select` for
  a choice from a longer list (language), `Switch` for on / off, `SettingsGroup` and `SettingRow` for settings, `Panel` for a
  named group as the top page's, `CARD`, `INPUT`):
  extend those rather than styling a new button or toggle in place.
- Surfaces are theme tokens in `globals.css`: `bg-surface` for a card
  (`CARD`) and `bg-surface-inset` for a panel (`Panel`) set into the page or
  a card, so nested surfaces differ by a step in both themes. Use them for a
  new card or panel rather than its own `bg-white dark:bg-zinc-900`.
- Words have three greys by their role on the screen, theme tokens beside
  them. In doubt, ask in this order: a sentence to read? `text-secondary`
  (explanations, notes, confirm texts, guiding text). What one came to see, or
  presses? `text-body` (headings, case names, times, moves, the words on
  buttons). Neither? `text-faint`, for what goes with a lead that is clear
  without it (dates, counts, units, category headings, icons, the small figures
  and moves beside a lead, as in the stage table). No other `text-zinc-…` for
  words but a state's, listed with its reason in
  `scripts/verify-text-colours.mts`, which fails on one.
- Coloured words take a colour only for its meaning, one each, by its name in
  `ui.tsx`: green good or done (`GOOD_TEXT` for a figure, `DONE_TEXT` for
  words), amber worth a look and no mistake (`NOTICE_TEXT`: warnings, hints,
  Slow, a figure worse than before, moves not in the algorithm), red a
  mistake, a failure or deleting (`ERROR_TEXT`, `SLIP_TEXT` for wasted
  moves). No other: no yellow, orange or sky. Recognition and execution have
  none: their words take the grey of their role, and where they are drawn
  recognition, waiting, is the fainter and execution, moving, the stronger. In
  a stage's bar (a replay's line, a solve's stages, the stages over time, a case's) they are two
  shades of the stage's colour (`stageFill`, `recogColour`, `PartMark` in `SolveStages.tsx`, no other);
  of every stage at once (the share ring, the key of the stages over time) two greys, by their names in `ui.tsx`
  (`RECOGNITION_FILL`, `EXECUTION_FILL`, `RECOGNITION_ARC`, `EXECUTION_ARC`). Three
  exceptions: the timer's digits, the favourite star, green on buttons and
  links. Bars and dots beside such words take the same colour.
  `scripts/verify-text-colours.mts` fails on any other coloured text class but
  those it lists with a reason (words on a tinted surface, ...), and on a fill
  or arc of recognition's or execution's outside those names.
- Words have four sizes by their role, the same at every width, theme tokens
  too. In doubt, ask in this order: does it go with something else (a date, a
  unit, a tick, a table's head and small figures, a second line under a name,
  a tag)? `text-note` (11 px, 12 in a window from 1024 px, set in one place,
  `--size-note` in `globals.css`).
  The screen's name, the figure one looks at most, or a box to type in?
  `text-lead` (16 px, or iOS zooms into the box). An entrance on the top page,
  or a document's title? `text-hero` (20 px). None of these (a sentence to
  read, what one presses, a panel's heading)? `text-read` (14 px). So a
  `text-secondary` sentence is always `text-read`. No `text-sm`,
  `text-[11px]` or `sm:text-…`: where words do not fit, give them a line or
  a gap. Apart: the timer's digits, the logo, drawings, the Best / Fast / Slow
  on a small figure (9 px: a mark, not words to read), and the stages table
  and a practice's timeline on a phone too narrow for them, listed with their
  reasons in `scripts/verify-text-sizes.mts`, which fails on any other.
- Buttons have four kinds (`buttonClass(kind)`, `iconButtonClass(kind)`). In
  doubt, ask in this order: does it delete, or end something for good?
  `danger`. Is it the one thing to do here (one per place, the only green
  fill)? `primary`. Would a frame be noise (among others in a row, at a card's
  corner)? `plain`. None of these? `secondary`. While what one turned on is on
  (a penalty, a filter) it is drawn `on`, the same for every button. Google's
  and Apple's look as they ask.
- A button is as wide as its words and 32 px tall, never stretched to its line
  or column (no `w-full`, `flex-1` or `h-row`). Where it stands says what it is
  for. In doubt, ask in this order: does it act on a whole panel or list with a
  name? At the right of that name's line. Does it open the rest of a list, or
  all of it? Under the list's last row, in the middle (`ShowAll`). Is it the
  screen's next step (Next, Start)? In the middle, alone, and so never narrower
  than 120 px (`NEXT_STEP`), the one least width there is. One small button alone at the left
  of an empty line is none of these. Things to do that are stacked are a menu's
  rows, not buttons (`GROUP_ROW` in a `SettingsGroup`). The one exception is
  signing in (`signInButtonClass`): its buttons are as large as the form's
  boxes, Google's and Apple's. `scripts/verify-shapes.mts` fails on another
  stretched or tall button, and on a row not listed there with its reason.
- A key's name on a button is `KeyHint` (`ui.tsx`), and other words on the
  screen that name a key are drawn with `keyboard:`: only where a keyboard is
  likely (a mouse or trackpad as the main pointer, or a key pressed since the
  load, `lib/keyboard.ts`), so not on an iPad. An (i) may name keys anywhere.
- What is pressed or typed into has two heights, theme tokens. Does what is
  in it use the line's width (a row of a list, of settings or of a menu, a
  form's box; a quiz's answers and a result's round play too)? `h-row` (44 px;
  `min-h-row` where what is in it may need more, `GROUP_ROW`, `INPUT_ROW`). Else
  (every button)? `h-control` (32 px; `min-h-control`, `size-control`). A
  finger's press is taken over 44 px however low it is drawn (`TOUCH_TARGET`),
  and neighbours' areas do not overlap: where they stand too close, spread them
  with `pointer-coarse:`.
- Corners have three sizes by what they are on, theme tokens too, and round. In
  doubt, ask in this order: a tag, a bar or a round button? `rounded-full`.
  Drawn smaller than a finger (a chart's bar, a tick box, a colour beside
  words)? `rounded-mark` (3 px). Does it hold other things (also a card pressed
  as a whole, a panel, a dialog, a menu, a picture)? `rounded-surface` (12 px).
  None of these, pressed or typed into? `rounded-control` (8 px). What opens over
  the page (a menu, a bubble) is `FLOATING`. `scripts/verify-shapes.mts` fails
  on another corner, height or kind but those it lists with a reason.
- Gaps have five steps by what stands on their two sides, theme tokens too
  (`gap-item`, `space-y-area`, `mt-pair`), the same for gaps, margins and paddings.
  In doubt, ask in this order: are the two one thing (a sign and its word, two
  lines that say one thing, a figure and its name)? `pair` (4 px). Things of one
  row, or rows of one group? `item` (8 px). A heading and what it heads? `part`
  (12 px). Blocks of a screen, or the screen's edge? `area` (16 px). Groups with a
  heading of their own and no frame round them? `group` (32 px). The inside of a
  surface (a card, a panel, a dialog) is `p-surface`; where it is too narrow for
  that (a list's card, a solve's frame at 320 px), a step less. Never a number
  (`gap-2`). `scripts/verify-spacing.mts` fails on another but those it lists
  with a reason.
- A press is drawn for every control by `lib/press-feedback.ts` (mounted
  as `PressFeedback`): `data-pressed` while held, a touch only after a
  moment so a scroll does not light rows, drawn in `globals.css` as a tint
  over the control's own fill. Do not add `active:` colours. Mark words
  alone with `press-dim` (LINK has it), a tile, card or record row with
  `press-shrink`, and something that must not look pressed with `press-none`.
  Set or take `data-pressed` through `lib/pressed-look.ts` alone: a link whose
  page has to come from the network keeps it until the page opens
  (`lib/move-under-way.ts`, `docs/links.md`), with no other sign of waiting.
  A choice made by hand also calls `selectionHaptic()` (`lib/haptics.ts`),
  once per change.
- What can be pressed is told by its shape, never by colour alone; colour
  carries meaning (Coloured words, above). A short name that
  leads to another page is a `LinkChip` (an outline, no fill, a small
  chevron: a case in a result's stages, in Stats, a drill's missed case);
  something that opens in place a small tinted tag (the hint mark); a mark
  that is not pressed a `MarkChip` (a dashed outline: Stuck, a skip, an
  algorithm's AUF). Numbers and values are never pressed, but for one: the time of
  a solve timed by hand, on its result and on its page in the records, which opens +2 and DNF,
  because it carries their flag (`PenaltySwitch`); a time without the flag is not pressed. Green fill means
  a primary button only: a chosen option is a raised white pill
  (`Segmented`) or a dark ring round a colour (`Swatches`, `Segmented`'s
  `swatches`), never the green fill (a `Switch`'s green "on" is allowed as
  a meaning colour). A link to another page at a page's foot or in running
  text is underlined (`PublicLinks`, `LINK` with `underline`). An action
  outside running text is never coloured words alone: it is a button
  (`buttonClass('secondary')` for a quiet one).
- The header says where you are and where you can go: back, the screen's name
  and its (i), the logo, and links to other screens (times, session, stats,
  Random, Timer). Such a link is an icon with its words beside it
  (`HeaderPageLink`) where the header has room: back and the name come first,
  then the logo, then the words, all of a header's links with them or none; a
  phone may show icons alone, as iPhone Duo's strip does. What changes the screen's own content, such as a filter, a
  selection or display settings, sits directly above what it changes (a
  list's `ListTools`), so it scrolls away with it. While a label's cases are
  chosen, a bar in the label menu's place (`LabelPickingBar`: name, count,
  Done) stays in sight under the header, never in it, and Random is hidden.
- A new or changed shared part gets its entry in the component catalog
  (`components/catalog/`) in the same commit, or a reason in `NOT_SHOWN`
  (`scripts/verify-catalog.mts` checks it). Call parts by the catalog's names
  in requests, commits and replies.
- Screens' main blocks and the shared controls carry `data-ui="<Component>"`
  (or `<Component>.<part>`), which developer-mode notes report; mark a new
  screen's blocks the same way.
- Moves between pages are drawn by `lib/page-motion.ts` (`PageTransition`,
  view transitions): the header and the side strip stay, the main element's
  content fades and shifts a little (forward from the right, back from the
  left), a case's picture grows from its card (`CaseMorph`; an F2L page
  shows the card's drawing in the 3D cubes' light (`lib/lit-cube.ts`), so the
  flat card takes the light as it grows, until its 3D cube, made after the
  move, is drawn and fades in over it: `flatUntilDrawn`; flat where 3D cubes
  are, `cubesLit` in `lib/cube-look.ts`, which keeps that on the device). Nothing moves while timing, with Reduce Motion
  or without view transitions. A link that leads up (back, home) carries
  `data-nav="back"`. A step through history is held and handed on to
  Next.js inside its view transition, and the page is put back where it was
  scrolled there (scroll restoration is manual).
- The timer's screens go from state to state in one motion, tuned in
  `lib/timer-motion.ts` alone (`MOTION`), its look in the catalog (Timer's motion).
  In doubt, ask in this order: is it there before and after? It goes from its old
  place and size to the new. Does it say something else in the same place? The old
  fades out, then the new comes in. Is it on one side only? It fades, or comes in from
  a little beside its place. A new part of a frame gets its line in `PARTS` there, no
  animation of its own. Transforms and opacities alone; nothing waits for a motion, a
  press ends the one under way, and with Reduce Motion nothing travels.
- A link pressed again while its page is on its way does nothing
  (`lib/move-under-way.ts`, `docs/links.md`): Next.js would drop the move and
  ask for the page anew. The app's `Link` and `useRouter` see to it; replace
  a page's URL with `renamePage` (`lib/page-motion.ts`), never
  `history.replaceState` alone. A move the site makes by itself after a wait
  gives way to one a person pressed for: `useRedirect`, or ask `moveUnderWay`.
- Browser translation: visitors whose language the app lacks read it
  through Chrome's translation, which swaps text nodes for `<font>`. A head
  script (`lib/translation-guard.ts`) keeps React's removeChild /
  insertBefore from throwing on them; mark notation, scrambles and times
  `translate="no"`, never the UI's words.
- Layout stays put: a message that comes and goes takes a place kept for it
  (the line under the timer's digits, a row's second line) or
  replaces words in place, so nothing around it moves.
- Words that say what went wrong are `ERROR_TEXT`, words of warning `NOTICE_TEXT`
  (`ui.tsx`), never a red or amber of their own.
- Guiding text (a line that says what to do now or next, or what will be in a
  place still empty) has one look: `GUIDE` in `ui.tsx`, centred alone in an
  empty space, else from the left. Not for headings, an (i), a control's own
  label or hint, warnings, results, articles or guides with drawings.
- An (i) is `InfoTip` with a help id; its text is `help.<id>` in
  `messages.<locale>.ts`, listed in `src/i18n/help.ts` (where it is), which the
  developers' `/help-texts` shows. It goes right after the name it explains
  (a page's title, a panel's or dialog's title, a setting's label). Say what
  the thing is, then how it is used, in 2 to 4 sentences or a short list.
- A visitor fetches the words of one language, a file apart from the scripts
  (`src/i18n/words.ts`, `docs/i18n.md`): in the browser import only types from
  `messages.ts`; `LOCALES` and labels are in `locales.ts`.
- UI text is translated (English, German, Spanish, French, Vietnamese, Thai,
  Japanese, Simplified and Traditional Chinese; `messages.<locale>.ts`, developer-mode text left
  in English in all but Japanese). The first visit takes the browser's language when
  the app has it, else English (`localeForLanguage` in `lib/locale-store.ts`,
  kept in step with `lib/display-init-script.ts`); the settings' Language
  changes it. The public pages are also prerendered in each of the
  other languages under `/de`, `/es`, `/fr`, `/vi`, `/th`, `/ja`, `/zh-hans` and `/zh-hant` (`PATH_LOCALES` in `i18n/path-locales.ts`,
  their titles and descriptions in `i18n/page-words*.ts`, server only),
  and the URL follows the language shown (`docs/i18n.md`): import `Link` from
  `@/components/LocaleLink` and `usePathname` / `useRouter` from
  `@/hooks/useAppNavigation`, never from `next/link` / `next/navigation`. Headers, buttons and screen
  titles are translated; the names of measured values and table columns
  (Time, Moves, TPS, Recog, Exec, Best...), units in figures, result tags,
  the solve kinds (Full Solve...), stage names and notation stay English in
  every language, with no exception for one language (the rule is at the
  top of `messages.ts`; shorten a translation that does not fit), no
  language calls the cube by a trademark (Rubik's or its local name; the
  French, German (Zauberwürfel) and Thai lists' intros say it once, for searches, on the website only: the
  iOS build leaves it out, `scripts/verify-native-intros.mts`), and an
  algorithm is what the language's cubers call it (Vietnamese: công thức, Thai: สูตร, German: Algorithmus).
  French puts a no-break space before : ; ? ! and inside « ». Thai has marks above and below its letters: leave a line of words
  room for them. Never put
  user-facing strings in
  components: add a key to `src/i18n/messages.en.ts` and each `messages.<locale>.ts` and read it
  with `useT()` — `t(key, params)` for plain strings, `tn(stem, count)` for
  `_one` / `_other` pairs. Dates go through the translator's `intl` tag. The
  server renders English; the client switches after hydration via the locale
  store, so text must not be assumed stable across the first render.
- 3D players (`F2L3DPlayer`, `Pll3DPlayer`) each hold a WebGL context. Mount
  them lazily / on demand in lists to avoid exhausting contexts. A screen that always shows
  one, or a press that opens one, starts loading cubing.js's 3D code early
  (`warmCube3D`, `useWarmCube`); never where no 3D cube is shown. A cube's first frame
  waits for its shaders to link without blocking the page (`holdFirst` in
  `lib/cube-look.ts`, at most 2 s), but not a cube that is playing, live or
  timed, and only until the device has drawn one with these shaders: a
  device-only key (`cfop:cube-shaders:v1`, never sent, synced or exported)
  holds cubing's version and a hash of the shader patch
  (`lib/cube-shader-patch.ts`, `scripts/verify-shader-marker.mts`).
- Without WebGL (refused, or lost for good: a cube made again three times, never
  seen, and asked once more draws nothing, `drawsNothing` in
  `lib/player-watch.ts`; until the page is loaded again) every 3D player is
  drawn flat from its own model, in the same place and view
  (`lib/webgl-fallback.ts`; `lib/flat-player.ts`, loaded only then), so it still
  plays, steps, guides and turns by dragging. So is a cube whose 3D
  code is still loading a second after it was made, until its 3D drawing is there; it is
  not made again for that (`waitsForCode`). Never probe for WebGL: the first
  cube's own refusal tells. A new 3D player goes through `drawOnPage`, which does
  all of it; `cube_perf` marks such a cube `flat`.
- Commits: Conventional Commits with a scope (`feat(f2l): ...`,
  `fix(pll): ...`, `chore: ...`). Explain the why in the body.

Account deployment instructions and SQL migration live in `docs/accounts.md` and
`supabase/migrations/`. Never expose a Supabase secret/service-role key to clients.
