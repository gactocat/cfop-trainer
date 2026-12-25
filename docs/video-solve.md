# Solves read from a video

Developer mode, the iOS app only. The solves in a video, one or many (an
average filmed in one go), are read on the phone, each into its turns, its
scramble and how the cube was held (`holds`, [solve.md](solve.md), "A solve
from a video"), with a replay and a link. No video or frame leaves the phone,
and nothing is added to the records.

The same reader works live, in front of the camera:
[camera-solve.md](camera-solve.md).

## The reader

`src/lib/video-reader/`: one module per step, pure functions over typed
arrays, no platform code, so it runs in a worker, in any browser and in Node.
Frames come one at a time from a `FrameSource`
([video-frames.md](video-frames.md)): 30 a second, upright, the short side
540 px. They are not kept: about 1 KB of each is (where its faces point, its
pose, its colours).

| Step | Module | From | To |
| --- | --- | --- | --- |
| 1 | `find-faces.ts`, `find-in-video.ts` | a frame | the faces' corners, from a square that follows the cube; where it is lost, the places are searched where the picture moves |
| 2 | `face-pose.ts`, `square-pose.ts` | corners | which way each face points, how the cube stands to the camera |
| 3 | `read-colours.ts` | a face made square (`picture.ts`) | each colour's likelihood on each cell |
| 4 | `search-turns.ts` | all colours | the turns, back in time from the solved cube, by beam search |
| 5 | `drop-turns.ts` | turns, colours | the turns without those made and undone that the picture does not show |
| 6 | `how-held.ts` | poses, turns | the hold on every frame |
| 7 | `write-solve.ts` | turns, holds, the frames' times | outer turns, holds and notation, as the app keeps them |
| 8 | `colour-fit.ts` | colours, turns | one number: how well the solve explains the colours |

`reader.ts` joins them; `networks.ts` runs the two networks of steps 1 and 3
with onnxruntime-web (MIT) in WebAssembly, on one thread. The scramble is
made by the app's own two-phase solver from the first state: it leads to the
same cube, but is not the scramble that was used.

The search keeps 1,500 states. `timeTurns` then puts the turns it found on
their likeliest frames, trying every way: about 0.1 s, and the answer of a
search that keeps 4,000 (three times slower) on every frame of the check.

### Several solves in one video

`several.ts` reads each solve by itself, out of what was read of the whole
video's frames:

1. `solvedRests` (`split-solves.ts`) finds where every side seen shows one
   colour for a while: the cube rests solved there. A solve ends at the first
   such frame, and what is before it goes back to the end of the rest before. So
   the scramble, the inspection and the solve are in one part, and a video has to
   show the cube solved after each solve, not at its own end.
2. The search goes back from there through all of it.
3. `firstOfSolve` tells the solve from the scramble before it: the solve starts
   after the longest pause at which no cross is made.
4. Fewer than 15 quarter turns are no solve: the cube came into the picture
   solved, or was picked up and put down.

Between solves the cube lies on the table, is behind the hands or out of the
picture, and other cubes may stand about. `find-in-video.ts` therefore looks for
a lost cube where the picture has changed, near its last place first, and, while
the cube it follows stands still, also where something else moves. The frames of
a cube that never moved in the whole video are left out: it is part of the room.

The start and the end can be put right by hand (`readOne`): then no turn is
outside of them and the time is from the one to the other. The cube still has to
look solved near the end.

A search that keeps 1,500 states can drop the right turns on the way when the
cube is seen from straight above or turned fast. A second one, with 8,000, runs
where a solve scores below `LOW_SCORE` a sticker, and the better score is taken.
It takes about five times as long, so it is on only for solves up to a length
(`WideSearch.upTo`), which is 0, never, until a phone's times are known.

### The side the camera sees

The picture does not say which side of the cube is to the camera: the same solve
filmed from the other side looks alike, with a B where an F was made. It is asked
once for a video, as the camera stands still (`camera-side.ts`), and changes the
holds and the moves' names but no turn. Until then it is guessed: of the four
ways to stand to the camera, the one in which most turns are made on R. A camera
at a corner gives FR, BR, BL and FL to choose from in place of F, R, B and L.

### Red and orange

On some cubes the colour network takes most reds for oranges or the other way
round. Their hues still differ (`red-orange.ts`): the hues of the cells
read as either fall into two groups, the border lies midway between their
medians, and the share the network gave the two together is dealt out again by
the side of it a cell's hue is on. The sum stays, so no other colour gains or loses. A cell much paler
than the cube's own reds and oranges stays as the network read it: most of those
are a finger, whose hue is an orange's.

One border holds for the whole solve, so this is done after its last frame, and
the search is then run both ways: with the network's own numbers and with these.
The better score wins. Neither is right on every cube, so it is never one alone.
Where the border moves hardly any of the reds and oranges (under 6 %,
`HARDLY`) the second search is left out, as it would find the same: a cube the
network reads well costs no more time than before, any other twice the search.

### How sure the turns are

The fit alone does not tell a wrong reading from a right one: it is a mean over
the whole solve, so a last layer read as another algorithm hardly shows in it,
and a right one in odd light is worse. `sureOfTurns` (`sureness.ts`) is the one
rule, for a solve in front of the camera, one kept and read again, and a video's:

- the turns join the scramble shown to the solved cube, and any other reading is
  15 behind (`leadOf`),
- the fit is -0.75 or better,
- where ten quarter turns were made quickest, each took 1.25 frames or more.
  Made quicker, a wrong reading can lead as clearly as a right one.

Without a scramble nothing is sure. The rule says only what is written beside the
turns, never whether a solve counts. The limits lie between the readings at hand,
right and wrong, and there are few of the wrong ones; solves read by hand from
more cubes, rooms and hands may move them. `--red-orange` checks that no wrong
reading of the reference's solves passes.

A change of holding after the last turn is not part of the solve (the cube is
put down) and is left out in `write-solve.ts`.

## Checking it

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-video-reader.mts <hand-over folder> [--steps | --chain | --red-orange]
```

compares every step with the reference it was ported from, each on the
reference's own input, then runs the whole chain on the video's frames and
compares the solve. `--live`, `--live-behind` and `--live-mirrored` read the
same frames live ([camera-solve.md](camera-solve.md)). `--red-orange` compares the
border and the numbers made with it with the reference's, on solves whose reds the
network takes for oranges. The folder (networks, frames, the reference's arrays) is
private and stays out of the repository, so CI does not run this. The
parts can run at the same time, one named in each run.

Every step gives the reference's output. The whole chain gives the same
turns and holds in the same order, but not every time to the frame: the
square a frame is looked at in comes from the frame before, so the smallest
difference in a network's output (another build of the runtime is enough)
grows along the video. The reference itself does the same when a noise that
small is added to it.

`verify-video-split.mts <hand-over folder> [--wide]` does the same for two whole
videos with several solves: how many are found, where they start, and how many
have every turn right, with the first search alone and with the second.

## The screen

Settings, Admin console, 動画から読む / Read a video (`/video-solve`,
`VideoSolve.tsx`, its words in Japanese and English in `video-solve-words.ts`):
pick a video, wait (with a cancel), and see the list of its solves. One can be
added by hand where one was missed. No cube, no solved cube, under 3 seconds and
a cancel each have their own message.

A solve opens (`VideoSolveOne.tsx`) with, from the top, where it starts and ends,
put right on the video itself; the side the camera sees; its scramble; and its
result as any solve's, the replay held as in the video, with a button that copies
its link: a short one where the website gives one, else the long one
([share-links.md](share-links.md)).

A solve is marked 未確認 / Unconfirmed until its turns are known to lead from the
scramble typed in, by the rule above. One they do not lead from changes nothing.
The records have none of this: a link is all that is made. The video's copy and
what was read of it are let go of on leaving or with the next video.

`reader-client.ts` runs the reader in a worker (`reader-worker.ts`) and keeps
two frames on their way, so the page stays smooth and neither side waits.
Under the list is what each step took, also logged as
`[cfop] video-solve {...}`. On the simulator the screen opens without an
account and reads a file without a tap:

```sh
xcrun simctl launch --console-pty <device> com.gactocat.cfoptrainer -- \
  -CapacitorStorage.cfop:last-screen:v1 /video-solve -CFOPVideoFile <path in the app's container>
```

Reading takes about as long as the video lasts on a Mac. Not measured on a phone
yet.

## Its records

The screen above keeps nothing. A solve kept on the phone from its camera, whose
turns are not sure and which has no record, can still be kept without counting
([camera-solve.md](camera-solve.md)). Such a solve is of a kind of its own, `cfop-video`, in the same IndexedDB
store and `solves` table (`lib/solve/video-solve.ts`, a third library in
`solve-store.ts`), with `videoFit`. Everything asks for solves by kind, so
nothing counts it (averages, bests, Stats, goals, drills), versions from
before it neither show nor rewrite it, and a reset or an account's deletion
removes it with the rest. In developer mode Full Solve's records list it by
its date with a mark, and its page opens (`useVideoSolves`). The date is
when the video was filmed, as the file says, else when it was read. The
server takes any kind and any date, so it reaches the account's other
devices like any solve.

Kept signed in, it goes to the account's outbox before its list has been
read (`keep()` in `solve-library.ts`), offline too, and is sent at once or
when back online. Kept signed out, or before the account has loaded, it is
on the device, and goes to the account without asking when the app next
runs signed in with developer mode on (`DevMode.tsx`). The device lets go of its
copy once the account has it, so a deleted one does not come back. The
screen says it is kept only when one of the two has it.

`scripts/verify-video-records.mts` checks this in the browser against a
stand-in Supabase: how it is listed on the website's build, `--before` on a
build from before (main's), and `--app out` how it is kept, on the app's.

## The networks are never public

Their training data's licences do not allow it: not in git, on the website,
in TestFlight or in the App Store. So a normal build has neither the
networks nor the screen, its entry or the runtime. They come in only here:

```sh
CFOP_VIDEO_MODELS=<folder with quad.onnx and cell.onnx> npm run ios:sync
```

- The pages are `page.video.tsx`, which is a page only in an iOS export with
  that variable (`next.config.ts`), and the console's rows depend on it too.
- `scripts/video-models.mjs` fails when a network or the runtime, under any
  name, is in what git keeps, `public`, or the website's or the app's build
  without the variable. It runs at the end of every `ios:sync` and in CI,
  before and after the website's build.
- Xcode refuses to archive an app that has them (a build phase of the App
  target), and TestFlight and the App Store take archives only.

A build made with them is for this machine and the developers' own devices:
never upload it, and run `npm run ios:sync` without the variable after.
