# CI

`.github/workflows/ci.yml` runs on every push to main and every pull request.
A newer push cancels the run before it. The checks are divided among ten jobs
that run side by side, so that a run takes as long as the longest job and not
as all the checks together. All of them have to pass: one that fails makes the
run red, and the others go on to their end.

| File | What it is |
|---|---|
| `scripts/ci-jobs.mts` | The list: which check runs in which job, on which build |
| `scripts/run-ci-job.mts <job>` | Runs one job |
| `scripts/warm-browsers.mts` | Opens the browsers once before a job's checks |
| `scripts/verify-ci-jobs.mts` | Fails when a check is in no job, in two, or the workflow leaves out a job |

## Adding a check

Write `scripts/verify-<name>.mts` and add its line to a job in
`scripts/ci-jobs.mts`. Until it is there `verify-ci-jobs.mts` fails.

- It opens no browser and needs no build: `static` when it reads the sources or
  takes a few seconds, `solves` when it is about solving, a solve or the smart
  cube, or computes for long.
- It needs the app in a browser: a job that has the build it needs (`site`, the
  website without accounts, if any will do) and is among the shortest now (see
  below). `<site>` stands for the build's URL.
- It reads the iOS app's web files: `offline`, which has them in `out`, in the
  part with the build `app`.
- It needs a build of its own kind: add it to `BUILDS`. Each build costs its job
  about 35 s.
- It cannot run in CI: `BY_HAND`, with the reason. "Slow" is none.

A script that is to run twice, each time given something else, is named in
`TWICE` and has a line for each. One that looks at the website and at the app,
for example, has `verify-<name>.mts <site>` in a job with the build `site` and
`verify-<name>.mts --app out` in `offline`. The scripts are always started with `register-src-alias.mjs`.

## Rules

- The checks of one job run one after another. Many of them measure time or
  press while a page loads, and a busy machine changes what they find.
- A press, and a look at the page, waits for what it needs, never for a time:
  the machine is at times three times slower than the last one. There are `live`
  (React has it; before that a button does nothing and a link loads its page
  whole) and `learnsBuild` in `scripts/browser-state.mts`, and
  `scripts/timer-keys.mts`, which times a solve or a practice attempt with the
  space bar or the mouse. No press is made again because nothing showed in time:
  on a slow page the first one still counts, and one solve becomes two. What must
  not have happened yet is looked at while the check itself holds the answer
  back; it lets it go then, by a promise and not after a delay.
  A fixed time is for what must not come at all.
- A part that other pages have too (`SolveRow` is on Stats and in the list) is looked
  for inside the page's own block: the page before is still there until the next
  one has come, and on a slow machine the check goes on with that.
- On the timer's screens what goes is there for some frames more, as a copy that
  fades out (`.tc-ghosts`, `lib/timer-motion.ts`), and what comes starts a little
  beside its place. A check that waits for a scramble leaves the copies out
  (`:not(.tc-ghosts *)`), and one that measures places waits for the motion's end.
  On a slow machine one frame can be longer than all of the motion.
- No check needs what another left behind; one that does has to stand after it
  in the same job, with a comment. Even a browser another check has used is
  such a thing: the first use on a machine takes up to 4 s longer, and
  `verify-one-language.mts` failed as its job's first in WebKit. So every job
  opens both browsers once before its checks (`scripts/warm-browsers.mts`).
- Every job builds the app from its own checkout, after deleting the build
  before it, and `run-ci-job.mts` compares the served build's id
  (`/api/build`) with the commit. No build is handed from job to job or cached.
- Two things are cached, both downloads and neither of them ours. The npm
  packages (`actions/setup-node`, by the lock file): `npm ci --prefer-offline`
  takes them from there without asking the registry about each, 6 s in place of
  50, and still compares each with the lock file. And the browsers with their
  system packages (by the runner's image and Playwright's version): Ubuntu's
  servers at times send those so slowly that the installation took 20 minutes,
  in about one job of 40 in December 2026. With them in the cache neither
  Ubuntu's nor Playwright's servers are asked (`browsers: from the cache` in the
  log). They are fetched (`browsers: fetched`) after a new image, about once a
  week, a new Playwright, or a week without a run.
- Time limits are for the work. `run-ci-job.mts` stops a job whose builds and
  checks take over 14 minutes, and does not count a wait for the browsers, which
  may take 18 where they are fetched and then fails with words that say it is not
  the app. `timeout-minutes` in `ci.yml` only lies above both.
- No retries, `continue-on-error` or conditions in the workflow.
- Ten jobs, not more: GitHub runs 20 jobs at once for a free account, over all
  its repositories, and a push that cancels a run can have two runs' jobs, 20, for
  a moment.

## Dividing again

Each check's seconds are a line in the log, and so are each job's:

```sh
gh run view <run id> --log | grep -oE '(check|job) done: .*' | sort -t: -k2 -rn
```

GitHub gives each job another machine: the same check took 72 s on one
processor and 110 s on another (`machine:` in the log). So look at several runs
before moving anything, and at the machine when a check that measures fails.

When the longest job is more than two minutes longer than the shortest one with
browsers, move a check from one to the other in `scripts/ci-jobs.mts`; mind the
35 s of a build the other job does not have yet. Nothing else has to change. A
new or renamed job is also named in `ci.yml`'s `matrix`. A single check longer
than about seven minutes sets the length of the whole run: divide the script.
