# Solves from a scramble

The top page groups its entries: Algorithms (F2L, OLL, PLL) and Solve. Solve
has Full Solve (`/solve/cfop`), featured on a wide card of its own, and under it,
smaller, the cross, F2L and the last layer on their own (`/solve/cross`,
`/solve/f2l`, `/solve/ll`, see Modes). The entries are
`SOLVE_MODE_ENTRIES` in `src/data/home-entries.ts`; each drawing lights its
part of the cube: all of it for CFOP, a cross with its side stickers lined
up with the centres for the cross, the first two layers for F2L, the last
layer for LL. One page, `src/app/solve/[mode]/page.tsx`, serves every kind
(prerendered for each, the iOS export included); its header title is the
kind's label (Full Solve, Cross Solve, F2L Solve, LL Solve; English in every
language). The top page's tiles, in its Timer panel (the header translated
in every language), write its first word large over a small "Solve".

## CFOP

A solve goes through three screens, one at a time, on the same page
(`components/SolveScreens.tsx`, wired by `components/ModeSolve.tsx` for every
kind of solve, see Modes; which
screen is on and what the timer shows are worked out in
`lib/solve/solve-screen.ts`). They are built to serve every kind of solve.

- Scramble: the scramble (a step smaller than before), a 3D cube and, at the
  top, the smart cube's button (connect, or its battery once connected), a
  new scramble and a gear for the solve settings (scramble orientation and
  inspection). Nothing else. Without a smart cube the 3D cube is the
  scrambled cube, held in the scramble orientation; with one, it is the cube
  as it is, turning the next move part of the way (see the guide below). The
  records are a page under the solve, from a link in the app header (as the
  list pages keep their controls there; `SolveRecordsButton`), an icon with
  its name beside it where the header has room (`HeaderPageLink`):
  /solve/cross/records (Full Solve's opens Stats, /solve/cfop/stats, which
  leads to its records, /solve/cfop/records), and each solve of them a page of its own,
  /solve/cfop/records/detail?id=<record id> (the id in the query, so the iOS
  export has the page; `lib/solve/solve-pages.ts`). The stages had pages
  of their own once (/solve/cfop/stage, /solve/cfop/records/detail/stage);
  they redirect to the solve's page now (`next.config.ts`, the web only).
  The solve is the route's layout (`KeptScreen`), so it stays mounted
  behind those pages: back in the header finds the scramble, the result and
  the cube as they were left.
