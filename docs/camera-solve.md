# A solve in front of the camera

Developer mode, the iOS app only, in Japanese only (`/camera-solve`,
カメラで解く in the admin console). A solve is read live from the phone's
camera, without a smart cube, by the reader of
[video-solve.md](video-solve.md). It exists only in a build made with the
reader's networks. Nothing from the camera leaves the phone.

## The screen

`components/CameraSolve.tsx`, in the frame of any solve (`SolveFrame`):

1. The scramble, guided turn by turn once a solved cube was seen, the cube as
   read in 3D, and under it the camera's picture beside the button, where it
   covers nothing of the cube (`SolveFrame`'s `deepFoot`).
2. The cube seen is scrambled as told: it says it is ready, with a green ring
   round the picture. For a cube that cannot be matched, 待たずに始める starts the
   clock by hand.
3. The clock starts at the first turn seen. It is provisional and says so, and
   no stage has a time yet.
4. It stops when the cube is certainly solved, a second after it is, and is put
   back to when that was first seen. A tap anywhere, or Space, always stops it.
5. The frames left are read, the search settles the turns, and the solve is
   shown with its time put right. 合っている keeps it (`ReadVerdict.tsx`, shared
   with the video's screen).

A cube one visible turn off the scramble is never called ready. When the
difference is hidden from the camera it can be, and the clock may start
early; the search does not know the scramble shown, so the solve is still the
one made. A solve whose turns do not solve the scramble shown is kept on the
scramble read, and the measurements say 画面と違う.

The screen stays on while the camera is. Behind another app the camera is let
go of, and a running solve is dropped.

## The scramble's guide

The smart cube's own guide (`solve-session.ts`, `docs/smart-cube.md`), its
marks and its cube, told by the camera in place of Bluetooth
(`lib/video-reader/camera-guide.ts`, `hooks/useCameraGuide.ts`). A wrong turn
is asked back in red, or the rest is worked out again.

`follow-cube.ts` follows the cube from a solved one with the live tracker's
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
  five. A solved cube shown starts the scramble again. Scrambled on by hand, the
  cube is still matched at the end, as without the guide, and 待たずに始める is there.
- **Not solved to begin with**: the guide waits and says to show a solved cube.
  After a solve the next scramble goes on from the solved cube seen.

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

## Taking frames and reading them

| Module | What it does |
| --- | --- |
| `lib/camera/camera-source.ts` | one interface for a camera: 15 frames a second, upright, 540 px on the short side (1440 for a wide view), not mirrored, each with its own time |
| `lib/camera/page-camera.ts` | by `getUserMedia` (ウェブ) |
| `lib/camera/native-camera.ts`, `CameraFramesPlugin.swift` | by AVFoundation (アプリ, the default), fetched from `cfop-camera://next` |
| `lib/camera/camera-view.ts` | which camera, format and shape see the most |
| `lib/video-reader/live-client.ts` | the page's side: hands frames to the reader, holds the others |
| `lib/video-reader/live-worker.ts`, `live-reader.ts` | the reader's side: what it sees now, then the solve |
| `lib/video-reader/track-cube.ts`, `state-beam.ts` | follows the cube forwards: ready, first turn, solved |
| `lib/video-reader/follow-cube.ts`, `camera-guide.ts` | the scramble: the turns certainly made, and the guide by them |
| `lib/camera/frame-keeper.ts` | frames held as JPEGs, made in a worker |

The two are kept apart. The reader gets the newest frames; one it has no time
for is held as a JPEG and read after the stop, so a slow phone answers later,
not differently. What tells the clock (`track-cube.ts`) sees fewer frames
then; what settles the solve sees them all.

With frames missing the tracker can lose the cube, and it does not find it
again. So it allows for a turn on each frame left out, or that never came by
the frames' times. A gap in the picture is said (カメラの映像が止まっています) and the
solve goes on after it; up to a second of it is usually read right.

### When a solve is over

`createStopWatch` never goes by the tracker alone: the frames themselves must
look solved for 1 s on two faces or more. With the tracker lost it takes 1.5 s
and three sides of the cube. And no sticker may keep looking like another
colour: a corner that is wrong is 1.8 off on the mean of its looks, a sticker
under a finger 0.5 to 0.9. Before this a real solve ended early,
the last layer half done: one blue sticker in 27 was less than the mean over
all of them allowed for. Until it is certain the camera and the clock go on, and
what looked solved and was not is forgotten.

A true end is told 1 s after the last turn (0.13 s before), up to 1.7 s with 40 %
of the frames left out. After a gap or a hand over the cube just before the end
it may need to see another side, or a tap.
`verify-solve-stop.mts` checks the rule on made-up looks,
`verify-video-reader.mts --missed` on the reference's solve.

The app's camera takes 30 frames a second on a queue of its own and hands on
every other one, up to 100 MB of them waiting while the page is busy (48 of
540 x 960, 12 of 1440 x 1440). Center
Stage and stabilization are off and the frame rate is fixed, also in a dim
room. The picture's
way up is taken once, when the camera opens.

A mirrored picture is told by the cube's own colours: the scramble is looked
for both as it is and turned left for right, and the frames are turned back
when the second fits. Set for the first frames, never changed in a solve.

### Memory for a two-minute solve

1,800 frames. What is read of them is about 1 KB each, 2 MB. Frames held as
JPEGs are 135 to 200 KB each, by the picture:

| | Held |
| --- | --- |
| the phone keeps up | nothing |
| a third of the frames left for later | 80 to 120 MB |
| every frame (none read in time, or keeping unread solves is on) | 245 to 360 MB |

As pixels they would be 3.7 GB.

That is for 540 px. Of a frame 1440 px wide only the part round the cube is
held for later (2.2 times the square it was last looked for in), which is no
more; every whole frame, for unread solves, is.

## The widest view

画角 lists the views of the camera in use by their shape and the degrees
across and down the picture, the best one first and chosen, and 標準: the wide
camera at 1280 x 720. The degrees the picture has now are beside it in small
print. The web's camera stays as the browser gives it.

The phone is asked, not known beforehand. `cameras` lists every camera on the
front and the back with the formats that give 30 frames a second in sRGB, the
shapes a square sensor can be read in (`supportedDynamicAspectRatios`), the
field of view of each, distortion corrected where the camera can, and whether
its sensor lies on the screen as it stands. A format there is only in 10 bits
is read as 8-bit, and taken after one that is 8-bit.

`widestView` takes what sees the largest part of a wall, and of those that see
the same (2 %) the smallest that still gives 1440 px. On an upright screen it
never takes a lying picture, nor anywhere one that sees less than 標準 across
or down. The plugin then sets that format, the correction, the shape and the
least zoom. iOS may put a format's first shape back while the session is set
up, so the shape is looked at for 2 s and asked for again; frames of another
shape are passed over for as long, and after that read with their own degrees.
A view that cannot be set falls back to 標準.

### Upright

Front cameras with a square sensor have it mounted upright, others lying, so
the same shape stands on one camera and lies on another. The turn is asked of
iOS's rotation coordinator for the web view's layer: as the screen stands, not
by gravity, which says little of a phone leaning back. Turned to its other
side before a solve, the screen opens the camera again.

### Opened again

Another view, a foldable opened or closed, a screen turned, the app left and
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
last 12 openings what was asked for (`asked`), what was set (`set`), what the
camera is a while later (`is`), each step with its ms before it is begun
(`steps`), the turns iOS gives (`turning`) and the size
of the frames as they came (`frames`).

`guide` is how the scramble was followed (`scramble-log.ts`), written every 5 s
until the solve starts and when it is left: ms until the cube and a solved one
were seen, turns told and how late (from the first frame each was the
likeliest), lost, not certain, frames read a second and passed over, the cube's
size, what kept it from being read (frames of each), and a `log` with a line
for each of these and each wrong turn said, by the seconds.

`solve` is what came of the clock (`solve-log.ts`), in seconds from the first
turn, written every 5 s and when the solve is settled or left (`left`): what
started and stopped it (`stoppedBy`: `cube`, `tap`, `space`), what the stop went
by (`stop`: the tracker's margin, faces, sides, the worst sticker), the times it
looked solved and was not (`refused`), the picture's gaps over 0.3 s (`taken` by
the camera's clock, `came` by the page's, `failed` where the camera gave none),
the margin every 5 s, what was in the way (`troubles`), frames left for later and
the bytes held, how hot the phone is, and the result: fit, turns, searches. The
camera's own side of a gap is among `steps`: that it stood still, that the page
took no frames, that memory was short.

```sh
xcrun devicectl device copy from --device <device> --domain-type appDataContainer \
  --domain-identifier com.gactocat.cfoptrainer \
  --source 'Library/Application Support/camera-report.json' --destination <file>
```

A foldable has two front cameras, and one that joins them and changes with the
fold. The joined one is taken unless the one that looks at the user sees more;
which one does is asked of `AVCaptureDeviceDirectionCoordinator` (iOS 27.1).
When that changes, the solve begins again with the other camera.

The focal length goes to the reader with each frame. 標準 and a video keep the
usual one it takes otherwise.

### A cube small in it

A wide view shows the cube at about 0.4 of its size, so its frames are 1440 px
on the short side. The networks see a cut of the same size as before; the
whole frame costs its way to the page and the half-size copy made for smooth
cuts.

`--small` of the checks below shrinks a solve in a larger picture. The cube
should be 100 px wide or more, whatever the frame's size; below about 75 px it is
no longer followed. キューブ in the measurements says how wide it was. A frame
costs about the same at either size.

A small cube is found more slowly: the search looks at two squares a frame,
from where the cube was last seen outwards (the middle at first, or its place
when the camera is opened again), and takes 5 s for all of a large picture. It
ends early at a square that looks like a cube with nothing better in the ten
after it.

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
- 色の当てはまり: `videoFit`. The nearer 0 the better; under -0.62 is doubtful.

## Frames of a solve that could not be read

読めなかったソルブの映像を端末に残す is off by default, and nothing from the camera
is then written anywhere. On, a solve that could not be read, or was answered
違う, stays in the app's storage (`lib/camera/kept-solves.ts`), out of backups:
its frames (`00000.jpg` on), their times (`times.json`) and what was read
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
(`solve.json` has it, how the cube was held for it and when it was solved) and
the solved cube.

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

Its time is from the last frame at rest to the first with the cube solved, and
the stages add up to it.

The result is saved only by a press. With both ends joined and a lead of 15 or
more (`CLEAR_LEAD`), 記録に追加する makes it a Full Solve that counts; 数えずに残す, and
the only choice otherwise, a solve from the camera. The record's id comes from
the folder's name, so read or pressed twice it is there once, and it is one
kind or the other, never both. The frames stay until they are deleted.

## Its record

A `cfop-video` solve, counted nowhere, with `readFrom: 'camera'`; one read
again and added to the records is a `cfop` one like any other, with
`readFrom` and no `videoFit`. The records mark both カメラ, a video's 動画. A value of `readFrom` that a version does not
know stays as it is and is marked 動画.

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
node --import ./scripts/register-src-alias.mjs scripts/verify-camera-solve.mts <hand-over folder> <video> [--plain] [--mirrored] [--cut] [--slow] [--small-80] [--small-65] [--small-50] [--small-40]
node --import ./scripts/register-src-alias.mjs scripts/verify-video-reader.mts <hand-over folder> [--live] [--live-behind] [--live-mirrored] [--missed] [--small[=<part>:<short side>]] [--guide] [--guide-live[=<case>]]
node --import ./scripts/register-src-alias.mjs scripts/verify-camera-view.mts
```

The first plays a video to Chrome's camera and uses the whole screen: the
solve kept must be the reference's, also mirrored, and with the reader too
slow for the frames; cut in the middle, a tap must stop it. `--small` shrinks
it in a larger picture. The second does the same without a browser; `--guide`
plays the reference's solve backwards as a scramble, with frames left out, the
picture covered and a plan a turn off, and no state may be told that the cube
was not in; `--guide-live` does so with the networks. The third
chooses the view of made-up phones and needs nothing private. The video is private, as the hand-over folder is.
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
`camera-view.ts`); without it the view is 標準.

None of it shows how the phone's camera sees the cube (light, colour, blur)
or how fast the phone reads.
