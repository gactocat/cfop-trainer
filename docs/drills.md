# Drills

Drills repeat one skill. Samples are being tried out, shown only while
developer mode is on: the top page's **Drills** group (after Solve). Its
first line is the advice read from the user's records (below), then a row
of tiles for each stage in the solve's order (`stage` in
`data/home-entries.ts`): Cross (planning, color neutral), F2L (lookahead,
4 slots), the last layer (PLL two-side, AUF prediction, algorithm repeat); a
drill without a stage goes in a last row. Others see nothing of them: the group is left out, their
pages send them to the top page, the pages say noindex and are not in the
sitemap. Text is English and Japanese only (`drills.*` keys are developer
text, so the other languages show English), but for the guide bands below.
Nothing is sent to PostHog yet.

Every drill's screen opens with one band, folded, directly under the
header (`components/drills/DrillGuide.tsx`): **How to use** and the drill's
line on its setup screen, **Reading the result** and its main figure's line
on a result. Pressed (or Enter / Space), it opens in place to up to three
steps, what is measured, what passes (where the drill has a rule) and the
way without a smart cube (where there is one); a result's opens to what
each figure means. It always starts folded and is not remembered; during
an attempt it is hidden but keeps its place, so nothing under it moves. Its
text is `drillGuide.*`, in all six languages, written from what the code
does (defaults, pass rules); figures' names stay English. A drill's steps
follow the way it is drilled (`USE_GUIDES`). Over a SolveFrame the band sits
at the top of its head (`guide`), as wide as the scramble's panel, and the
cube gives up the band's room (`data-solve-guided`, globals.css), so the
frame still fits the window. The band takes Space for itself
(`data-own-space`, skipped by `useSpacebar` and `useHoldTimer`); a press by
pointer leaves no focus on it. The advice at the top of the Drills group
has no page and so no band.

Attempts and the drills' settings are kept on this device only
(`cfop:drills:v1`, `lib/drills/drill-store.ts`), apart from the solves'
records and never in the account. Developer mode's Reset everything clears
them.

## F2L lookahead (`/drills/f2l-lookahead`)

Smart cube only; without one the page offers only the connection. The
scramble is an F2L Solve's (the cross solved, the rest random, in F2L
Solve's scramble orientation), guided on the cube as a solve's is
(`useCubeSolve`, mode `f2l`). The first turn starts the attempt and F2L
done ends it.

- **Metronome**: a tempo (60 BPM at first, 30 to 240 in steps of 5). The
  beat is a click from Web Audio (`lib/drills/metronome.ts`) and four lights
  under the cube, from the cube being ready until F2L is done, so the first
  move can come on a beat. In the iOS app the beat can be a tap too (the
  existing Haptics plugin, timed by the page). The audio runs only after a
  press and stops when iOS interrupts it (a lock, the background, a call,
  another app, a long silence), so the beats stay on one grid on the page's
  clock while the audio clock does not move (lights only), any press on the
  page and coming back to it wake the audio, and the clicks join the grid
  once its clock moves again. While the beat runs (the cube ready until F2L
  is done) and the page is shown, the click plays through the silent switch
  (`lib/drills/playback-session.ts`): `navigator.audioSession.type` is
  `'playback'` (Safari and WKWebView from iOS 16.4), or on an older iOS a
  silent looping `<audio>` element plays (started by a press if Safari
  refuses it). Either stops music playing from another app, which the owner
  accepted; it does not come back by itself. A result, No stops, leaving the
  page or hiding it puts the session back as it was (the earlier type; the
  element stopped and let go).
- **No stops**: no beat; a gap of 1 s or more between moves is a stop.

The cube's quarter turns are read as moves (two on one axis within 150 ms
are one: a half turn, a slice) on the page's clock: the cube's clock moved
by the smallest gap between the two clocks over the attempt
(`lib/drills/lookahead.ts`). Beats are kept as heard (the audio clock read
through `getOutputTimestamp`). A move is on the beat within 20 % of a beat
(150 ms at most); a cube without a clock (GoCube, Giiker) gets 30 % (250 ms
at most), since its times carry Bluetooth's delay. The result shows:

- Metronome: On beat (share of moves on a beat), Missed (beats from the
  first move's to the last's with no move), Longest gap, F2L time. Passed at
  90 % on the beat with no beat missed; it then offers the tempo 5 BPM up.