- Timer: one frame from the scramble to the result (The timer's frame, below).
  While timing, the footer and the header's page
  icons step aside (the header's back and title stay; back leaves the
  attempt unrecorded, and a press on it never stops the timer); the scramble is not shown from the inspection on (a hint once the
  solve is under way), with a smart cube or without, the cube and the timer
  staying where they were. With a
  smart cube the timer comes by itself once the cube is in the scrambled state: the
  inspection counts up (when on), or 0.000 waits; the first turn starts the
  timer and solving the cube stops it, on the cube's clock. The cube stays
  in the place it had on the scramble
  screen, the cube as it is with each turn played. Under the digits it says
  "Turn the cube to start" from the end of the scramble until the first turn,
  with the inspection or without; from that turn on a quiet DNF button is
  there, which ends the solve as a DNF. Before the first turn a solve is left
  with back, which saves nothing (`scripts/verify-cube-start-browser.mts`). A press on the screen or Space does not stop it: only the cube
  (or DNF) does, so touching the screen mid-solve cannot end it. While the
  cube's link is down or gone mid-solve, a press or Space stops it by hand
  (recorded as an on-screen time, `pressStops` in `solve-screen.ts`), so it
  can always be ended; Escape abandons it. Without a cube, the room
  under the 3D cube (or Space) is held: 0.000 red while held too briefly, green once
  letting go starts the solve (0.3 s, `useHoldTimer`), the timer running in
  the plain colour after; let go too soon and it waits
  again. Long enough is judged by the press's and the release's own times
  (`event.timeStamp`), not by which callback a busy page runs first
  (`heldLongEnough`; `scripts/verify-hold-timer-browser.mts`), and so is
  whether a Space on the result is a new press or the one that stopped the
  timer. A press anywhere or Space stops it; Escape abandons it. The press
  that stops does only that (`onlyStops`, `lib/stop-press.ts`): the result is
  drawn under the finger, and in Chromium the click that ends a touch goes to
  what is there by then, so it is dropped however long the finger rests and
  wherever it lifts, and so are those of other fingers that land while one of
  the slap is still down, on purpose or not. A press made once they have
  lifted and half a second has passed (`pressesSettle`) counts, also when an end was lost (`pointercancel`, another
  app). It holds for a cube's solve ended by hand too. The time
  taken by hand is the stop press's own time minus the release's, however
  late a busy page handles either: `useHoldTimer` hands both on as moments
  (`onStart(at)`, `onStop(at)`), `useSpacebar` its press's, `pressMoment`
  gives any other press's, and `handTime` the time between
  (`lib/hold-timer.ts`; practice and the drills the same). An event without a
  time to go by (none, off the page's clock, or a release with its press's
  time, as iOS's on-screen keyboard gives it) counts from when it is handled,
  start and stop each on its own. The inspection ends and the solve begins at
  the one moment, so they add up. When a stop is handled late the digits step
  back to it. A smart cube's time is the cube's and passes none of this. With
  inspection on, a tap there (or Space) starts the
  inspection first, as a WCA judge starts it when the
  cube is uncovered; the press is held from there, 0.000 showing its colour
  with the count going on under it. Escape ends an inspection. Starting is
  never in a hurry, so the press that holds (or starts the inspection)
  counts only where it begins in that room, from the digits to the window's foot (a finger
  that slides off while holding goes on). The cube, the scramble, what is beside them, the
  header and the controls' row start nothing (`scripts/verify-hold-area-browser.mts`); a
  practice and the drills with a hand timer are the same.
  The edge swipes back stay on throughout, as on every screen: leaving
  drops the attempt unrecorded (`useNativeTimer`). While the timer runs, a
  touch from the screen's side edge stops it on lifting, not on touching,
  so a swipe taken by the system (pointercancel) stops nothing.
- The digits, on the timer and on the result alike, are one
  part (`TimerDigits`): the time to the thousandth ("12.345", "1:02.345") in
  seven segments, as a stopwatch's display draws it, cut as a timer is, the
  thousandths a size smaller on the same baseline, in figures of one width.
  The face is DSEG7 Classic Bold, kept with DSEG14's + to the
  characters the timer shows. DNF is in the digits' own seven segments, a low
  d and n and a high F: the font draws its capitals so, and the text stays
  "DNF" for a screen reader, a copy and the checks; only the + of a +2 has no
  such form. The file (`src/fonts/timer-segments.woff2`, 3 KB, made
  by `scripts/timer-font.py`) is blocked rather than swapped while it
  loads, so the digits never show in another face at another width. The
  inspection's count is in the same face at the same size (whole seconds,
  +2, DNF), with or without a smart cube. Solves keep their time in milliseconds,
  so the thousandths shown are the time kept. The times beside it on the
  result are to the thousandth too (a DNF's time measured, a practice's
  recognition, a stage's figures on its own page), at their own size; the
  stages table shows seconds to the tenth with their unit ("4.4s", cut the
  same way); the inspection is in whole seconds with its unit ("7s"). Every
  other time the app writes is to the thousandth as well (records,
  averages, the session, the Stats page), a single cut as a timer is and an
  average rounded to the millisecond (`formatSolveTime`).
- Result (`SolveResult`, the same on the solve's page in the records, for
  every kind of solve), from the top: the scramble, in a
  panel of its own as the stages are (`Panel`, named Scramble in both
  languages), with Try again beside its name (in both languages too), the scramble alone in a readable size, its lines balanced;
  under the panel, outside it, the 3D cube the timer had, in its place, showing the scrambled cube. With a cube (a smart
  cube's solve that replays) it is held from the start as it was solved,
  the cross at the bottom (the record's `holding`, the scramble orientation
  turned over by `turnedDown` to the cross colour), so the replay never
  turns the whole cube over; otherwise as for the scramble, as the scramble
  screen showed it. With a cube,
  buttons under it (and the arrow keys) step through the solve a move at a
  time, each move played as the 3D cube plays a turn, the cube resting
  between them; between the buttons, the moves made out of all of them and
  the stage the cube is in, with its colour (`12 / 47 F2L1`). The last step
  leaves it as the solve did (solved, for CFOP), held as it began: a slice
  (M, E, S) turns the cube in the hand, so steps after one are held as the
  solve was then, and at the end the cube is turned back whole, after a
  short rest, by the rotation from the last step's holding to the first's
  (`useCubeSteps` in `components/CubeSteps.tsx`; none when it ends held as
  it began). Gone to at once (the last-step button, End, the seek bar) it
  is shown turned back at once; a step back from there undoes the rotation
  with the move. The rotation is not a move: the count, the clock and the
  seek bar stay at the solve's end. The moves are the ones the
  stages count (`recordReplay` in `lib/solve/mode-record.ts`), so a solve
  whose turns do not replay to its stages (the cube resynced) shows the
  scrambled cube without them, as a solve timed by hand does; one timed by
  hand keeps no scramble orientation, so it is shown held as the kind's
  setting has it. The stepping and its buttons are `CubeSteps`. Then the
  time (with its penalty), which a press opens +2 and DNF from for a solve timed by hand
  (a smart cube's solve needs neither), moves, TPS, inspection and the cross colour read
  (a square of the colour, named in English in every language as the
  figures' names are, White or Green, on hover and for screen readers, as
  the stages' colours are; the scramble orientation's setting names
  colours in the reader's language) (a dash where there is none) as a row of figures (`Figures`, as
  practice's result and the records show theirs: the labels, a rule, the
  values, with no fill or frame) spread over the column the stages below
  take, then Next. A solve timed by hand has no such row: its inspection ends
  the line of the averages. Try again is the same scramble again (back to the
  scramble screen; with a cube, guided from where the cube is); Next, or
  Space, is a new one. On a solve's page in the records, Try again goes back
  to its kind's solve screen with that solve's scramble
  (`ScrambleFeed.give`), the solve recorded as any other. With a cube, the stages follow (see Stages), and the
  cube with its buttons stays in view as the page scrolls, just under the
  header, so it is seen with them: the scramble scrolls away, the time and
  the figures pass under the cube. In a window from 900px wide, and a low one
  on its side, a solve with a cube is in two columns (The timer's frame, below),
  and the cube stays in view beside the stages.

  The first view of a result. On a phone the time, the figures and Next are
  in the window right after a solve or an attempt, without scrolling, from
  360 x 660 (a scramble of two lines) up, in the iOS app above the home
  indicator. The frame counts what the result needs from the start
  (`--tc-under` in `solve-timer.css`: whoever adds a line over Next, or takes
  one away, changes it there), so the cube, which takes the rest, is as large
  while waiting as after. Nothing leads to the solve
  before from here: that is on a solve's own page.
  `scripts/verify-result-first-view.mts` checks it, and that the cube stays in its place.

  The drills without a hand timer (F2L lookahead, PLL two-side, AUF) keep a
  frame of their own (`SolveFrame`), in one column, as on a phone (the
  scramble or the digits at the top, the cube, the line at its foot),
  wherever that leaves the cube 22rem (352px) at least. On a
  landscape window too low for that (`side` in `globals.css`: a phone or
  an iPhone Duo's inner screen on its side, a low desktop window) they set
  the cube on the left, as tall as the frame (no more than half its
  width), and the scramble (or the digits) and the line at its foot on the
  right (`BESIDE`, `--beside-cube`), so the cube stays large. The switch is
  at 751px high on any landscape window, from the height alone (`stack`), so
  one size always has one layout, and the cube keeps its size and place from
  the scramble to the end.

  On a large window (`tall-wide`: a landscape one 900px wide and 40rem tall
  or more, or one held upright from 620px wide and 880px high, a tablet or an
  iPhone Duo's inner screen) a drill's `SolveFrame`, a practice's session and a
  round's end have no card and the page's full width, and grow as a whole by
  `--solve-zoom` (`globals.css`; text, panels, buttons, the cube, the stages
  and the gaps), so every part keeps the phone's proportions to the others. The
  zoom is worked out from the window in CSS with no steps: 1 at least, 1.75
  at most. Below that size the phone's card is kept. A timer's frame
  (`TimerFrame`) has a card and a zoom of its own (The timer's frame, below);
  `solve-timer.css` divides the window's sizes by it.

  Pressing a stage's row (a skipped one too) takes the
  cube to where that stage began, the cross to the scrambled cube and the
  others to where the stage before ended (where the cube scrolls away, it
  is scrolled into view, smoothly unless motion is reduced). That stage is
  the one the cube is in, its row marked with the fill a row has under the
  pointer, until the cube is stepped; then it is the stage of the last
  move made, and the mark follows it. A solve with no moves to step
  through shows the scramble, the scrambled cube, the time and the
  figures, nothing held.
  The smart cube is idle here: turning it starts nothing.

  In one column the panels (Scramble, Setup, Stages) and a solve's
  figures span the column: the card's width on a phone, and on a large window, where
  the frame has no card, the page's width to its 16px margins (the frame
  keeps no padding at its sides there). In two columns they span theirs.
  The stages table spreads over a panel wider than a phone's (24rem, a
  container query): the room is shared out between the figures' columns
  so they stand evenly apart. Their sizes are a phone's, the small words a
  pixel more in a window from 1024px (`--size-note`, as everywhere).

  On a touch screen (`pointer: coarse`, whatever its size) every button
  reaches past what is drawn to 44 by 44 pt at least (Apple's least touch
  target), an invisible `::after` (`ui.tsx`'s TOUCH): 8px above and below,
  and to the sides only as far as a control narrower than 44px needs, so it
  does not reach over a neighbour. Where two icon buttons stand 4px apart
  (a new scramble and the settings), the one
  before takes the gap and the one after reaches the other way
  (`TOUCH_AFTER_GAP`, `TOUCH_BEFORE_END`). Nothing drawn moves, so a phone
  looks as it did. A stage's play reaches up into its row and to the sides,
  not past the row's foot into the next one (44 by 36: the row is no
  taller). On a large touch screen (the `large` variant: a tablet, an
  iPhone Duo's inner screen), held further from the eyes, a scramble's and
  a setup's moves are 17pt at least (Apple's body text) where the zoom
  would leave them smaller (a result at a zoom of 1).

- Scramble orientation: each kind of solve has its own (CFOP now; F2L and
  last-layer solves will have theirs), set in the solve settings: the top
  and front colours the cube is held with to turn the scramble, white top
  and green front until chosen, as at a WCA competition. A front colour must
  sit beside the top one, so the top colour and its opposite are disabled.
  The scramble screen's cube, the smart cube guide and its 3D cube follow
  it. The practice's holding (yellow top, blue front by default) is another
  setting and plays no part.
- Cross colour: read from each solve (colour neutral, see Stages), not
  set. Solvers, the better ones especially, often start from whichever
  cross is easiest after the scramble, and the way a scramble is held says
  nothing about it. One version had it as a setting; see Records.
- Inspection (15 s by default, in the same settings: off, 15 s or 45 s, one
  choice, so the row keeps its size): as the WCA runs it, counting up. Over
  15 s before starting adds +2, over 17 s makes the solve a DNF; 8 and 12
  seconds are called in small type under the count. 45 s keeps the same
  rules from its own limit: +2 up to 47 s, then DNF, the calls at 38 and
  42 s. The length is kept per kind of solve beside the on / off (stored
  as `inspection` and `inspectionSeconds`, so older versions still read
  the switch). It is
  timed on the screen's clock, as its count shows it. How to start without
  a cube is in the setting's (i).
- With a smart cube: the scramble is guided turn by turn, as in practice with
  setup. Turns done dim, the next is underlined, the turns that take wrong
  ones back stand in the next turn's place in red, and the 3D cube turns the next move (or the one that
  takes a wrong turn back) part of the way over and over, and plays each turn
  made (see smart-cube.md). From three wrong turns in a row, a resync that
  does not fit the guide, or a cube that is not solved when the scramble
  appears, the route to the scrambled state is worked out again from where
  the cube is (the shorter of the solver's route and taking the wrong turns
  back).
- Moves and TPS (cube solves): moves counted as in practice (turns of one
  face in a row merged, a slice one move), TPS over the whole time.
- +2 and DNF: a hand-timed solve's time is pressed, on its result and on its page in the
  records (`PenaltySwitch`).
  At rest a flag at its upper right says so, filled with what is set (`+2`, `DNF`);
  pressed, the two choices come out of the flag over what is there, and go back
  once one is chosen (the one that is on is taken off; one at a time), whether the
  inspection set it or not. A press anywhere else, Escape or scrolling closes them
  without a change; only Next and the record's line take that press too. The press
  that stops the time, one within half a second of it (`lib/stop-press.ts`) and a
  drag do not open them. The flag's place is measured from the column, so it stays
  as the digits change, and no + is drawn after them there: the filled flag says it. By keyboard the focus goes
  into the choices and back to the time; a press by mouse or touch leaves no focus, so
  Space goes on to the next solve (`scripts/verify-result-actions-browser.mts`);
  a smart cube's solve has none (the inspection still sets its own), nor has a shared
  solve, a sample's or a practice's. Set later, the record keeps its date and its place
  in the order by date, and the list, the records beside it, Stats and the account have the new
  time at once.
  Elsewhere a +2 shows as "8.90+" (two seconds added); a DNF is "DNF" with the measured
  time small over it. How long a solve by hand was inspected ends the line of
  the averages. Cube data stays as it was.
- Favourite: a star at the top left of the result and of a solve's page,
  before when it was recorded and how it was timed (`RecordLine`, which has Share
  and Delete at its right; Delete asks first, and after a result just made goes on
  to the next scramble), marks
  the solve as a favourite or takes it off (`favorite: true` on the record,
  absent otherwise), saved without a word as a penalty is. Filled in the
  algorithms' star colour when on. In the records a favourite has a small
  star before its date.

### While the browser's bar moves

On a phone and a tablet the browser's bar goes as the page is scrolled down and
comes back as it is scrolled up, and `dvh` follows it at every frame. The cubes
were sized by it, so a solve's cube went from 99 to 160 px and back on a phone
(390 x 664 to 745), made and drawn anew each time. All of a solve's and a
practice's sizes now come from heights that stay:

- `svh`, the window's height with the bar shown. WebViews and browsers that
  know `dvh` know it too (Safari 15.4, Chromium 108), so it needs no fallback.
- `--window-room` (`globals.css`), the smaller of `100svh` and `100dvh` less the
  safe area at the top, wherever that area is taken away. On iPhone Duo's inner
  display the page reaches under the status bar once the bar is gone, and Safari
  then gives it a safe area it did not have before (0, then 33 px of the 83 it is
  taller). `svh` less that area made the cube smaller, 255 to 215 px. In the app,
  which has no bar, `svh` and `dvh` are one and it is the height less the area, as before.

Safari's media queries on the height go by `svh` already (seen on simulators
with iOS 27.2: iPhone, iPhone Duo, iPad). Without a bar that moves every size is
as it was. A new size of these screens takes `svh` or `--window-room`, never `dvh`:
`scripts/verify-steady-cube-browser.mts`.

With the bar gone the cube is as large as with it, so on a phone it no longer
grows into the room the bar leaves.

## Stages

`lib/solve/cfop-split.ts` reads the stages from the state after every turn:
Cross, F2L1 to F2L4 (cross and that many pairs), OLL (the top face one
colour) and PLL (solved, the final AUF included). Each stage ends at the first
turn after which the cube is at least that far. A stage's time is from the end
of the stage before to its own end: recognition up to its first turn, then
execution (the cross starts the timer, so it has no recognition). Its TPS is
over the execution, as practice counts it. The result and the solve's page
show the stages in a panel of their own, as the top page shows its groups
(`Panel`, its name Stages): each stage's time, moves, TPS,
recognition and execution (in that order, the share image's too), a row each (`SolveStages`); the time is the main figure
(in the row's colour, bold and a size over the rest, which are muted; the
replay's line draws the stages' shares, so the panel shows no share of its
own), and the times are in seconds
to the tenth ("4.4s"). The figures are right-aligned but the moves: on a
phone (the share image too) their one or two digits are centred under the
wider Moves, or they sit a gap from the TPS beside them and read as one
figure; from @sm, where the columns share the room out, they are
right-aligned with the rest. At the right of the panel's head, recognition's share
of the whole solve: a 20 px ring in the cases' bars' two shades
(`RecogRing`: recognition's share the faint arc from the top, execution the
strong rest, a hairline between them), and "Recog 32%"
in `text-note`, no taller than the head's line (`Panel`'s `aside`). It is the
table's recognition and execution added up (`lib/solve/recog-exec.ts`, rounded to whole percent), always the
final figures, and not shown for a DNF or a solve with no recognition (the
cross alone; the first stage's look is the inspection's). Under each stage's figures, a second line gives the moves
it was solved with (quiet, in the moves' monospaced face, wrapping within
the table so a long F2L does not widen it; none for a skipped stage), and
they are stepped through on the cube above it. F2L4, OLL and PLL (and
F2L1 to F2L3 when their pair stood as a case, below) have a
badge (a short name on a quiet fill) beside their names with the case the
solve met, named as the app's lists name it (F2L 37, OLL 27, H Perm) and
leading to its page, or Skip (not on a row skipped in the table, whose SKIP
chip says it already) (`lib/solve/stage-case.ts`, from the cube as the
stage began, read from the record's turns each time it is shown, so older
records and links have it too). OLL and PLL are matched against every
case's algorithms after an AUF, the case most of whose algorithms fit, so
one listed under the wrong case does not decide it. F2L4 is matched by
where its pieces are: with the cross and three pairs in, the last pair's
corner is in the top layer or its own slot, and so is its edge. Held with
the cross at the bottom and turned by y so that the open slot is at front
right, and after an AUF, the two stand exactly as one of the 41 cases'
setups (`f2l-definitions.ts`, as the F2L list draws them) leaves them, or
the pair is in (a skip: the pair before put it in too). The count: corner
in the top layer and edge in the top layer 24, corner in the top layer and
edge in the slot 6, corner in the slot and edge in the top layer 6, both in
the slot 6 (solved among them), 42 in all. F2L1 to F2L3 are matched the
same way (`pairCaseOf`), for the pair the stage put in (the slot of its
colours, `recordStageSlots` in `stage-colours.ts`), but only when, as the
stage began, its corner is in the top layer or that slot and so is its
edge: with a piece in another open slot (or anywhere else) the pair is not
one of the 41 and the row has no case. A pair in place as the stage
began is never the one it put in, so has none. A pair's badge goes in the
column of OLL's and PLL's; its slot's two colours go under its name, as a
3 px line split left and right in the colour squares' faint frame (so
white and yellow show on a light surface), whether or not it has a case,
so the column is the case's alone (a phone has no room for both there).
The cross keeps its colour's square beside its name. The share image
draws the same. `scripts/verify-cfop-solver.mts` sets up every
case in each slot after each AUF on every cross face, as the last pair and
with two other slots open, and pieces in another slot (none); solves the
developer cube's solver made (both modes with pairs, human-like) each name
their F2L4, and F2L1 to F2L3 just when their pieces fit (about 60% of them
there; the solver picks its pairs, so real solves may differ). Each stage has a colour from the app icon's cube, in the order of a
solve: the cross blue, the pairs green, OLL yellow, PLL red, on the replay's line, in
a mark beside its row and beside its name under the cube. The table's number columns are as wide as their
widest figure, so a stage over 10 s or a minute keeps the figures apart
and the names whole on a phone. Stages finished on the same
turn (an X-cross, an OLL or PLL skip) take no time and no moves; their rows
show a SKIP chip (`MarkChip`, a dashed frame with no fill, so it does not read as a
button; SKIP in both languages, as the figures' names are) where the figures
start, in place of them. Every turn between two stage ends
counts for the later one, so turns that break and remake a pair count where they happen; rotations of the
whole cube are not turns. Each stage's turns are read as moves the way
practice reads them (slices included, see Recorded solves in
`docs/smart-cube.md`), each stage from the frame the one before left; totals
are read again from the turns, so solves recorded before slices were read
show them too.

The cross may be of any colour. The solve is read as CFOP on each of the
six faces, and the face it was built on is the one it got furthest along
on soonest: the highest level (0 no cross, 1 the cross, 2-5 the cross and
1-4 pairs, 6 the last layer one colour, 7 solved) it had reached by each
turn, added up (`crossFace`). The face built on reaches its cross early,
then its pairs one by one; another face reaches its two layers only in
the last turns, with the whole cube nearly solved. The highest level
reached is added, not the level after each turn: an algorithm that breaks
the cross on its way (R2s, D turns) drops the level to 0 for most of the
last layer, and added turn by turn, a side face that had its pairs by
chance then outweighed the face built on in 7 of 1000 developer cube CFOP
solves (none now). So a cross
built, broken and built again, an X-cross, an OLL or PLL skip and a stray
cross of another colour made first all go to the face built on. Faces that
went equally far go to the one whose two layers were done first, then
three pairs, and so on down to the cross; then to the bottom of the
scramble orientation (only a solve decided in one turn gets that far).

### A layer at a time: LBL and M2L

Many solvers do not pair up. LBL (layer by layer) puts the four corners
round the cross in first, then the four edges between the layers; M2L
(the middle layer first) the edges first, then the corners. Such a solve
shows two stages in place of F2L1 to F2L4, numbered in the order made as
the pairs are: LBL1 (the corners) and LBL2 (the edges), or M2L1 (the
edges) and M2L2 (the corners). They are green as the pairs
are, and have no slot colours under their names. Everything that shows
the stages follows: the table (its rows, play, the share under the time),
the replay's line and its names (where the names would touch, the two
share one LBL or M2L in place of F2L), the stage buttons, the share image
and the link's card (its band's F2L reads LBL or M2L). The names are not
translated. They were Layer 1 (the corners) and Layer 2 (the edges) before;
the server still reads `layer1` and `layer2` in a share image's request, as
installed apps send them (`withLayerNames` in `lib/share-image/payload.ts`).

How it is read (`lib/solve/two-layer-method.ts`): between the end of the
cross and the end of the first two layers, the first state with the cross
and all four first-layer corners in place (position and twist, the cross at
the bottom), and the first with the cross and all four middle edges in
place. LBL: the corners came first, strictly between the two ends, and at
that point at most one middle edge was in place. M2L: the same with the
edges first and at most one corner in. Everything else is F2L, as before:
pairs go in with their corner and edge together, so when the last corner
goes in, three edges or more are in too.

- One piece of the other kind in already (a pair made by chance, an
  X-cross, a pair put in first) still reads as LBL or M2L. Two or more read
  as F2L: two pairs made and then the rest a layer at a time is a mix,
  neither one, and it cannot be told from states alone from a layer solve
  that made a second pair by chance.
- Only when the first kind was first all in counts, so a piece taken out
  and put back on the way (an edge algorithm lifts a corner out of the
  first layer) changes nothing.
- A first layer done with the cross (nothing between) or with the last
  pair (nothing after), and a solve that did not finish F2L, read as F2L.

It is read on display from the turns, replayed from the scramble (as the
cross colour is), so records and share links made before read the same
way; nothing is stored and neither format changed. A record whose turns do
not replay to its stages stays F2L1-4. The F2L-only mode reads the same.
The developer cube makes such solves with its Method setting
(F2L, LBL, M2L, Roux; developer mode only): LBL and M2L put in one piece at a
time, the shortest that keeps the cross and the pieces in (`solveSlotPiece`
in `lib/solver/cfop-solver.ts`).

Of 240 LBL and 240 M2L developer cube solves (every cross colour, CFOP and
F2L-only, plain and human-like paced), 231 and 237 read as made; the rest
had two edges (corners) or more in when the corners (edges) were, by
chance, and read as F2L as the rule says. All 240 F2L solves (plain, mild
and strong) read as F2L.

### Roux: FB, SB, CMLL and LSE

A solve made with Roux shows Roux's own stages in place of CFOP's seven:

- **FB**, the first block: a 1x2x3 on one side of the bottom.
- **SB**, the second block: the same on the other side.
- **CMLL**: the last four corners, right but for a turn of the top. That
  turn (the AUF) belongs to LSE.
- **LSE**: the last six edges and the centres, one stage.

They have the figures every stage has and the colours of CFOP's in order (the
cross, F2L, OLL, PLL). Everything that shows the stages follows: the table and
its play buttons, the replay's line and stage buttons, the records' bar, the
share image and the link's card. The names are not translated. It is read on
display from the turns, replayed from the scramble, as LBL and M2L are:
nothing is stored, the link's format is as it was, old solves follow, and an
app from before goes on showing the CFOP reading, which is still what a
record keeps. Full Solve only.

How it is read (`lib/solve/roux-method.ts`): the cube reports against its own
centres, and M and wide turns move the middle slice's centres in the hands.
So a block counts as made when its five pieces are in place but for the same
quarter turns of its side, both blocks when they are turned alike as held, and
the corners when they sit over both. It is Roux only when

- both blocks were made, then the four corners;
- up to the end of SB the blocks' bottom colour never had its cross;
- up to the end of CMLL no colour had its first two layers.

The last is what keeps CFOP out: a CFOP, LBL or M2L solve has its first two
layers before its last corners. In doubt a solve is CFOP, so a Roux solve that
had them early by chance stays CFOP, as does one stopped before CMLL's end.

How the turns are written (`lib/solve/roux-holds.ts`): how far the blocks are
turned from the centres says how the cube was held as each stage ended. From
that each turn of a side alone is read as the side's own (L) or as the wide
turn a cube reports as it (r), and the moves are given to the reader that
solves with holds use. M, M2 and r each count as one move.

