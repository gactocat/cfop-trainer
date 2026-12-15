# Reports

The admin console (`/console`, developers only) has a Reports row. It opens
the analytics reports that Cube Coach writes every day, and a page for each
release: what changed, with screenshots, and for a larger release, how its
effect is measured.

Reports live in the private repository `gactocat/cfop-reports`, not in this
public one. The app only reads that repository, and only on the server, in
`/api/reports`. Neither the GitHub token nor a URL of the repository's
contents reaches a browser.

A developer comments on a report with a developer note (developer mode's
pen, `docs/dev-mode.md`), not in the report. Each block a note may be about
carries a `data-ui` mark with the id of what it is about. The note's `path`
holds it, and the screen's note context gives the titles behind the ids:

| Block | Mark in the note's path | Note context (`context.screen`) |
| --- | --- | --- |
| A proposal | `Reports.proposal#2026-12-14-p1` | `report.proposals: [{id, title}]` |
| A release on a day's report | `Reports.effect#effect-<slug>` (`effect-<n>` without a slug) | `report.effects: [{id, slug, title}]` |
| A release page and its blocks | `ReportRelease#release-<slug>` (around `Reports.releaseAbout`, `Reports.effectTrend`, ...) | `release: {id, slug, title, released}` |

## Screens

- `/reports`: two tabs. Daily lists each day's report, newest first, with
  its one-line summary. Releases (`?tab=releases`) lists the releases,
  newest first, under the day each came out. A row shows the title, the
  one-line summary and, for a release with an effect, its verdict.
- `/reports/day?date=YYYY-MM-DD`: one day, with previous and next day
  buttons, its date and summary. A version 2 report is drawn from its data,
  in this order: four tiles, trends, insights, visitors (the funnel and the
  breakdowns), figures, releases, proposals, and the notes folded at the
  foot.
- `/reports/release?slug=<slug>`: one release. Its sections, screenshots,
  links and commits, then its effect if it has one: aim, verdict, trend
  and log.

The screens use the app's panels and theme, and they fit any width. Charts
use one colour, the app's accent, over light grey. Each has one axis, and
the pointer (or a tap) shows a value. Every figure and difference carries
its unit (`58 人`, `+7 人`; a `%` figure's difference is in `pt`).

A difference from the day before or the 7-day average has an arrow (up,
down, or a bar for none) and a colour: green when it moved the better way,
red when the worse, grey within 5% of where it came from or for a figure
with `better: "none"`. The pointer over it shows the change in percent.

- A tile: the figure in large type, the differences from the day before and
  from the 7-day average (with the change in percent), and a line of its
  last 14 days.
- Trends: the main figures, one chart each, side by side (four across from
  1280 px). The last 14 days up to the report's (30 when the series goes
  back that far) on a date axis, values on a scale from 0, a day without
  data breaking the line. The day under the pointer is named above it.
- Figures: each row has bars for its last 14 days (the day itself in the
  accent), the value, and the differences. A `level: 1` row is indented
  under the row above it. The exact values are also in a folded table.
- The funnel: one band per step, as wide as its share of the first step.
- A breakdown: labelled bars, in the order given.
- A release's trend: the figure day by day, a dashed line down at the
  release day, and a faint dashed line across at the baseline, all named
  in a key under the chart.

A report or release page without `"version": 2` is shown as its HTML, in an
iframe with `sandbox="allow-scripts allow-popups
allow-popups-to-escape-sandbox"` and without `allow-same-origin`. Its scripts
run in an opaque origin, so they cannot reach the page, its storage or the
account. The app adds a `<base target="_blank">`, so links open in a new tab,
and a small script that posts the document's height to the page, so the frame
grows to fit. It also adds a margin and the app's theme. The theme comes as
CSS variables (`--background`, `--foreground`, `--card`, `--border`,
`--muted`, `--muted-foreground`, `--chart-1`) that a page's own CSS may read.

The pages are `page.web.tsx` and the route is `route.web.ts`, so the iOS
static export has neither. The console row is hidden in the iOS app
(`NEXT_PUBLIC_NATIVE_APP`). The app does not open the website for it.

## The repository's layout

Cube Coach writes every file. The app writes nothing.

### reports/YYYY-MM-DD.json, version 2