- No stops: Stops, Longest gap, F2L time, TPS.

Under the figures, the attempt on a line in time: the beats as ticks (red
where missed), each move a mark (a green dot on the beat, an amber ring off
it), the stops shaded, and each pair's stretch named over it.

Under the line, the moves in notation, a row a pair
(`lib/drills/lookahead-moves.ts`, `DrillMoves`): each move over its mark
from the line, a red bar for a beat without a move, and a stop as its
seconds before the move it kept waiting, so one before a pair's first move
starts that pair's row (the beats inside a stop have no bars of their own).
The pairs are split as a solve's stages are, a layer at a time included,
with the slot's two colours under the name. The moves are the drill's, one
for each mark: two U a beat apart are two, R L together one. They are read
as a solve's are, held as F2L Solve reads it (the scramble's holding turned
over, the cross at the bottom; a slice turns it), and the guide band says
which colours are at the bottom and in front. A cube reports no rotation,
so a y on the way is not seen and the moves after it are written from the
first holding. An attempt left before F2L is done has no result.

A stop among the moves is pressed (its chevron says so) to see the cube as it
stood then (`stopScene`, `StopCube`), to tell where to have looked: the turns
replayed from the scramble up to the stop, worked out on the press. It is
drawn flat (`lib/flat-state.ts`), so no 3D cube is made, held as the moves are
written, in two views that show each side once between them: the app's usual
one, and one from the corner opposite, from below. The pair that went in next
(the one being made, for a stop inside a pair) has a line round its corner and
edge and the rest is faint; a piece without a line in the front view was out
of sight. A layer made piece by piece (LBL, M2L) shows the cube with no pair
marked. The cube is under all the rows, in one place, so the moves stay where
they are as stops are opened, changed and closed. An attempt whose turns do
not replay to its stages keeps its stops as plain seconds.

Ten attempts make a session; the eleventh starts a new one, and so does choosing the other way of drilling, so a session is all of one way.
Its panel names the session's tempo (the first attempt's: "Session · 90
BPM") and shows its attempts side by side, numbered 1 to 10, one measure a
chart, named over it with what the colours mean: with a metronome, the
share of moves on the beat (green passed, amber not), an attempt at
another tempo naming it small under its number; without, the stops (the
bar grows with them, fewer is better; green for none).

## PLL two-side (`/drills/pll-2side`)

A PLL seen from the front corner (the top and the two sides in front),
with a random AUF before and after it and the cube held from a random
side, its top the PLL list's (`lib/drills/pll-two-side.ts`). The 3D cube
is the app's (`VirtualCube`), without the floating stickers. A session
asks as many questions as there are cases in it: all 21, or the cases
picked for PLL's Random, or those the advice names (`?cases=Gb,Ga`, shown
as a third choice until another is picked). Each question favours cases not yet asked in the
session, then cases missed or slow lately, never the one just asked. It
ends with the share right, the median time of the right answers, the three
slowest and the cases missed.

- **Quiz** (no cube): the 21 names in rows of look-alikes (U, H, Z; A, E;
  T, F, J, R; V, Y, N; G). A right answer goes on by itself; a wrong one
  shows the case it was and waits for Next.
- **Smart cube**: the case is set up on the cube as guided (a practice's
  noisy setup, guided from wherever the cube is, as a solve's scramble).
  Once set up, the first turn ends the recognition. The cube solved but for
  the AUF is right; the cube still for 1.2 s in a PLL's state after a turn
  off the top's axis is read as the case those turns solve (undone on a
  solved cube and named by `pllCaseOf`), which is wrong.

## AUF prediction (`/drills/auf`)

A PLL and its algorithm (the one starred for the case, else its first
preset without the AUF it is written with), and the turn of the top that
goes before it or after it (`lib/drills/auf-predict.ts`). The right AUFs
are found by trying all sixteen pairs on the case's state, so a case that
looks the same turned (H: any; Z, E, N: two) takes any AUF that works, and
an AUF is a turn of the top as the case is held, before the algorithm and
after it. Ten questions make a session, of all 21 cases or those picked for
PLL's Random, cases missed lately asked more often (as two-side's).

