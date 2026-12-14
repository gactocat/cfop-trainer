# Reports

The admin console (`/console`, developers only) has a Reports row. It opens
the analytics reports that Cube Coach writes every day, and the pages where
it measures what each released feature did. Developers can reply to a day's
proposals and to a feature from there. Cube Coach reads the replies on its
next run.

Reports and replies live in the private repository `gactocat/cfop-reports`,
not in this public one. The app reads and writes that repository only on the
server, in `/api/reports`. Neither the GitHub token nor a URL of the
repository's contents reaches a browser.

## Screens

- `/reports`: two tabs. Daily lists each day's report, newest first, with
  its one-line summary. Features (`?tab=features`) lists the features, open
  ones first and closed ones under them. Each row shows the title, release
  date, verdict (measuring, effective, no change, inconclusive) and one-line
  summary.
- `/reports/day?date=YYYY-MM-DD`: one day. It has previous and next day
  buttons, the summary, and links to the features that day's report looked
  at. Under those come the report's HTML and each proposal with its replies
  and a reply box.
- `/reports/feature?slug=<slug>`: one feature's HTML page, with its replies
  and a reply box under it.

The HTML is shown in an iframe with `sandbox="allow-scripts allow-popups
allow-popups-to-escape-sandbox"` and without `allow-same-origin`. Its scripts
run in an opaque origin, so they cannot reach the page, its storage or the
account. The app adds a `<base target="_blank">`, so links open in a new tab,
and a small script that posts the document's height to the page, so the frame
grows to fit and does not scroll on its own.

The pages are `page.web.tsx` and the route is `route.web.ts`, so the iOS
static export has neither. The console row is hidden in the iOS app
(`NEXT_PUBLIC_NATIVE_APP`). The app does not open the website for it.

## The repository's layout

Cube Coach writes:

- `reports/YYYY-MM-DD.html`: one day's report. A standalone HTML file: inline
  CSS, no external loads, and at most a small script.
- `reports/YYYY-MM-DD.json`:

  ```json
  {"date":"YYYY-MM-DD","generated_at":"ISO","summary":"one line",
   "proposals":[{"id":"YYYY-MM-DD-p1","title":"one line"}],
   "features":["<slug>"]}
  ```

  A proposal's id starts with the day's date. `features` is optional and
  names the features the day looked at. Only slugs with a `features/<slug>.json`
  are linked.
- `features/<slug>.html`: one feature's effect page. It covers the release
  date, the aim and the figures watched, the baseline before release, the
  trend, the verdict and the next step. It is standalone, like a report.
- `features/<slug>.json`:

  ```json
  {"slug":"<slug>","title":"…","released":"YYYY-MM-DD",
   "status":"measuring|effective|no_change|inconclusive","closed":false,
   "summary":"one line","updated_at":"ISO"}
  ```

  A slug uses letters, digits, `-` and `_`, up to 64 characters.

The app writes one file per reply:

- `replies/<target id>/<time>.json`, where the target id is a proposal's id
  (`YYYY-MM-DD-pN`) or `feature-<slug>`:

  ```json
  {"target_id":"2026-12-14-p1","kind":"proposal","body":"…","created_at":"2026-12-15T09:30:00.123Z"}
  ```

  `kind` is `proposal` or `feature`. The file name is `created_at` with each
  `:` written as `-` (`2026-12-15T09-30-00.123Z.json`), so the repository
  checks out on any system. A body is trimmed and holds 1 to 2000 characters.
  It never carries an email address or an account ID. The commit message is
  `reply: <target id>`.

The server reads the default branch's tree in one request
(`git/trees/HEAD?recursive=1`) and reads files through the contents API
(raw). The list shows the latest 120 days and each target's latest 100
replies.

## The route and who may use it

`/api/reports` (`src/app/api/reports/route.web.ts`,
`lib/reports/reports-handler.ts`):

| Request | Answer |
| --- | --- |
| `GET` | `{reports: [{date, summary}]}`, newest first |
| `GET ?date=YYYY-MM-DD` | `{report: {date, generated_at, summary, proposals: [{id, title, replies}], features: [{slug, title, status}], html, previous, next}}` |
| `GET ?features=1` | `{features: [{slug, title, released, status, closed, summary, updated_at}]}`, open first |
| `GET ?feature=<slug>` | `{feature: {…the same, html, replies}}` |
| `POST {target_id, body}` | `{reply: {body, created_at}, notified}` |

Every request carries the account's Supabase access token
(`Authorization: Bearer …`). The server checks it the same way
`/api/dev-note` does (`lib/dev-mode/developer-check.ts`). First it asks
Supabase Auth for the user, then it asks the database `is_developer()` as
that user. A request without a token, or with an invalid one, gets 401. Any
account that is not a developer gets 403. GitHub is never asked for them.
Pages also send anyone who is not a developer to the top page, as the other
developer screens do.

Before replying, the server checks that the target exists: the proposal must
be in its day's JSON, or the feature must have its JSON.

## Environment variables

Both are Production-only and Secret on Vercel:

- `REPORTS_GITHUB_TOKEN`: a fine-grained personal access token for
  `gactocat/cfop-reports` only, with Contents read and write and nothing else.
  Without it, every answer is `{ok: true, configured: false}`, and the screens
  say the reports are being set up. This answer comes only after the
  developer check.
- `REPORT_REPLY_WEBHOOK_URL`: Orca's automation URL. After a reply is
  written, the server POSTs to it:

  ```json
  {"type":"report_reply","target_id":"2026-12-14-p1","kind":"proposal","created_at":"2026-12-15T09:30:00.123Z"}
  ```

  The body is not sent: Cube Coach reads it from the repository. A failed or
  missing webhook does not fail the reply, and the answer's `notified` is
  false.

The repository is `gactocat/cfop-reports` (`REPORTS_REPOSITORY` in the
handler).

## Checking it

- `node --import ./scripts/register-src-alias.mjs scripts/verify-reports.mts`
  (in CI) runs the handler against a fake Supabase, a fake GitHub
  (`scripts/fakes/github-reports.mts`) and a fake webhook. It covers listing,
  days, features, replies to both kinds, the webhook's body, refused targets
  and bodies, and 401/403.
- To try the screens locally, start the stand-ins with
  `node scripts/fake-reports-server.mts` (port 54399). They provide a
  Supabase that treats every token as a developer's, a GitHub with two days
  and two features, and a webhook that prints what it receives. Then run:

  ```bash
  NEXT_PUBLIC_SUPABASE_URL=http://localhost:54399 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake \
  REPORTS_GITHUB_TOKEN=gh-token REPORTS_GITHUB_API=http://localhost:54399/gh \
  REPORT_REPLY_WEBHOOK_URL=http://localhost:54399/hook npm run dev
  ```

  Store a session for the fake account under `sb-localhost-auth-token` in
  localStorage (any access token works). `REPORTS_GITHUB_API` is read only
  outside production. `POST /__developer?on=0` on the stand-in makes the
  account a non-developer.