```json
{
  "version": 2, "date": "2026-12-14", "generated_at": "2026-12-15T08:34:00+09:00",
  "summary": "one line",
  "tiles": [
    {"label": "訪問者", "value": 62, "unit": "人", "better": "up", "prev": 58, "avg": 46.8,
     "series": [{"date": "2026-12-01", "value": 41}, {"date": "2026-12-14", "value": 62}]}
  ],
  "metrics": [
    {"label": "訪問者", "level": 0, "value": 62, "prev": 58, "avg": 46.8, "unit": "人", "chart": true, "series": [...]},
    {"label": "外からの訪問", "level": 0, "value": 74, "prev": 72, "avg": 56.7, "unit": "セッション", "series": [...]},
    {"label": "検索から", "level": 1, "value": 42, "prev": 33, "avg": 33.8, "unit": "セッション", "chart": true, "series": [...]},
    {"label": "エラー", "level": 0, "value": 4, "prev": 24, "avg": 19, "unit": "件", "better": "down", "series": [...]}
  ],
  "funnel": [{"label": "訪問者", "value": 62, "unit": "人"}, {"label": "ケースのページを開いた人", "value": 42, "unit": "人"}, {"label": "タイマーか練習を使った人", "value": 21, "unit": "人"}],
  "breakdowns": [{"title": "ブラウザーの言語", "unit": "人", "rows": [{"label": "英語", "value": 44}], "note": "optional"}],
  "insights": [{"title": "…", "body": "…"}],
  "effects": [{"slug": "search-metadata", "title": "…", "released": "2026-12-11", "metric": "…",
               "before": "…", "after": "…", "verdict": "inconclusive", "comment": "…"}],
  "proposals": [{"id": "2026-12-14-p1", "title": "…", "why": "…", "what": "…", "note": "optional, added later"}],
  "notes": ["How the figures are counted, one point each"]
}
```

- `unit`: what the figure counts (`人`, `回`, `件`, `セッション`, `%`), on
  every tile, metric, funnel step and breakdown, and not in the label. It
  is shown after the value and its differences (`%` with no space; a `%`
  figure's difference in `pt`). For a file without it, the app takes a
  unit in brackets at the end of the label (`訪問者 (人)`), then one the
  label's ending names (`…した人`, `…回数`), then the figure above's (a
  part); a breakdown takes the funnel's first step's.
- `better`: `up` (the default), `down` for a figure that is better lower
  (errors, failures, visits over within a second), or `none`. It sets the
  colour of the differences. Without it, a name with エラー, 失敗, 連打,
  離脱 or 直帰 counts as `down`, and a part takes the figure above's.
- `chart`: `true` on the tiles or metrics to draw in the trends, up to six,
  in order (visitors, visits from search, people who timed or practised,
  solves). Without any, the app picks those four by their names.
- `tiles`: four.
- `series`: the last 14 days up to the report's date (30 are drawn in the
  trends when given), oldest first. Leave out a day without data rather
  than writing 0. It is optional on every tile and metric.
- `metrics`: `level` 0 is a figure and 1 is a part of the figure above it.
  `prev` and `avg` may be `null`.
- `funnel`: the visitors' path, widest first.
- `breakdowns`: languages, countries, devices, days since the first visit,
  and so on. Rows go in the order to show.
- `effects`: `verdict` is `measuring`, `effective`, `no_change`,
  `inconclusive` or `working` (something that only has to run, such as a
  new measure). The card links to the release page when `releases/<slug>.json`
  exists.
- `proposals`: an id starts with the day's date.
- `notes`: shown folded at the foot.

Strings are cut to a sensible length and lists to a sensible count. An
entry with a wrong type is dropped.

### reports/YYYY-MM-DD.json without a version, and its .html

These are the older reports. The JSON has `date`, `generated_at`, `summary` and
`proposals` (`[{id, title}]`), and `reports/YYYY-MM-DD.html` is a
standalone page: inline CSS, no external loads, and at most a small script.
A version 2 report needs no HTML, and any HTML it has is not read.

### releases/<slug>.json, version 2

One file per release, small or large:

```json
{
  "version": 2, "slug": "search-metadata", "title": "…", "released": "2026-12-11",
  "size": "small|large", "summary": "one line",
  "sections": [{"heading": "optional", "body": "Text. Paragraphs are split by a blank line."}],
  "images": [{"path": "releases/search-metadata/a.png", "caption": "…", "alt": "…"}],
  "commits": ["8738bf7"],
  "links": [{"label": "PLL", "path": "/pll"}],
  "effect": {
    "status": "measuring|effective|no_change|inconclusive", "closed": false,
    "aim": "…", "metric": "the figure watched", "unit": "件",
    "series": [{"date": "2026-12-01", "value": 27}],
    "baseline": {"label": "出す前 (12-05〜12-09) の平均", "value": 31.2},
    "before": "…", "after": "…", "verdict_comment": "…", "next_step": "…",
    "log": [{"date": "2026-12-11", "text": "…"}]
  }
}
```

