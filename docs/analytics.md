# Analytics

The website has two analytics services, both without cookies:

- Vercel Web Analytics (`src/components/WebAnalytics.tsx`): page views only.
- PostHog (`src/lib/analytics.ts`): page views and leaving pages, clicks,
  heatmaps, uncaught errors, and the app's own events listed below. It
  answers how people move through the app and how many use a smart cube.
  Session replay runs on a second PostHog instance
  (`src/lib/analytics-replay.ts`, see "Session replay").

The apps have neither, except their errors and whether a smart cube
connected, iOS from version 1.1 on (see "The apps' errors" below). The static export inlines `NEXT_PUBLIC_NATIVE_APP`, so
Vercel Web Analytics, the recorder and `analytics.ts`'s counting instance are
not in it; `posthog-js` is, for those reports only, loaded in the Android app and in the
iOS app from version 1.1 on. The App Store privacy answers for 1.0 stay as they
are.

## When PostHog sends

All of these must hold, or nothing is sent and `posthog-js` is not loaded:

- `NEXT_PUBLIC_POSTHOG_KEY` (the project API key, `phc_...`, public) is set
  at build time. `NEXT_PUBLIC_POSTHOG_HOST` is the project's host,
  `https://us.i.posthog.com` or `https://eu.i.posthog.com` (US by default).
- The page is on `cfop.app`. Local servers and preview deployments send
  nothing.
- The visitor is not a developer: developer mode is off on this device, the
  signed-in account is not in `dev_users`, and no developer has been signed in
  on this device before (`cfop:analytics-developer-device:v1`, written the
  first time one is). While the session is being read, and until the database
  has answered for a signed-in account, the app's events wait (15 seconds at
  most) and PostHog's own events are dropped.

PostHog also drops events from browsers that look like bots (headless
browsers included).

## Settings

- `cookieless_mode: 'always'` with `persistence: 'memory'`: no cookie,
  localStorage or sessionStorage of PostHog's own (the app keeps one key for
  `visitor_type`, below). PostHog counts visitors with a hash it
  computes on its servers; the browser sends `$posthog_cookieless` as the
  distinct ID. The project setting "Enable cookieless tracking" (Settings >
  Project > Web analytics) must be on, or PostHog discards these events.
- `person_profiles: 'never'`, and the app never calls `identify`: no one is
  identified, signed in or not.
- `capture_pageview: 'history_change'` (every App Router navigation) and
  `capture_pageleave: true` (on `pagehide`, sent by beacon).
- Autocapture takes clicks and form submits only, with `mask_all_text` and
  `mask_all_element_attributes`: an element is its tag and position, no text,
  no attributes, no input value.
- Heatmaps (`capture_heatmaps`): where clicks land (and where the mouse
  rests) per page, sent as `$$heatmap` every few seconds. Scroll depth rides
  on `$pageview` and `$pageleave` (`$prev_pageview_max_scroll_percentage`).
  Dead clicks, which heatmaps would fetch as a script, stay off.
- Errors (`capture_exceptions`): uncaught exceptions and unhandled promise
  rejections as `$exception`, never the console. Both are built into
  posthog-js.
- Off: session recording on this instance (posthog-js does not record with
  `cookieless_mode: 'always'`), surveys, product tours, conversations, web
  experiments, feature flags and remote config (`advanced_disable_flags`), dead
  clicks, web vitals, and loading any script from PostHog
  (`disable_external_dependency_loading`).
