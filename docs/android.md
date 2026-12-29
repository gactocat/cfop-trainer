# The Android app

A trial on the branch `gactocat/android`: Capacitor 8 packages the same static
export as the iOS app (`docs/ios.md`) for Android 10 (API 29) and later. It is
in no store. Shared code asks `isAndroidApp()` (`src/lib/native.ts`); the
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

Still missing: signing in with Google and Apple, the review request, a signed
release.

## The trial build

`NEXT_PUBLIC_CUBE_TRIAL=1 npm run build:ios:web && npx cap sync android` adds
the smart cube's trial log (`docs/smart-cube.md`). `scripts/verify-no-cube-trial.mts`
fails when it is in another build, and Gradle's `noTrialLog` stops a release made
from such files.

A debug build can be told things about itself, a release build never:

```sh
adb shell am start -n com.gactocat.cfoptrainer/.MainActivity --es CFOPVersion 0.9
```

- `CFOPVersion`: the version it takes itself for (the update's screens).
- `CFOPConfigURL`: where it reads the update config; a `data:` URL works.
- `CFOPBluetooth there`: takes the device for one with Bluetooth, to see the
  questions about location in an emulator of Android 10, which has none.

## The checks

`scripts/android-check.mts` drives the app with touches and the system's own
buttons on Android 10 and 17, a phone and a tablet each, and once with the old
WebView of Android 10's own image. It fails when a check does, and leaves
pictures and `notes.txt` in the run's artifacts. A commit with `apk-from: <run>`
in its message checks that run's app again without building it.

An emulator has no cube near it. What only a phone shows is a real cube being
found, connected and followed, and holding on to it behind another app.

Each run signs its app with a new debug key: an app from another run is not
taken as an update, so remove the old one first (its records go with it).