- A slug uses letters, digits, `-` and `_`, up to 64 characters.
- `images`: kept at `releases/<slug>/<name>.png` (or `.jpg`, `.jpeg` or
  `.webp`), up to 8 MB each. An image outside the release's own folder is
  dropped. The page shows it at a readable width, and a press shows it
  larger.
- `commits`: SHAs in this repository (`gactocat/cfop-trainer`), linked to
  GitHub.
- `links`: paths within cfop.app, starting with one `/`.
- `effect`: only for a larger release. Without it, the release is
  described and not measured. The chart's x axis runs from the first day of
  `series` (or the release day, if that is earlier) to the last. The
  release day comes from `released`.

A release file without `"version": 2` is shown by its
`releases/<slug>.html`, if it has one, as an older report is.

## The route and who may use it

`/api/reports` (`src/app/api/reports/route.web.ts`,
`lib/reports/reports-handler.ts`, `lib/reports/report-content.ts`) answers
`GET` only:

| Request | Answer |
| --- | --- |
| `GET` | `{reports: [{date, summary}]}`, newest first |
| `GET ?date=YYYY-MM-DD` | `{report: {date, generated_at, summary, proposals: [{id, title, text}], content, linked, html, previous, next}}`. `content` is the checked version 2 data or `null`. `linked` lists the effects' slugs that have a release page. `html` is set only without `content`. |
| `GET ?releases=1` | `{releases: [{slug, title, released, size, summary, status}]}`, newest first. `status` is the effect's, or `null`. |
| `GET ?release=<slug>` | `{release: {…the same, content, html}}` |
| `GET ?image=releases/<slug>/<name>.png` | the image's bytes, with its `Content-Type` and `Cache-Control: private, max-age=3600` |

Every request carries the account's Supabase access token
(`Authorization: Bearer …`). The server checks it the same way
`/api/dev-note` does (`lib/dev-mode/developer-check.ts`). First it asks
Supabase Auth for the user, then it asks the database `is_developer()` as
that user. A request without a token, or with an invalid one, gets 401. Any
account that is not a developer gets 403. GitHub is never asked for them.
Pages also send anyone who is not a developer to the top page, as the other
developer screens do. An image goes through the same check. The page reads
it with the token and shows it from a blob URL, because an `<img>` cannot
send the token.

The server reads the default branch's tree in one request
(`git/trees/HEAD?recursive=1`) and reads files through the contents API
(raw). The lists show the latest 120 days and 120 releases.

## Environment variables

- `REPORTS_GITHUB_TOKEN` (Production only, Secret on Vercel): a
  fine-grained personal access token for `gactocat/cfop-reports` only,
  with Contents read. Without it, every answer is
  `{ok: true, configured: false}`, and the screens say the reports are
  being set up. This answer comes only after the developer check.

`REPORT_REPLY_WEBHOOK_URL` is no longer used. Replies were removed, and
comments are developer notes, which have their own webhook.

## Checking it

- `node --import ./scripts/register-src-alias.mjs scripts/verify-reports.mts`
  (in CI) runs the handler against a fake Supabase and a fake GitHub
  (`scripts/fakes/github-reports.mts`). It covers listing, a version 2 day
  and an older one, releases (large, small and older), images and the paths
  they refuse, that nothing is written, and 401/403.
- To try the screens locally, start the stand-ins with
  `node scripts/fake-reports-server.mts 54399 [files.json]`. They provide a
  Supabase that treats every token as a developer's and a GitHub with two
  days and three releases. `files.json` adds or replaces files from outside
  the repository (`{"path": "text", "path.png": {"base64": "…"}}`). Use it
  for a copy of real figures, which must not be committed here. Then run:

  ```bash
  NEXT_PUBLIC_SUPABASE_URL=http://localhost:54399 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake \
  REPORTS_GITHUB_TOKEN=gh-token REPORTS_GITHUB_API=http://localhost:54399/gh npm run dev
  ```

  Store a session for the fake account under `sb-localhost-auth-token` in
  localStorage (any access token works). `REPORTS_GITHUB_API` is read only
  outside production. `POST /__developer?on=0` on the stand-in makes the
  account a non-developer.
