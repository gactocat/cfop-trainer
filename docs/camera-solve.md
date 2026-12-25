# A solve in front of the camera

Developer mode, the iOS app only, in Japanese only (`/camera-solve`,
カメラで解く in the admin console). A solve is read live from the phone's
camera, without a smart cube, by the reader of
[video-solve.md](video-solve.md). It exists only in a build made with the
reader's networks. Nothing from the camera leaves the phone.

## The screen

`components/CameraSolve.tsx`, in the frame of any solve (`SolveFrame`):

1. The scramble, guided turn by turn from whatever state the cube is in, once
   that was read, the cube as
   read in 3D, and under it the camera's picture, where it covers nothing of the
   cube (`SolveFrame`'s `deepFoot`). Seen scrambled as told, it says so, with a
   green ring round the picture; turned on from there, no longer. The picture
   is a button there (framed, with a mark): it opens the cameras to choose from.
   During the inspection, a held press and the clock it is only a picture.
2. Started and stopped by hand, with the code of Full Solve without a smart
   cube (`useHoldTimer`, `lib/hold-timer.ts`, `ModeSolve`): a tap for the
   inspection when that setting is on, a press held and let go on the scramble
   or the cube, or Space, and a press anywhere to stop; Escape drops it. What
   the camera sees starts and stops nothing, and a scramble that was not read
   can be started all the same.
3. The result, at once, as Full Solve's (`SolveResult`: Best, ao5 / ao12, +2,
   DNF, Share, Delete). Under its figures, how far the reading is, then whether
   the turns are right.

**The time is the hand's**, from the letting go to the press, never changed by
what is read. The turns' times are on that clock; the last turn lasts until the
press, so the stages add up to the time.

## Never lost

`lib/camera/stopped-solve.ts`. A solve that was started and stopped is a Full
Solve in the records from the press on, saved before anything else is done:
`cfop`, `timer: 'hand'`, `readFrom: 'camera'`, with its scramble, inspection and
the inspection's penalty, as `ModeSolve` saves one. It counts everywhere a solve
timed by hand does.

- **Read**, its turns, stages and holds go on the same record, found again in
  the records, so a +2, DNF or star set meanwhile stays, and one deleted
  meanwhile stays deleted. Read from a state other than the scramble shown, the
  record takes that scramble, and the result says so.
- **Not read**, or not solved at the press: the result says why. The time stays
  and counts. The reader never makes a DNF.
- **違う** takes the turns off again (and puts back the scramble shown). No
  answer keeps them.
- **The app closed, or 次へ**, before the reading is over: the time alone. **Another
  page of the app**: the reading goes on, and the turns come all the same.
- **The camera or the reader fails** while the clock runs: a press still stops it.
  A foldable opened or closed opens the camera again only after the solve, and
  neither the account loading (`AccountBoundary`) nor developer mode's own check
  takes the screen away.
- The device cannot keep it (storage full): the result says so, with a button to
  try again.

The screen stays on while the camera is. Behind another app the camera is let
go of, and a running solve is dropped.

## The scramble's guide

The smart cube's own guide (`solve-session.ts`, `docs/smart-cube.md`), its
marks and its cube, told by the camera in place of Bluetooth
(`lib/video-reader/camera-guide.ts`, `hooks/useCameraGuide.ts`). A wrong turn
is asked back in red, or the rest is worked out again.

The cube need not be solved: its state is read first (below), and the guide
begins as on a smart cube that is connected unsolved, with the way from there to
the scramble in the scramble's place, its (i) saying so. The state it leads to is the
scramble's, so nothing after it differs.

`follow-cube.ts` follows the cube from there with the live tracker's
beam. The guide's next states weigh a little more than others, so a turn asked
for is told sooner; any other turn is possible.

- **Certain or not at all.** A turn is told once every state still likely came
  through it. A turn nobody asked for, and a face turned back, needs a second
  look: all states along the plan and up to three turns from the last one told
  are compared over about ten frames. Two such turns, or a state elsewhere, need
  five of the cube's sides seen. Until then the marks stop, the cube is dimmed
  and after 1.5 s it says ほかの面も見せてください.
