# Frames from a video

Can the iOS app take a video from the photo library and give the page its
frames, for a reader that turns a filmed solve into turns
([video-solve.md](video-solve.md))? A trial: nothing here ships.

**Yes, the native way.** The system's photo picker, AVAssetReader and
VideoToolbox, with each frame fetched from a URL scheme of the app's own.

Reading a solve from a video is to come to the website too, some time after
the app. `FrameSource` stays the one interface: the native way behind it in
the app, WebCodecs (`web-frames.ts`, `mov-demux.ts`) on the web. A browser that
hands over the HDR original needs its colours converted there, as WebCodecs
does not.

## What a frame is

15 a second, each with its own time in the video, upright, the short side
540 px, 8-bit SDR (BT.709), RGBA. `VideoFrameReader.swift` and `pickFrames`
in `frame-source.ts` keep the source frame nearest to each 1/15 s, leaning to
an even step so that a 30 fps video's jitter does not give steps of 33 and
100 ms.

## The ways compared

The sample is 50.1 s of 1080 x 1920 HEVC, 30 fps, HLG with Dolby Vision, 97 MB.
Reference: `avconvert` to SDR, then ffmpeg. **Simulator on a Mac**, so the
speeds only rank the ways.

| Way | Tone-maps | Off the reference (of 255) | ms a frame | Frames | Largest gap |
| --- | --- | --- | --- | --- | --- |
| Native, 540 x 960 | yes | 2.4 | 4.5 | 752 of 752 | 68 ms |
| Native, 1080 x 1920 | yes | not measured | 4.8 | 752 of 752 | 68 ms |
| Native, base64 over the bridge | yes | as native | 15 | 752 of 752 | 68 ms |
| WebCodecs on the original | **no** | 30 | 12 to 13 | 752 of 752 | 68 ms |
| WebCodecs on the web picker's copy | yes, iOS did | 2.5 | 13 | 752 of 752 | 68 ms |
| `<video>`, seeking | yes, brighter | 9.0 | 32 to 100 | 752 of 752 | 68 ms |
| `<video>`, playing | yes | not measured | 67 at best | drops some | 135 ms |

- The times are ffprobe's to the microsecond in the native and WebCodecs
  ways, with no frame dropped or repeated. Each seek frame shows the
  moment its time says, but seeking takes the frame on screen at each 1/15 s,
  not the nearest.
- Playing runs in real time, so it can never be under 28 ms a frame.
- The reader got the confirmed solve from native, WebCodecs (on the copy) and
  seeking; seeking only just, as its brightness uses up the margin.

## The pickers

- **Native** (`PHPicker`, `preferredAssetRepresentationMode = .current`): the
  original file, byte for byte, in 0.2 s, still HDR. No permission prompt.
- **Web** (`<input type="file" accept="video/*">`): WebKit asks the picker for
  the "compatible" version, and iOS re-encodes the whole video to H.264 SDR
  (101 MB) while the picker stays open, about 15 to 45 s on the simulator. The
  page gets no progress and cannot ask for the original. "Choose File"
  should give the original (not tried), which WebCodecs shows in the wrong
  colours.

## Odd cases

| Case | Native | Web |
| --- | --- | --- |
| Cancelled | `canceled`, nothing changes | `cancel` event, the same |
| Landscape, 60 fps, 4K HDR 60 fps, 240 fps | right size, 15 a second, even | the same |
| Background in the middle | goes on where it was | goes on where it was |
| Only in iCloud | downloads first, with progress (not tried) | iOS downloads first (not tried) |
| Slow motion from the camera | not tried: Photos may hand over the slowed version | not tried |

On a device iOS takes the video decoder from an app in the background, which
the simulator does not. `FrameFeed` then waits and starts the reader again
after the last frame; the restart itself is checked and gives the same frames.

## App Store

- Native: `PHPicker` runs outside the app, so no usage string and no prompt.
  No new entry in the privacy manifest: the frames stay on the device, and
  the copy of the video is in the temporary folder until the screen closes.
  (`MemoryWatch` is for this test only.)
- Web: on a device the input's menu also offers the camera, which needs
  `NSCameraUsageDescription` and `NSMicrophoneUsageDescription`. Without them
  iOS ends the app when it is chosen.

## The test screen

Developer mode in the iOS app: Settings, Admin console, 動画のコマ
(`/video-frames`, `VideoFramesTest.tsx`), in a build made with
`CFOP_VIDEO_MODELS` ([video-solve.md](video-solve.md)). On the simulator it also opens
without an account, and launch arguments run it without a tap:

```sh
xcrun simctl launch --console-pty <device> com.gactocat.cfoptrainer -- \
  -CapacitorStorage.cfop:last-screen:v1 /video-frames \
  -CFOPVideoFile <path in the app's container> \
  -CFOPVideoWays native,native1080,bridge,webcodecs,seek,play -CFOPVideoDump NO
```

Under each sample frame are its time and the mean R, G and B of the whole
frame, to compare a phone's colours with frames of the same moments.

Each way logs a line `[cfop] video-frames {...}`. `-CFOPVideoDump YES` writes
what the page got to the app's temporary folder. Never commit a video, a
frame or anything read from one.

## On an iPhone

The same video from Photos, on the owner's iPhone. Memory is the app's own
at most, and how far the device's free memory fell.

| Way | From press to file | ms a frame | Total | Frames | Largest gap | Memory MB (app + device drop) | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Native, 540 x 960 | 1.0 s, 97.1 MB | 2.8 | 2.1 s | 752 of 752 | 68 ms | 120 + 102 | HDR hvc1 |
| Native, 1080 x 1920 | same file | 2.8 | 2.1 s | 752 of 752 | 68 ms | 140 + 303 | HDR hvc1 |
| WebCodecs on the web picker's copy | 12.2 s, 74.9 MB | 8.7 | 6.5 s | 752 of 752 | 68 ms | 54 + 234 | SDR avc1, colours 2.3 off |
| `<video>`, seeking | same file | 32.5 | stopped at 20 s | 615 of 752 | 68 ms | 54 + 64 | colours 7.2 off |

The colours are off the native way's, of 255. The native way's mean colours
are within 2 levels of the simulator's.

Not tried on a phone: a real slow motion video, one only in iCloud, and the
background in the middle, with the decoder taken away.