- `before_send` drops everything while sending is not allowed, and cuts every
  URL (`$current_url`, `$referrer`, links in clicks) to origin and path: the
  query carries record IDs and a shared solve's whole data (`/s?d=…`), and
  the account page's hash carries sign-in tokens. A short share link's page
  (`/s/<id>`) is sent as `/s`, in URLs, paths (`$pathname`) and errors
  (`withoutShareLinkIds`), so it counts as the long link's and its id is
  never sent; Vercel Web Analytics gets `/s` as its page and route too.
  Stats under Full Solve (`/solve/cfop/stats`, in any language) is sent as `/stats`
  the same way (`lib/counted-page.ts`).
  Heatmap points are kept by page the same way. An error's message, stack and the rest of `$exception_*`
  go through `redact`: email addresses, UUIDs (account and record IDs), MAC
  addresses, smart cube names (by the advertised prefixes in `protocols.ts`,
  and the names and MACs this device's settings remember) become `[email]`,
  `[id]`, `[mac]`, `[cube]`. A stack frame's file name is kept as it is.

## New and returning visitors

PostHog's cookieless hash changes every day, so it cannot tell a visitor
seen yesterday from a new one. Every event of the counting instance carries
`visitor_type` and `days_since_first_visit` (registered in the `loaded` callback, before the first page
view) so that it can; the replay instance gets nothing.

- `new`: the first visit's day is today (the same all that day).
- `returning`: the first visit's day is before today, or the device used the
  app before the key existed.
- `unknown`: localStorage cannot be read or written.

With it goes `days_since_first_visit`, to see how many visitors come back
and after how long. It is a range, never the date or the exact count:

- `0` (the first visit's day, with `new`), `1`, `2-3`, `4-7`, `8-14`,
  `15-30`, `31+` (all with `returning`).
- `before`: the device keeps `before`, so the first day is not known.
- `unknown`: localStorage cannot be read, the kept value is not a real day
  (it is then written again as today, so the next day counts from there), or
  the day is after today (the device's clock went back).

Days are whole calendar days on the device's clock, the same way the day is
kept: both days are taken as dates and subtracted, so a daylight saving
change does not shift the count (`daysSinceFirstVisit`).

The device keeps one key, `cfop:analytics-first-visit:v1`, whose value is
the first visit's day on the device's clock (`2026-12-10`) or `before`.
Nothing else: no time, ID, random value or count, and the date is never
sent, only the range above. It is read, and on a first visit written, once, when PostHog loads
(`src/lib/visitor-type.ts`, `visitorType`), so never on the iOS app, off
cfop.app or on a developer's device. Developer mode's reset removes it
(`cfop:` prefix), as does clearing the browser's data; the next visit is
then `new`.

Without the key, `usedBefore` decides between `new` (keeps today) and
`returning` (keeps `before`) from the app's own keys in localStorage: any
`pll-app:` or `cfop:` key, or Supabase's session (`sb-`), means the app was
used before, except what a first visit writes by itself:

- `cfop:display:v1` (the theme and language hint), `cfop:last-screen:v1`,
  `cfop:diagnostics:v1`, `cfop:analytics-developer-device:v1`: ignored.
- `pll-app:algorithms:v1`, `pll-app:f2l-algorithms:v1`,
  `pll-app:oll-algorithms:v1`: written with the presets when a list is
  first shown, so they count only with a record created before today (or
  without a date, from an old version) or with a time.
- `cfop:solves-seen:v1`: written `false` when a solve page opens; counts
  only when it says `true`.

A key the app starts writing by itself on a first visit must be added to
that list. `scripts/verify-visitor-type.mts` checks the cases.

Pages under `/de`, `/es`, `/fr`, `/vi`, `/th`, `/ja`, `/zh-hans` and `/zh-hant` (`docs/i18n.md`): the
public pages read in Japanese (from 2026-12-22), Vietnamese, French, Spanish,
Simplified Chinese (from 2026-12-25), Thai (from 2026-12-26),
Traditional Chinese (from 2026-12-27) and German (from 2026-12-27) have their own URL, `/ja/pll` for
`/pll`, so everything that is a page's address carries the language for them (a
Japanese browser that opens `/pll` is moved to `/ja/pll` too):

- PostHog's `$pathname`, `$current_url`, `$referrer`,
  `$session_entry_pathname`, `$session_entry_url`, `$prev_pageview_pathname`
  and the other properties made from a URL, on every event (errors too)
- heatmap points (`$current_url`, the toolbar's page) and session replays'
  pages (`analytics-replay.ts`)
- Vercel Web Analytics' pages, and the paths in Vercel's logs
- in the database, a developer note's `page` and an inquiry's `pages`
- Google Search Console's pages

To count a page in every language, drop the leading language (`/ja` alone is
`/`), for example in HogQL
`replaceRegexpOne(properties.$pathname, '^/(de|es|fr|vi|th|ja|zh-hans|zh-hant)(/|$)', '/')`;
the language of the page read is that prefix, or none for English (which
browsers in Traditional Chinese read until 2026-12-27). The folders are `PATH_SEGMENTS` in
`src/i18n/path-locales.ts`; one added there is added to the pattern. The
events' own properties never carry it: `screen` on `smart_cube_connected` and
`cube_perf` is read from the English path (`appPath`). Pages of someone's own
data (records, Stats, practice) have no prefix, but a solve's records and one
solve of them do (`/ja/solve/cfop/records`).

What this gives: page views and paths between pages, unique visitors and
sessions as PostHog's cookieless mode counts them, the events below, browser,
OS, device type, screen size, language and time zone.

What it does not: who anyone is (no identity, signed in or not), a visitor
followed across devices, IP-based location (PostHog drops the IP of
cookieless events before enrichment and adds no GeoIP; Vercel Web Analytics
still has country and city), and what was clicked beyond the element's tag
(a replay shows it, unlinked to these events). How long PostHog's cookieless hash keeps counting the same
browser as one visitor is PostHog's to decide; the documentation does not say.

## Events

Names are snake_case. The types in `AnalyticsEvents` are the source; keep this
table in step with them.

| Event | When | Properties |
| --- | --- | --- |
| (every event) | | `visitor_type` (`new`, `returning`, `unknown`) and `days_since_first_visit` (`0`, `1`, `2-3`, `4-7`, `8-14`, `15-30`, `31+`, `before`, `unknown`); see "New and returning visitors". On the counting instance only |
| `$pageview` | Each page and each client-side navigation | PostHog's own |
| `$pageleave` | Leaving or closing the page | PostHog's own |
| `$autocapture` | A click or form submit | PostHog's own, masked |
| `$$heatmap` | Clicks and mouse rests, every few seconds | PostHog's own: points per page (origin and path) |
| `$exception` | An uncaught exception or unhandled rejection | PostHog's own, through `redact` |
| `smart_cube_connected` | A cube's model is first read after connecting (not the test cube) | `model` (the cube's model: a GAN Gen4 cube's hardware name such as `GANi4`, for other cubes the model without any part of the MAC their names end with, such as `GAN12ui`, `WCU_MY32`, `QiYi AI Smart Cube`), `brand` (`gan`, `moyu`, `qiyi`, `giiker`, `gocube`), `protocol` (`gen2`, `gen3`, `gen4`, `moyu32`, `qiyi`, `giiker`, `gocube`; MoYu AI 2023 is `moyu` with `gen2`), `screen` (the path it was connected on, without its language's prefix), `flag` (the browser reads advertisements, Chrome's experimental flag, so a GAN cube's MAC; false in the apps). `attempt` and `via` as on `smart_cube_connect_failed` (so an attempt's steps, failure or success are joined by `$session_id` and `attempt`), `platform` (`web`; the apps' are `ios` and `android`, see "The apps' errors"). Events from before 2026-12-04 have no `brand` or `protocol` (all were GAN `gen4`), from before 2026-12-19 no `flag`, from before 2026-12-20 no `attempt`, `via` or `platform` |
| `smart_cube_connect_failed` | An attempt to connect a cube fails, once per attempt (not the test cube; closing the browser's chooser is no attempt) | `brand` and `protocol` as above when known (null when no cube was picked, or the protocol was not yet found among a brand's several), `stage`: `mac_needed` (the MAC could not be read or worked out, so it is asked for; in the browser only after the Device Information guesses, none of which read, and never with what was read), `decrypt_failed` (the cube's data could not be read with the MAC, or a MoYu / QiYi cube answered none of the MACs tried), `unsupported` (a name the app does not know, or none of the brand's protocols on the cube), `timeout` (connected but never heard from, or the system timed out), `failed` (anything else, such as a GATT error). `unsupported_kind`, what the device is when the stage is `unsupported` (null otherwise), always one of: `gan_gen1`, `gan_timer`, `gan_robot`; `fff0_other` (the service these share, with other contents), `fff0_unread` (that service, its contents not read in time); `gen2`, `gen3`, `gen4`, `moyu32`, `qiyi`, `giiker`, `gocube` (a known protocol under another brand's name); `unknown_service` (only common services show, so its own is one the app does not know); `none_visible` (no service shows); `read_failed` (the services could not be read); `unknown_name` (not connected: no name, or none the app knows). Never the name, MAC, manufacturer data or UUIDs (`docs/smart-cube.md`, Not supported). With it the event goes up to 2 seconds after the failure. The code also names `not_found`, `bluetooth_off` and `bluetooth_denied`, which only the iOS app meets and so are never sent; `attempt` (this page load's attempt, from 1), `via` (`chooser`: started from the browser's chooser; `field`: a MAC typed on the MAC step; `reconnect`: Reconnect), `flag` as on `smart_cube_connected`, `platform` (`web`). From before 2026-12-19 without `attempt`, `via` and `flag`, from before 2026-12-20 without `platform`, from before 2026-12-26 without `unsupported_kind`. A Bluetooth that cannot be used (no Web Bluetooth, off, denied) is no attempt: it is `smart_cube_connect_step`'s `bluetooth_unavailable` |
| `smart_cube_connect_step` | A step of connecting in the browser (not the iOS app), from 2026-12-19, so where people stop shows | `step`: `dialog_opened` (with `source`: `home`, the top page's row; `toolbar`, a solve's or practice's connect button; `monitor`, the cube monitor; `auto`, opened by itself as the MAC is needed), `model_picked` (with `brand`, or `unknown` for "not sure"; only on a device that has not connected a cube), `chooser_opened`, `chooser_closed` (with `result`: `picked`, `cancelled`, `error`, and `error_name`, the error's name only, such as `NotFoundError`; from 2026-12-20 also `open_for`, how long the chooser was open: `<3s`, `3-10s`, `10-30s`, `30s+`, and `bluetooth`, whether Bluetooth was on by `navigator.bluetooth.getAvailability()`, null when the browser cannot say. The browser never tells whether the chooser listed a cube: `cancelled` after `<3s` is mostly closed without looking, after `10-30s` or more mostly no cube showed, and with `bluetooth: false` the chooser could list nothing), `bluetooth_unavailable` (from 2026-12-20, once per page load for each kind: `reason` `no_web_bluetooth` as the dialog opens in a browser without Web Bluetooth, with `detail` `ios` (an iPhone or iPad), `safari`, `firefox`, `insecure` or `browser`; `off`, with `detail` `availability` (`getAvailability()` false as the dialog opens or the chooser closes) or `no_adapter` (the chooser's `NotFoundError` "Bluetooth adapter not available"); `denied`, with `detail` `SecurityError` or `NotAllowedError` (the chooser refused: the site's Bluetooth permission blocked, or not from a click) or `policy` (Web Bluetooth "globally disabled" by a policy or the browser's settings)), `bluetooth_guide_shown` (from 2026-12-21, the dialog shows where to turn Bluetooth on and Try again, in place of the brands or above the settings; once per page load for each `found`: `availability` (`getAvailability()` false as the dialog opens or the chooser closes) or `no_adapter` (the chooser's "Bluetooth adapter not available"); with `os`, the system whose steps it shows: `windows`, `macos`, `android`, or `chromeos`, `linux`, `other`, which all get one line, "turn Bluetooth on in this device's settings"), `bluetooth_retry` (from 2026-12-21, Try again under those steps, every press, with `os` and `result`: `on`, `getAvailability()` no longer false, so the dialog goes on to the chooser with the brand picked before, or back to the brands when none was picked; `still_off`; from 2026-12-23 also `check_shown`, whether the press was under `bluetooth_check_shown`'s guide. People who got past Bluetooth off are the sessions with `result: on` followed by a `chooser_closed` with `result: picked`), `bluetooth_check_shown` (from 2026-12-23, once per page load, the guide adds how to tell this device has no Bluetooth (on Windows, a drawing of Settings → Bluetooth & devices, which has no Bluetooth switch then) and the other ways, a USB Bluetooth adapter or Chrome on an Android phone; with `os` and `why`: `no_adapter`, Chrome found off on Windows, Linux, ChromeOS or another system, where that means no adapter, so it comes with the first `bluetooth_guide_shown`; `still_off`, Try again found it still off twice in a row on a Mac or Android phone. Who went on after it are the sessions with a later `bluetooth_retry` with `result: on` and `check_shown: true`, then `chooser_closed` with `result: picked`). Chrome reports off (`getAvailability()` false, or "Bluetooth adapter not available") only when it finds no Bluetooth adapter; one merely switched off is present, and Chrome's chooser asks to turn it on, so it shows as `chooser_closed` with `bluetooth: true`. So `off` and the guide on Windows, Linux and ChromeOS mean a computer without Bluetooth (or with it disabled in the system), and on a Mac, whose adapter is absent while off, Bluetooth off, `mac_shown` (the MAC step), `mac_guide_opened` (with `way`: `internals`, `flag`, `app`, and `mac-menu` on 2026-12-19 only, macOS's Control Center, since dropped; again when the tab changes while open), `mac_submitted` (with `format`: `colons`, `dashes`, `plain`, `mixed`, `manufacturer_data` (the Bluetooth page's Manufacturer Data pasted, from 2026-12-19), `invalid`, and `tail_matches`, whether the MAC ends as the cube's name does, null when the name gives no digits; never the MAC), `verify_shown` (the check after a device's first connection), `verify_passed` (a turn came in on it) |
| `smart_cube_disconnected` | A connected cube's connection ends | `reason`: `user` (disconnected by hand), `lost` (reconnecting gave up), `other` |
| `smart_cube_reconnect` | A lost cube comes back, or reconnecting gives up | `success` |
| `practice_started` | A practice's first attempt starts, and again when the way it runs changes | `practice` (`f2l`, `oll`, `pll`), `scope` (`random`, `case`), `setup` (with a setup), `smart_cube`, `auf` (`pre-applied`, `in-algorithm`, `random`), `auto_next` (seconds before the next case by itself, 1 to 3; null when off or without a smart cube), `label` (the label the random practice deals from: `learning`, `learned`, `2look`, `own`; null for none and in a case's own practice; not on events from before labels) |
| `practice_attempt` | Each solve recorded in a practice | `practice`, `scope`, `smart_cube`, `recognition` (recognition was timed), `brand` and `model` (the real smart cube connected while timed, as on `smart_cube_connected`; null for both when timed by hand or with the test cube, `model` also until the cube has said it; from 2026-12-20), `label` (as on `practice_started`) |
| `practice_session_viewed` | The practice's session page is opened | `practice`, `scope` |
| `practice_attempt_viewed` | One attempt is opened from the practice's session page | `practice`, `scope` |
| `solve_started` | A solve's timer starts | `mode` (`cfop`, `cross`, `f2l`, `ll`), `smart_cube`, `brand`, `model` (as on `practice_attempt`) |
| `solve_completed` | A solve is recorded | `mode`, `smart_cube`, `penalty` (`none`, `plus2`, `dnf`), `stages` (it has stages to show), `brand`, `model` (as on `practice_attempt`) |
| `practice_time_viewed` | One of a case's times is opened from its times | `practice`, `cube` (whether a smart cube's record of the attempt is shown) |
| `solve_record_viewed` | One solve of the records is opened | `mode` |
| `stats_opened` | The Stats page (Full Solve's figures) is opened (`/stats`), from the top page's Timer panel or Full Solve's header (`/solve/cfop/stats`, sent as `/stats`) | none |
| `share_image` | A solve is shared from its Share dialog | `mode`, `from` (`result`, `record`), `target` (`x`: Post to X, X's post with the time and the link on every device (before 2026-12-03, the image to the share sheet on a phone or tablet); `image`: Share image, or Save image on a computer; `link`: Copy link). Events from before the dialog came to computers have no `target` from a computer. `short_link` (from the release of [short share links](share-links.md)): whether the link given was a short one; not with `image` |
| `share_image` (practice) | A practice attempt is shared from its Share dialog | `kind` (`practice`), `practice`, `from` (`result`: the practice's result; `session`: an attempt opened from the session; `record`: a time opened from the case's times), `target` and `short_link` (as for a solve) |
| `solve_link_viewed` | A share link is opened and read (`/s`, long or short) | A solve's: `mode`. A practice attempt's: `kind` (`practice`), `practice`. Both: `short_link` (whether it was `/s/<id>`; not on events before short links) |
| `stage_optimal_opened` | A stage's shortest moves are opened from its row in Stages (a solve's result, a record, a shared solve), sent once its answer is shown | `stage` (`cross`, `f2l`: any of the four pairs, `oll`, `pll`), `moves_over_optimal` (the stage's moves less the fewest for its goal: the solve's cross colour, its pair, or the fewest of the case's preset algorithms for OLL and PLL; 0 when it was already the fewest) |
| `try_again` | Try again on a result, a record or a shared solve | `mode`, `from` (`result`, `record`, `link`) |
| `case_detail_viewed` | A case page is opened | `practice`, `case_id` |
| `algorithm_starred` | An algorithm is starred | `practice`, `case_id` |
| `case_set_saved` | An own [label](case-labels.md) is made or edited (its name, colour or icon); before labels, a set of cases saved or updated | `practice`, `cases` (how many it has), `updated` (edited, not made) |
| `case_label_changed` | A label is given to cases or taken off them. Not when a new one is made with cases, which is `case_set_saved` with `updated: false` | `practice`, `label` (`learning`, `learned`, `own`), `change` (`added`, `removed`), `cases` (how many it changed), `from` (`case`: the case's page; `list`: while its cases are chosen in the list, one press at a time or all of them) |
| `case_label_picking_opened` | Choosing a label's cases in the list is opened | `practice`, `label` (`learning`, `learned`, `own`, `selected`: the cases selected without a label), `from` (`menu`: the checkbox button beside the list's menu, until 2026-12-27 a pencil in the menu's rows; `empty`: the button in a list with no cases; `new`: a label just made) |
| `case_label_chosen` | What a list shows is chosen in its menu, and differs from before | `practice`, `label` (`learning`, `learned`, `2look`, `own`, `all`: every case, `selected`: the cases selected without a label), `cases` (how many it has) |
| `account_signed_up` | An account is created on the website: by email, as the form is sent (the address not confirmed yet), or, from 2026-12-30, by a first sign-in with Google or Apple, sent as the page comes back signed in, next to its `account_signed_in`. Not when Google or Apple is linked to an account made by email, nor for an account made in the iOS app. Before 2026-12-30 only those by email | `method` (`password`, `google`, `apple`; none before 2026-12-30, when all were by email). A sign-in made the account when the server's two times for it, `created_at` and `last_sign_in_at`, are within 2 seconds (`madeBySignIn` in `src/lib/oauth.ts`); neither is sent |
| `account_signed_in` | Sign-in succeeds: with a password, or with Google or Apple (on the web, sent when the page comes back signed in) | `method` (`password`, `google`, `apple`; none before 2026-12-07) |
| `account_deleted` | An account is deleted | none |
| `language_changed` | The language is chosen in the settings | `language` |
| `theme_changed` | The theme is chosen in the settings | `theme` (`system`, `light`, `dark`) |
| `cube_perf` | From 2026-12-23: one per 3D cube (a player's WebGL drawing; the flat drawings and 2D views have none), once it leaves the page, or when the page is hidden or left with it still there (then it is not sent again). Held while a solve or practice is timed, built in an idle callback (`src/lib/cube-perf.ts`) | Always: `screen` (where it was made, from the path without its language's prefix: `case`, a case page; `solve`, Full Solve and the other solves, their result included; `practice`; `replay`, a solve's or a practice time's page and `/s`; `drill`; `live`, any VirtualCube (but a replay's) on screen while a smart cube was connected; `other`, such as the top page's cube), `drawn` (from 2026-12-24: whether it drew a frame before it left), `renderer` (`gpu`, or `software`: SwiftShader, llvmpipe and the like, which draw the flat A2 look by design; from 2026-12-24 `unknown` when no cube on the page had drawn yet), `gpu_class` (the GPU's maker from the renderer's name, which is never sent: `apple`, `adreno`, `mali`, `powervr`, `intel`, `nvidia`, `amd`, `other` (a real chip of another maker, or a software renderer), `unknown` (no name, or, from 2026-12-24, a name the browser puts in place of the GPU's, such as Brave's or "WebKit WebGL", with no graphics API or chip in it)), from 2026-12-24 `look` (the look drawn, the same for every cube of a page load: `e`; `A2`, flat and unlit, on a software renderer and, for a comparison, on about half of the page loads on PowerVR (`POWERVR_LOOK` in `src/lib/cube-look.ts`, picked at random once per page load and kept in memory only), whose other half draws `e`; null with `renderer: unknown`), `context_lost` (its WebGL context was lost while it was on the page), `page_hidden` (from 2026-12-24: the page was hidden, frozen or left while the cube was on it, as it is when the event is sent because the page was hidden; a frame asked for before or while it was away is not counted, since animation frames stop then. Before 2026-12-24 such a frame could count the time away, seconds, as one long frame, but only for a cube still on the page after it came back while a solve or practice was timed), `dpr` (`1`, `1.5`, `2`, `3` for 2.5 and over). With `drawn: true`: `look_ok` (the look's lit shader is in use and compiled, so false means a drawn cube shown unlit; from 2026-12-24 null on a software renderer, before then false there, and null wherever `look` is `A2`), `first_cube_ms` (from the player's creation to the end of its first drawn frame), `first_frame_ms` (that frame's own time, which shapes the meshes and compiles the shaders; from 2026-12-24, where the browser links shaders in the background, a cube with its own renderer that is not playing, live or timed, on a device (not PowerVR, from 2026-12-24) that has not drawn a cube with the current shaders before, has them compiled before that frame without blocking the page (at most 2 s), so this is then the drawing alone and the wait for the link is in `first_cube_ms`; whether a device had drawn one is never sent), `frames`, `frames_over_25ms`, `longest_frame_ms`, from 2026-12-24 `median_frame_ms`, `p95_frame_ms` (the frames drawn after the first, each timed from the frame the cube asked to be drawn in to the frame it was drawn in: while it turns, each frame asks for the next, so this is the frame interval, and a pause between turns is no frame; 1 ms steps, each a bucket's upper end, so a 16.7 ms frame is 17, and 128 for anything longer; null with no frames), from 2026-12-24 `longest_frame_phase` (what the longest frame was: `first_draw`, the frame the cube was first drawn in, so its first render with whatever else ran in that frame; `turn`, a frame of a turn or animation going on; `turn_start`, the first frame after a pause, a turn starting or a single redraw; null with no frames), `longest_frame_at_ms` (when it ended, ms after the player's creation) and `frames_over_100ms` (stalls anyone feels). With `drawn: false` (a cube gone before its first draw: a quick page change, the timer's cube swapped, or a device that fails to draw): `mounted_ms` (from its creation to its leaving the page, or the page being hidden), and none of the look or frame fields. From 2026-12-24 always `flat`: true for a cube shown flat on purpose, because the browser refused WebGL or kept losing the cube's drawing (`src/lib/webgl-fallback.ts`), from 2026-12-30 also every cube made on a page after WebGL was found gone there (one cube made again three times and never seen; before, each new cube went through that again, three of `drawn: false, flat: false` with 1.5 to 2 s and then one flat); it comes with `drawn: false` and `first_flat_ms` (from the player's creation to its flat drawing), so `drawn: false, flat: false` with a long `mounted_ms` is a cube nobody saw. WebGL's refusal itself is one uncaught error ("Error creating WebGL context.") per page load; before 2026-12-24 it was one per frame asked for. On 2026-12-23 such a cube was sent without `drawn`, as `look_ok: false`, `first_cube_ms: null` and zero frames. Read it by `renderer`, `gpu_class`, `look` and `$device_type` (PowerVR's two looks side by side by `median_frame_ms` and `frames_over_25ms / frames`, as its p95 is already in the top bucket): `frames_over_25ms / frames` is the share dropped at 60 Hz; many `drawn: false` with a long `mounted_ms` on one device class is a failure to draw |

The smart cube KPI is the visitors who solved or practised with one: a
`solve_completed` or `practice_attempt` with `smart_cube: true`, split by
`brand` (and `model`). The daily report's smart cube section
([reports](reports.md)) counts it with the connecting funnel above.

Never send an email address, account ID, record ID, a typed name (a label's
name), or a smart cube's name or MAC address. A new event or property also
goes into the privacy policy's `privacy.analytics.body` (every locale) when it
sends a new kind of information.

## Session replay

`src/lib/analytics-replay.ts` records the screen on a second, named
instance (`replay`). posthog-js refuses to record under
`cookieless_mode: 'always'`, and the counting instance keeps it, so its
numbers stay as they were:

- The replay instance has no cookieless mode, `persistence: 'memory'` and
  `person_profiles: 'never'`: no cookie, no storage, no person. Its ID and
  session live in the page, so a recording ends when the page is reloaded or
  closed; moves inside the app (client-side navigation) stay in one.
- It sends recordings only. Page views, page leaves, autocapture, heatmaps,
  errors, scroll properties and flags are off, and its `before_send` drops
  every event but `$snapshot`, which goes to the recordings endpoint
  (`/s/`), not to the events table. Visitors, page views, funnels and paths
  are counted from the first instance alone; a recording is not linked to
  them.
- It starts three seconds after PostHog, when the page is idle, with the
  recorder bundled (`posthog-js/dist/lazy-recorder`, about 76 KB gzipped, a
  chunk of its own). Nothing is loaded from PostHog but its remote config
  (JSON, `/array/<key>/config`), which carries the project's replay settings.
  Feature flags are never asked for.
- Same gate as the events: not on the iOS app, without a key, off cfop.app or
  for a developer. When the gate closes on a page (developer mode turned on,
  or a developer account found), recording stops and nothing more is sent.
- While a solve or practice is timed it does not record: `timer-focus.ts`
  (held, inspecting, running, through to the result) stops it, and it starts
  again when the page is idle after the result shows. The timer, inspection
  and a smart cube's turns during a solve are never recorded or slowed.
- What is hidden: every input (masked as stars); text and attributes go
  through `redact` (email addresses, IDs, MACs, smart cube names, the
  connected cube's name and MAC), and elements marked `data-private` (the
  account's email address) show as stars. Blocked (`blockSelector`): the
  timer's digits (`TimerDigits`), the scramble's moves (`ScrambleMoves`, which
  every turn of a smart cube changes) and anything marked
  `data-replay-block`. The 3D cube's canvas, the console and the network are
  not recorded. Page URLs in the recording are cut to origin and path.
- PostHog holds a recording until the visitor first touches, clicks or
  moves the mouse, and the project drops ones shorter than its minimum
  duration (5 seconds), so a page opened and left has none. Space bar alone
  is not an interaction for it: a desktop visit that only uses the keyboard
  is held until a click.

Project settings it needs (Settings > Session replay): Record user sessions
on, console logs off, network capture off, canvas off, minimum duration 5
seconds, sampling 100%, no triggers. The client sets the masking itself and
overrides the project's.

## The apps' errors

The iOS app from version 1.1 on (`CFBundleShortVersionString` 1.1 or later) and
the Android app from its first on, in internal tests too, send their errors to
PostHog's error tracking (`src/lib/native-error-tracking.ts`,
started by `native-runtime.ts`). iOS 1.0 sends nothing, whatever build
it is: its App Privacy answers declare no crash data. The answers and the
policy's text for iOS 1.1 are in
[docs/app-store/1.1-privacy.md](app-store/1.1-privacy.md); what only Android
has to do with it is in [docs/android.md](android.md).

Sent: `$exception`, and from the smart cube's connection only
`smart_cube_connected` and `smart_cube_connect_failed` (below). The errors
are the same as the website's: uncaught errors
and unhandled promise rejections (a React render error with no boundary
reaches the page as an uncaught error), never the console. Each is redacted
as the website's (`scrub` in `analytics.ts`: email addresses, IDs, smart
cube names and MACs, URLs without query or hash, the app's own
`capacitor://localhost` URLs too, `https://localhost` on Android) and carries:

- `app_platform`: `"ios"` or `"android"`
- `$app_version`, `$app_build`: the app's version and build number
- `$os_version`: the system's version; `$device_model`: the hardware model (`iPhone17,1`,
  on Android `Build.MODEL`)
- what posthog-js adds to every event (the library's version, screen size,
  language, time zone, the page's path)

The two smart cube events (`trackNativeCubeEvent`, called by
`smart-cube-store.ts` in the app in place of `track`) carry `brand`, `model`
(on a connection: as on the website's, never the cube's name or MAC; null on
a failure) and, on a failure, `stage` (`not_found`: a scan found no cube;
`bluetooth_off`, `bluetooth_denied`, `mac_needed`, `decrypt_failed`,
`unsupported`, `timeout`, `failed` as on the website), with `platform` (`"ios"` or `"android"`)
and what every event carries above. No `attempt`, `via`, `flag`,
`unsupported_kind` or `screen`, and no step events. They go through the same `before_send` as the
errors: never below iOS 1.1, never from a developer, only logged in a debug
build.

Not sent: page views, page leaves, the app's other events (`track` stays off
in the export), session replay, heatmaps, autocapture, dead clicks, web vitals,
surveys, product tours, and no feature flags or remote scripts are loaded.
`before_send` drops every event but `$exception`, `smart_cube_connected` and
`smart_cube_connect_failed`. No account ID, no
person profile (`person_profiles: 'never'`), and nothing stored on the
device (`cookieless_mode: 'always'`, `persistence: 'memory'`).

Not from a developer: the same rule as the website (`audienceGate` in
`analytics.ts`: developer mode, `dev_users`, a device a developer has used).
While the session is still read, errors are dropped rather than held. One met
without a network is kept in memory and tried again while the app is open.

The build needs `NEXT_PUBLIC_POSTHOG_KEY` (and `NEXT_PUBLIC_POSTHOG_HOST` if
not US) in the environment of `npm run build:ios:web`; without it the app
sends nothing. `scripts/verify-app-errors.mts` reads what leaves both apps, with a
stand-in for PostHog.

### Checking on the simulator

A debug build never sends: `before_send` writes each event as it would go to
the device log through `NativeBridge.debugLog` and drops it. Launch
arguments (debug builds only, `NativeBridge.appInfo`) take the app for
another version and throw a test error and rejection a few seconds after
launch:

```sh
xcrun simctl launch booted com.gactocat.cfoptrainer \
  -CFOPTestError 'test a@b.co 123e4567-e89b-12d3-a456-426614174000 GAN12345 AB:CD:EF:12:34:56'
xcrun simctl spawn booted log show --last 2m --style compact --predicate 'eventMessage CONTAINS "error-tracking"'
```

The smart cube events log the same way (`error-tracking` lines) when a cube
connects or fails to in a debug build. Launched with `-CFOPVersion 1.0`,
nothing is logged. On Android: `docs/android.md`, Its error reports.

## Stopping

- Session replay, without a deploy: turn off "Record user sessions" in the
  project's Session replay settings. The replay instance reads it with each
  page load (remote config), so new pages stop recording at once; an open
  page keeps its config for up to an hour.
- Errors or heatmaps, without a deploy: they are set in the client, so the
  project's toggles do not reach them (the counting instance reads no remote
  config). Drop them at ingestion instead: a "Filter out events" transformation
  (Data pipelines) on `$exception` or `$$heatmap`, or an error tracking
  suppression rule.
