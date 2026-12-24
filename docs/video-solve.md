# A solve read from a video

Developer mode, the iOS app only. A filmed solve (scramble unknown) is read
on the phone into a solve with its turns, its scramble and how the cube was
held (`holds`, [solve.md](solve.md), "A solve from a video"). No video, frame
or result leaves the phone.

## The reader

`src/lib/video-reader/`: one module per step, pure functions over typed
arrays, no platform code, so it runs in a worker, in any browser and in Node.
Frames come one at a time from a `FrameSource`
([video-frames.md](video-frames.md)): 15 a second, upright, the short side
540 px. They are not kept: about 1 KB of each is (where its faces point, its
pose, its colours).

| Step | Module | From | To |
| --- | --- | --- | --- |
| 1 | `find-faces.ts` | a frame | the faces' corners, from a square that follows the cube; the whole frame is searched when it is lost |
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

A video must end with the cube solved. The numbers in seconds assume 15
frames a second.

## Checking it

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-video-reader.mts <hand-over folder> [--steps | --chain]
```

compares every step with the reference it was ported from, each on the
reference's own input, then runs the whole chain on the video's frames and
compares the solve. The folder (networks, frames, the reference's arrays) is
private and stays out of the repository, so CI does not run this. The two
halves can run at the same time, `--steps` in one and `--chain` in the other.

Every step gives the reference's output. The whole chain gives the same
turns and holds in the same order, but not every time to the frame: the
square a frame is looked at in comes from the frame before, so the smallest
difference in a network's output (another build of the runtime is enough)
grows along the video. The reference itself does the same when a noise that
small is added to it.