- **Lost** (見失いました): the state followed no longer fits what is seen. The
  same look finds it again, on the plan after three sides, elsewhere after
  five; beside it the state is read as at the start, and whichever tells it
  first, the guide goes on from there. Scrambled on by hand, the
  cube is still matched at the end, as without the guide.

The 3D cube is held as the scramble has it, not as the camera sees it: the
marks and the next turn drawn on it are read that way. It is shown during the
solve too, dimmed while the likeliest state does not stand out.

What keeps a cube from being read is said under the scramble: not in view, too
dark, too small, one side only, a colour taken for another
(`LiveTrouble`).

What it does not do yet: a wrong turn on a cube held still is often not told (in
the checks 2 of 4), the marks stop there. Somebody who turns on very fast after
one can, seldom, be shown a wrong state (3 of about 70 made-up cases, at the
speed of a solve).

### Which cube it is

`read-state.ts` reads the state with nothing known of it. Any two opposite
corners held to the camera, in any order, show all of it.

- The centres name the faces. Each cell read says how likely each colour is on
  one facelet, counted as often as the network proved wrong at that sureness;
  frames in a row are one look, not many. A sticker seen again with the cube held
  another way is surer: a finger lies on another one then.
- The cube may be turned meanwhile. What was gathered is moved with the turn:
  up to 60 ways it may have been turned and held are followed, by how well what is
  seen fits what was seen, so nothing begins again and two states are never
  mixed.
- `likeliest-cube.ts` finds the likeliest cube that can exist and the next one,
  exactly: every piece once, twists, flips and parity as they can be. That fills
  in what a finger hid, and most of a side not seen.
- **Told** only when it is far enough above any other for five frames, hardly a
  sticker was clearly seen in another colour and no centre was, what was seen is
  explained, and no turn is being made. More is asked for after turns. Otherwise
  the screen goes on asking for the other sides.
- **Red and orange** (`red-orange.ts`): on some cubes the network takes one for
  the other most of the time. Their two hues are then told apart by the cube's
  own ([video-solve.md](video-solve.md), Red and orange), and a second reading
  with these goes on beside the first. The one that
  fits a cube better is taken, and nothing is told while they disagree. The
  follower goes on with the same border.
- **The cube last known** is tried first: after a solve, with another scramble,
  the camera opened again or another one, the app left and come back to. Three
  of its sides that agree tell it. It has to be above itself a turn or two on, and
  any other cube is read as if nothing were known. `useCameraGuide.ts` keeps
  it while the app runs.
