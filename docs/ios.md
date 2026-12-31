# iOS app

CFOP Trainer uses Capacitor 8 to bundle the existing Next.js UI as a native app.
The app loads its HTML, JavaScript, fonts and cube assets from the installed
bundle, without contacting Vercel. Supabase remains the shared account backend.
The bundle identifier is `com.gactocat.cfoptrainer`; no App Store registration
or paid developer enrollment is performed by these build commands. Version 1.0
is on the App Store; releases are in [App Store release](app-store/README.md).

## Requirements

- macOS with Xcode 26 or later and an installed iOS simulator runtime.
- Node.js 24 and `npm ci`.
- iOS 18 or later. This app intentionally targets newer WebKit APIs than
  Capacitor's own minimum supported version.
- The two public Supabase variables from `.env.example` in `.env.local`, if
  account access is needed. Guest-only builds work without these variables.
  Never include a service-role key in a mobile build.
- For a build for the App Store also `NEXT_PUBLIC_POSTHOG_KEY` (the app's
  errors, [analytics](analytics.md#the-apps-errors)) and
  `NEXT_PUBLIC_INQUIRY_FORM=1` (the contact form), and the three for
  [Google and Apple sign-in](auth/google-apple-setup.md). Without them the app
  works but lacks these, and nothing says so:
  `node scripts/verify-ios-release.mts` after `ios:sync` does, and also looks
  for what must not be in the app (model weights, camera code, addresses of
  this Mac). Give it an `App.app` to check a finished build.

## Build and run

```sh
npm ci
npm run ios:build
npm run ios:open
```

In Xcode, choose the App scheme and an iPhone simulator, then Run. Alternatively:

```sh
npm run ios:run
```

`ios:open` first runs `ios:resolve`, which resolves the Swift packages with the
system git into the derived data folder Xcode uses for this project. Xcode's
own Git does not use your SSH setup: with a global
`url.git@github.com:.insteadOf https://github.com` it fails with "Authentication
failed because the credentials were missing", but it uses packages that are
already resolved. If Xcode reports a package resolution failure, quit Xcode and
run `npm run ios:open` again; Reset Package Caches and Update to Latest Package
Versions in Xcode fetch with its own Git and fail the same way.

`ios:sync` runs a dedicated Next.js static export and copies it to the native
project. Always run it after changing web code or environment variables.
`ios:build` additionally builds the simulator application. Xcode's simulator
ad-hoc signing must remain enabled because unsigned simulator apps cannot
access the Keychain correctly. It does not require paid developer enrollment.

The normal `npm run build` and Vercel deployment keep the existing web behavior.
Both build modes use `.next`; run them sequentially. Native assets in `out/` and
`ios/App/App/public/` are generated and ignored by Git. Commit native project,
plugin and asset changes, including Swift Package resolution files.

## Native behavior

- Guest data is loaded from Preferences before the practice UI becomes writable.
  Native writes are serialized full snapshots; write failures surface in the UI.
- Signed-in settings, algorithms and times are in Supabase, with a copy in the
  web view's IndexedDB for use offline (`docs/accounts.md`, The copy on the
  device). Native auth tokens use Keychain storage.
- Web and app guest records are separate. Import guest data on first login to
  move it to an account; use the same account on the other device.
- While a timer runs, automatic screen locking is disabled. Backgrounding the
  app stops the timer and leaves the result for manual recording or discarding.
- Swiping from the left edge goes back through the web view's history, as in
  Safari; nothing happens on the first page. The gesture is off while a timer
  or an inspection runs (`useNativeTimer`), so an edge touch only stops it.
- The app opens on the page it was left on (`lib/last-screen.ts`, kept in
  Preferences and read by `TrainerViewController` before the web view loads);
  a practice's session, an algorithm's practice and one solve give way to the
  page before them. Timers and guides always start afresh.
- Until the first screen is drawn (`NativeShell`), a cover like the launch
  screen hides the web view, in the theme last shown (`cfop.theme` in
  UserDefaults). The launch screen itself follows the system appearance, so a
  theme chosen against it fades in after the launch screen.
- The timer taps lightly (`lib/haptics.ts`) when ready, at the start and at
  the stop, by hand or by a smart cube. It is always on; there is no setting
  for it.
  A choice made by hand ticks as iOS's pickers do (`selectionHaptic`): a
  switch, a segment, a star, a case ticked, a colour, a penalty, a slider's
  next stop (once per stop). Buttons that move or act (back, Next, Share)
  do not.
- Safe-area insets protect the header, full-screen trainer and dialogs.
- On iPhone Duo, where the clock and the Dynamic Island stand in a strip down
  one side (the outer screen either way up, the inner one on its side),
  `TrainerViewController.updateSideStrip` (iOS 27.1+) reads the strip's
  edge (`verticalBarEdge`), the bar's layout guide and the room the occlusion
  reserved regions leave (they grow with a Live Activity; the island is at
  the bar's top end, or at its foot on the outer screen turned one way), and sends them to
  the page (`NativeBridge.sideStrip` and its `sideStrip` event; it looks again
  every half second while there is a strip). The page then sets the header's
  icons in it (`SideStrip.tsx`, `lib/side-strip.ts`), in two capsules
  (`ICON_GROUP` in `ui.tsx`): home, back and forward in the middle, and the
  page's own header icons (records, times, session, stats) at the
  foot, then the screen's primary button as a green icon (Random, Timer,
  Next, Retry, Again; `primaryIconButtonClass`). Forward goes forward in the
  web view's history (the Navigation API). The top page leaves the strip empty, and it steps aside while timing.
  The title, its (i) and buttons with words stay in a slim line at the top;
  the screens' own controls (smart cube, new scramble, settings, Share, what a
  list shows and how) stay
  where they are. Without a strip (other devices, the inner screen held
  upright, iOS before 27.1, the website) nothing changes.
