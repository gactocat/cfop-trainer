# Developer mode

Developer mode lets the app's developers point at a part of any screen and
write a note on it, for wording and layout fixes. Each note keeps where it was
written (page, window size, theme, language, app version, web or iOS), what it
points at and a small screenshot, and is passed on to a webhook as soon as it
is saved.

Only accounts listed in the database's `dev_users` table see it. The list
lives in the database only: the repository is public, so no email address or
user id of a developer is written in the code.

## Using it

1. Sign in with a developer account. **Settings** on the top page then shows
   **Admin console** (管理コンソール), a screen of its own (`/console`,
   `components/AdminConsole.tsx`). Under **App** it has a **Developer mode**
   switch (開発者モード), **Developer notes** (開発者メモ), **Inquiries**,
   **Help texts** and **Components**. **Developer notes** and **Inquiries** show how many are
   still open (status `open`) in a small grey count before the chevron,
   read under the tables' developer-only policies each time the console is
   shown; none at 0 or when the count cannot be read. Under **External services**, links to the dashboards the
   app runs on (GitHub, Vercel, Supabase, PostHog, App Store Connect, Google
   Search Console), each opened in a new tab (in the iOS app, in Safari).
   Only public dashboard URLs go there, never a key, token or webhook URL.
   Other accounts and guests see none of it, and opening `/console` sends
   them to the top page; it is not indexed.
