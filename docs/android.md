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

Still missing: signing in with Apple, the review request, a release for
everyone.

## Signing in

The account is the website's and the iOS app's (`docs/accounts.md`), offered in a
build with Supabase's settings; without them there is no sign-in.

- Email: the links come back by `cfoptrainer://auth/callback`, as on iOS, so
  Supabase needs no new address. Another app may take that address too, but its
  code is of use only with the other half the asking app keeps (PKCE). Such a link is
  the first intent of its task, which Android hands over again when the app is
  opened from the recent apps: `MainActivity` drops it then. A WebView before 130 reads no
  host in such an address, so `native-runtime.ts` compares it as written.
- Google (`GoogleSignIn.java`): the system's own sheet (Credential Manager), never a
  page in a WebView. The token is for the website's client ID with a nonce, and
  goes to Supabase as on the web. So a build needs `NEXT_PUBLIC_AUTH_GOOGLE=1` and
  `NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID`, and Google needs an Android client for each key
  the app is signed with (`docs/auth/google-apple-setup.md`). For an app it does not
  know Google answers as if the sheet was closed or there was no account, but in
  other words (`[16] Account reauth failed.`, `[28444]`): `why` takes those for a failure. An internal
  test's log has Google's words.
- What Google's sheet can end in has words of its own: closed, no Google account,
  no Google Play services. Email stays open.
- Apple: not here yet. With `NEXT_PUBLIC_AUTH_APPLE=1` the form says what to do: set a
  password by email (the address stands under Account on cfop.app) and sign in with
  it. Such an account is deleted on cfop.app, as Apple's token can be taken back only
  after its own sign-in.
- Deleting an account needs `https://localhost` among the origins of the function
  `delete-account` (`docs/accounts.md`).

`scripts/verify-app-sign-in.mts` goes through all of it in a browser with a stand-in for the
native side, `scripts/android-sign-in-check.mts` on emulators with the real one,
both against a made-up Supabase (`scripts/fakes/supabase.mts`). A debug app may ask
`127.0.0.1` without TLS for that (`src/debug`), a release nobody. No emulator has a
Google account or is an app Google knows: a sheet with accounts in it, and the
token it gives, are seen only on a phone with the app from Google Play.

## Its words

All in the nine languages (`docs/i18n.md`). Where the iOS app says something of its own,
the Android app has the same key with `.android` at its end, or a key that only it uses
(`account.google…`, `smartCube.problem.location…`), chosen by `isAndroidApp()`. A page
prerendered for both apps, as the support page, changes to them once mounted. The page for
an old WebView is in Android's own strings (`res/values*/strings.xml`). The privacy policy does not
name the Android app yet.

`scripts/verify-android-words.mts` opens each of these screens in every language at 320 and
360 px and fails on a word cut off, one missing or in English, and one that speaks of the App Store
or of iOS alone. It looks at Stats and its list of solves the same way, whose words both
apps share. The old WebView's page is looked at in an emulator, 320 dp wide
in German, Vietnamese and Thai.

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
- `CFOPTestError <text>`: an uncaught error and a rejection with that text, seconds
  after the start (Its error reports, below).
- `CFOPBluetooth there`: takes the device for one with Bluetooth, to see the
  questions about location in an emulator of Android 10, which has none.

## Its error reports