- A picture turned round is another cube, so it is read both ways until one is certain
  (the web view's camera only).

While it is read the cube on the screen is flat and shows two opposite corners
(`ReadCube.tsx`): what was read in its colour, the rest grey. Under the
scramble: キューブをカメラに見せてください。そろえなくても始められます。, then
今の並びを読んでいます。ほかの面も見せてください。 Eight seconds after all six sides
were read and still no cube is certain, it says what may help:
まだ決められません。指をどけるか、白い光の下で見せてください。

What makes it slow or keeps it from telling: sides not shown, a finger on the
same sticker from every side, light that turns white yellow or red orange. It
then asks on; in the checks it never told a cube that was not there.

## Taking frames and reading them

| Module | What it does |
| --- | --- |
| `lib/camera/camera-source.ts` | one interface for a camera: 15 frames a second, upright, 540 px on the short side (the app's: all of the picture small, and the part round the cube), not mirrored, each with its own time |
| `lib/camera/page-camera.ts` | by `getUserMedia` (ウェブ) |
| `lib/camera/native-camera.ts`, `CameraFramesPlugin.swift` | by AVFoundation (アプリ, the default), fetched from `cfop-camera://next` |
| `lib/camera/camera-view.ts` | the cameras to choose from, each with its format, shape and how far it reads |
| `components/CameraChooser.tsx` | choosing one, with its picture |
| `lib/video-reader/live-client.ts` | the page's side: hands frames to the reader, holds the others |
| `lib/video-reader/live-worker.ts`, `live-reader.ts` | the reader's side: what it sees now, then the solve |
| `lib/video-reader/track-cube.ts`, `state-beam.ts` | follows the cube forwards: the scramble there, the cube shown during the solve |
| `lib/video-reader/read-state.ts`, `likeliest-cube.ts`, `red-orange.ts` | which cube it is, from any state |
| `lib/video-reader/follow-cube.ts`, `camera-guide.ts` | the scramble: the turns certainly made, and the guide by them |
| `lib/camera/frame-keeper.ts` | frames held as JPEGs, made in a worker |

The two are kept apart. The reader gets the newest frames; one it has no time
for is held as a JPEG and read after the stop, so a slow phone answers later,
not differently. What settles the solve sees them all.

With frames missing the tracker can lose the cube, and it does not find it
again. So it allows for a turn on each frame left out, or that never came by
the frames' times. A gap in the picture is said (カメラの映像が止まっています) and the
solve goes on after it; up to a second of it is usually read right.

### Between two known ends

The start and the end are known, so the turns are looked for between them
(`search-between.ts`, below under Read again): from the scramble shown, no turn
before the letting go, to the solved cube at the press.

Looked for with the start open, a search explains a poor look at the cube
before the first turn, a hand over it for a few frames, with another start and
some turns away from it, one a frame: a turn costs less than a few stickers
that do not fit. That is how a solve can begin with turns nobody made. With the start known they lead nowhere, and are gone. Making turns
close together cost more was tried and is not done: the right turns of a fast
algorithm are as close, and were lost first.

The search says when an end is not what it should be (`otherEnds`): how much
better the first or the last 5 s fit with any other start or end. Over 8
(`OTHER`), and for the end only when the last five frames show mixed faces too,
the solve is read from the state seen, or said not to be solved. Where nothing
is seen at the press, the press is believed.

The app's camera takes 30 frames a second on a queue of its own and hands on
every other one, up to 100 MB of them waiting while the page is busy (18 or
more). Center
Stage and stabilization are off and the frame rate is fixed, also in a dim
room. The picture's
way up is taken once, when the camera opens.

A mirrored picture is told by the cube's own colours: the scramble is looked
for both as it is and turned left for right, and the frames are turned back
when the second fits. Set for the first frames, never changed in a solve.

Red and orange are told apart anew for the solve too, by its own cells, and the
turns looked for both ways when that changes anything. Learning the two hues
from the cube's known state before the start was tried: the border came out
the same or a little worse, as often only a corner of the cube is seen then, with
no red or orange on it, or a finger where one should be.

### 30 frames a second

A solve in 30 s or more is read from 15 frames a second. One made twice or three
times as fast has turns closer than two of those. 1 秒のコマ数 under the camera's
row (15 unless changed) takes 30 while the clock runs:

- The reader still gets the 15, at the same pace, and the scramble is followed
  and guided from 15 as ever: 30 are asked for at the start (`CameraSource.more`).
- The frames between them (`VideoFrameData.extra`) are held as JPEGs, of the
  app's large picture only the part round the cube, and read after the stop. So
  the result comes later; the solve is in the records from the stop on.
- They are left out first: by the app when a quarter of the room for waiting
  frames is taken, by the page when the JPEGs are not made as fast as the frames
  come or 300 MB are held. A frame of the 15 is never lost for them.

What the reader counts is a part of a second, whatever the rate
(`framesASecond`): the stretches, the waits, how near a hold is to a turn. The
gain asked of a turn made and undone, and of another start or end, is twice as
much with twice the frames. A solve kept as frames has all 30, and is read again
from them.

The check's video at three times its speed is not read from
15 frames and every turn is right from 30; at twice its speed both are right.
At four times neither is, with the states the search keeps. On a Mac,
where a frame takes as long as on an iPhone:

| Solve | Read after the stop | Until the result | Held |
| --- | --- | --- | --- |
| 47 s at 15 | nothing | 6 s | nothing |
| 25 s at 30 | 382 frames | 17 to 21 s | 46 to 52 MB |
| 47 s at 30 | 716 frames | 30 s | about 90 MB |

So about 20 s for a solve of 30 s and 40 s for one of 60 s, with 120 to 140 KB
held for each frame between.

### Memory for a two-minute solve

1,800 frames. What is read of them is about 1 KB each, 2 MB. Frames held as
JPEGs are 135 to 200 KB each, by the picture:

| | Held |
| --- | --- |
| the phone keeps up | nothing |
| a third of the frames left for later | 80 to 120 MB |
| every frame (none read in time, or keeping unread solves is on) | 245 to 360 MB |

As pixels they would be 3.7 GB.

That is for 540 px. The app's camera gives a small copy and a part (below), two
JPEGs that are no more together.

## The cameras

カメラを選ぶ (`CameraChooser.tsx`) opens from the picture on the scramble screen
or from カメラ in the settings under it, the one place to choose: 前面 標準, 前面
広角, 背面 標準, 背面 広角, 背面 望遠, those the phone has, each with about how
far away it reads the cube. The picture above them is the camera's own, so a
press shows the new one at once; the line under it is the scramble screen's.
The choice stays on this device (`cfop:camera-solve:v1`). A phone where none was
made goes by the side and the view kept before there was a choice, else 前面
広角. The web's camera (取り込み方 ウェブ) has only 前面 and 背面.

The phone is asked, not known beforehand. `cameras` lists every camera on the
front and the back with the formats that give 30 frames a second in sRGB, the
shapes a square sensor can be read in (`supportedDynamicAspectRatios`), the
field of view of each, distortion corrected where the camera can, and whether
its sensor lies on the screen as it stands. A format there is only in 10 bits
is read as 8-bit, and taken after one that is 8-bit.

`cameraOptions` gives each the format that reads the cube from farthest away: the
longest focal length in pixels, of formats up to 4K video that see most (0.65)
of what the camera can. Of a square sensor it is the square. On an upright
screen it never takes a lying picture. How far is that focal length times 7 cm
over 90 px. An iPhone Duo's, by its own list:

| | Frames | Sees (across x down) | Reads up to |
| --- | --- | --- | --- |
| 前面 標準 | 1512 x 2016 | 53° x 67° | 1.1 m |
| 前面 広角, closed | 1920 x 1920 | 85° x 85° | 80 cm |
| 前面 広角, open | 1920 x 1920 | 74° x 74° | 90 cm |
| 背面 標準 | 2160 x 3840 | 43° x 71° | 2.1 m (said as 2 m 以上) |
| 背面 広角 | 2160 x 3840 | 73° x 106° | 1.1 m |

The plugin sets the format, the correction, the shape and the least zoom. iOS may
put a format's first shape back while the session is set up, so the shape is
looked at for 2 s and asked for again; frames of another shape are passed over
for as long, and after that read with their own degrees. A camera that cannot be
set so is opened at 1280 x 720.

### Upright

Front cameras with a square sensor have it mounted upright, others lying, so
the same shape stands on one camera and lies on another. The turn is asked of
iOS's rotation coordinator for the web view's layer: as the screen stands, not
by gravity, which says little of a phone leaning back. Turned to its other
side before a solve, the screen opens the camera again.

### Opened again

Another camera, a foldable opened or closed, a screen turned, the app left and
come back to: each closes the camera and opens it again. All of that is done
on one queue (`CameraDesk`), the one before closed for good before the next is
begun, and one asked for meanwhile is not begun at all. That queue is not the
one frames come on: closing a session waits for those, so one closed there
never ends and the next never starts. An opening that takes over 6 s, or a
camera that gives no frame for 5 s, is told as カメラを始められませんでした with
もう一度試す, which begins on a queue of its own.

### What the phone says

Each opening writes `Library/Application Support/camera-report.json` in the
app's own storage, never a picture and never in a backup: every camera with
all its formats and why one was dropped (`dropped`), what the page was
offered, how the screen stands, which cameras look at the user, and for the
last 12 openings what was asked for (`asked`, with the camera chosen, `kind`), what was set (`set`), what the
camera is a while later (`is`), each step with its ms before it is begun
(`steps`), the turns iOS gives (`turning`) and the size
of the frames as they came (`frames`).

`guide` is how the scramble was followed (`scramble-log.ts`), written every 5 s
until the solve starts, and when it is left: ms until the cube and a solved one
were seen, turns told and how late (from the first frame each was the
likeliest), lost, not certain, frames read a second and passed over, the cube's
size, what kept it from being read (frames of each), and a `log` with a line
for each of these and each wrong turn said, by the seconds.

`byCamera` is the same for each camera chosen since the app was opened: how
often and how long, the cube's size each time, and what was in the way.

`solve` is what came of the clock (`solve-log.ts`), in seconds from the start,
written every 5 s and when the solve is settled or left (`left`): whether the
scramble had been read (`scrambled`), the picture's gaps over 0.3 s (`taken` by
the camera's clock, `came` by the page's, `failed` where the camera gave none),
what was in the way (`troubles`), the frames a second asked for (`rate`), those
between the 15 that were held and lost (`between`), frames left for later and
the bytes held, the two searches measured (`wide`), how hot the phone is, and the result: fit, turns, searches. The
camera's own side of a gap is among `steps`: that it stood still, that the page
took no frames, that memory was short.

```sh
xcrun devicectl device copy from --device <device> --domain-type appDataContainer \
  --domain-identifier com.gactocat.cfoptrainer \
  --source 'Library/Application Support/camera-report.json' --destination <file>
```

A foldable has two front cameras, and one that joins them and changes with the
fold: 前面 広角 is the joined one unless the one that looks at the user sees
more; which one does is asked of `AVCaptureDeviceDirectionCoordinator` (iOS
27.1). When that changes, the camera is opened again, but not while the clock
runs.

The focal length goes to the reader with each frame. A video keeps the usual one
it takes otherwise.

### Farther away

The cube is small in a picture that sees much or from far away, and whole frames
of 2,000 px and more are too much to hand on 15 times a second. So each frame
comes as two (`FrameMaker`, `LayeredPicture` in `picture.ts`): all of the picture
with 720 px on the short side, for the eye and to find the cube by, and a square
of it with its own pixels, 2.6 times the one the cube is looked for in, at least
480 and at most 640 px of its own. The page says where with each frame it asks
for (`cfop-camera://next?x=&y=&side=`, with `more=1` for 30 a second), and frames taken from then on have it;
places and sizes are the whole picture's everywhere. Together they are 3 to 5 MB
where 1440 x 1440 was 8, and a frame costs the reader the same 25 to 30 ms on a
Mac as one of 540 px.

`--far` of the checks below shrinks a solve in such pictures. The cube is
followed and all of its turns are read down to 65 px; 90 is what the distances
said are for, since a real camera's picture is less sharp. The reader takes
70 px for too small. キューブ in the measurements says how wide it was.

It is found in two steps (`sweep` in `find-faces.ts`): large squares, two a
frame, from where the cube was last seen outwards, in which a cube of a sixth of
one leaves a trace, and squares closer round that. That takes half a second to
two, wherever it is, where all of a large picture took 5 s before and a cube
under 110 px was often missed. A place that looks like a cube is followed for
half a second while its pixels come, then left if it is none.

A solve that fits badly (under -0.62) is searched again with 4,000 states kept
in place of 1,500, and the better one is taken: with a small cube the right
path can be dropped near the end. That takes three times as long again.
`/video-solve` searches once.

## The measurements

The table at the bottom (`CameraMeasures.tsx`, `live-measures.ts`) is made to
be sent as one screenshot. It is about the last solve, with a line for each
solve since the screen was opened (1 コマ, the battery, the heat: does the
phone keep it up).

- 1 秒のコマ: 15 are needed. 抜けたコマ counts those missing from 15 a second over
  the solve; a frame that was only late shows in 最も空いた間.
- コマの時刻: 撮影 when a frame says when it was taken, else when the page got it.
- 画角: what the camera says of itself as it was set, and the cube's longer side
  in the frames. The list under it is every camera of the phone at its widest.
- 1 コマの読み取り: the median and what 95 % stay below, for each step. 合計 over
  67 ms and the phone does not keep up: 後で読んだコマ then grows, and 残りのコマ, the
  time they take after the stop. 届いてから includes the wait.
- スクランブルの案内: how the last scramble was followed (above).
- 30 にして増えた / 失ったコマ: with 30 frames a second, those between the 15 that
  were held and read after the stop, and those that should have been.
  後で読んだコマ counts them too, 1 秒のコマ and 抜けたコマ do not.
- 候補の数による違い: with 候補 8,000 の探索も測る on, the search between the two ends
  done again after each solve with 1,500 and with 8,000 states: its time, how
  far the device's free memory fell (in a browser, the bytes of its tables), and
  the score. Nothing uses the 8,000 yet. The next solve's frames wait for it.
- 色の当てはまり: the fit. The nearer 0 the better. Whether the turns are sure is
  told by more than that ([video-solve.md](video-solve.md), How sure the turns are).

## Frames of a solve that could not be read

読めなかったソルブの映像を端末に残す is off by default, and nothing from the camera
is then written anywhere. On, a solve that could not be read, or was answered
違う, or left with turns that are not sure, stays in the app's storage (`lib/camera/kept-solves.ts`), out of backups:
its frames (`00000.jpg` on, small copies, and `00000-near.jpg` the part round the cube, the only one of a frame between two of the 15 a second), their times (`times.json`) and what was read
(`solve.json`). The screen shows the space they take and deletes them all.
From a development build:

```sh
xcrun devicectl device copy from --device <device> --domain-type appDataContainer \
  --domain-identifier com.gactocat.cfoptrainer \
  --source "Library/Application Support/camera-solves" --destination <a folder outside the repository>
```

### Read again

残した映像 lists the solves kept whole, each with 読み直す
(`components/KeptSolves.tsx`, `readKept`). Every frame is read, none left out for
the clock, and turns are looked for between two known ends: the scramble shown
(`solve.json` has it, how the cube was held for it, when it was solved, and when
the hand started and stopped it) and the solved cube.

`search-between.ts` searches on from the one and back from the other, each
keeping its likeliest states, and joins them where one state kept by both
explains all the frames best. A stretch covered or misread makes one of them
lose the way, seldom both. Then:

- **A turn made and undone** is kept only where the frames show it clearly
  (`onlySeen`): a cube tilted in a pause can look like one.
- **The lead** (次の候補との差) is how far behind the best reading with other
  turns is, over the whole solve and over each 10 s of it. A turn costs 4.5.
- With no way between the two ends it is read as if the scramble were not
  known, and there is no lead.

Its time is the hand's. For a solve kept before there was one, it is from the
last frame at rest to the first with the cube solved. The stages add up to it.

The result is saved only by a press. A solve stopped since they are kept at once
has its record's id in `solve.json`: 記録に追加する then adds the turns to that
record, its time as it is, with the mark 未確認 unless they are sure
([video-solve.md](video-solve.md), How sure the turns are); the same for turns in
the records that carry it. For an older one whose turns are sure
it makes a Full Solve that counts; 数えずに残す, and
the only choice otherwise, a solve that does not. Its id then comes from
the folder's name, so read or pressed twice it is there once, and it is one
kind or the other, never both. The frames stay until they are deleted.

## Its record

A `cfop` solve like any other, with `readFrom: 'camera'` and `timer: 'hand'`: no
smart cube timed it, so no count, link or drill advice takes it for one
(`bySmartCube`). The records mark it カメラ. Its stages are judged with the
others'.

Those kept before 2026-12-25 are `cfop-video`, counted nowhere, a video's as
well (marked 動画). One the hand had timed (kept since the first build that did,
`canBeCounted`) has 記録に数える on its page, which puts a `cfop` one in its place
(`CountCameraSolve.tsx`); in earlier ones the camera decided the time. A value of
`readFrom` that a version does not know stays as it is and is marked 動画.

How sure its turns are is worked out after they are added, as it takes longer
than the search (`lead` in `live-worker.ts`; the next solve's frames do not wait
for it). Until then, and where they are not sure, the record has `turnsUnsure` and
its mark reads カメラ・未確認. It counts like any other: its time is the hand's.
合っている, or reading its kept frames again, takes the mark off.

## Only in builds with the networks

`scripts/build-ios-web.mjs` writes `ios/video-reader.xcconfig` (not in git)
when `CFOP_VIDEO_MODELS` is set, and removes it otherwise. `ios/debug.xcconfig`
includes it when it is there: it compiles `CameraFramesPlugin.swift` in
(`CFOP_CAMERA`) and adds `NSCameraUsageDescription`. A normal build has no
camera code, no usage text and no page.

`scripts/video-models.mjs` checks both ways at the end of `ios:sync`, and a
built app with `--with <App.app>`. An archive fails when either the networks
or that file is there.

## Checking it

```sh
CFOP_VIDEO_MODELS=<hand-over folder>/models npm run build:ios:web
node --import ./scripts/register-src-alias.mjs scripts/verify-camera-solve.mts <hand-over folder> <video> [--plain] [--mirrored] [--cut] [--slow] [--unready] [--many] [--small-80] [--small-65] [--small-50] [--small-40]
node --import ./scripts/register-src-alias.mjs scripts/verify-video-reader.mts <hand-over folder> [--live] [--live-behind] [--live-mirrored] [--many] [--hand] [--small[=<part>:<short side>]] [--far[=<px>[:<width>x<height>]]] [--guide] [--guide-live[=<case>]]
node --import ./scripts/register-src-alias.mjs scripts/verify-read-state.mts <hand-over folder> [--of=<light>] [--shows=<n>] [--seed=<n>] [--misreads=<share>] [--only=<part>]
node --import ./scripts/register-src-alias.mjs scripts/verify-camera-guide.mts <hand-over folder> [--of=<light>] [--view=<device>] [--only=again] [--shots=<dir>]
node --import ./scripts/register-src-alias.mjs scripts/verify-camera-view.mts
```

The first plays a video to Chrome's camera and uses the whole screen, pressing,
letting go and pressing again as a hand does: the solve kept must be the
reference's with the hand's time, also mirrored, with the reader too slow for
the frames, and started before the scramble was read; cut in the middle, it must
say that the cube was not solved. `--many` plays it twice as fast at 30 frames a
second. `--small` shrinks
it in a larger picture. The second does the same without a browser; `--hand` has the start and the end
covered, the solve faster, another scramble shown and the press too early;
`--guide`
plays the reference's solve backwards as a scramble, with frames left out, the
picture covered and a plan a turn off, and no state may be told that the cube
was not in; `--guide-live` does so with the networks. The third reads the state
of thousands of cubes: the video's frames with each sticker's reading taken from
another of the video's (`shown-cube.mts`), so the fingers and mistakes are real ones; no cube may
be told that is not there. The fourth has those as pictures for Chrome's camera
and does what the screen says: an unsolved cube is read, the guide followed to
the scramble with a wrong turn on the way, then the reference's solve timed,
read and kept. The last has the cameras of an iPhone Duo and of made-up phones to choose from and needs
nothing private; given a phone's own list it says what that phone would offer. The video is private, as the hand-over folder is.
`scripts/verify-video-records.mts` keeps a camera solve in the app and looks
at it in the records, and reads a kept one again (the reader stood in for).

The simulator has no camera of its own; a video stands in for it:

```sh
xcrun simctl launch --console-pty <device> com.gactocat.cfoptrainer -- \
  -CapacitorStorage.cfop:last-screen:v1 /camera-solve \
  -CFOPCameraFile <path in the app's container> -CFOPCameraScramble "<scramble>" \
  -CFOPCameraList <path of a JSON list>
```

`-CFOPCameraAgain <times>` opens the camera again and again at uneven moments,
`-CFOPCameraSlow <seconds>` makes each opening take as long and
`-CFOPCameraStuck <number>` makes that one hang.

The list stands in for the phone's cameras (`PhoneCamera[]` of
`camera-view.ts`); without it the camera is opened at 1280 x 720. The video comes
in its own size, so one of 1920 x 1920 is read as a large picture is.

None of it shows how the phone's camera sees the cube (light, colour, blur)
or how fast the phone reads.