- An app's errors: the same ingestion filter (`app_platform` is `ios` or `android`);
  a build without `NEXT_PUBLIC_POSTHOG_KEY` sends none.
- Everything, with a deploy: remove `NEXT_PUBLIC_POSTHOG_KEY` from the Vercel
  project and redeploy; the build then has no PostHog at all. To drop one part,
  set `capture_heatmaps` or `capture_exceptions` to `false`, or remove the
  `startRecording` call, in `src/lib/analytics.ts`.

## Checking

There is no test suite. To see what is sent, build with a dummy key, serve
it, and open it as `https://cfop.app` in Playwright with requests to
`cfop.app` routed to the local server and requests to the PostHog host
intercepted (their bodies are gzip). Give the browser a normal user agent and
`--disable-blink-features=AutomationControlled`, or PostHog drops the events
as a bot's, and replace `navigator.sendBeacon` with `fetch` to see
`$pageleave`. Check that no cookie and no PostHog key in localStorage or
sessionStorage is left (only `cfop:analytics-first-visit:v1`), and that nothing is sent from `localhost`, with
developer mode on, or from a build without the key. Use the full Chromium
(`channel: 'chromium'`): the headless shell reports itself as headless, and
posthog-js drops its events as a bot's. Answer `/array/<key>/config` with
`{"sessionRecording":{"endpoint":"/s/"}}` to see recordings; their
`$snapshot_data` holds gzip strings (latin1), nested inside mutations.