- **Quiz** (no cube): the case as the 3D cube shows it, held from a random
  side, with the algorithm. Asked about the AUF after it (the case shown
  ready for the algorithm) or before it (a random AUF either side), answered
  from None, U, U', U2. A right answer goes on by itself; a wrong one names
  the right ones and waits for Next. The session ends with the share right,
  the median time of the right answers, the time of each and the cases
  missed.
- **Smart cube**: the case set up as guided (a random AUF either side),
  then the AUF, the algorithm and the AUF turned in one go; the attempt ends
  solved, or still for 2.5 s in a PLL's state. The AUF before is the turns
  of the top before the first turn of another face; the AUF after, the turns
  of one face from where the cube is solved but for it. Quarter turns over
  those needed (U then U' back, U U U for U') are extra; the gap from the
  algorithm's last turn to the AUF's first is a stop when it is over twice
  the usual gap between the algorithm's turns and 150 ms over it (250 ms on
  a cube without a clock). The algorithm turned is read as a solve's PLL is
  (`matchedAlgorithm`, the starred one tried first); any algorithm that
  solves the case is accepted. The result shows Pre-AUF and Post-AUF (OK or
  the extra quarters), Gap, Time and the turns on a line (AUFs blue, amber
  with extra turns, the algorithm grey, the gap shaded); the session panel,
  each attempt's gap (green clean). Clean is solved with no extra quarter.

## Algorithm repeat (`/drills/alg-repeat`)

One algorithm turned 3, 5 (at first) or 10 times in a row
(`lib/drills/alg-reps.ts`): the starred one of a case of PLL, OLL or F2L,
from the list's Random selection (all its cases without one), at random,
its slowest (the median of the starred algorithm's last five practice
times) or the case chosen.

- **Timer** (no cube): the hold timer times them all; a repetition's time
  is the time shared out.
- **Smart cube**: no setup; the turns are followed through the algorithm's
  moves as a setup's are (`advanceGuide`), from the cube held as the list's
  practice holds it, each repetition from how the last left it. A move's
  time is its first quarter to the quarter that finished it, on the cube's
  clock; a gap before a move over twice the usual gap (the median) and 150
  ms over it (250 ms without a clock) is a stop, the gap between two
  repetitions counting as before move 1. A turn that does not fit marks the
  repetition broken and stops following: Go on starts the next repetition
  from the next turn, Start over begins again. The result shows Per rep
  (the mean of those without a mistake), Spread (their standard deviation),
  Stops, Longest stop and TPS; a row a repetition with a dot a move from its
  first and the stops shaded and named by the move after them, so a regrip
  lines up as a column; and the moves in a row with the repetitions that
  stopped before each.

Ten attempts make a session (a new one when the way or the count changes);
its panel shows the time a repetition (and on a cube the stops) of each.
## F2L 4 slots (`/drills/f2l-slots`)

One F2L case put in each of the four slots without turning the cube over
(`lib/drills/f2l-slots.ts`). The cube is held as the F2L list holds it (its
top, its slot colours in front-right) all session; the case is set up as
practice sets it in a slot of another place (`algorithmInPlace`: the
starred algorithm, else the primary, inverted, a random U turn on it,
renamed for the place, then made into varied face turns by the scramble
worker), the cross and the other three slots solved. A round puts one case
in front-right, front-left, back-right and back-left in a random order;
three rounds make a session (12 attempts). The case is the one chosen, or
for each round one of the cases picked for F2L's Random (not the round
before's). `?case=F2L-23` chooses one (the advice does).

- **Timer** (no cube): the setup and the cube as it leaves it, the slot
  named over it; hold, let go and press to stop, as practice's timer.