2. Turn **Developer mode** on. It is kept on this device only. While it is
   on, **Developer cube** (デベロッパーキューブ) below connects a smart cube
   made in software, turned from a panel (see `smart-cube.md`). Turning
   developer mode off disconnects it.
   **Cube monitor** (キューブモニター) shows the connected smart cube's
   details, turns and raw packets, and what its Device Information service
   gave, read at each connection while developer mode is on (see
   `smart-cube.md`).
   **Reset everything** (すべてリセット) below it deletes all the app keeps,
   on this device and in the account, signs out and loads the top page as
   for a first visitor (see [Reset everything](#reset-everything)).
3. Press the pen in the bottom right corner (**Write a note**, メモを書く). The
   pen is hidden while a timer is held or running.
4. Point at a part of the screen: it lights up with its name. On a phone,
   press it. Click or tap to pick it, or drag to pick an area. Dialogs work
   too (the pen moves into an open dialog).
5. Write the comment and press **Save** (or Cmd/Ctrl+Enter). Saving ends the
   choosing; the pen shows a check for a moment. **Cancel**, Esc and the pen
   again end it without saving.

While choosing, the page does not scroll and its own buttons, keys and
timers are held back. **Inquiries** (`/inquiries`), below **Developer notes**,
lists what people sent with the contact form (see `support.md`). **Developer notes** (`/dev-notes`) lists the notes,
**Open** or **Done**, newest first (the latest 50), with **Mark done** and
**Reopen**. The notes are shared: every developer sees every developer's
notes, each with its writer's short name (the email address's part before
the @), and may mark any of them done or open again; a note done says who
marked it done and when (see [Shared notes](#shared-notes)). A screenshot
opens at full size when tapped. Under a note are the
replies saying what was done about it (see [Replies](#replies)), and a note
with replies shows their number beside its comment.

## Times shown scaled

For screenshots, developer mode can show recognition and execution each at
its own percent, 50 to 150 (steps of 5, 100 at first): the admin console's **Times
shown at** row, with a **Recog** and an **Exec** slider, there while
developer mode is on. The choice is kept on this device only
(`cfop:dev-time-scale:v1` as `{ recog, exec }`, never the account; the one
`{ percent }` kept before reads as both), and off it is ignored: times show
as measured.

The records never change. Every time the app writes goes through
`lib/shown-time.ts` (`shownMs`, `formatTps`, ...) and the solve-stats and
stats formatters built on it, which scale every time by Exec's percent:

- **A cube solve** is shown from a copy of its record whose turns put each
  stage's recognition (the time from the stage before's last turn to its
  first) at Recog's percent over Exec's (`solve/shown-solve.ts`), so through
  the formatters a stage's Recog is at Recog's percent, its Exec at Exec's
  and its Time is the two added. The solve's time is its stages' sum, and
  the recognition's share, TPS, averages, Stats and the replay (its pace the
  speed over Exec's scale, the pause before each stage stretched with it)
  follow. `useSolves` and `SolveResult` give the screens these copies; the
  Stats page reads its facts from the records measured and stretches them
  the same way (`shownFacts`).
- **A practice attempt**: its time (the first move to the last) and its
  timeline at Exec's percent, its recognition at Recog's (the formatters'
  `recog` option, also the recognition counting before the first move).
- **A time not split in two** (a solve timed by hand, practice without
  recognition, a +2's whole time) at Exec's percent.
- **The timer while it runs**: practice's is execution; a cube's solve
  reads its stages from the turns so far as its record will
  (`runningShownMs`), so at its last turn it shows the result's time. A
  solve timed by hand runs at Exec's. One read a layer at a time (LBL, M2L)
  splits its first two layers only once they are done, so its clock can
  move by the difference as the result shows; so does a Roux solve's, read
  as Roux from the end of its corners on.

The inspection and the dates are not scaled. The share image is drawn from
a payload made from the solve shown and scaled on the device
(`share-image/shown.ts`). Shared links and posts to X give the times as
shown too: a solve's or a practice attempt's link is written from a copy
with the shown times put into it (`solve/shown-link.ts`: the turns' times,
each stage's recognition, the time; the inspection as measured), in the
link's usual format, so the page it opens reads its stages, the
recognition's share, TPS and replay as the screen showed them, and the
link's card, drawn from the link, follows. The post's time is the link's.
A gap between opposite faces that scaling would carry across the slice
window (60 ms) keeps its measured length, so the moves read as measured. At
100 / 100, or with developer mode off, the link is the measured one, byte
for byte. The link's page (`/s`) always shows its times as they are,
whatever the viewer's setting. A penalty or a star saves the record
measured (`withPenalty`, `withFavorite`). The scales are 1 on the
server and until `DevMode` sets them after hydration; `useT` follows them,
so screens render again when they change.

## Sample data

To see the app as another kind of user does, developer mode can show made-up
records in place of the real ones: the admin console's **Sample data**
(見本のデータ) row, there while developer mode is on, with **None** and **No
smart cube** (スマートキューブなし). The choice is kept on this device only
(`cfop:dev-sample-data:v1`, never the account) and ignored with developer
mode off or for an account that is not a developer's.

The same choice is on the screens that show it, beside the page's title
(`SampleSwitch`, developer mode only): an outlined icon while the real
records are shown, filled and named **Sample** (見本) while a sample is, so it
is the mark too. A press opens the choices, and the screen changes in place.
The console and the screens read one setting (`useSampleChoice`), so they
always agree. Not on a real solve's page, which has no sample.

**No smart cube** is someone who has practised for about seven months timing
by hand: some 670 Full Solves from around 45 s down to around 22 s, on uneven
days with two breaks, a few +2 and DNF, no turns, and algorithm practice by
day for the Activity panel (`lib/dev-mode/samples/no-cube.ts`). Every load
gives the same solves with the same ids (a fixed seed), so a sample record's
URL survives a reload; the dates are counted back from today, the last
session always yesterday's. The scrambles are the app's own, made once by
`scripts/sample-scrambles.mts`.

- It is shown on `/stats`, the pages of its cases, Full Solve's records and a
  sample record's page (`usePastSolves`). Every other screen, other kinds of solve and a real
  solve's page keep the real records; solving, its results and their
  evaluation too, so a solve made meanwhile is saved as usual and is in the
  list once the sample is off.
- The real records are never touched: the sample is made in memory and never
  saved or sent. A sample record's star and Delete are off, and
  `saveSolve` / `deleteSolve` turn away its id (`sample-…`).
- A sample record's page has no real one to change to: once the sample is off
  (from the page, the console or a step back to it), it is replaced by the
  records, so going back never ends on an empty page.
- Its code and scrambles are loaded only once a sample is chosen
  (`lib/dev-mode/sample-data.ts`).
- Until the database has said whether the account is a developer's, those
  screens show their loader while a sample is chosen, so neither set of
  records flashes.

Another sample is a value in `SAMPLE_DATA` (`dev-mode-settings.ts`), its
maker in `sample-data.ts`, and its label in `useSampleChoice.ts`
(`sampleData.*`, translated in every language); the console and the screens
list it by themselves.

Checked in CI by `scripts/verify-sample-data.mts` (the records) and
`scripts/verify-sample-data-browser.mts` (the screens, with a stand-in
Supabase).

## Reset everything

`lib/dev-mode/reset-everything.ts`, after a confirmation dialog, then the top
page loads again as for someone visiting for the first time, signed out.
Nothing is kept.

- Signed in, first, in the account: its solves are deleted (the
  `solves` table, read by id and deleted through `delete_solves` 500 at a
  time; `deleteAccountSolves` in `solve-store.ts` stops sending solves first
  and waits for a save on its way), then its document (settings, algorithms
  and stars, practice records) is emptied and saved (`clearAccountData` in
  `persistence.ts`), then it is signed out on this device (`scope: 'local'`).
  If the account could not be emptied, nothing on the device is deleted,
  the account stays signed in and the dialog says so; trying again finishes
  it. The account itself, developer notes and the `dev_users` row stay.
- Then on this device: localStorage keys starting `pll-app:`, `cfop:`,
  `gan-i4-spike:` or `sb-` (settings, algorithms and stars, practice records,
  the display hint, the smart cube's settings, practice options, developer
  mode `cfop:dev-mode:v1`, solves not yet sent `cfop:solve-outbox:v1`, the
  import choice `cfop:solve-import:v1`, Supabase's session), sessionStorage,
  the IndexedDB databases `cfop-solves`, `cfop-smart-cube` and
  `gan-i4-spike`, the service worker and its caches, and in the iOS app the
  Preferences (guest data; the Keychain session goes with the sign-out).

Every IndexedDB connection closes itself when its database is deleted
(`onversionchange`); add the same to a new database and list it here.

## Help texts

Every (i) in the app shows one help text, listed by id in
`src/i18n/help.ts` (the screen and component it sits in) with its text as
the message `help.<id>` in `src/i18n/messages.en.ts` and each language's
`messages.*.ts`. The types
keep the two in step, so no (i) is left out of the list. A text may use
`**bold**`, `` `code` `` and lines starting `- ` for a list
(`src/lib/help-markup.ts`; no HTML).

**Help texts** (`/help-texts`, below **Developer notes** in the admin console)
shows them all, grouped by screen, in every language as the bubble
draws them, with their source under **Source**. **Request a change** opens a
box for what to change; **Save** stores it as a developer note (page
`/help-texts`, no screenshot) and passes it to the webhook like any other.
Its `target` has `kind: "help"` and `help`:

```json
{ "key": "help.practice.settings.auf", "file": "src/i18n/messages.en.ts",
  "screen": "Practice settings", "ui": "PracticeSettingsForm SettingRow (AUF)",
  "en": "…text when the note was written…", "ja": "…" }
```

To act on one, change `help.key` in `file` and in every other language's file. The notes list
names the note by that key.

## Component catalog

**Components** (`/components`, コンポーネントカタログ, below **Help texts** in
the admin console) shows the app's own parts with sample data, so that a
request can say which part it means. Each has a Japanese name and the code's,
one line on what it is for, its variants and states side by side, the rule it
follows and the screens it is on. A name copies as
`ボタン「主」（buttonClass / primary）`; `/components#button` and
`/components#button.primary` lead to it. The search takes both names.

- `components/catalog/parts.ts` is the list: names, variants, files, screens,
  and `NOT_SHOWN`, the shared components without an entry and why. The
  specimens are in the file of their group beside it, and the types want one
  for every variant.
- A new or changed shared part gets its entry in the same commit
  (`scripts/verify-catalog.mts`, in CI). A part that has to come out of its
  screen to be shown is moved as it is.
- A specimen saves nothing and leads nowhere: its state is its own, a link in
  it is held back, and `Still` holds back everything of one bound to a store.
- One 3D cube, header or phone-width frame is live at a time, from a press.
  **Phone width** (a wide window only) is this page in a frame of 390 px with
  that part alone, so the app's own media queries choose what is drawn.
- **Light** / **Dark** is for the page alone; the app's setting stays.
- The page's code loads for a developer only, and its layout is in a
  `<style>` of its own: a class only it used would be in the style sheet
  every visitor fetches.

A note written there carries `catalog` in its `target`: the specimen picked,
those an area touches, or the one that opened the dialog picked (an open
menu lies over the pen's layer here as on every screen, so the note goes on
its button):

```json
[{ "name": "ボタン「主」（buttonClass / primary）", "file": "src/components/ui.tsx" }]
```

## What a note keeps

| Column | Content |
| --- | --- |
| `id` | Made by the app (a retried save is not saved twice). |
| `user_id`, `created_at` | The writer, from the verified JWT, and when. |
| `page` | Path and query, e.g. `/pll/random`. |
| `viewport` | `{"width", "height", "devicePixelRatio"}` in CSS pixels. |
| `theme`, `locale` | `light` / `dark`, `en` / `ja`. |
| `app_version` | The commit the app was built from (`VERCEL_GIT_COMMIT_SHA`, else `git rev-parse HEAD`; `-dev` under `next dev`). |
| `platform` | `web`, `ios` or `android` (Android's once [its migration](#notes-from-the-android-app) is run). |
| `target` | What was picked; see below. |
| `comment` | 1 to 4000 characters. |
| `screenshot` | A JPEG data URL, at most 400,000 characters (about 290 KiB); the app aims for 250,000. Null when it could not be drawn. |
| `has_screenshot` | Generated from `screenshot`, so lists can leave the image out. |
| `status`, `resolved_at` | `open` or `done`, and when it was marked done. |
| `resolved_by` | Who marked it done; null while open, for notes done before the shared notes' migration, and once that account is deleted. |

`target`:

```json
{
  "kind": "element",
  "rect": { "x": 792, "y": 254, "width": 279, "height": 160 },
  "scroll": { "x": 0, "y": 0 },
  "part": {
    "ui": "LandingPage.entry", "tag": "a", "id": null, "role": null, "label": null,
    "text": "PLL", "className": "flex h-32 …",
    "selector": "[data-ui=\"LandingPage.entry\"]",
    "rect": { "x": 792, "y": 254, "width": 279, "height": 160 }
  },
  "path": ["Panel#algorithms", "LandingPage", "AppMain"],
  "shot": {
    "result": "ok", "holder": "LandingPage", "holderSize": [370, 1066],
    "drawn": { "x": 248, "y": 196, "width": 138, "height": 160 },
    "scale": 2, "attempts": 1, "svgChars": 1640394, "ms": 202
  }
}
```

`kind` is `element` (a part picked) or `area` (dragged). `context` is the
screen's state when the part was picked (`lib/dev-mode/diagnostics.ts`), at
most 9,000 characters (`cut: true` when shortened): `screen`, what the
screens registered (`practice`: the practice, scope, mode, trainer state,
screen, setup, holding, the case with its AUF and setup, the virtual or
guided cube; `smartCube`: status, problem, device, model, firmware,
battery, whether its state is known, the latest gyro report and the last 12
turns), `players`, every cubing.js player on the page with its mark, size
and whether it shows its cube (`lib/player-watch.ts`), and `events`, the
latest 10 events kept in developer mode (see [Events](#events)). `rect` is in window
CSS pixels. `part` is the part picked, widened to the control or drawing it
belongs to (a button, a link, an SVG), or for an area the smallest element
holding all of it. `ui` is its `data-ui` mark, `text` the start of its text,
`selector` the way down from the nearest marked part. `path` lists the marks
around it, nearest first, with the element's id when it has one. An area also
has `inside`: the marked parts it overlaps (`{"ui", "text"}`).

`shot` says how the screenshot went (see below): `result` (`ok`, `blank`,
`failed` or `timeout`), the element copied (`holder`, `holderSize`), the part
of the window drawn (`drawn`), `scale`, `attempts`, the copy's size in
characters (`svgChars`), `ms` and any `error`.

The screenshot shows the part with a margin of 16 px and a blue outline, or
the area. It is drawn from the DOM, not from the screen, so nothing asks for
permission: modern-screenshot copies the smallest element holding it into an
SVG (`foreignObject`), and only that part of the SVG is drawn, at most
1200 px a side. The element copied is at most 1.5 windows tall and never above
a fixed or sticky one (the header, a dialog); the margin is cut where it ends.
Only standard CSS properties are copied: Tailwind's custom properties, which
every element inherits, more than doubled the copy. A draw that comes out one
colour is drawn again after a pause (Safari may draw such an SVG before laying
it out); if it stays one colour, or drawing fails or takes over 14 seconds, the
note is saved without a screenshot and `shot` says why. cubing.js players draw
inside closed shadow roots, so they are drawn separately and put in place: a
2D view from its SVG, a 3D one from its canvas, drawn once more to be read
(the player's own screenshot makes a cube without the app's look, all black).

The copy is moved to the area drawn by a margin inside the SVG, never by a
`viewBox`: WebKit draws whatever has a layer of its own (`relative`, `sticky`,
`opacity`, `transform`, so every button) as if there were none, and until
2026-12-30 the pictures of iPhones and Safari showed those elsewhere or left
them out, more so the further the part was from its panel's corner.

Where the part is, is measured as it is chosen; the comment's box is drawn
first and the page copied right after, as that takes up to half a second on a
phone. The keyboard cannot change the picture: a copy does not depend on how
far the page is scrolled. It does move the page, and Safari may leave it there
when it goes, so the page is put back where it was (`lib/dev-mode/hold-page.ts`)
and the outline follows its part. `scripts/verify-dev-note-picture.mts` (in CI)
compares pictures with the page in Chromium and WebKit, a keyboard coming and
going in between.

The first version drew the whole element (on a phone usually the page's main
column, since the margin reaches the screen's edge) and then cut the area
from it. On iPhones every screenshot came out one colour: the copy was never
drawn and only the background filled the canvas. Headless WebKit, Chromium
and the iOS Simulator drew the same copies, so the cause could not be seen
locally; the size of what was drawn and Safari's late layout are the known
causes of this, and both are avoided now. If it happens again, `shot` shows
which step gave out.

## Events

Some fixes happen without a word to the person using the app. In developer
mode each is kept as an event: in the console (`[diagnostic]`) and the last
30 in localStorage (`cfop:diagnostics:v1`, removed by Reset everything), so
a note written later, even after a reload, carries the latest ten
(`noteDiagnostic` in `lib/dev-mode/diagnostics.ts`). Out of developer mode
nothing is kept.

- `cube-redrawn`: a cube that should be on screen stayed empty (an empty or
  detached canvas, a lost WebGL context, a 2D view with no drawing, a player
  that never started), so its component made it again
  (`lib/player-watch.ts`, `hooks/usePlayerWatch.ts`: `VirtualCube`,
  `LastLayerPlayer`, `F2L3DPlayer` but the F2L grid's cards). The `detail`
  says which component, why, which attempt it was and what it showed. After
  three, `cube-still-blank` is kept instead and the cube is left, or drawn
  flat where WebGL lost its drawing; later cubes on that page are then flat
  from the start (`lib/webgl-fallback.ts`).
- `scramble-worker-restarted`: the scramble worker did not answer in time
  and a new one was started (see `solve.md`, Scrambles).

## Marks

Parts carry `data-ui` with their component's name, so a mark can be searched
for in `src/`: the shared controls in `components/ui.tsx` (`Segmented`,
`Select`, `Switch`, `SettingsGroup`, `SettingRow`), the app frame (`AppHeader`,
`AppMain`, `AppFooter`, `HeaderTitle`, `AppModal`, `TitleBar`) and each
screen's main blocks (`PllGrid`, `PllGrid.case`, `AlgorithmRow`,
`SolveFrame`, `ScrambleHead`, `StatusLine`, `SolveRecords`, `AccountPanel`,
...). A part of a component is `Component.part`. Add a mark to a new screen's
main blocks the same way.

## Webhook

After a save the app posts `{"id": "<note id>"}` with the account's access
token to `POST /api/dev-note` (`src/app/api/dev-note/route.web.ts`, handler in
`src/lib/dev-mode/dev-note-webhook.ts`). The apps call
`https://cfop.app/api/dev-note`; the route answers CORS for their origins
(`lib/app-origins.ts`). The route is left out of the iOS static export.

The route:

1. does nothing and answers `200 {"ok":true,"sent":false}` when
   `DEV_NOTE_WEBHOOK_URL` is not set (the note is saved either way);
2. checks the token with Supabase Auth (`/auth/v1/user`), then that the
   account is a developer (`is_developer()`), then reads the note back as that
   account and passes it on only when that account wrote it (row-level
   security lets every developer read every note);
3. posts the note to `DEV_NOTE_WEBHOOK_URL`, with
   `Authorization: Bearer <DEV_NOTE_WEBHOOK_SECRET>` when that is set, and
   answers `200 {"ok":true,"sent":true}`, or `502` when the webhook fails.

Refusals: `400` (no note id), `401` (no or invalid token), `403` (not a
developer), `404` (no such note of this account), `413` (body over 1 KiB).
The app only logs a failure to the console; the note stays saved.

Vercel environment variables (Production), server-only, never `NEXT_PUBLIC_`:

| Name | Value |
| --- | --- |
| `DEV_NOTE_WEBHOOK_URL` | The webhook's URL. |
| `DEV_NOTE_WEBHOOK_SECRET` | Optional; sent as a bearer token. |

They take effect on the next deployment. The route also uses the two public
Supabase variables already set.

What the webhook receives (`Content-Type: application/json`):

```json
{
  "type": "dev_note",
  "note": {
    "id": "4c71a757-d3fa-48db-a916-01c6030071af",
    "user_id": "…",
    "created_at": "2026-11-28T03:34:46.125Z",
    "status": "open",
    "page": "/pll/random",
    "url": "https://cfop.app/pll/random",
    "viewport": { "width": 1280, "height": 800, "devicePixelRatio": 2 },
    "theme": "light",
    "locale": "ja",
    "app_version": "2927b94afad765b0941ed05d400fccc2020efe2c",
    "platform": "web",
    "target": { "kind": "element", "…": "as above" },
    "comment": "…",
    "screenshot": "data:image/jpeg;base64,…"
  }
}
```

`screenshot` is the stored JPEG data URL (or null), so the body stays under
about 420 KB.

## Replies

When a note has been dealt with, the developers' bot (Cube Coach) leaves a
reply under it saying what was done, and more replies for any further fix.
The bot reads the notes with a read-only connection and cannot write to the
database, so it writes replies through one function, `reply_dev_note(p_token,
p_note_id, p_body)`, which anyone may call with the app's public key but
which needs a token. The token is the only secret: it is kept in the macOS
Keychain of the Mac the bot runs on, and the database holds only its SHA-256
hash.

```sh
node <repository>/scripts/reply-dev-note.mjs <note id> <file with the reply>
node <repository>/scripts/reply-dev-note.mjs <note id> -          # the reply on stdin
node <repository>/scripts/reply-dev-note.mjs --json <note id> <file>  # one JSON line out
```

It reads the token from the Keychain item with service `cfop-dev-note-reply`
and account `cube-coach` (never from a file or the command line, and never
prints it), and the Supabase URL and public key from the app's own settings:
`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the
environment, else in the repository's `.env.local` or `.env`. It prints
`Replied to note <id> (reply <id>).` and exits 0, or says why not and exits 1
(refused: a wrong token, no such note, too many replies, the migration not
applied) or 2 (wrong use, no token in the Keychain, no settings). With
`--json` it prints `{"ok":true,"noteId","replyId"}` or
`{"ok":false,"status","code","message","hint"}`.

It replies to any developer's note: `reply_dev_note()` checks only that the
note exists, not who wrote it. Replies are plain text, up to 4000 characters, shown oldest first with their
author (the token's, `Cube Coach`) and time. Limits: 10 replies a minute per
token and 100 per note.

### Replies in the database

The migration is
[`20261129000000_dev_note_replies.sql`](../supabase/migrations/20261129000000_dev_note_replies.sql),
on top of the notes'. It adds `dev_reply_tokens` (token hashes),
`dev_note_replies` and `reply_dev_note()`. Until it runs, the page shows no
replies and the script says the function is missing; nothing else changes.

To apply it, run the whole file once in **SQL Editor**, then add the token's
hash (the script's maintainer gives it; the token itself is never shared):

```sql
insert into public.dev_reply_tokens (token_hash) values ('<sha-256 hash of the token, 64 hex digits>');
```

A new token is made and stored on the bot's Mac, and its hash taken, with:

```sh
TOKEN=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64url"))')
security add-generic-password -U -s cfop-dev-note-reply -a cube-coach -w "$TOKEN"
printf '%s' "$TOKEN" | shasum -a 256 | cut -d' ' -f1; unset TOKEN
```

To replace a token, add the new hash and delete the old row; the replies it
wrote stay. How it is guarded:

- `dev_reply_tokens`: row-level security on, no policies, no grants; only the
  SQL Editor reads or changes it.
- `dev_note_replies`: clients may only select the reply's id, note, body,
  author and time, and the policy returns the replies to the developer's own
  notes. Nobody inserts, changes or deletes them directly. The grant is by
  column, so `has_table_privilege('authenticated', 'public.dev_note_replies',
  'SELECT')` is false; check `has_column_privilege(..., 'body', 'SELECT')`
  (true) and `(..., 'token_hash', 'SELECT')` (false) instead.
  [`20261130000000_dev_note_replies_columns.sql`](../supabase/migrations/20261130000000_dev_note_replies_columns.sql)
  takes back a table-wide select granted by hand and grants the columns again.
- `reply_dev_note()`: security definer, callable by `anon` and
  `authenticated`. A token that is not 32 to 256 characters or whose hash is
  not stored is refused (`PT403`, HTTP 403) before anything else is looked
  at; then an empty or over-long reply (`22023`), an unknown note (`PT404`)
  and the limits (`PT429`, HTTP 429).
- Deleting a note deletes its replies.

To undo it (this deletes every reply):

```sql
drop function public.reply_dev_note(text, uuid, text);
drop table public.dev_note_replies;
drop table public.dev_reply_tokens;
```

## Database

The migration is
[`20261128000000_dev_notes.sql`](../supabase/migrations/20261128000000_dev_notes.sql).
It adds `dev_users`, `dev_notes`, `is_developer()`, `save_dev_note()` and
`set_dev_note_status()`, and does not touch `account_data` or `solves`. It is
applied to `cfop-trainer` (the notes are in use). Without it, the app asks
`is_developer()`, gets "not found" and shows no developer mode; nothing else
changes.

To apply it, open **SQL Editor** in Supabase Studio for `cfop-trainer`, paste
the whole file and run it once. Then register a developer (fill in the
account's email address):

```sql
insert into public.dev_users (user_id)
select id from auth.users where email = '';
```

Check with `select * from public.dev_users;`. Sign out and in again (or
reload) for the app to ask again. To take someone off, delete their row.

How it is guarded, as for `account_data` and `solves`:

- `dev_users`: row-level security on, no policies, no grants. Clients cannot
  read or change it; only the SQL Editor (or the service role) can.
- `is_developer()`: security definer, answers for the signed-in account only.
- `dev_notes`: clients may only select, and the policy returns a developer's
  own rows (every developer's after the shared notes' migration below).
  Writes go through `save_dev_note()` and `set_dev_note_status()`
  (security definer), which take the owner from the JWT, refuse accounts not
  in `dev_users` (`42501`) and check every field; the table's checks bound
  each column, including the screenshot's size and kind.
- Deleting an account deletes its notes and its `dev_users` row.

## Notes from the Android app

The migration is
[`20261229000000_dev_notes_android.sql`](../supabase/migrations/20261229000000_dev_notes_android.sql),
**not applied yet**. It lets `dev_notes.platform` be `android` and changes
nothing else. Without it, saving a note in the Android app fails with the
app's "could not be saved"; the website and the iOS app are not affected. It
goes in as the others do: the whole file, once, in **SQL Editor**.

To undo it (after deleting the notes from Android, or it is refused):

```sql
alter table public.dev_notes drop constraint dev_notes_platform_check;
alter table public.dev_notes add constraint dev_notes_platform_check check (platform in ('web', 'ios'));
```

## Shared notes

The migration is
[`20261203000000_dev_notes_shared.sql`](../supabase/migrations/20261203000000_dev_notes_shared.sql),
on top of the notes' and the replies'. It lets every developer read every
note and its replies, and mark any note done or open again:

- `dev_notes`: the select policy is now `is_developer()` alone (it was the
  writer's own rows); writing is unchanged, through `save_dev_note()` in the
  writer's own name. A new column `resolved_by` keeps who marked a note done,
  and an index `(status, created_at desc)` serves the list.
- `dev_note_replies`: the select policy is `is_developer()` alone.
- `set_dev_note_status()`: any note, by a developer; sets `resolved_by`
  (kept when a note done is marked done again, cleared when reopened).
- `dev_note_people()`: security definer; to a developer, the short name
  (`split_part(email, '@', 1)`) of each account that is a developer or wrote
  or marked done a note; to anyone else, nothing. `auth.users` stays
  unreadable.

Accounts not in `dev_users` and guests still read and change nothing. The
app works either side of it: before, the list shows the account's own notes
without names (it asks again without `resolved_by` and takes no names when
`dev_note_people()` is missing); after, every developer's.

To apply it, open **SQL Editor** in Supabase Studio for `cfop-trainer`, paste
the whole file and run it once (running it again is harmless). Then check:

```sql
-- The policies: "Developers read all notes" and "Developers read all replies".
select tablename, policyname, qual from pg_policies
where tablename in ('dev_notes', 'dev_note_replies');
-- The column and the function exist.
select column_name from information_schema.columns
where table_name = 'dev_notes' and column_name = 'resolved_by';
select has_function_privilege('authenticated', 'public.dev_note_people()', 'EXECUTE'),
       has_function_privilege('anon', 'public.dev_note_people()', 'EXECUTE');  -- true, false
-- Every note, with its writer (run in the SQL Editor, which reads as an admin).
select n.created_at, split_part(u.email, '@', 1) as writer, n.status, left(n.comment, 40)
from public.dev_notes n join auth.users u on u.id = n.user_id
order by n.created_at desc limit 10;
```

Then reload **Developer notes** in the app: each note shows its writer, and
another developer's notes are listed.

To undo it (notes stay; each developer sees only their own again):

```sql
drop function public.dev_note_people();
drop policy "Developers read all notes" on public.dev_notes;
create policy "Developers read own notes" on public.dev_notes
  for select to authenticated using ((select auth.uid()) = user_id and (select public.is_developer()));
drop policy "Developers read all replies" on public.dev_note_replies;
create policy "Developers read replies to own notes" on public.dev_note_replies
  for select to authenticated using (
    (select public.is_developer())
    and exists (select 1 from public.dev_notes as note where note.id = dev_note_replies.note_id and note.user_id = (select auth.uid()))
  );
-- Then run set_dev_note_status from 20261128000000_dev_notes.sql again, and:
drop index public.dev_notes_by_status;
alter table public.dev_notes drop column resolved_by;
```

To undo it (this deletes every note):

```sql
drop function public.set_dev_note_status(uuid, text, uuid);
drop function public.save_dev_note(jsonb, uuid);
drop table public.dev_notes;
drop function public.is_developer();
drop table public.dev_users;
```

## Checks

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-catalog.mts
node --import ./scripts/register-src-alias.mjs scripts/verify-catalog-browser.mts [base URL] [--engine chromium|webkit]
```

The first (no browser, under a second) fails when a shared component or an
export of `ui.tsx` is neither in the catalog nor among its exceptions, and
when an entry names something that is gone. The second wants a build with a
stand-in Supabase (see its header): who gets the page, every variant drawn,
every control pressed with nothing saved or sent, the search, addresses and
copied names, one live thing at a time, a note's names, and 320 px. CI runs
both.

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-shown-time.mts
```

The setting's two percents (the one kept before read as both), the
formatters at Recog alone, Exec alone and both, the seed's cube solves shown
(each stage's Recog and Exec at their percents, Time their sum, the solve's
time the stages', the ring's %, TPS, Stats' facts, the share payload, and the
running clock reading the result's time at the last turn), a hand solve at
Exec's, the inspection kept as measured, links (a solve's and a practice
attempt's) made at 60 / 90 reading back as the screen shows them and at 100 /
100 the measured link's bytes, a
penalty saving the record measured, and the components read for a time or TPS
written with a bare `.toFixed` (CI runs it).
`scripts/verify-shown-time-browser.mts` checks the screens themselves against
a build with a stand-in Supabase (see its header): records, a solve, Stats, a
case's times and one of them and a shared practice attempt at 80 / 80 and
120 / 120 against 100 / 100, then Recog 60 / 100, Recog 100 / Exec 90 and
60 / 90 (each column at its percent, Time the sum, the records' rows), the
one percent kept before, developer mode off, Share, and both replays'
length.

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-dev-notes.mts
```

It drives the webhook route with fixtures: the token, the developer check,
the note read back, the post and its secret, no webhook variable, refusals
before anything is asked, webhook failures and CORS for the iOS app.

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-dev-note-replies.mts
```

It checks the replies' order on the page and `scripts/reply-dev-note.mjs`
with fixtures (never the Keychain or Supabase): the settings from the
environment, `.env.local` and `.env`, the Keychain call, the reply's bounds,
the RPC request (the public key in `apikey`, the token only in the body),
each refusal and its hint without the token, an unreachable server, and wrong
use refused before the Keychain is read.

The migration was checked in PGlite with stand-ins for Supabase's auth schema
and roles: developers save and read only their own notes, others cannot save
or read, a retried save is saved once, every field's bounds, done and reopen,
removal from `dev_users`, and the cascade on account deletion. The replies'
migration likewise: the right token writes with the public key, a wrong,
short or missing one writes nothing, nobody reads the tokens or writes the
replies directly, each developer reads only the replies to their own notes,
the limits, and a replaced token keeps its replies. The shared notes'
migration likewise, with two developers and one other account, before and
after it (and run twice): each developer lists, opens the screenshot of and
reads the replies to the other's notes, marks them done and reopens them
(who and when kept, cleared on reopen); the other account and guests read,
write and change nothing and get no names; nobody saves in another's name,
overwrites another's note or changes a note directly; the bot's
`reply_dev_note()` replies to either developer's note; a developer taken off
`dev_users` sees nothing; deleting an account clears `resolved_by` on
others' notes. The screens
were checked against a local stand-in for Auth and PostgREST running the same
migrations in PGlite, with a local webhook receiver.