The Android app tells PostHog what the iOS app does, by the same code, and nothing more:
uncaught errors and rejections, and whether a smart cube connected or failed to
(`src/lib/native-error-tracking.ts`, `docs/analytics.md`, The apps' errors). `app_platform`
and `platform` are `android`. An internal test sends them too; a developer's device never does.
A debug build, so the trial build, writes each to the device's log and sends none:

```sh
adb shell "am start -n com.gactocat.cfoptrainer/.MainActivity --es CFOPTestError 'test a@b.co'"
adb logcat -d -s cfop:* | grep error-tracking
```

`scripts/verify-app-errors.mts` reads what both apps send, from their web files in a browser with a
stand-in for PostHog. No emulator of GitHub's reaches the real one, not even with the
bundle for Google Play, which has the real key: `scripts/no-posthog.sh` refuses
every look-up and connection with its name, shows first that it catches one of the
emulator's, and fails the run at the end when the app tried any.

## A build for Google Play

```sh
gh workflow run android-internal.yml --ref gactocat/android
```

`.github/workflows/android-internal.yml` makes the signed app bundle for the
internal test, looks through it (`scripts/android-bundle-check.mts`) and tries it
as Google Play hands it out (`scripts/android-play-check.mts`): bundletool's APKs
on Android 12 and 17, a solve timed, the app closed, updated to a later build,
the record still there. The bundle is the run's artifact `bundle`, kept for one
day. `-f again=<run>` tries that run's bundle once more without building one. It goes to Google Play when
asked for (below), or by hand.

Accounts are in it when the repository's variables (Settings, Secrets and variables,
Actions, Variables) have the site's public settings, the same as in Vercel:
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
`NEXT_PUBLIC_AUTH_GOOGLE`, `NEXT_PUBLIC_AUTH_APPLE` and `NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
Without them it has no sign-in. `NEXT_PUBLIC_POSTHOG_KEY` (the same as in Vercel) has to be there:
without it no build is started, as it would send no errors. The bundle's check lets through these
values alone, and no secret key.

- The number (`versionCode`) is the run's number times 100 plus its attempt: run
  12 gives 1201, repeated 1202. GitHub never gives a run's number twice and
  repeats a run 50 times at most, so no number comes twice and each new run's is
  higher. It counts the runs of that file: under another name they start at 1
  again, so keep the name, and make later releases there too. N99 is the later
  build of the check, never uploaded.
- An internal test's name is `1.0-internal.<versionCode>`, and it alone has the smart cube's
  trial log (`-PcfopInternalTest`). Never promote one to the closed test or to
  production: make a release without it (For the closed test, below). Its name is no version, so the
  app never asks it to update; Google Play does that.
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

### To Google Play

```sh
gh workflow run android-play-look.yml --ref gactocat/android
gh workflow run android-internal.yml --ref gactocat/android -F upload=true -f notes='What is new, in English'
```

The first looks whether we may, and publishes nothing: it opens an edit, reads the
tracks, puts the internal test's release in its place again and throws the edit
away. The second builds, and once every check of the run has passed gives that
run's bundle to the internal test, for its testers at once.

- `scripts/android-play-upload.mts` does both, with plain requests and no action of
  others. Its track is a constant: no input leads to the closed test or to
  production. Before the edit is committed every other track must read as it did.
  A change of the app that is being reviewed is not taken back; the upload stops.
- No key file: Google Cloud knows this repository's jobs in the environment
  `google-play-upload`, started by hand, by GitHub's own token (Workload Identity
  Federation), and lets them be one service account for ten minutes. The
  environment's variables `GOOGLE_PLAY_PROVIDER` and `GOOGLE_PLAY_SERVICE_ACCOUNT` name
  both. In Play Console the account may see this app and release to its test
  tracks, no more. Google has no permission for the internal test alone.
- Beside the token runs the script and nothing from npm. Never give another job
  `id-token: write`; `scripts/verify-play-upload.mts` fails on one, and tries the
  script against stand-ins for GitHub and Google.
- An app never published may take a draft alone. Google Play says so only when
  asked; the release is then left as a draft, and the run warns that one press in
  Play Console is left.
- Renaming the repository ends it until Google Cloud is told: the name is in what
  GitHub's token says.

### For the closed test

```sh
gh workflow run android-internal.yml --ref gactocat/android -F release=true
```

A release for people outside the internal test: the same app, checks and emulators,
without the trial log. No job uploads it: `upload` and `release` together stop the run
at once, the upload's job is left out for a release, and the script refuses its file's name.
The signed bundle is the run's artifact, `cfop-trainer-<version>-release.<versionCode>.aab`,
kept for one day. `again` with a release's run needs `-F release=true` too.

- Its number comes from the same count as the internal builds' (above), so no two
  builds ever share one, whichever kind they are, and the newest build is the highest. Whoever
  changes from one test to the other gets the newer build as an update and keeps
  their records; to an older one they would have to remove the app first.
- Its name is a version, `releaseVersion` in `android/app/build.gradle`, and internal
  builds are named after it too. Raise it (`1.0`, `1.0.1`, `1.1`) before each release that
  people who have the one before will get.
- `public/app-config.json` counts it apart from the iOS app's versions
  ([updates.md](app-store/updates.md)). Raise the Android `latestVersion` only once that
  version is out for everybody it asks, `minimumVersion` later still. Its first
  version is asked for nothing at `1.0`. `verify-app-update.mts` fails when the file asks
  for a version above `releaseVersion`.

## The checks

`scripts/android-sign-in-check.mts` signs in, on Android 10 and 12 without Google Play
services and on 17 with them and Chrome (Signing in, above). Before Android 14
Google's sheet comes by another way of the library's, which only a phone shows. `only:sign-in` in a
commit's message leaves out the other emulators.

`scripts/android-check.mts` drives the app with touches and the system's own
buttons on Android 10 and 17, a phone and a tablet each, on Android 12 at the size of
the phone it is tried on (AQUOS sense4 basic), and once with the old WebView of Android
10's own image. Of the timer (`docs/solve.md`) it checks what a phone could do otherwise: the
round button alone starts, all of it is clear of the system's bars, and a second touch within half a
second of the stop presses nothing. It fails when a check does, and leaves
pictures and `notes.txt` in the run's artifacts. A commit with `apk-from: <run>`
in its message checks that run's app again without building it.

Booted, Android 17's emulator is busy with itself for one to two minutes. Meanwhile
the screen can go black for seconds, over the system's own settings too, and a
touch may never reach the page. So the checks begin once it is calm
(`.github/actions/android-emulator`).

A window can also be open and stay black: its words are there for a screen
reader, but no finger reaches it (`No new touched window` in the log). So the
check of the bundle asks that the top page is drawn, and after a failure keeps
the windows and layers and tells whether the system's own settings are drawn.

An emulator has no cube near it. What only a phone shows is a real cube being
found, connected and followed, and holding on to it behind another app.

Each run signs its app with a new debug key: an app from another run is not
taken as an update, so remove the old one first (its records go with it).
