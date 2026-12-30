# The Android app

A trial on the branch `gactocat/android`: Capacitor 8 packages the same static
export as the iOS app (`docs/ios.md`) for Android 10 (API 29) and later. It is
in no store but for Google Play's internal test (below). Shared code asks `isAndroidApp()` (`src/lib/native.ts`); the
website and the iOS app never take those ways. There is no Android SDK on the
developers' Mac: the workflow `.github/workflows/android.yml` builds the app and
checks it in emulators.

## What the system asks of it

- Back (`lib/android-back.ts`, `lib/back-stack.ts`): what is open closes first,
  the last opened before the others, then the page before, and on the top page
  the app is left. On a page the app opened on, with none before it, back goes
  up in place of it. From a solve's inspection to its end, and while a
  finger holds to start, no page is left: a lost solve is worse than a back
  that does nothing. A new dialog or menu notes itself with `openLayer` (`AppModal` and
  `useDismiss` do); a new timer holds back with `useHoldBack`.
- The start page: the page last open (`lib/last-screen.ts`), read from
  Preferences before anything is loaded (`MainActivity.lastScreen`).
- The theme: kept natively too, so the app opens in it, and the bars' icons
  follow it (`MainActivity.setAppearance`).
- An old WebView (under 116): a native page in place of the app, in nine
  languages (`res/values*/strings.xml`), with a button to its page on Google
  Play. The pages need `AbortSignal.any` (116) and CSS of 111.
- The page's process ended by the system: a new page where it was, three times
  in a minute at most (`onPageLost`). Links to cubes end with the old page.
- The account's session: `SessionStore.java`, AES-GCM with a key from the
  Android Keystore. A key that is gone means signed out, not an error.
- Google Play is opened by `StorePage.java`: its app, else the browser.
- Smart cubes: `docs/smart-cube.md`, Android app.

Still missing: signing in with Google and Apple, the review request, a release
for everyone.

## The trial build

`NEXT_PUBLIC_CUBE_TRIAL=1 npm run build:ios:web && npx cap sync android` adds
the smart cube's trial log (`docs/smart-cube.md`). `scripts/verify-no-cube-trial.mts`
fails when it is in another build, and Gradle's `noTrialLog` stops a release made
from such files, but one for the internal test.

A debug build can be told things about itself, a release build never:

```sh
adb shell am start -n com.gactocat.cfoptrainer/.MainActivity --es CFOPVersion 0.9
```

- `CFOPVersion`: the version it takes itself for (the update's screens).
- `CFOPConfigURL`: where it reads the update config; a `data:` URL works.
- `CFOPBluetooth there`: takes the device for one with Bluetooth, to see the
  questions about location in an emulator of Android 10, which has none.

## A build for Google Play

```sh
gh workflow run android-internal.yml --ref gactocat/android
```

`.github/workflows/android-internal.yml` makes the signed app bundle for the
internal test, looks through it (`scripts/android-bundle-check.mts`) and tries it
as Google Play hands it out (`scripts/android-play-check.mts`): bundletool's APKs
on Android 12 and 17, a solve timed, the app closed, updated to a later build,
the record still there. The bundle is the run's artifact `bundle`, kept for one
day. `-f again=<run>` tries that run's bundle once more without building one. Nothing
is uploaded to Google Play: that is done by hand. It has
no sign-in, no Supabase values and no error reports.

- The number (`versionCode`) is the run's number times 100 plus its attempt: run
  12 gives 1201, repeated 1202. GitHub never gives a run's number twice and
  repeats a run 50 times at most, so no number comes twice and each new run's is
  higher. It counts the runs of that file: under another name they start at 1
  again, so keep the name, and make later releases there too. N99 is the later
  build of the check, never uploaded.
- An internal test's name is `1.0-internal.<versionCode>`, and it alone has the smart cube's
  trial log (`-PcfopInternalTest`). Never promote one to the closed test or to
  production: make a release without it. Its name is no version, so the app never
  asks it to update; Google Play does that.
- Signing: Gradle reads `ANDROID_UPLOAD_KEYSTORE` (a file), `ANDROID_UPLOAD_PASSWORD`
  and `ANDROID_UPLOAD_KEY_ALIAS` (`upload` when unset) from the environment. Without
  them, or without `-PcfopVersionCode`, a release stops and says so.
- The upload key is on the owner's Mac and in the Actions environment
  `google-play-upload`, which gives it to `main` and `gactocat/android` alone. Never add a
  workflow on `pull_request_target`: a fork's code must not run where the key
  can be had. The certificate's SHA-256 is in `scripts/android-bundle-check.mts`. Google
  holds the key the phones see (Play App Signing); a lost upload key can be
  replaced in Play Console.
- An app from Google Play has another signature than a trial build: remove the
  trial first (its records go with it).

GitHub starts a workflow by hand only when it is on `main` or has run before, as
this one has.

## The checks

`scripts/android-check.mts` drives the app with touches and the system's own
buttons on Android 10 and 17, a phone and a tablet each, and once with the old
WebView of Android 10's own image. It fails when a check does, and leaves
pictures and `notes.txt` in the run's artifacts. A commit with `apk-from: <run>`
in its message checks that run's app again without building it.

Booted, Android 17's emulator is busy with itself for one to two minutes. Meanwhile
the screen can go black for seconds, over the system's own settings too, and a
touch may never reach the page. So the checks begin once it is calm
(`.github/actions/android-emulator`).

An emulator has no cube near it. What only a phone shows is a real cube being
found, connected and followed, and holding on to it behind another app.

Each run signs its app with a new debug key: an app from another run is not
taken as an update, so remove the old one first (its records go with it).
