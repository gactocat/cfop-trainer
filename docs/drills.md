# Drills

Drills repeat one skill. Two samples are being tried out, shown only while
developer mode is on: the top page's **Drills** group (after Solve), with a
tile for each. Others see nothing of them: the group is left out, their
pages send them to the top page, the pages say noindex and are not in the
sitemap. Text is English and Japanese only (`drills.*` keys are developer
text, so the other languages show English). Nothing is sent to PostHog yet.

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
  existing Haptics plugin, timed by the page).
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
where missed), each move a dot (green on the beat, amber off it), the stops
shaded. Ten attempts make a session; the eleventh starts a new one, and so
does choosing the other way of drilling, so a session is all of one way.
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
picked for PLL's Random. Each question favours cases not yet asked in the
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

## Checks

`scripts/verify-drills.mts` (CI): the moves and readings, every look of
every case (21 cases, 8 holdings, 16 AUFs) read back as its case, every
case's algorithms turned on a cube read as that case.
`scripts/verify-drills-browser.mts` (by hand, against a build with a
stand-in Supabase): the gates, the lookahead on the developer cube on the
beat, with two beats left out and with a pause, and the two-side quiz and
cube flows, right and wrong; `--shots <dir>` saves the screens.