- FB is always written at the left. A solver who builds it at the right makes
  the same turns seen from behind (M' for M), and the cube does not say which.
- In FB nothing tells r from L, so it is written L, and the moves before it
  are written turned about the left-right axis. A last L turn that only sets
  the block down counts in SB.
- In SB a turn of the left side alone is r, as L would take FB away.
- In CMLL the likelier reading is taken: an algorithm with L turns may have
  some written r. The count is the same either way.
- In LSE only M and U are made and no side turns alone, so both faces of an M
  belong together however far apart they came, and time is not used. M, a
  pause and another M is M2, as two U turns are U2. Everywhere else, and in
  CFOP, the 60 ms window stands.
- A U reported between an M's two faces cannot come from a solve that ends
  solved: the turns do not commute, so replayed they give another cube.

CMLL's case is named beside it, as OLL's and PLL's are (`data/cmll-cases.ts`,
`lib/solve/cmll-case.ts`): one of 42, in seven sets and O, "Pi Right Bar" or
"Sune Columns". The names are Kian Mansour's, as
[Ruwix](https://ruwix.com/the-rubiks-cube/different-rubiks-cube-solving-methods/roux-method/)
gives his list, with S and As written out, the same in every language; one of
its algorithms for each case ties the name to a state, and none is shown.
[Trevor Scheopner's list](https://www.scheopner.com/cube/cmll.php) names many of
them otherwise; its algorithms were used only to check the sets. The case is
read from the top's four corners alone, the blocks turned back to the centres
first, and is the same after any turn of the top before or after, so neither
the hold, the colours, the slice nor the edges matter. FB, SB and LSE have no
names solvers use for the whole stage, so they get none. CMLL's corners right
as it begins is a skip, shown as an OLL skip is.

A CMLL case has no page, so its mark is a `MarkChip`: no chevron, no press. The
table (`fitTable` in `SolveStages.tsx`) writes the set and the name where they
leave the time 5 px and do not widen the table; else Sune and Antisune by the
list's letters ("S Left Bar", "As Right Bar"); else the set alone ("Sune",
"Pi"), and its letter where even that would make a slow solve's table scroll.
Of the 42, with stages under 10 s, 7 name the case at 320 px, 21 at 390, 40 at
430 and at 1280. Screen readers always get the whole name. The share
image does the same by a width estimated from the letters.

What a Roux solve leaves out: the cross's colour (the figures, the records'
rows, the share image), the shortest solutions, and the drills'
advice (`weakness.ts`). FB and SB have two colours under their names, the
block's side and the bottom. CMLL marks a face turned more than needed, as OLL
and PLL do. Best, Fast and Slow compare a stage with the same stage of earlier
Roux solves only. On Stats its four stages have rows and a bar of their own,
and a stage's share is of the solves of its own method, so CFOP's figures are
as they were; the mean time counts every solve.

The developer cube solves this way with its Method set to Roux
(`lib/solver/roux-solver.ts`, developer mode only): FB with any face, M and r,
SB with U, R, r and M, both the shortest; CMLL by the app's OLL and PLL
algorithms, which keep both blocks; LSE in three steps (the edges oriented, UL
and UR, the middle slice). About 6, 10, 11 and 18 moves.

Of 240 such solves (24 pairs of a bottom and a first side, plain and
human-like) all read as Roux; in larger runs about 1 in 400 reads as CFOP. Of
240 CFOP, 240 LBL and 240 M2L solves none reads as Roux, nor do X-crosses,
both blocks in before the cross, last layers ending in M turns, a skipped OLL
or PLL, solves stopped halfway or random turns, nor any of 80 past Full Solves
of a CFOP solver. Reading a CFOP solve for the first time takes about 0.13 ms
against 0.12 before, a Roux one 0.2 (Node on a Mac); it is then kept.

### XCross and ZBLL

Two stages can be more than their name says, and are then named beside it, as
a CMLL case is (a `MarkChip`: neither has a page). Read on display from the
turns, nothing stored, so solves from before and shared links have them too.
Full Solves made pair by pair only: never LBL, M2L or Roux.

- **XCross, XXCross, XXXCross** on the Cross row (`lib/solve/x-cross.ts`): one,
  two or three pairs finished on the cross's last turn, whose rows show SKIP.
  All four at once is not told: the only solves found so were Roux ones read
  as CFOP. The cross drill's shape has the same name (`X_CROSSES`).
- **ZBLL** with its corners' set, "ZBLL T", on the OLL row in place of its OLL
  (`lib/solve/zbll.ts`): the PLL was a skip, the OLL was 21 to 27 (H, Pi, U,
  T, L, AS, S), its turns are none of that case's OLL algorithms nor a COLL's
  (`data/coll-algorithms.ts`, SpeedCubeDB's, used only for this and shown
  nowhere), and the first two layers were not whole again on the way, as
  between two algorithms. Which of the 472 cases it was is not said.