- **Smart cube**: the setup guided from wherever the cube is (`useCubeSolve`,
  mode `f2l`), timed from the first turn to F2L done; the moves, stops (1 s,
  as the lookahead's) and longest gap are read from the turns as the
  lookahead reads them, Recog is from the cube ready to the first turn. The
  pair in another slot (its corner and edge both there, the cross kept) with
  the cube still for 1.2 s ends the attempt as a wrong slot.
- **Regrips**: a cube that sends its orientation (GAN Gen2 to Gen4 with a
  gyro, MoYu's when on, GoCube; `subscribeGyro` in `smart-cube-store.ts`)
  counts each turn of the whole cube of 60° or more from where it was last
  counted (a y is 90°; a hand's tilt stays under), from the cube ready to
  the end. The angle between two orientations does not depend on the axes a
  cube reports in, so no cube's axes need to be known. A cube that sends
  none (QiYi, Giiker, a GAN without a gyro) shows a dash and says regrips are
  not counted; the slots are then compared by time, moves and stops. Not
  yet tried on a real cube.

Each attempt shows Slot, Time and on a cube Moves, Stops, Regrips, the
moves on a line in time (the lookahead's picture) and which slot the pair
went to; under it the session: each attempt's time as a bar, its slot under
its number (front blue, back violet, a wrong slot red), and each slot's mean
over the attempts whose pair went there, on a scale in seconds. The session
ends with Front and Back (the means), Wrong slot, Regrips, the back slots
against the front in a line (seconds and percent), and the slots compared
by Time, Moves or Stops.

## Advice from the records

The Drills group's first line (`components/drills/DrillAdvice.tsx`,
`lib/drills/weakness.ts`): the one or two drills the user's records point
to, each with the figure behind it, opening the drill with what fits passed
on. It reads only what is already kept: this device's or the account's smart
cube Full Solves of the last 30 days (100 at most, DNFs left out), the
practice times of each case, and nothing new is recorded or sent.

From at least 5 solves (LBL, M2L and Roux solves have no pairs and are left out):

| Drill | Figure | Gain a solve |
| --- | --- | --- |
| F2L lookahead | gaps of 1 s or more between turns from the cross done to F2L done: how many and their time, a solve | mean stop time less its 25th percentile |
| PLL two-side | PLL's recognition (the stage table's) | mean less its 25th percentile, over the solves with a PLL |
| F2L 4 slots | each pair's time, its slot at the back or front as the cube was held to solve | back mean less front mean, times the back pairs a solve |
| Cross planning | the cross's moves over its fewest (the Stats page's worker, `crossFewest`) | mean over less its 25th percentile, at the cross's time a move |
| AUF prediction | the gap before the last turns of the top when the cube was solved but for them | mean less its 25th percentile |

The gain is what a solve would save if that part went as in the user's own
quickest quarter of solves for it (the back slots: as the front ones). The
two largest, at 0.25 s a solve or more, are offered. No outside figure is
used: the figures people quote for stage times or a good recognition (CFOP
stage splits from WCA videos, coaches' rules of thumb) are not measured the
same way as a smart cube's turns and vary with the solver's level, so none
was found firm enough to judge a user by. Only the 1 s stop is fixed, as
the lookahead drill counts one.

Without 5 solves, the practice times (each case's last 10, cases with 3 or
more, at least 6 such cases a list): the PLL cases 20 % or more over the
median case (the three slowest) to PLL two-side with `?cases=Gb,Ga`; the
slowest F2L case to F2L 4 slots with `?case=`; the slowest case of PLL, OLL
and F2L against its list's median to Algorithm repeat with
`?set=oll&case=OLL-21`. A line under says how many solves are still needed
("5 more smart cube Full Solves..."), or which solves the advice read, or
that nothing stands out. A drill without a page is never offered, so a rule
for a drill to come waits for its tile.

## Cross planning (`/drills/cross-plan`) and Color Neutral (`/drills/color-neutral`)

One set of screens (`components/drills/CrossDrill.tsx`, the readings in
`lib/drills/cross-drill.ts`), a page for each so each has few controls.
The scramble is Cross Solve's (random state, held as Cross Solve's
scramble orientation). The cross colour set is the bottom of F2L's cases
(white unless chosen). With a smart cube the scramble is guided and the
cube ready starts the inspection; without one a tap starts it, then the
timer is held and let go as a solve's.
Times taken by hand go by the presses' own times (`docs/solve.md`), a quiz
answer's by its click's.

- **Cross planning**: a Cross or an XCross (the cross and any one pair).
  The inspection is 15 s or without a limit, and can show the fewest moves
  ("Fewest: 6 moves"). From the first turn (or the timer started), and once
  the 15 s are up, the cube and the scramble are hidden. On a smart cube,
  2 s without a turn ends the attempt (a press, Space or Finish too; page
  clock, so a cube without a clock is no different here). By hand, the
  timer stopped, you say Solved or Not solved.
- **Color Neutral**: one colour, the two opposite, or all six; a colour
  given each time (named with its mark at the top), or your choice. On a
  smart cube a cross of the colour given (choosing: of any colour allowed)
  ends it; Give up ends it unsolved. By hand you say Solved (choosing: in
  which colour) or Not solved. No inspection limit; it counts up.

An attempt on the cube is read from its turns (cube frame, the state after
each): solved at the end, or made on the way and broken (with the move it
was made on), or not. Moves count one face's quarters in a row as one move
(turns that cancel stay, each a move, as they are shown); time is on the
cube's clock, from the first turn to the turn it was made for good (or the
last). Plan is the inspection to the first turn, on the page's clock.