- The app checks cfop.app's `app-config.json` at launch and when it comes
  back to the front, and closes off a version below the minimum or tells of
  a newer one once. Offline it does nothing. See
  [updates](app-store/updates.md).
- After a personal best (single, ao5 or ao12; a practice attempt its
  algorithm's best time), the app may ask for an App Store review
  with StoreKit's own prompt (`NativeBridge.requestReview`), two seconds
  later and only if no timer, inspection or press has begun. Only for
  someone with 10 results (solves or practice attempts, no DNF) on 3 days
  on this device, never on the day the app was first opened or after a
  DNF, once per app version and 120 days apart (`lib/review-prompt.ts`,
  `lib/review-store.ts`, `scripts/verify-review-prompt.mts`). Apple shows it
  at most three times a year and may show nothing; the app cannot tell.
  Never ask first whether someone likes the app, and never give anything
  for a review. This prompt is the only way the app asks; there is no
  review row in Settings.
  To try it on the simulator, launch a debug build with
  `-CFOPReviewSeed 12` (as if 12 results on the three days before, first
  opened two weeks ago; debug builds only) and make a PB; the device log
  says `review-request asked` or `not asked`. The simulator shows the
  prompt every time it is asked, about three seconds later.
- Native builds do not register a service worker. The custom native router
  serves each exported Next.js route, including direct detail-page loads.
- The app's languages are those of `src/i18n/locales.ts`. iOS offers a
  language only if the native project names it: `CFBundleLocalizations` in
  `Info.plist`, `knownRegions` in the project and an
  `<language>.lproj/InfoPlist.strings` with the permission texts. Add all three
  for a new one.
- Smart cubes connect through `@capacitor-community/bluetooth-le`: the app
  scans and lists the cubes it knows (`lib/smart-cube/protocols.ts`), reads the MAC from the scan and reconnects the last
  cube without a scan. The first scan asks for Bluetooth permission. See
  [smart cube](smart-cube.md#ios-app). The simulator has no Bluetooth; test on a device.

## Email links

Add the exact `cfoptrainer://auth/callback` redirect to Supabase Authentication
URL Configuration. This is already configured on `lwlsbgcksljmonggtiex`.
Keep the existing web and localhost redirects and the normal ConfirmationURL
email template. Native signup and password reset use PKCE; open the email link
on the same device/app installation that initiated the request. The code
verifier stays in the Keychain. Unrelated links and token-fragment callbacks
are not accepted by the native handler.

Custom SMTP is configured through Resend using `noreply@auth.cfop.app`; general
users can receive confirmation and recovery emails. See [release preparation](release.md)
for the verified configuration and current service limits.

## Device and App Store release

For your own iPhone, select your Apple team in Xcode's Signing & Capabilities,
connect the device, enable Developer Mode when prompted, and Run. Review the
bundle identifier before registering it for distribution.

Before TestFlight or App Store submission:

- Enroll in the Apple Developer Program and register the app in App Store Connect.
- Configure general-user email delivery and test confirmation/recovery on a
  physical device, including cold launches and expired links.
- Verify in-app account deletion against the deployed Supabase Edge Function.
  The app requires the current password and deletes only the authenticated user.
- Review the published privacy-policy and support pages and the App Privacy
  answers in App Store Connect. The privacy manifest
  (`ios/App/App/PrivacyInfo.xcprivacy`) declares the same data types and the
  required-reason API use; it does not replace the answers, so change both
  ([1.1](app-store/1.1-privacy.md)).
- Prepare store screenshots, description, age rating and review access.
- Verify 3D rendering, timer interruptions, rotations and offline behavior on
  supported physical devices. TestFlight/device distribution and App Store
  review have not been performed by the local build workflow.
- Increment the marketing version and build number, Archive for a generic
  iOS device, then validate and distribute through Xcode Organizer.

Native updates require rebuilding and distributing a new app version. Updating
Vercel alone does not update the installed app. Supabase schema changes should
remain compatible with previously released versions.

References: [Capacitor workflow](https://capacitorjs.com/docs/basics/workflow),
[iOS setup](https://capacitorjs.com/docs/ios),
[account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app/).

See [release preparation](release.md) for public URLs, SMTP setup and remaining
external account steps.