In doubt it is an OLL and a PLL skip. How often each is told, by
simulation (generated solves, not people's):

- Of 6000 CFOP solves by the developer cube's solver, which never aims for a
  pair, 57 had an XCross by luck (1 in 105) and none a bigger one. The turns
  cannot tell luck from a plan; it is named all the same, as a skip is.
- Of those, and 1500 each of LBL, M2L and Roux, none had a ZBLL.
- A last layer by OLL algorithms on none of the app's lists is taken for a
  ZBLL about once in 645, one by a COLL on no list once in 108.
- A beginner's corners twisted last always end without a PLL: 5 of 5000 are
  taken for a ZBLL, 465 without the rule about the two layers.
- Of SpeedCubeDB's ZBLL algorithms 1420 of 1807 are told (349 of the 472
  cases' first ones). The rest are a COLL's too, or put the two layers back
  on the way. One made in two parts, the edges placed first, is not told.

Neither is judged by the ordinary stage's measure: no shortest moves (no hint
mark on the row, and no part in the drills' cross advice), and Best, Fast,
Slow and Stats keep them apart (see A result judged, Stats).

The table shortens them as it does a CMLL case (`fitTable`): "ZBLL AS", then
"ZBLL"; "XXCross", then "XX". At 320 px both are whole but in a solve with
stages over 10 s. The share image has them; the link's card names no cases.

### Other ways tried for the cross's colour

Taking the face whose two layers were done first, as an earlier version
did, fails when the last layer is skipped: when the last pair ends with,
say, R', one turn before the end the cube is one R from solved, so the left
face's two layers are done a turn before the cross face's. On route-built
solves with the last layer skipped it took the wrong colour every time;
the sum reads all of them right, as it does every other kind tried.

OLL is the face opposite the cross. The Cross row shows the colour read.
Moves are written as the cube is held to solve: the scramble orientation
turned over by the fewest whole-cube rotations to put the cross colour at
the bottom (`turnedDown` in `lib/smart-cube/holding.ts`): none when it is
there already, x2 from the top (white top, green front with a white cross
becomes yellow top, blue front), x' from the front, x from the back, z from
the right and z' from the left. The cube does not report rotations, so a
rotation made while solving (a y before a pair) is not followed; the moves
after it are written as if it had not been made, as before.

Records keep the cross colour read (`crossColour`), the scramble
orientation (`scrambleHolding`), the holding they were solved in
(`holding`, which older versions read their turns in) and where each stage
ended (`split`, on the cross colour's face, which older versions show).
Every record is read again on display: replayed from the scrambled state
(the scramble turned in the scramble orientation, or in records from
before it was kept, in their one holding), the colour read as above and
moves written turned over to it. So records from before (stages on the
bottom of their one holding) and from the version with a cross colour
setting (stages on the colour set) read as solved. A record whose turns
do not replay to its stored stages (the cube resynced to another state
mid-solve) keeps them, as does one from the first version whose scramble
cannot be read. Nothing is written back.

## The timer's frame

One frame from the scramble to the result (`TimerFrame`, `SolveTimer.tsx`,
`solve-timer.css`), its moment on `data-stage` (`timerStageOf`): the scramble's
panel, the 3D cube, and under it the digits, on the page's ground with no card
and no ring round them. Every place is worked out from the window alone, as if it
held the result from the start, so the cube and the digits keep theirs from waiting
to the result. The cube takes what is left, as wide as the panel at most.
Its player stays too: a result hands it what to show (`CubeSlot.tsx`), so nothing is
loaded again, nor from a record's page to the one beside it: a result takes
its cube back as it goes, before the next gives its own, and both before the page is drawn.

- Before the result (`TimerFace`): the digits, quiet while they wait; over them the
  inspection's name, or a practice's recognition; under them one line that says what to do now
  (`timer.…` in the messages), or why a smart cube is not connected (`TimerProblem`).
  By hand a hold anywhere in the room under the cube starts, and nowhere else; the
  hold is a line under the digits, red until letting go starts, then green. A press
  anywhere stops. While the time runs all else steps aside and the digits are a fifth
  larger, less where a time of its length has no room for that. With a smart cube nothing is pressed.
- The result: the time stands where it ran, its Best tag at its upper left and the flag
  of +2 and DNF at its upper right (CFOP, above); under it the averages,
  by hand the inspection at their end; with a smart cube and in a practice a row of this
  attempt's figures (Moves, TPS, Inspection, Cross); Next alone in the middle of the foot, 120 px wide at least
  (`NEXT_STEP`), its arrow after the word (case practice's Again has its round arrow before it).
- The record's line (`RecordLine`: star, when, how it was timed, Share, Delete) comes over
  the panel with the result alone, and the panel stands that much lower then. Nobody
  sees it move: it was away while the time ran. Until then that is air under the panel.
- The moves stand 12 px under their title's row, and the panel is as low as two
  lines of them, also with one. Only below 360 px has a solve's panel three.
  Moves of up to 24 characters (about nine) stand on one line, longer ones on two,
  also where they would fit on one: the text's width is worked out from its length
  (`--moves`). 24 fit on one line of the narrowest phone too, so a setup has as many
  lines on every screen. It is also just under what random practice deals (F2L 25
  and more, as are 24 in 25 of OLL's and PLL's), so there the lines seldom change
  from one case to the next. A Full Solve's scramble has 45 and more. The practices
  name the case in the title's row, not on a row of its own.
- The window's height decides the columns. Held upright, or 720px tall and
  more, it has one, however wide it is: easier to follow than two, and nothing
  has to fill the width. On a phone the frame is as wide as the window; from 600px
  it is 568px wide in the middle, and a taller window than it needs (55rem of room)
  grows it as a whole, to 1.27 times, its words with it (`--solve-zoom`).
- A window on its side and lower than 720px has two columns: the cube on the left over
  the whole height, on the right the panel and the digits, whose middle is the cube's
  where the panel leaves them that. A result's rows follow there.
- A smart cube's solve has its stages to show (`tc-tall`), so its result, its
  page and one shared have two columns in any window from 900px wide and 720px tall too: the panel,
  the cube and its replay on the left; the time, the figures, Next and the stages on the right.
  It grows with the window (`--tc-set`). That the cube goes from the middle
  to the left there is meant.
- A replay (a smart cube's solve, every practice attempt) follows after Next, and the cube stays in view
  over it and the stages as the page scrolls.
- A solve's page is laid out as its result, its neighbours over everything.
  A window resized keeps all it shows, and the time runs on: the layout is CSS
  alone. `scripts/verify-timer-places.mts` checks the columns, the places and the lines of moves.
- The cube is turned by dragging while waiting, in the inspection and on the
  result, with cubing.js's own drag as elsewhere in the app, so a press on it
  starts nothing. `lib/cube-view.ts` turns it back to the standard view (white on
  top, green in front) in one short turn as a hold begins, at a new scramble, at
  the stop and at Next, since a scramble is read from that view. It draws nothing
  for a cube nobody dragged. While the time runs a press stops and turns nothing
  (`scripts/verify-turn-cube-browser.mts`). A cube drawn flat does not turn.
- The result comes where the timer was pressed, so a press within half a second
  of the stop does nothing (`pressesSettle`, `lib/stop-press.ts`), and the
  finger that stopped does nothing however long it rests.

A practice (`PracticeTimer.tsx`) is laid out the same: the setup's panel (or,
without a setup, where the algorithm will be) turns into the case's figure and
algorithm, and the line under its time is the case's ao5 or the session's mean (from
two attempts). Drills with a timer: `docs/drills.md`.

### Its motion

As the timer goes from one state to the next, all of it goes in one motion
(`lib/timer-motion.ts`, all its times and the easing in `MOTION` there; played by
`TimerMotion`, which reads the places just before React changes the page):

| | | ms |
| --- | --- | --- |
| there before and after (the cube, the time, the panel) | goes from its old place and size to the new | 220 |
| says something else in the same place (digits, moves, what to do) | the old fades out, the new comes in once it has all but gone | 80, then 150 |
| on one side only | fades out, or comes in from 10 px beside its place, each 20 ms after the one before it | 80 or 150 |

Ease-out throughout. Transforms and
opacities alone, over within 300 ms, and never waited for: the page is laid out at
once, and a press ends the motion and does what it always does. Nothing that moves or flies (a best's
confetti) makes the page taller: what goes past its end is cut (`main` in `globals.css`). With Reduce Motion
nothing travels, and what comes in fades. A time set by +2 or DNF changes the same way; the press that
starts touches the digits and the lines round them alone, so its first answer is not
later for it. The time that stops is the one that ran, so it goes to its place and never fades;
to another column it goes across before it goes up (`aroundEasing`), round the cube's corner.
The 3D cube is scaled as the picture it is;
its canvas is drawn in its new size in the same frame (`hookCubeScenes` in
`lib/cube-look.ts`), and its stickers change at once as its state does.
A new part of the frame gets a line in `PARTS` there and no animation of its own.

### Taking it back

The frame, its motion and the penalty at the time came to `main` as one commit
(`feat(solve): the timer without a card ...`), so one `git revert` of it brings back
the screens of before, with their words, docs and checks. A fix made to it since is
reverted first (`fix(solve): a best's confetti ...`). Nothing stored changed with
it: records, settings and links are the same on both sides, so no data is converted either way.

## A result judged

A solve's result and a solve's page are judged
against the solver's own recent solves of the kind
(`lib/solve/solve-evaluation.ts`, `components/SolveEvaluation.tsx`). The
marked figures are plain text with their tags: nothing on them is pressed,
and they have no reason line. The numbers are `EVALUATION`'s and `EVALUATION_LOOK`'s first values.

- The time, against the 50 solves before it (DNFs left out, +2 counted),
  from 20, keeps its colour. As a result first shows, the whole time
  lifts a little and glows once, then settles and fades (2.2 s): green
  for the best quarter (2 %), a little stronger for the best tenth, gold
  and about 3 % for a personal best (the PB single rule), which also
  bursts into confetti in the cube's colours (1.2 s). Nothing stays beside
  the time but a personal best's green Best tag; a record reopened plays
  nothing. Reduce Motion: the tags only, still.
- A Best tag (English in every language) on the corner of ao5, ao12,
  Moves and TPS when it beats every earlier one of the kind (ao: the PB
  rule; Moves fewer, TPS higher, against the solves with them, DNFs left
  out, ties no Best, never the first), judged as of the solve.
- Recognition's share, against the last 50 cube solves with stages: the
  figure green and tagged Fast in the lowest fifth, the ring as it is (a green
  arc is about as bright as execution's in dark).
- Each CFOP or Roux stage, against the same stage (not LBL / M2L layers): Time in the fastest tenth or TPS
  in the highest green and tagged Fast; Time or Recog in the slowest tenth
  amber and tagged Slow. A green figure that beats every earlier cube
  solve with stages of that stage (Time faster, TPS higher, strictly, DNFs
  left out) is the stage's best so far and tagged Best instead, first
  among the green. At most two of each, the most extreme first. A skip
  (`lib/solve/stage-skips.ts`: a stage ended on the turn the one before
  did, or an F2L4, OLL or PLL begun done, a PLL skip's AUF too) is never
  marked and never compared with: a stage's 20 are of the last 50 cube
  solves with stages that had it as no skip, and its best is the fastest
  of those. An XCross is compared with earlier ones of its own name only, a
  ZBLL with those of its set, and an ordinary Cross or OLL with neither
  (`recordStageKinds`), so with fewer than 20 of a kind it has no word. The tags
  (English in every language) sit on the figure's upper right within its
  row, and pop in one after another, top to
  bottom, after the time's moment (`STAGE_TAG_LOOK`), still on a record
  reopened and with Reduce Motion.
- Under the time: ao5 and ao12 as of the solve, each once there are
  enough solves. There is no PB chip on a result; the share image and the
  post keep their PB, and the success haptic and the App Store review
  request still follow a PB (`usePersonalBest`).
- A practice result whose attempt beats its algorithm's best time has the
  personal best's look: the gold glow and confetti as it first shows, then
  the Best tag.

Figures are read as shown, so the time scale applies. A shared solve's
page has no history and is never judged. Developer mode's Evaluation preview
forces one look on every judged result while it is chosen (Personal best
tags ao5, ao12, Moves and TPS too; Stage marks a Best, a Fast, two Slow
and a Fast recognition share), and a record's page then plays the
moment as it opens.
`scripts/verify-solve-evaluation.mts` checks the rules on fixtures
(`scripts/evaluation-solves.mjs`);
`verify-solve-evaluation-browser.mts` checks the screens.

## The first result

The first result after a page load works out what later ones find made: what
each OLL and PLL algorithm does to the cube, which the cases are named by, each
older solve's figures, which it is judged against, and the language's dates.
On a slow phone that was about 0.2 s between the last turn and the result, and
twice that with 300 older solves. So the scramble screen makes it ahead
(`usePrepareResult`, `lib/prepare-result.ts` says when,
`lib/solve/result-work.ts` what).

- It begins once the screen has been quiet for half a second with its 3D cube
  drawn, in the page's idle moments, in pieces of about 6 ms however slow the
  device. One step cannot be cut: the first date of a language (about 5 ms on a
  Mac).
- A turn of the cube stops it until the solve and its result are over: the
  scramble is being made. The inspection and the timer stop it too. A press or
  a key that begins neither (the smart cube's button) only holds it off until
  the screen is quiet again.
- What is likeliest comes first: the date, the cases with the cross most of the
  latest 20 solves had (white without any), the older solves, newest first, then
  the other crosses' cases.
- It fills what the result itself reads and fills, so a result that comes early
  makes the rest and says the same. The older solves' figures are kept by the
  record itself: one changed since (+2, another device's change, another
  account) is another record and is read anew.

`scripts/verify-prepare-result.mts` checks the rules and the answers,
`verify-prepare-result-browser.mts` the timer's page.

## Scrambles

`lib/solver/two-phase.ts` is Kociemba's two-phase algorithm, written for this
app on the smart cube's cubie model (no library). A scramble draws a state
uniformly from all legal cube states (`randomCubeState`, from
`crypto.getRandomValues`), solves it within 21 moves and inverts the solution,
which is how the WCA's scramble programs make random-state scrambles.

The tables take about 0.25 s to build and a scramble about 15 ms (Node on a
Mac); both run in a module worker (`lib/solve/scramble-worker.ts`), with one
scramble made ahead. Without a worker the same code runs on the page.
`routeBetween` uses the same search for the smart cube's routes: the shortest
found in 200 ms, or, where a slow device has found none by then, the first one
after it. That the cube is not a legal one is told by its state (`isSolvable`),
never by a search that ran out of time. A request
the worker does not answer in time (8 s for a practice's setup, a route's
own limit plus 8 s, 20 s for the rest; the worker answers in order, so the
time counts the requests before it) is sent to a new worker; one sent twice
without an answer is made on the page. The screen only shows its loading
state meanwhile; developer mode keeps a record (`scramble-worker-restarted`,
see `dev-mode.md`).

Practice setups (F2L, OLL, PLL, with setup) are made the same way
(`lib/solve/practice-setup.ts`): the state the algorithm's inverse leaves,
with the practice's AUF turn, is solved and the solution inverted, so the
setup is face turns only, however the algorithm is written (M, S, wide
turns, rotations). Case practice gets the shortest setup found in 150 ms.
Random practice adds noise so the case cannot be read off the setup: F2L
shuffles and twists the last layer's pieces, OLL moves them among the last
layer's places keeping the orientation each shows, PLL begins with two
random turns and routes from there; several tries in 160 ms, the shortest kept
(at most 21 moves, mostly 10 to 17). A case has few that short, a PLL some 10
or 20, and one that comes again and again is learned in place of the case. So
the case's last ten setups are left out, and with none else found more is
tried (`lib/solve/shown-setups.ts`). They are kept by case, whatever its
algorithm and AUF, on this device only (`cfop:practice-setups:v1`), so that is
so too with other cases between, after a reload and on a later day, and the
drills that set a case up on the cube share them. Remembering more would make
the setups longer: with ten a PLL's are 0.2 moves longer in the mean, T's, the
most, 1.1. The page asks the scramble worker as a case is
drawn (`usePracticeSetup`) and shows the setup once it is made; Try again, or
the setup switched off and on, keeps the one shown.

## Records

A record has the time as measured, scramble, date, how it was timed, any
penalty and the inspection; a cube solve also its turns (ms from the first),
cross colour, scramble orientation, holding, move count and where each
stage ended. Records are kept whole (the `record` column of the `solves`
table is the record as it is), and every version keeps fields it does not
know when it saves one again (a penalty), so new fields need no migration.
The stats count +2 with its two seconds and DNF as slower than any time: the best single leaves DNFs out,
and ao5 / ao12 drop the best and the worst (a DNF is the worst), so two DNFs
make the average a DNF (a longer average on the Stats page drops 5 % at each end). The best ao5 and ao12 are shown too, always of
every solve, whatever the list shows. Between them and the list, the
list's order (Date, newest first, the default; Time, fastest first, a +2
with its two seconds and DNFs last; Moves, fewest first, and TPS, highest
first, both with hand-timed solves and DNFs last; newest first among
equals: `Segmented`) and a star that shows
only the favourites; both are kept on this device for every kind of solve
(`cfop:solve-records-view:v1`, never the account). With only favourites and none yet, a line
where the list starts says how to make one. The result has
no Undo; a solve is deleted from its page in the records (Delete, asked
again in a dialog), which takes it from the device or the account (synced
as any other change) and goes back to the records.

A solve's page (`SolveRecordPage`) shows the solve as its result did
(`SolveResult`: the scramble, the cube, the time, the figures and the
stages), so the two read alike; only what can be done differs: when it was
recorded and how it was timed sit at the top left after its star (as on
the result), over them a row leads to the solves before and after it in the
records (`SolveNeighbours`, on this page alone), Share and Delete quietly at the top right, and there is no Next. Try
again solves its scramble once more. The time of a solve timed by hand opens +2 and
DNF here as on its result (the owner's decision of 2027-01-02, in place of the one
of 2026-11-29, by which a penalty was set right after the solve alone).

### Stats

`/stats` (`StatsPage`) shows Full Solve's figures; the other kinds have
none (a query naming one, such as an old `?mode=cross`, is ignored). It
opens from an icon at the right of the top page's Timer panel, or from the
button in Full Solve's header, which opens the same page at
`/solve/cfop/stats`: a page under the solve, so the solve is kept behind it as
behind the records (`KeptScreen`), its result there again on the way back. The
list of all solves and each of them lead back to the Stats they were opened from
(`lib/stats-behind.ts`). To search engines and in what is counted it is
`/stats` (canonical, `lib/counted-page.ts`). Its cases have one address, outside
the solve, so a solve is not kept behind those. Panels, two columns from
`lg` (Summary and Records, Activity across, Progress and Solves, Stages
across), else one with Solves second. They are put in the page in the order
they are seen (`useWideWindow`), for screen readers and Tab. Over them stand
what the records say of the account: an import on offer, or a load that failed.

- **Summary**: Best Time, Best Moves, Best TPS large; under them, in one row
  at every width, Solves, Mean Time, Mean Moves and Mean TPS (the last two only
  with a cube's solves). Time counts a +2 with its two seconds and leaves DNFs
  out. Moves and TPS are cube solves' (not DNFs'), TPS the whole solve's moves
  over its time.
- **Activity**: a square a day over the last 53 weeks (Sunday at the top),
  every kind's solves and every practice attempt (the algorithm lists'
  times) together. A day's shade is 0 for none,
  else 1 to 4 by the quartiles of the active days' counts. Days are the
  device's (its time zone). Under it a pressed day's counts, in a place kept
  for them so the shades' key beside it stays put; empty until a day is pressed.
- **Records**: Single, then ao5, 12, 25, 50, 100, 200, 500, 1000, 2000,
  5000 and 10000 (`AVERAGES`), best and latest. An average drops ceil(5 %)
  at each end (1, 1, 2, 3, 5, 10, 25, 50, 100, 250, 500) and is a DNF with
  more DNFs than that (`averageOf` in solve-stats.ts). A row is there once
  there are solves enough for it, a DNF average's too; until then nothing
  stands in its place. The best of each size is found by sliding its window
  over the times ranked once (`bestAveragesOf`), about 35 ms for all of
  them with 20,000 solves. On a wide screen the rows share the height of
  Summary beside them. `scripts/verify-stats-records.mts` checks the rows.
- **Progress**: Time, Moves or TPS by Day (the last 30 days), Week (from
  Sunday, the last 52) or Month (all): each period's mean as a line, its
  best as dots and its count as bars along the foot. Better is up (time and
  moves run downwards). A press picks a period for the line above. It opens
  by Day while the oldest solve with a time is less than 8 weeks (56 days, on
  the device's clock) back, else by Week, as when none is within the last 30
  days (`firstPeriod`); a choice made by hand stays while the page is open and
  is not kept. Beside Solves its chart takes the height there is (`fill`).
- **Solves**: the five newest, or the five best by Time, Moves or TPS (the
  last two only with a smart cube's solves), as records rows; the order is in the query
  (`?order=time`), so it is kept on the way back. With more than five, a
  button opens all of them, Full Solve's records (`/solve/cfop/records`), in
  that order and with the favourites' filter off (`openFromStats`). That list
  has no figures of its own at its top, as the other kinds' have, and its back
  leads to Stats. A solve opened from the panel carries `from=stats` and the
  order, for its way back and its neighbours.
  `scripts/verify-stats-solves-browser.mts` checks it.
- **Stages** (cube solves, DNFs left out; all, or the latest 100 or 12,
  a switch in words that takes the line under the title where it does not fit beside it):
  the mean solve as a stage bar and the stages table's columns as means
  of the stages that were no skip (`stage-skips.ts`), Time so Recog plus
  Exec, a row of skips alone `-`; each stage's share beside its name and
  the bar count a skip as it took (0, or a PLL skip's AUF) so they add up
  to the mean solve; its best and skip share under (the table's shares to a
  tenth, 0.7%; the page's others whole); Recog's
  share; the stages over time (below); an XCross and a ZBLL are, like a skip, out of their
  stage's means and best and counted under its row ("XCross 9.1%"), out of the
  cross's moves and the slowest OLLs, but the ZBLL's OLL is met; the
  inspection. Then a card each for the cross, F2L, OLL and PLL
  (`StageFigures`): Time, Moves, TPS, Recog and Exec as means, times to the
  thousandth with Recog and Exec adding up to Time, then the card's own
  figures, if it has any; one row in a card 480 px or wider inside, else Time
  alone at the top, the other four, its own. The cross's, OLL's and PLL's means are their
  rows of the table (`means`, the same summary). F2L's are the four pairs
  together, of the solves that made all four: one with a pair skipped, an
  XCross's too, is no whole F2L, and a layer at a time has no pairs; so
  without those they are the four rows added up, and TPS is the mean of each
  F2L's moves over its execution. Where four figures have no room for a time
  of 10 s or more (a 320 px phone) they go two by two, in all three of F2L,
  OLL and PLL, which keep their rows in line side by side, their slowest
  cases too where F2L alone has a row of its own (a subgrid, `inLine`). The
  cards' own: the cross's colours, moves over the fewest (`crossDistances`) and
  share in 8 moves or fewer, and its chart (below); F2L's LBL and M2L shares,
  each only where there is one; none for OLL and PLL. Then the five slowest
  cases of each of the last three
  (Stats' cases, below). The range is in the query (`?range=100`), so it is
  kept on the way back. A stage's share, and its bar, are of its own method's
  mean solve: Roux's stages beside CFOP's change none of CFOP's figures. The bar
  over the table and the one in each records row are one part (`StageBar`): a
  stage's recognition fainter, then its execution, a pixel between two stages and
  nothing inside one. Under a pixel, a recognition is not drawn and the piece is
  execution's colour whole, so a fast solve in a narrow row is no row of specks
  (`recogCut`, the same in a case's bar and the stages over time); what screen
  readers hear of the bar still has it.

**The stages over time** (`StageTrend`, its figures by
`lib/solve/stage-trend.ts`): the mean solve of each day, week or month as a bar
of its stages, Cross at the foot, then F2L, OLL and PLL, in the range chosen.
It goes from 0 up, so shorter is better, which its top left says, as Progress
has the better way up. The parts add up to the mean solve, as the table's shares
do: a skip counts as it took, an XCross in Cross, a ZBLL in OLL, a layer at a time in F2L.
So a part may be shorter than the table's Time, and a period's mean differ
from Progress's, which has hand-timed solves and a +2's two seconds too. Over
the chart stand the figures of the period pressed (the latest until one is),
whose names are the key; they are to the thousandth and add up as written, and
to the tenth where solves over a minute have no room on a phone. A period
without a solve keeps its place, empty. A total over twice every other (one in
ten at most, or one) is cut near the top with its time over it (`stackTop`), so
one bad day does not flatten the rest. It opens by Day or Week as Progress, and
says so where the period has none, the switch staying. Roux's stages do not
stand on CFOP's: of solves made with both, it shows the method most were made with,
FB, SB, CMLL and LSE for Roux, in the table's names and colours. Each
stage's piece goes up from its recognition, fainter, to its execution, as time
does, with a pixel between two stages and nothing inside one, so four are read
first; the two greys at the chart's top right say what fainter and full mean,
and the figures give each stage's Recog to screen readers.
`scripts/verify-stats-cases-browser.mts` checks it.

**The Cross card's chart** (`CrossChart` in `StatsCharts.tsx`, laid out by
`lib/solve/cross-chart.ts`): each cross a dot, its moves across and its time up
(up is slower, unlike Progress), so a dot at the upper left is a cross of few
moves that still took long. It is of the crosses the card's means are of
(`cross.made`: no skip, no XCross) in the range chosen, and its green lines are
those means, at the card's own Moves and Time. A scale ends at the third
quartile plus twice the middle half's width, and its last step takes the rest
("12+"). Dots stand side by side in rows by time and never on each other or out
of their column: a few too many go to the row under or over, and where there
are more, every dot stands for up to 2, 3, 5, 10... of them, which the key
under the chart says, and one that stands for under half of that is faint. They
are two SVG paths however many there are, and none is pressed. Under five
crosses a line says when the chart comes. The card takes both columns of a wide
screen, its figures as wide as F2L's under them and in the same rows.

**Stats' cases** (`CaseRows`): each case met with its picture as its list
draws it (`CasePicture`, flat, the starred algorithm), how often it came
(Count), its mean Time, Recog and Exec, and a bar as long as Time in its
stage's colour (F2L green, OLL yellow, PLL red), Recog fainter, then Exec in
full, as the replay's line, with a small square in its shade before each name
(`PartMark`). The bars of a kind share one scale, its slowest
case's mean, on Stats and on the page of every case alike. A skip and an
OLL met as a ZBLL are in none (`casesMet`), Exec is written as what is left
of Time once both are rounded, so the thousandths add up (`formatSplit`).
Two pages under Stats (`StatsCases.tsx`, `lib/stats-pages.ts`), for the solver's own
data as Stats itself: noindex, out of the sitemap, one URL in every language.

- `/stats/oll?range=100` (and f2l, pll): every case met, from the button
  under the five, there with six cases or more.
- `/stats/oll/solves?case=OLL-27&range=100`: the solves a case came up in,
  from its row; newest first, a records row each (`SolveRow`) with the
  stage and its Time, Recog and Exec under it. A row for each time it came,
  so an F2L case met twice in a solve has two and the rows are as many as
  Count. The case's own page is behind its name at the top.

A solve opened there keeps the case's query (`fromCaseSolves`), which the
header's back, its neighbours and Delete follow. The header's back steps
back in history wherever the entry before is the page it leads to
(`isBehind` in `AppHeader`), so each page comes back where it was scrolled.
`scripts/verify-solve-analysis.mts` checks the chart's crosses, lines and dots,
`scripts/verify-stats-cases.mts` the figures and paths,
`verify-stats-cases-browser.mts` the chart as drawn, the pages and the way back.

What the page needs of a solve is read from its turns in a worker
(`record-facts.ts`, `stats-worker.ts`, `stats-client.ts`), a level at a
time for every solve: the figures (moves, stages), then the cases, then
the cross's fewest moves. The page waits for the figures; the cases and the
fewest moves show a loader in their places. Kept in memory for the page's
life. Naming OLL and PLL cases is remembered by the last layer's stickers
(stage-case.ts) and the algorithms tried are planned once
(`caseByAlgorithm`), so naming a solve's cases takes about a millisecond.
`scripts/verify-solve-analysis.mts` checks the figures.

### Share image

The result and a solve's page share the solve as one image, 1080 x 1080
(square, so X and Instagram show it whole), drawn as a card: rounded
corners and a soft shadow, on a backdrop with the cube's colours washed faintly into its
corners. Inside the card, the scramble across the top
in a Scramble panel, on one line where it fits (16 px down to 14, two
lines past that, so 20 to 25 moves take one); under it, on the left, the
cube as scrambled, the time and its figures two by two, and on the right
the stages as a narrow table, each stage's figures close by its name and
its moves under them, wrapped where long, so every move can be read. A
solve timed by hand has the scramble beside its title across the top and
the cube beside the time, larger, on a 1080 x 720 image (3:2), as it has
less to show and a square left wide gaps round it. The 4:5 image before it left a wide gap
in the middle of the stages' table. The app's
logo and https://cfop.app sit together at the foot, a rule between them;
when the solve was recorded and how it was timed are left out, so the time
has room. It is in the app's language and in the theme the app shows
(<html data-theme>, the system's when that is the choice): a graphite
card on a dark room or a white card on pale paper, one design in two
palettes; an app that sends no theme (one from before it) gets the dark. Share is an icon with its name, at the top right of the result and
of a solve's page (beside Delete there), where the solve's own actions
are, over the scramble and not in its panel. Pressed, it opens a small
dialog (`AppModal`) of three, on every device.

Post to X, on every device, opens X's post with its text filled in and
nothing else: no share sheet and no wait for the image. The text is the
time as the big timer writes it and the solve's link on the next line
(`12.345`, `14.345+` with +2, `DNF`, then `https://cfop.app/s/ab3dE9xK`,
or `https://cfop.app/s?d=…` where the link is short enough or no short one
could be had, see Share link below; the site's address for a record that
has no link), in
every language; X counts the link as 23 characters however long it is,
and shows its card (the solve's image, 1.91:1) under the post. The option
is a link to `https://x.com/intent/post?text=…` opened in a new tab, so the
tap itself opens it (no popup blocker) and the dialog closes after. x.com
claims every path but `/intent/sessions` for X's app (its
`apple-app-site-association` and Android `assetlinks.json`), so where the
app is installed a tap on the link opens the app's composer (a universal
link on iOS, an app link on Android); else x.com's composer opens in the
browser. In the iOS app the link leaves the web view for the system
(Capacitor opens a new window's URL with `UIApplication.open`), which
hands it to X's app or to Safari the same way; X's `twitter://post` URL
scheme is not needed, so no `LSApplicationQueriesSchemes`. X's composer
takes text only from a link: to attach the image itself, Share image and
choose X in the sheet. As the dialog opens, the link's card image
(`/api/solve-card`) is asked for once (`keepalive`, as a request cut off
when the page is left is not cached), so the CDN has it when X reads the
card: drawing it takes 1.2 to 1.8 s, a cached one about 50 ms. Vercel's
CDN keeps it in the region that asked, so this helps most where X's
crawler reads through the same region.

Where sharing is a share sheet (the iOS app; a phone's or tablet's browser
that shares files, `sharesToSheet`): Post to X, Share image and Copy link.
The image is asked for as the dialog opens, so it is mostly ready by the
choice, and the share runs from that tap (Safari shares only soon after
one). Share image gives the sheet the image alone. Before, Post to X gave
the sheet the image with the post's text; X then took both, but one more
step and the image's wait stood between the tap and X.

On a computer: Post to X, Save image and Copy link. Save image downloads
the image (the loader in its icon's place while it is made). Before the
link, a computer's Share went straight to the share sheet or a download,
with no dialog.

Copy link, on both, copies the solve's link; its icon turns to a check for
a moment and the dialog stays, so nothing moves. Pressed while the short link
is on its way, it waits for it a second at most, then copies the long one.

The server draws the image (`POST /api/share-image`, `lib/share-image/`),
so it is the same from every device and window: an image drawn on the
device from the page's own parts came out cut on some (a narrow window
laid the stages' table out differently). The device sends only what the
image shows, worked out from the record as the result works it out
(`from-record.ts`: the times, figures, scramble, each stage's figures,
moves, case and colours, the scrambled cube's three faces in view as
colour letters, the language and theme, and the local time and timer, which are
not drawn now); the server reads no
database, so a guest's solve is drawn too, uses no secret, and keeps
nothing. It checks every field's shape and size (`payload.ts`, 16 KB at
most) and draws with Satori (`next/og`, `card.tsx`, its backdrop in
`backdrop.ts`, which the App Store's images share) in flexbox, the
stages' columns as wide as their widest figure, and the moves' lines
counted so seven stages fit (a smaller size for very long moves). The
cube is the page's own 3D cube, its light and rims, seen as the app's icon
is (The cube on the images, below); an OLL's or PLL's image has none, its
case drawn from above as the lists draw it, as a cube would hide the back
and left strips a PLL is told by. The
time's thousandths stand on the whole seconds' line: each part is a box of
its own size, set down by what it lacks of the full size, as Satori lines
up a smaller line by its top. The fonts are the app's, cut to TTF for Satori by
`scripts/share-image-fonts.py` into `src/fonts/share/`: Geist and Geist Mono
(Latin-1, Latin Extended-A and the Vietnamese letters, so a French or
Vietnamese word draws in the app's face), the timer's segments, Noto Sans
Thai (a letter's stacked marks as one glyph, `thai-marks.ts`), and Noto Sans
JP, SC or TC for the few Japanese and Chinese characters the image can have
(`text.ts`, `cjkText`); Trainer is
the logo's own outlines (`BrandName.tsx`). The route is `route.web.ts`, so
it is not in the iOS export; the app calls https://cfop.app's (CORS allows
`capacitor://localhost`).

#### The cube on the images

Satori has no WebGL, but the 3D cube's camera and light never change, so a
sticker of one colour in one place always looks the same. The cube is
drawn once with real WebGL, for each theme with no stickers and with every
sticker in one colour (the six and the ignored grey), as
`src/images/share-cube/{solve,f2l}-{dark,light}.png` (615 x 600 a cube, about
550 KB a file; an image reads the one it needs), and the server copies each
of the 27 stickers in view from the cube of its colour (`cube-pieces.ts`;
`png.ts` reads and writes the PNGs with Node's zlib). The picture is then made smaller to the very pixels its
place on the image takes, by averaging, so Satori draws it as it is: 233
high on a solve's image with stages, 291 on one timed by hand, 254 on a
link's card (222 with a scramble of two lines), 85 on an F2L attempt's
image and 198 on its card. These are the heights of the logo's frame,
which the picture has: the cube stands in it as high as the flat drawing
before it did, and is seen from the icon's angle, 24 degrees from above
and 52.5 round from the front, with little perspective.

A solve's cube has its top layer turned 15 degrees, as the icon's is; an
F2L case's is not turned (`TOP_TURN`), as its pair must line up with its
slot to be read. The flat drawing's turn looked jagged and was taken out on
2026-12-09; drawn in 3D it reads as a turning layer, and the owner chose it
for solves on 2026-12-25: do not line it up again.

`scripts/make-share-cube.mts` makes the pieces from a running app, on a
machine with a GPU: run it again when the 3D cube's look, colours or angle
change (`cube-look.ts`, `cube-shader-patch.ts`, `cube-colors.ts`, the view in
`scripts/share-cube-render.mts`), and look at the files.
`scripts/verify-share-cube.mts` (CI) fails until that is done: it sets the
page's cube to scrambles, solved cubes, F2L and OLL cases in several holdings and both themes, a solve's
with its top layer turned, draws it by WebGL and compares it with the cube
made of pieces at three sizes, then looks for that cube, pixel for pixel,
in the images the server draws. It also runs on a software renderer (CI's), told to the app as a GPU, as the
app would draw its cube flat there; `--gpu` uses the machine's own and
`--out <dir>` keeps the pairs.

On a phone the image goes to the Web Share API with the file where the
browser takes files, and is saved (downloaded) where it does not, or where
the browser refuses (the press too long ago); the app writes it to its
cache and shares it through Capacitor's Share (`lib/native-share.ts`,
loaded only there). The image got is
kept for the same payload, so pressing again shares it at once. Offline,
or when the server cannot draw it, a short note shows under the button
for a few seconds, over what is below, so nothing moves.

### Share link

A solve's link, `https://cfop.app/s?d=<data>`, carries the solve itself,
so whoever opens it sees it without an account and without any database,
and such a link cannot be taken back. One over 60 characters (a smart
cube's) is kept in the database when Share is pressed and given as a short
one, `https://cfop.app/s/ab3dE9xK`, which opens the same page:
[Short share links](share-links.md). What follows is the long form, which
both are made of.
`lib/solve/solve-link.ts` writes and reads it (`encodeSolveLink`,
`decodeSolveLink`). The data is bits, most significant first, made into
bytes (the last filled with zeros) and then base64url without padding. It
keeps only what the result shows: no record id, account, date, star, or
smart cube name or address.

Version 1, in order:

| Field | Bits |
| --- | --- |
| version | 8: `1` |
| kind | 2: `cfop`, `cross`, `f2l`, `ll` |
| timer | 1: hand, cube |
| penalty | 2: none, +2, DNF |
| time | Exp-Golomb k=10, ms |
| inspection | 1: present; then Exp-Golomb k=10, ms |
| scramble | 1: packed (0) or text (1). Packed: Exp-Golomb k=4 move count, the first move 5 bits (0-17: U, U2, U', R, …, B'), each next 4 bits, one of the 15 moves of the five other faces in the same order. Text (a scramble that is not face moves, no face twice running): Exp-Golomb k=5 length, then 7-bit ASCII |
| holding | 2: none, colours (then 5 bits, one of the 24 top and front pairs, top in `CUBE_COLOURS` order, then front), a name of older records (then 3 bits, `CUBE_HOLDINGS`) |
| scramble holding | 1: present; then 5 bits as above |
| cross colour | 1: present; then 3 bits, `CUBE_COLOURS` |
| turns | 1: present; then Exp-Golomb k=6 count, 3 bits k, and for each turn 4 bits (face in `FACES` order x 2, + 1 for a counter-clockwise turn) and Exp-Golomb with that k of the time since the turn before (the first: since 0) in 10 ms |
| split | 1: present; then 3 bits cross face, 3 bits stage count, and for each stage end Exp-Golomb k=2 of how far past the end before it (the first: past -1) |

Exp-Golomb with k low bits writes `v` as `floor(v / 2^k) + 1` in binary,
after as many zeros as it has bits less one, then the k low bits; the
turns' k is the one that writes them shortest. Turn times are rounded to
10 ms, each from the solve's start so the rounding does not add up; the
time itself is kept to the millisecond. The move count is not kept: it is
counted again from the turns and stages, as the screens count it.

A newer version keeps the first 8 bits as its number, so a link from it is
refused here rather than misread; this version reads versions 1 and 2.

Version 2 is a solve with holds (see A solve from a video), and only such
a solve is written as version 2: every other record gives version 1, byte
for byte as before. Its first 8 bits are `4` (2 and 3 are a practice
attempt's), then version 1's fields with turn times in 1 ms (a change of
holding joins a turn by a few milliseconds), then:

| Field | Bits |
| --- | --- |
| holds | Exp-Golomb k=2 count less one, 3 bits k, then for each a holding (5 bits, as above) and its time: the first's a sign bit and Exp-Golomb k=6 of ms from the first turn, each other's Exp-Golomb with that k of ms after the one before |

Reading refuses version 2 data as version 1's, and also holds without
turns, more than 500, a holding past the 24, times past a day either way,
and holds that go back in time. Reading the holds against the turns is
bounded (a move is at most 8 quarter turns, a change is tried against at
most 16 turns), so any data of the longest length reads in a few ms, in
the page and in the server code that draws the link's card.
Reading refuses data longer than 4,096 characters, a value out of its range
(times up to a day, 2,000 turns, 64 packed moves, 200 characters of text),
bits left over past the last byte's zeros, a scramble that cannot be
followed, and turns that, made from the scrambled cube, do not end each
stage where the split says; a record whose turns do not replay to its
stages (the cube resynced mid-solve) gets no link (Copy link is not
offered, and Post to X gives the site's address).

The length, from `scripts/verify-solve-link.mts` (developer cube solves,
machine-paced and human-like, and solves timed by hand): about 2.4
characters a turn, so a CFOP solve of 60 to 100 turns is 130 to 190
characters, 150 turns about 300; a cross alone about 40, F2L and LL 70 to
115; a solve timed by hand 16 to 27. The link adds `https://cfop.app/s?d=`.

#### A practice attempt's link

One attempt of a practice (F2L, OLL or PLL, a case's practice or random
practice) is shared the same way, on the same page (`/s?d=…`):
`lib/practice-link.ts` (`encodePracticeLink`, `decodePracticeLink`) with
the same bits, Exp-Golomb and base64url. Its first 8 bits are `2`, so a
solve's link (version 1) reads as before and each reader refuses the
other's; `3` for a smart cube's attempt held with a top other than yellow
or white, its holding then in 5 bits (as a solve's colours). In order:

| Field | Bits |
| --- | --- |
| version | 8: `2` (`3`: the holding in 5 bits) |
| practice | 2: `f2l`, `oll`, `pll` |
| case | 6: its index in `F2L_IDS`, `OLL_IDS` or `PLL_IDS` |
| algorithm | 1: packed (0) or text (1). Packed: Exp-Golomb k=3 move count, each move 7 bits: one of U D R L F B u d r l f b M E S x y z with no suffix, 2, ' or 2'. Text (a move outside those, such as R3): Exp-Golomb k=5 length, then 7-bit ASCII. Brackets are dropped |
| time | Exp-Golomb k=10, ms |
| recognition | 1: present; then Exp-Golomb k=10, ms |
| move count | 1: present; then Exp-Golomb k=3 |
| smart cube | 1: present; then 3 bits holding (`CUBE_HOLDINGS`; version 3: 5 bits, one of the 24 top and front pairs as a solve's), the setup as a solve's scramble is written, Exp-Golomb k=6 turn count, 3 bits k, and for each turn 4 bits (as a solve's) and Exp-Golomb with that k of the ms since the turn before |

Turn times are kept to the millisecond, not 10 ms: whether two turns of
opposite faces read as a slice (60 ms apart) depends on them, and an
attempt is short. Reading refuses what a solve's does and an attempt
whose setup cannot be followed or whose moves do not replay. From
`scripts/verify-practice-link.mts` (every F2L, OLL and PLL preset in every
holding, with the developer cube's pace and without): 26 to 172
characters with a smart cube (87 on average), about 23 without.

The page shows the attempt as its result is shown in the practice
(`PracticeResultPage`, below), to look at only, with **Practice this
case** (the case's page) under its figures; the header names the case.
Its title is the case and the time (`T Perm 1.577 — CFOP Trainer`) and its
card the attempt's image laid out 1200 x 630: the case, its name and the
algorithm on the left; the time, Moves, TPS and Recog and the moves made
on the right.

The page (`app/s/page.web.tsx`, `SharedSolvePage`) is the result's screen
(`SolveResult`), with nothing that changes the solve: the scramble with
Try again (the viewer's own solve of its kind from that scramble, with the
viewer's settings; a solve timed by hand is shown held as the viewer's
scramble orientation), the cube with its steps and Play (below), the time,
its figures and the stages with their play buttons. The header names the
kind (CFOP, Cross, F2L, LL), read from the link. A link that cannot be
read shows a short note and the way to the top page. The page is drawn on
request (the one page not prerendered), so its metadata carries the solve:
its title is the kind and the time (`CFOP 12.345 — CFOP Trainer`), it is
not indexed, and its Open Graph and X card image is `/api/solve-card?d=…&v=…`,
the share image's card laid out 1200 x 630 (1.91:1, X's large card) in
English and the dark theme: the scramble across the top, the cube beside
the time, its figures and the stages' times as a band (the four pairs as
one F2L, the two layers as one LBL or M2L, Roux's four each its own). The same address gives the same image, so it is cached for a year
(`immutable`). `v` is the drawing's version, a hash of `lib/share-image/`,
the images' fonts, cube and logo taken at each build (`next.config.ts`,
`card-address.ts`), so a changed drawing has a new address and no cache
gives the old picture for it; an address with no version or another is led
to the current one (307, not cached). That is also how the Share dialog
asks for the card ahead, so an app from before asks for the right one. What
X and others keep of a post already made stays as it was. `robots.txt` disallows `/api/` but allows `/api/solve-card`:
X's crawler obeys it, and shows the card without its image otherwise
(`scripts/verify-card-images.mts`, CI). Both are web only (`.web.tsx`, `.web.ts`); the app's links
point at https://cfop.app.

Under every result's cube (the result, a solve's page, a shared solve),
`ReplayControls` is the replay's own two rows, so the line has the
column's width on a phone too: first the solve's time as a line in its
stages' colours with their names over it; under it, in the middle, a round
green play button between quiet buttons a move back and on, and outside
those a stage back and on, as a video's chapters (in a stage, to its head;
at a head, to the one before's; after the last, to the end; while it
plays, it plays on from there). The pace is on the left, where the steps
stand on the right, the two columns as wide so the play stays in the
middle. Play (or a tap on the cube) plays the solve at the pace it was
made: each move when it was made on the solve's clock (its last turn's
time, `SolveReplay.moves[].t`), each turn cut short to the time before the
next (`made.ms` in `VirtualCube`), after half a second on the scrambled
cube. From its first move to its last it takes as long as the solve did,
over the pace chosen: 0.2x, 0.5x, 1x, 2x or 5x (a pace kept from
before that is no longer offered reads as 1x), a small pill opening a
vertical slider above it (`ReplaySpeedControl`, snapping to the paces and
changing it as it is dragged; arrow keys too), kept on the device
(`lib/replay-speed-store.ts`, never the account; a shared solve's viewer
keeps their own). A pace chosen while it plays takes over where the clock
is. Pressed again it pauses, at the end it plays again; the step buttons
and a stage's row stop it.

The big time follows the replay (`ReplayClock`): running a frame at a time
on the same clock as the moves while it plays, then where the cube stands
(the time its last move was made) when paused, stepped, sought, sent to a
stage or a stage's row plays; a shade lighter (zinc-500) all that time, so
a time on the way does not read as the result. Before the replay is first
used, at its end, and whenever it stands still at its start, it shows the
time recorded, in its own colour, not 0.000. While the knob
is in the hand the clock goes with it, at the very start too, and reads the
time recorded once it is let go there. The
recorded time is laid under it unseen, so the digits keep its width and
place. A time with +2 or DNF, a solve timed by hand and a shortest cross
on the cube (no times) keep the time recorded.

On the line the fainter part of a stage's colour is its recognition
(Recog), from where the stage before ended to its first turn, and the
stronger part its execution (Exec). Every bar of stages says it so, on
Stats and in the records lists too, with the shades from one place
(`recogColour` and `stageFill` in `SolveStages.tsx`; only what has not
played on this line sets less). Recog there is as long as in the
stages table: both read `modeRecordStages`. A stage without recognition
(the first one, one skipped) has no faint part. The line lights up to
where the replay is; what has not played yet is dimmed, recognition and
execution alike. A line with no recognition at all (a cross alone) is one
colour, dimmed a little more until played. `scripts/verify-replay-recog.mts`
(CI) reads the drawn line against the table, with holds too.

All of the line, the names' row too, is pressed and dragged, by a mouse, a
finger or a pen (`hooks/useReplaySeek.ts`, `lib/replay-seek.ts`): the knob goes under the
pointer (the last 6 px at each end are the end), the clock to the time
there and the cube to how it was then, its last move made, and they follow
it, outside the line too, until it is let go. A replay that was playing
waits while it is held and plays on from there; one at rest stays. A finger
seeks once it moves along the line, rests on it or lifts; moving up or down
first, it scrolls the page, and a touch the page or a swipe from the
screen's edge takes over leaves the replay as it was. A pointer is measured
against the line's drawn width: a result is grown by CSS `zoom`, which
`clientWidth` does not count. The time sought is kept outside React's state
(`HeldPlace`), so a drag draws only the line and the clock each frame. The
line is a slider for the keyboard and a screen reader (Home and End, up and
down; left and right are the step buttons' keys). `scripts/verify-replay-seek.mts`
checks all of it (CI). The names are centred over their stages,
kept inside the line; where they would touch, the four pairs share one F2L
(the two layers one LBL or M2L, by the one made first), and where even that does not fit, the shortest stages' names are left out.
The stage the cube is in has its name darker, as its row is lit in the
stages. Until the solve is first played, the play button breathes out a
ring a few times and the cube turns its first face turn (past any rotation
that leads it) a little way and back, slowly (`calm` in `CubeGuide`).
Nothing plays by itself, a shared solve's page included.

A stage's figures and moves are on the solve's own page: pressing its row
takes the cube under the scramble to where the stage began, and the arrows
(and the arrow keys) play its moves to their end, forward or back
(`recordReplay` in `lib/solve/mode-record.ts` replays the turns from the
scrambled state, each move read as made, a slice turning the frame, and
gives the steps each stage runs between).

Where they are kept (`lib/solve/solve-library.ts`, wired in
`lib/solve-store.ts`):

- A guest's solves stay in IndexedDB (`cfop-solves`, store `solves`) on the
  device.
- A signed-in user's solves are in the account: one row each in the
  `solves` table, read directly (own rows only) and written through
  `save_solves` / `delete_solves`
  (`supabase/migrations/20261126000000_solves.sql`). They are outside the
  account document, whose allow-list older app versions and the server
  enforce, so older versions never see them. Every change (a new solve, a
  penalty, a delete) is saved at once and kept in an outbox in localStorage
  (`cfop:solve-outbox:v1`) until the server has it, so a solve timed offline
  is saved later. Saving shows nothing: a failed save is tried again by
  itself (after 2 s, then longer, up to a minute) and when back online.
- A signed-in user's solve goes to their outbox whenever it is finished,
  whether or not anything has read the list or the account has loaded (solve
  pages do not wait for it, `AccountBoundary`). Until it has, the session on
  the device says who is signed in (`storedUserId` in `lib/supabase.ts`,
  `solveSource` in `solve-store.ts`), also when the app was opened offline
  with a session it could not renew. An outbox is
  sent only with its own user's session. While it is not known who is signed
  in, a solve is kept on the device: it goes to the user the page then
  finds, and stays the device's when that is a guest or cannot be told, or
  when the page was closed first. Changes made while a list is being read are put over it.
  `scripts/verify-solves-reach-account.mts` checks this in the browser with a
  stand-in Supabase. Practice's times and moves offline: `docs/accounts.md`,
  The copy on the device. When the account is gone, its outbox is kept as the
  device's solves or dropped with the other changes that wait
  (`settleWaitingSolves`).
- Signing in offers to bring the device's solves into the account, once per
  account and device (`cfop:solve-import:v1`). Choosing to import device data
  at the first sign-in brings in what the device had then, without asking;
  chosen in a version that did not note when (before `cfop:left-solves:v1`),
  the offer asks. Ids are kept, so an import never doubles a solve; the
  device keeps its copies, and solves the account has had (including ones
  deleted there) are not brought back. The records icon shows while there is
  an offer, also without a solve in the account.
- Versions before 02ebdb7 (the iOS app before 1.1) could leave a signed-in
  user's solves on the device. Nothing says whose they are, so the same offer
  is made **once more** per account and device, also to someone who answered
  before (`lookBack`, `askAgain`): it counts the solves of every kind from
  26 November 2026, when accounts began to keep solves, to the first run of a
  version that looks back (`until`), that the account does not have and, as
  far as can be told, never had. After an import that is those made after it:
  every copy the account still has was saved at the import or later, and a
  solve from before then that is missing was deleted. Only when nothing of an
  import is left in the account can this not be told, and they are offered.
  "Add" brings in the solves counted; either answer ends it and leaves the
  earlier choice as it was. An ordinary offer not answered yet comes instead,
  and its answer settles this too.
- The look-back runs once the account has loaded, when the page is idle and
  nothing is timed. It asks the account only for the ids it has, and only
  when the device has something to look for. `cfop:left-solves:v1` keeps how
  far it has come; what fails is done again when back online, in the
  foreground or on the next visit.
- When the server has no `solves` table yet (the migration is not applied), a
  signed-in user's solves stay on the device as before, and the records say
  so.
- A solve page's records icon shows once there is a solve. The device notes
  whether each kind had solves when last loaded, per account and for the
  guest (`cfop:solves-seen:v1`), and the icon follows that while the solves
  load and when a load fails, so it shows at once and stays (WebKit can
  leave IndexedDB, or a request, without an answer after the background).
  A failed load with nothing noted shows it too: the records it opens say
  what went wrong and try again. Loading an account's solves gives up after
  15 s; the solves loaded before in the session stay listed meanwhile.

Settings (scramble orientation and inspection per kind) are in the practice
settings (`solves` in `pll-app:practice-settings:v1`), so they follow the
account like the other settings. The scramble orientation is kept as `top`
and `front`, which older versions read as their one holding for the
scramble and the solve; a holding they saved is read here as the scramble
orientation. The version with a cross colour setting kept it as `cross`
beside them: it is not read, and is left out when the settings are saved
(that version then reads white). Versions older still drop `solves`
altogether; the solve settings then go back to their defaults.

## A practice attempt's result

An F2L, OLL or PLL practice's result (`components/PracticeTimer.tsx`) is
laid out as a solve's: the **Algorithm** panel where the setup was (the case
as its list draws it, its name and the algorithm as practised, quiet; moves
not in it are shown only on the timeline), the 3D cube with the solve's
controls (pace, to the start, a move back, play, a move on, to the end, where
it is), the move timeline under the cube, the time (`ReplayClock`) with the
case's ao5 or the session's mean under it, then Moves, TPS and Recog (with a
smart cube that timed it) as a solve's figures, and what can be done: on the
practice's result Retry / Next (Space); on a shared one Practice this case.
When it was and Share stand in a row of their own, never in the panel, so
Share and Delete read as the attempt's, not the algorithm's (no Undo, as a
solve's result has none: a time is deleted from its page in the case's
times). The timer's frame, above, says when it is in two columns.

The replay (`lib/practice-replay.ts`): with a smart cube, the attempt's
turns read as moves (slices included) from the case's cube, each at the
time it was made; without one, the algorithm's moves spread evenly over
the time. The timeline runs from the
first move to the last (Exec only: Recog is a figure, not on it).

With a smart cube it is in proportion to time (`components/PracticeRuns.tsx`,
`lib/practice-runs.ts`): each move a block ending when it was made, at
most the attempt's usual move (the median time before a move) long, so a
pause is a gap. A move whose time before it is over twice the usual and
0.15 s over it starts a new run; each run is a block on a band lit in the
case's colour (PLL red, OLL yellow, F2L green) up to where the replay is,
the solve's knob there. Over the band the pace (TPS) is a faint area: each
move a bell 0.8 of the usual move wide (50 ms at least) summed, divided
near the first and last moves by the part of the bell inside the attempt,
so a quick pair is smoothed in, a pause falls to 0 and the ends do not
sag; gray, the part played in the clock's colour over it. Each pause's
time (as the stages table writes it, 0.4s) is in its gap where it fits, all
of them in one size: `text-note`'s, or down to 10 px where one fits only so.
Each run's moves are written over its block as buttons (a press goes to
the move, the one the cube is at is darker, a move not in the algorithm
amber); a press or a drag anywhere else on the timeline goes to the time
under the pointer, as on a solve's line. The words stay on
one row: each as near its block's middle as it can be (the least squared
shift, WORD_GAP 8 px apart, inside the line) while still covering 12 px
of its block (or all of a narrower block), in the first of 12 px (on the
screen only where `text-note` is 12), 11 px,
11 px with the moves 0.2 em closer, 10 px so, that fits. Only when none
does, every other run's words go under the band (a thin line from the
block to them), and those that fit back over it return; an attempt too
long to write even so has its runs as a wrapped paragraph over the band.

Without a smart cube the moves are only spread evenly over the time, so
it is one line with no moves on it, lit in the case's colour up to where
the replay is, the solve's knob there, pressed and dragged as a solve's
line. The algorithm in the panel lights the move the cube is
at instead.

Play starts after the solve's short lead on
the case and runs the clock over Exec, which is the time a cube-timed
practice records (first turn to last), so it ends on the time recorded;
until it is first played the cube hints at its first turn. The result's
cube shows the case without the hidden top rows a practice floats beside
it: the panel has the case's figure. An algorithm the cube cannot follow
(a repeat such as `(r' D r U2)5`) shows the panel, the time and its
figures without a cube.

The session's page lists its attempts under its figures, the latest
first (its number, the case, the time and TPS); a row opens the attempt
(`?attempt=<key>` on the session's page) as its result was shown, with
Share. The session's figures count its own attempts only; each attempt is
also saved to its case's times (below).

### A case's times

Practice saves each attempt's time to the algorithm it was solved with
(`times`, in the account document, or on the device as a guest; built by
`lib/practice-times.ts`): case practice to the algorithm it practises,
random practice to the one the case was drawn with, its starred algorithm.
A case with no algorithm left (all deleted) is drawn with its first preset,
and its first attempt registers that preset (starred, as a case's first
algorithm is) to take the time. Each time carries the practice it came
from (`scope`: `random` or `case`; times from before have none), which the
list does not show. A case's times (`/pll/T/times`, `TimeHistoryPanel`)
list them as the records list solves (`TimeRow`, as `SolveRow`): the time,
Moves and TPS when a smart cube timed it, how it was timed and when, and
the algorithm when the case has times of more than one. Every row opens
the time's page (`/pll/T/times/detail?id=<time id>`, `CaseTimePage`): the
attempt as its result showed it (`PracticeResultPage`), with a row over
the panel: when it was recorded and how it was timed at the left, Share
and Delete (asking first) at the right; no Retry or Next. Deleting there takes the time and
the cube's records of it.

A cube-timed attempt also keeps the cube's record of it beside the time,
by the time's id (`PracticeSolveRecord`, `lib/practice-solve.ts`): the
algorithm as practised, the setup, the holding, the turns with their
times, recognition and execution, and the practice (`scope`). These are kept as solves are, by a
second library (`solve-store.ts`): a guest's in IndexedDB (`cfop-solves`,
beside the solves), a signed-in user's in the `solves` table with the
kinds `pll-practice`, `oll-practice` and `f2l-practice` (no migration: the
table takes any kind), through an outbox of their own
(`cfop:practice-solve-outbox:v1`). The device's go into the account that has
their times, without a word and whatever was chosen for the solves, once per
account and device (`practiceLeft` in `solve-store.ts`): times imported at
the first sign-in keep their ids, and so do those an earlier version saved to
the account while it left the moves on the device. One whose time the account
does not have stays where it is, as it may be someone else's. An
attempt whose id is not a UUID (a browser without `randomUUID`) stays on
the device. The device's smart cube solves (`smart-solve-store.ts`) keep the same id.
Deleting a time deletes both; deleting an algorithm deletes its times'
(`lib/forget-cube-records.ts`). A device's smart cube solve with no time
(random practice before its times were saved, or a time of another
sign-in) is no longer shown; the settings panel's Delete all removes it.

A time timed by hand shows the algorithm's moves spread over the time, as
its result did. A time from before the cube's record was kept beside it
shows the device's smart cube solve recorded with it (by its time and
when), when this device has one; else it shows as one timed by hand, with
the algorithm as it is now.

Its share image (`/api/share-image`, `PracticeSharePayload`) is 3:2 in the
app's theme: the Algorithm panel (the case drawn as its list draws it: the
last layer from above for OLL and PLL, the cube with the last layer grey
for F2L; its name; the algorithm), the time with Moves, TPS and Recog
beside it, and the moves made as the timeline draws them (in proportion
to time with a smart cube's times, each move's `at` in the payload; even
stretches without). Its link is
under Share link above.

## A solve from a video

A solve read from a video (by a developer's tool now, later perhaps by the
iOS app) knows more than a smart cube reports: how the cube was held in the
hands. A record may carry it as `holds`: `{ t, holding: { top, front } }`,
on the turns' clock, the first how it was held from the start and each
after it a change (`lib/smart-cube/holds.ts`). Nothing in the app makes
such a record yet; one opens from a version 2 share link. `turns` keep
their meaning (outer turns seen from the centres), and a record without
`holds` reads exactly as before.

With holds, the turns are read by them instead of the 60 ms window
(`readTurns`' `held`, `planHolds`). A wide turn or slice turns the centres
too, so it arrives as an outer turn (or two opposite ones) with a change
of holding about the same axis: f is B with z, r is L with x, M is R and
L' with x'. A change joins the turns near it as one move only when it is
exactly the rotation they explain (same axis, way and amount) and it is
at most 40 ms from the nearest of them (every turn of the move within
120 ms, for a half turn's two quarters or an M2's two pairs): a video's
frames are 33 ms apart at 30 fps, so a change read from one lands within a
frame or so of the turn that made it, while a rotation made after a turn
is a motion of its own. Any other change is a rotation (x, y,
z, about one axis each), placed before the first turn after it.
Rotations in a row on one axis merge as turns of one face do (y y' is
none, y y is y2). Rotations count no move; a wide turn and a slice count
one. A stage's recognition still runs to its first turn, rotations
included. A stage that ends between a slice's two turns reads its parts
as outer turns and the rotation after them, as the window does.

The replay turns the cube in the hands as the holds say: a wide turn or
slice is one motion, a rotation a step of its own (played at the pace of a
turn, not counted in the move count by the buttons), and every step,
stage and point on the timeline lands on its holding. Developer mode's
time scale moves the holds with the turns, a change near a turn keeping
its distance from it, so a solve reads the same scaled, in its link too.

The holds travel with the record wherever it goes: the device keeps the
record whole, the account's `solves` row keeps it as `jsonb` (64 KB at
most), and parsing keeps fields it does not know. An older version (a
stale tab, the iOS 1.0 build) reads such a record as one without holds
and keeps `holds` when it saves a change (a penalty, a star), but a link
it makes is version 1, without them. A record whose `holds` cannot be read
is kept without them.

Before visitors can make version 2 links, the privacy policy's sentence on
share links (`privacy.data.body`: "the link itself contains that solve…")
has to say that the link also holds how the cube was held.

### Making a link

```sh
node --import ./scripts/register-src-alias.mjs scripts/holds-link.mts solve.json [--origin https://cfop.app]
```

prints the link on stdout and each stage's moves as read on stderr. Its
input, a JSON object:

- `scramble`: face moves, white top and green front unless
  `scrambleHolding` (`{ top, front }`) says otherwise.
- `turns`: `{ face, amount, t }`, outer turns in the centres' frame (white
  U, green F): `face` one of U R F D L B, `amount` 1 clockwise, 3 or -1
  counter-clockwise, 2 two quarters at once; `t` in ms.
- `holds`: `{ t, holding: { top, front } }` in time order, colours white,
  yellow, green, blue, red, orange; the first is how it was held before.

Times may start anywhere, on one clock for turns and holds. The solve
starts at its first turn (0 on its clock, as the cube's timer does) and
ends at the turn that solves the cube from the scramble; later turns are
left out. It is held from the start as the holds say 120 ms before the
first turn (a change that close may be part of the first move); changes
before that are left out, later ones kept with their times from the first
turn. Other fields (a `notation`, a `note`) are ignored.

## Checks

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-holds.mts
```

Solves with holds, made up and turned by a stand-in solver: a rotation in a
pause, wide turns of every face either way with the change before and
after the turn, M, M2, M' and E, S, a rotation right after an unrelated
turn and after a turn on its axis the other way, a change just outside
the window, rotations merging in a pause, and a wide first move. Each reads
as made, every move is held as the holds say, every replay step plays in
cubing.js from the cube before to the cube after (and as setup-guide.ts
reads it), the stages, moves and replay agree, a solve scaled in developer
mode and its link read the same, version 2 round trips to the millisecond
and a record without holds writes version 1; storage keeps holds and drops
broken ones; cut, flipped and hostile version 2 data is refused or read in
time.

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-solve.mts
node --import ./scripts/register-src-alias.mjs scripts/verify-practice-link.mts
```

Scrambles (face turns, no face twice in a row, 15-21 moves, reach the drawn
state, solve back; on a clock that goes with the search's work,
`scripts/search-clock.mts`, so not hanging on the machine's speed; and with the
time up at once, where a state not solved in time is thrown away, reach the
last state drawn), routes between states, +2 / DNF in the best and ao5 /
ao12, the inspection's boundaries (counting up), the three screens and what
the timer shows on the way (holds without a cube, with and without
inspection, the cube ready), each stage's recognition and execution, the turn over to the cross colour from
all 24 holdings, the cross colour read and stage ends for every scramble
orientation with every cross colour, in every colour an X-cross, a cross
broken and built again, OLL, PLL and last-layer skips, a stray cross of
another colour first and solves routed from random scrambles, the 27
November record and records with a cross colour set read again, older
records that do not replay (stopped early), each stage move by move (each
step the move made in the frame held then, slices turning it, a skipped
stage one point), the guide's re-routing, records from older and newer
versions, and the move between device and account (offline outbox, failed
saves, the import offer, a server without the table) with in-memory
backends. The migration was checked in PGlite with stand-ins for Supabase's
auth schema and roles.

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-two-layer-method.mts
```

LBL, M2L and F2L read as made (see A layer at a time): developer cube
solves of each, every cross colour, CFOP and F2L-only, plain and human-like;
a pair first, two or three pairs first then a layer at a time, two or
three pieces of a layer then pairs, a slot lifted out and put back on the
way; the stages, moves and replay with the layers in place of the pairs;
a share link of an LBL and an M2L solve read back the same; and the share
image's stages by these names and by the ones apps from before send.

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-roux-method.mts [roux|cfop|layers|traps|shown]
```

Roux read as made (see Roux): 240 developer cube solves, every bottom colour
with every side first, their SB and LSE written as made; 240 each of CFOP,
LBL and M2L and the traps never read as Roux; M turned slowly in LSE; what a
Roux solve shows and leaves out, its link and share image, and Stats with
Roux solves among CFOP's. In CI, about 20 s; a part runs alone by its name.

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-cmll-case.mts
```

CMLL's cases: the 42 algorithms and the solved corners are all 43 states there
are (648 but for turns of the top), each set turned one way, the names in a
mirror as the algorithms are; read alike for every bottom colour and side, from
either end and with the slice turned anywhere; 300 Roux solves each with a name
or a skip, and CFOP solves as before. In CI, about 10 s.

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-x-cross-zbll.mts
```

XCross and ZBLL: one to three pairs on the cross's last turn named in every
colour, four not; ZBLLs of every set named from every side and after any AUF;
none for every OLL preset and COLL followed by a PLL skip, two algorithms in a
row, or a beginner's corners twisted last; 120 solves of each method with no
ZBLL; what such a solve shows, its link and share image; and its figures apart
from the ordinary ones'. In CI, about 25 s.

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-replay-home.mts
```

A replay's end turned back: CFOP solves of every cross colour led by
slices (M', M2, E, S' and a mix), wide turns and neither, each turned back
by the rotation from its last step's holding to its first to the cross
colour at the bottom and the first front colour in front, with a rotation
exactly when the solve turned the cube in the hand.

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-solve-link.mts
```

Share links: solves of every kind by the developer cube (machine-paced and
human-like), long ones with wasted turns, and solves timed by hand, written
to a link and read back as the record (turn times to 10 ms), the stages,
moves and replay the same; the length by turns; and data cut short,
changed, padded, oversized, random or of another version refused without
throwing, each read in under 200 ms.

## Modes

Besides CFOP, the cross, F2L and the last layer can each be solved on their
own. Each goes as a CFOP solve does: the scramble makes the cube as it would
be just before that part, and the solve ends when that part is done. Their
pages are CFOP's (`ModeSolve` with the mode): the same three screens,
settings (per mode), smart cube guide and test cube. The result lists the
mode's stages only (Cross; F2L1-4, or LBL1-2 or M2L1-2; OLL and PLL) with the cross colour's
figure for the cross and F2L (not for the last layer, whose cross was
there before), and the records (a page under it) are the mode's.

| Mode | Scramble leaves | A smart cube stops at | Stages |
| --- | --- | --- | --- |
| `cfop` | a random state | solved | Cross, F2L1-4, OLL, PLL |
| `cross` | a random state | a cross of any colour | Cross |
| `f2l` | the cross solved, the rest random | the cross and its four pairs | F2L1-4 |
| `ll` | the first two layers solved, the last layer random | solved, the last AUF included | OLL, PLL |

### Definitions

`lib/solve/solve-modes.ts` (type imports only, so the top page can read it
without the solver): `SOLVE_MODES` is `['cfop', 'cross', 'f2l', 'll']` and
`SOLVE_MODE[mode]` has `event` (the records' kind, the same as the mode),
`slug` and `href` (`/solve/cfop`, `/solve/cross`, `/solve/f2l`,
`/solve/ll`), `label`, the name shown everywhere (Full Solve, Cross Solve, F2L Solve,
LL Solve), `word` its first word (the top page's tile),
`name` and `description` as message keys (`solve.mode.<mode>.name`,
`.description`, both locales), `stages` (a run of `CFOP_STAGES`),
`solvedBefore`, `goal` and `setsCross` (f2l and ll leave a cross of a set
colour, white unless chosen: `DEFAULT_MODE_CROSS`). `modeOfSlug(slug)`
reads a page's slug. `SOLVE_MODE_ENTRIES` in `src/data/home-entries.ts` is
the top page's solve group (CFOP `featured`); the cross is drawn as a cross
(`art: 'cross'`) and the last layer uses PLL's drawing (the top layer lit). Settings are per mode as they
are per kind: `solveSettingsOf(settings, mode)` and `setSolveSettings(mode,
...)`.

### Scrambles

`lib/solve/mode-scramble.ts` draws each mode's state uniformly and turns its
two-phase solution around, as CFOP's are made:

- cross: any legal state (as CFOP), except one with a cross of any colour
  solved or one face turn away (about 1 in 2000).
- f2l: the cross on one face solved, every other piece (the pairs and the
  last layer) anywhere and any way round.
- ll: the first two layers around that cross solved; the last layer's four
  corners and four edges anywhere in it and any way round, OLL, PLL and the
  AUF in one (62208 states), never solved or only an AUF away.

Every state is legal: twists and flips add up, and the corner and edge
permutations have the same parity (two free edges swap when they do not,
which keeps the draw uniform). No state reaches its mode's goal within one
face turn (`goalWithinOneTurn`), so a smart cube solve never ends on the
turn that starts it.

The cross is left on a face as the scramble is written: turned holding the
cube in the scramble orientation, it ends on the colour at that face. For a
white cross from white top, green front that is U; from yellow top it is D.
`scrambleCrossFace(scrambleHolding, cross)` gives the face; the scramble is
made for it, so a page makes a new one when the scramble orientation or the
cross colour changes.

Scrambles are face turns, never one face twice in a row, at most 21 moves
(in the checks: cross 19-21, f2l 18-21, ll 11-18, about 15 on average). For the last layer the search
looks for up to 60 ms for a shorter solution than the first (about 18);
for the others a longer look saves a move at most, so they stop at the
first within 21 as CFOP does. In Node on a Mac the tables take about 0.25 s
and then a scramble takes about 25 ms (cross, as CFOP; at most about 0.5 s),
6 ms (f2l) and 60 ms (ll). The first scramble shown waits for the tables;
later ones are made ahead and shown at once.

They run in the scramble worker as CFOP's do. `useScramble({ mode, face })`
(CFOP without an argument) gives `{ scramble, failed, next }`; underneath,
`scrambleFeed({ mode, face })` from `lib/solve/scramble-client.ts` is one
feed per mode and face with one scramble made ahead, for
`useSyncExternalStore`. `generateModeScramble(mode, face)` is the same off
the worker. The feed checks each scramble the worker sends
(`scrambleFitsMode` in `lib/solve/solve-goal.ts`: F2L's leaves its cross,
the last layer's its first two layers, the cross's no cross within a turn);
one that does not fit came from a worker of an earlier deploy, so the page
stops using the worker and makes its scrambles itself. That happened once:
the service worker answered the worker loader's request with an earlier
deploy's (see `public/sw.js`, now network-first for workers), and the F2L
and last-layer pages got CFOP scrambles.

### When a solve ends

`modeGoal(mode, cross)` (`lib/solve/solve-goal.ts`) is what stops the timer:
solved for CFOP and the last layer, any cross for the cross, and for F2L the
first two layers around the cross of `cross` (the colour the scramble left;
white unless given). A smart cube session takes it:
`startCubeSolve(scramble, frame, state, modeGoal(mode, cross))`; without
it the session stops solved as before. `restartCubeSolve(session, state)`
guides the same scramble again from where the cube is, keeping the goal.
`useCubeSolve({ mode, cross, ... })` starts each attempt with the mode's goal,
restarts with `restartCubeSolve` and records with `modeCubeSolve`.

The cross ends at the first turn after which a cross of any colour is
solved, colour neutral. A cross made on the way to another can end it
early: a cross shares one edge with each of its four neighbours, so once
that edge is in, the neighbour's cross needs three more edges home. In
solves of random-state scrambles that built the cross one edge at a time
by the shortest route (9 moves on average), a cross of another colour came
first in about 1 in 600 (50 in 30000, all but 4 of a neighbouring colour);
along the shortest route to the whole cross (6 moves), about 1 in 1500.
Waiting to see whether the solver goes on turning before ending would
catch those, but would not end a cross that flows straight into the first
pair (the next turn, an R say, breaks it), which is how many solvers end
their cross; it would also hold back every result. So the first cross ends
the solve, and the rare early end is the solve to undo. Taking only some
colours (one, or two opposite ones, which share no edge) would leave almost
none; the goal could take a set of faces if that is wanted.

### Stages, recognition and execution

`splitMode(mode, start, states, crossFace)` reads where each CFOP stage
ended, up to the mode's last: `ends` are `[cross]` for the cross,
`[-1, f2l1..f2l4]` for F2L and `[-1 x 5, oll, pll]` for the last layer (-1:
done before the first turn); for CFOP the same as `splitCfop` on that face.

Recognition and execution are cfop-split.ts's (see Stages): each
`StageResult` has `ms`, `recognitionMs` (from the end of the stage before
to the stage's first turn), `executionMs` (from that turn to the one that
finished it), `tps` (over the execution), `moves`, `skipped` and
`notation`. For a mode the stages before its first were done before the
first turn, so its first stage starts the timer and has no recognition, as
the cross has in CFOP: that look is the inspection (`inspectionMs`). A
skipped stage has neither, and the next stage's recognition takes in the
look that found the skip. `modeStages(mode, turns, reading)` keeps the
mode's stages of `cfopStages`.

### Records

A mode's record is a SolveRecord with `event` set to the mode, so each
mode's solves are their own list (`getSolvesSnapshot(mode)`), with their
own best, ao5 and ao12 (`solveStats` over that list), +2 and DNF
(`withPenalty`), inspection and sync, in the device's IndexedDB and the
account's `solves` table as CFOP's are. The kinds fit the table's `event`
rule (lower case letters, digits and hyphens). Older versions ask for
`cfop` only and do not read other kinds, so they never see these.

- `modeHandSolve(mode, scramble, ms, { penalty, inspectionMs })`: timed by
  hand (for CFOP the same as `handSolve`).
- `modeCubeSolve(mode, { scramble, scrambleHolding, cross, start, turns,
  penalty, inspectionMs })`: timed by the cube, with the session's
  `target` as `start` and its turns up to the goal (for CFOP the same as
  `cubeSolve`, which reads the cross colour from the solve). `cross` is the colour the
  scramble left (f2l, ll; white unless given); the cross alone keeps the
  colour it made (the bottom of the scramble orientation first when two
  were made at once). The record keeps `crossColour`, `scrambleHolding`,
  `holding` (the scramble orientation turned over to put the cross at the
  bottom), `turns`, `moveCount` and `split`.
- `readModeRecord(record)`: where its stages ended and the frame its turns
  are read in (`{ split, frame }`), null for a hand solve. A CFOP record as
  `readRecord` reads it (again from its turns), the other kinds as stored.
  `readRecord` itself reads every record as CFOP, so a mode's records go
  through this.
- `modeRecordStages(record)`: its mode's stages (`StageResult`s), null for
  a hand solve.
- `modeMoveCount(record)`: its moves, slices once (for CFOP,
  `recordMoveCount`).

These take a record of any kind, so one result screen and one records list
can serve every mode.

Signing in offers the device's solves of every kind, from any kind's page,
and importing (or the import chosen at the first sign-in) brings them all:
the decision is per account and device, not per kind. A kind with device
solves whose account solves are not loaded yet is read from the account
first, so a copy the account has is never written over. Leaving the page
asks first while changes of any kind are not saved (`library.unsaved()`).

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-solve-modes.mts
```

The modes' definitions and names, each mode's states (legal, the cross or
the two layers solved and the rest random, never within a turn of the
goal; the last layer's pieces spread evenly, OLL skips about 1 in 216),
scrambles for every mode and face (face turns, no face twice in a row,
lengths, the drawn state reached and solved) and in every scramble
orientation and cross colour (the cross on the colour asked for), the
goals, sessions that stop at each mode's goal (F2L at the fourth pair with
the last layer unsolved, the cross in every colour, an X-cross, a cross of
another colour first), stage ends, recognition and execution (with skips),
records of each kind made and read back (CFOP's through cubeSolve and
readRecord), and records of
several kinds between the device and an account (lists per kind, the offer
and import across kinds, the account's copy kept, unsaved changes).

### Optimal cross

A cross solve's result (and its page in the records) has an Optimal Cross
panel under its stages, where the stages go when it has none (a solve timed
by hand; such a result is then laid out as one with stages, never `flat`).
It lists the scramble's shortest crosses, one row for each of the six
colours under one heading (Shortest), with or without a cube, worked out from the scramble
alone (`stageOptimal` in `lib/solver/stage-optimal.ts` on
`lib/solver/optimal-cross.ts`, in the scramble worker; `findStageOptimal` in
`scramble-client.ts`, the same answer as the Cross stage's dialog):

- Rows: one per colour, no names; the colour is told by the square that
  starts the row (of several as short for a colour, the easiest to turn).
  Each row is the fewest moves (HTM, a half turn one) for its colour's
  cross, and none makes a cross of any colour
  before its last move (the solve would have ended there) where there is
  one such. Each row starts with the colour's square (`JoinedColours`, as
  the stages draw it).
- Written as the result's cube is held before it plays: with a cube, as
  it was solved (so the cross the solve made needs no rotation); for a
  solve timed by hand, as the scramble is held (the setting). Led by the
  rotation that puts the cross at the bottom from there (`turnedDown`:
  none, x2, x, x', z or z'), shown quieter and not counted in its Moves.
- Order: the colour the solve made first, whatever its length, in the
  same form as the others (its square tells it); then the other five,
  fewer moves first, colours of one length in `CUBE_COLOURS`' order. Turns of opposite faces in a row are searched in
  one order only (U D and D U are one sequence), written R before L, U
  before D, F before B. Of one length, the easier first: fewest B turns and
  rotations together, then fewest B turns, then fewest L turns, then the
  notation's order (so the list is the same every time); that picks each
  colour's row.
- Each row's play button plays it on the result's cube from the scrambled
  cube (`useCrossPlay`), as a stage plays; with a cube the step buttons then
  step it (the position shows its colour), and a stage's row or the buttons
  pressed again give the solve back. The cube is brought into view where it
  is not kept in view.
- While it is worked out the rows keep their room with a delayed loader, so
  nothing moves. The tables (one per colour, the four cross edges, 24^4
  entries) take about 50 ms to build once per worker; each scramble then
  takes about 0.1 ms (3 ms at worst).

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-optimal-cross.mts
```

1000 random states held in all 24 ways: three listed, the first the fewest
moves of any colour, shortest first, each as written (its rotation first)
leaves its colour's cross solved at the bottom, no cross before its last
move, the fewest moves for its colour (and, on a sample, the same as a
plain search over the whole cube), 8 moves at most, led by the fewest
rotations (none only for the colour at the bottom). Then cross solves
recorded by a cube, one from each listed cross of random scrambles: the
replay starts on the scrambled cube held with the cross made at the bottom,
plays no rotation, and the crosses written from that holding need none for
that colour.

### A stage's shortest moves

In Stages, the Cross row, each pair's, OLL's and PLL's (in every kind of
solve that has them) have a hint mark at the right end of the line of
the stage's moves (`SolveStages.hint`, `HintMark`): one small tinted box, a
badge's height and corners, as wide in every state as its widest ("12") so
the moves do not wrap again as its count comes in, and drawn over the
line's height so the row is no taller. A check alone on green when the
stage was already the shortest (or OLL / PLL was one of the case's
algorithms); a filled bulb and how many moves fewer the shortest is, both
in amber, when it was not; an
outlined bulb on a neutral tint until its answer is in, a loader in the
same box while a press waits (44 pt on a touch screen). The share image and
a shared link's card have none.

The result screens (a solve's result, its record page, a practice
result) show what can be pressed by its shape and use colour only for
meaning (green good, amber worth a look: Slow, a hint): a case that leads to its
page is an outlined chip with a small chevron (`LinkChip`), something that
opens in place a small tinted box (the hint mark), and a
mark that is not pressed (Stuck, a skip) a dashed outline with no fill
(`MarkChip`). The evaluation's figures and tags are not pressed, and a
stage's play is muted as the row's other marks, not green. The rest of the
app follows the same rule (AGENTS.md, Conventions).
The hint mark opens a dialog (`StageOptimalDialog`) with the stage's name and its colour
mark (a pair's slot colours as a line under the name, as its row has them;
the cross's colour only in its own row), the cube as the stage began (held as the replay holds it,
the cross at the bottom), the stage's own moves and count (Your moves), then under Shortest the
cross's six colours or up to three of the pair's (OLL's, PLL's) fewest moves, with how many fewer than the stage's ("−3",
"±0", "+1" for another colour's cross longer than the stage's; a check by Your moves when they were already the fewest). Each row's play
plays it on the dialog's cube from where the stage began. The dialog is
laid out as a case's page (`CaseDetail`) and as wide as its column
(`AppModal`'s `wide`, max-w-3xl): the cube in a panel at the case's cube
size (18 rem, smaller as the window's width or height allows) with the same
step buttons, then the moves in a card, a row each at an algorithm row's
height and type. The cube shows the stage's pieces in colour and the rest
grey, as a case's cube does (`lib/stage-stickering-mask.ts`): the picked
row's cross and the centres; the pair going in, the pairs already in their
slots as the stage began (no slot to use), its cross and the centres;
OLL's last layer by its top colour; PLL's last layer and the centres. A layer (LBL,
M2L), an OLL or PLL skip (or a case not matched), a skipped stage and a
solve whose turns do not replay have none. Everything is read from the turns as shown, so old records and links
have it; nothing is stored.

- Moves are HTM face turns (a half turn one move, slices not searched); the
  stage's own count is its Moves as the table reads it (a slice one move).
- Cross (`stageOptimal` in `lib/solver/stage-optimal.ts`): the six rows
  of Optimal Cross, one per colour under Shortest, from the scrambled cube,
  the solve's colour first. In a CFOP solve another colour's
  cross on the way does not end the stage, so it is not excluded (in a
  cross solve it is). "Fewer" and the event compare with the solve's
  colour's fewest.
- F2L (`lib/solver/optimal-f2l.ts`): the slot the stage's pair went into
  (as its colours name it, `stage-optimal-request.ts`), keeping the cross
  and every pair in place when the stage began; any face may turn (D and B
  too) if the rest is whole at the end. An iterative-deepening search over
  all 18 moves, bounded by 24^4 tables (the cross edges, and each slot's
  corner and edge with the two cross edges beside it and with the two
  opposite), lists every shortest sequence, then writes each as the cube
  was held as the stage began, as Your moves are, with no rotation before
  it (where the cube faced is not known, so a rotation would only guess):
  easiest first, fewest turns of any face but R and U, then fewest B and D.
- OLL and PLL (`lib/solver/optimal-ll.ts`): not a search (an optimal
  last layer runs to 18 moves or so, past what the worker can answer in a
  few hundred ms), but the case the solve met (`stage-case.ts`) and its
  preset algorithms (`src/data`), each after the AUF it needs and, for
  PLL, with the AUF after it that solves the cube. Written as the cube was
  held as the stage began, as a pair is: the rotations an algorithm begins
  with (before its first turn but an AUF) or ends with, and the one that
  would put the cross at the bottom, are left out and every move after
  them written as the same turn without them (`withoutOuterRotations` in
  `lib/cube-rotation.ts`: y2 R U2 R2 U' R is L U2 L2 U' L); rotations
  within an algorithm stay, and a wide turn joined with a turn of its face
  ("R' l'" made R2) is followed by the rotation it leaves. Counted as the stage's Moves are (a slice
  or a wide turn one move, turns of one face in a row joined); the three
  shortest, presets of one count in their order. Their rows' cube follows
  the algorithm's rotations, wide turns and slices.
- Every hint mark's answer is worked out in the background as the solve is
  shown (result, record, shared solve), in the scramble worker
  (`findStageOptimal`), and kept for the page's life. The dialog opens with
  its answer in, as large as it stays: as many rows as there are of the
  fewest (one to three), never room kept for more. A hint mark pressed before its
  answer is in shows the loader in its box, and the dialog opens when the
  answer comes. `stage_optimal_opened` is sent once per opening.

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-optimal-f2l.mts
node --import ./scripts/register-src-alias.mjs scripts/verify-optimal-ll.mts
```

Random states with the cross and 0 to 3 pairs in place, held every way:
each sequence as written (face turns only, no rotation) puts the pair in
and keeps the rest, only at its end, never turns the cube, and is the fewest (against a plain search
of the whole cube on states up to 5 moves from the goal). The last pair
(three kept) takes about 1 ms (16 ms at worst), its 9 tables about 0.2 s the
first time on a Mac. Every OLL, PLL and F2L preset without its outer
rotations turns the cube as it does with them, from every holding; every
OLL and PLL case set up on a cube held every way (the cross on any face)
is finished by each of its ways as written, a move at a time as the
dialog's cube plays it, with no rotation first and as many moves as the
presets took read with the cross at the bottom.