The fewest moves are the scramble worker's (`stage-optimal.ts`): a cross,
each of the six colours' (Optimal Cross's answer; the cross tables'
distances), and an X-cross, the best of its four slots by `optimal-f2l.ts`'s
search with no pair kept (a few ms each, the tables 0.2 s the first time).
The result shows the verdict, Moves, Fewest, Over, Plan, Exec, the moves as
bars (Color Neutral: each colour's fewest, the shortest marked, and yours),
the time as bars, and the fewest (for the colour made and the easiest) and
yours written out, each to play on a cube. Ten attempts make a session;
another shape or colour setting starts one. Its panel: Solved, Over, Plan,
Exec, then the moves over the fewest and the time (plan and exec stacked)
per attempt, numbered 1 to 10, and for Color Neutral the average time and
moves over the fewest by colour.

## The round button (samples)

On the branch `gactocat/timer-redesign` only (`docs/solve.md`, The round
button): algorithm repeat, F2L 4 slots, Cross planning and Color Neutral start
by hand on the solve's round button (`DrillRing`, `DrillSample`), and the last
three keep their panel and cube in place from the setup to the stop, by hand and
with a smart cube. One lap is the mean of the latest dozen attempts of the kind.
By hand, a cross's Solved / Not solved come in the button's place. What a drill
shows as its result is as before. F2L lookahead, PLL two-side and AUF have no
timer to start by hand, so nothing changed there.

## Checks

`scripts/verify-drills-weakness.mts` (CI): every F2L case set up in every
slot of every holding (the cross and the other slots kept), its algorithm
renamed for the slot putting the pair in, and for another slot read as a
wrong slot; a session's rounds; regrips from orientations; the advice from
solves made with known pauses (`scripts/drill-solves.mjs`: every turn timed
by rule), each figure as worked out by hand. `scripts/verify-drills-slots-browser.mts`
(by hand, as the others): the gates, the Drills rows, the advice with no
records, three solves, F2L stops, a slow PLL recognition and practice times
only (its figures checked against the ones worked out, and two-side opened
with the cases), a four-slot session on the developer cube with two pairs
put into another slot, and one by the timer; `--shots <dir>`.

`scripts/verify-drills.mts` (CI): the moves and readings, every look of
every case (21 cases, 8 holdings, 16 AUFs) read back as its case, every
case's algorithms turned on a cube read as that case.
`scripts/verify-drills-browser.mts` (by hand, against a build with a
stand-in Supabase): the gates, the lookahead on the developer cube on the
beat, with two beats left out and with a pause, and the two-side quiz and
cube flows, right and wrong; `--shots <dir>` saves the screens.
`scripts/verify-drills-ll.mts` (CI): the AUF questions of every case's
every preset, a few by hand, an attempt on a cube read (clean, extra
quarters, the wrong AUF, a stop), and repetitions followed (a stop before
one move, a mistake). `scripts/verify-drills-ll-browser.mts` (by hand, as
the other): the gates, the AUF quiz right and wrong and on the developer
cube clean, with U U' before and with a stop before the AUF after, and the
repeat by the timer and on the cube steady, stopping before one move and
with a wrong turn.
`scripts/verify-cross-drills.mts` (CI): the cross drills' readings (solved,
not, made and broken, any of a set), the six colours' fewest against the
cross tables, the X-cross's fewest against each slot's search.
`scripts/verify-cross-drills-browser.mts` (by hand, as above): the gates,
cross planning on the developer cube solved in the fewest, short of it,
made and broken, an X-cross, and by hand; Color Neutral choosing a colour
longer than the easiest (the six colours' fewest checked), a colour given,
and by hand; `--shots <dir>`, and `--en` for one set in English.
