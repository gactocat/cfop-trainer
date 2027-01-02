# App Store release

CFOP Trainer 1.1 (build 8) is live on the App Store since December 30, 2026:
<https://apps.apple.com/app/id6814041928> (no country in the path, so each
visitor gets their own store). See [Version 1.1](#version-11-build-8). The
steps of its submission are in [submit-1.1.md](submit-1.1.md), its privacy
answers in [1.1-privacy.md](1.1-privacy.md). The first version, 1.0 (build 7),
was live from [December 28, 2026](#approved-on-december-28-2026). App Store
Connect is filled in from the files here by a script, for this and later
releases: [app-store-connect.md](app-store-connect.md). The next version is
1.2 (build 12): [submit-1.2.md](submit-1.2.md).

## Registration

- Store name, live with 1.1: CFOP Trainer: Cube Practice (en-US and ja; the
  other languages say speedcubing or practice in their own words)
- Store name from the next version: `CFOP Trainer App` in all nine languages
  (`metadata/<locale>/name.txt`), the owner's choice of December 30, 2026: who
  knows CFOP Trainer from the website sees at once that this is its app. It is
  on the draft of 1.2 since that day. App Review still has to see it, with that
  version; if Apple objects, the name is `CFOP Trainer 3x3`. The name under the
  icon stays `CFOP Trainer`.
- Names tried on the draft of 1.2 on December 30, 2026:

  | Name | App Store Connect's answer |
  | --- | --- |
  | `CFOP Trainer` | taken: refused for en-US, de-DE, fr-FR, ja and zh-Hans (`ENTITY_ERROR.ATTRIBUTE.INVALID.DUPLICATE.DIFFERENT_ACCOUNT`), accepted for es-MX, th, vi and zh-Hant |
  | `CFOP Trainer 3x3` | accepted for all nine |
  | `CFOP Trainer³` (U+00B3) | accepted for all nine |
  | `CFOP Trainer.` | accepted for all nine |
  | `CFOP Trainer App` | accepted for all nine; chosen |

- The search words that left the names (cube, practice, speedcubing and the like)
  are in each language's `keywords.txt` or subtitle. Never "app", which Apple
  advises against
- The Japanese promotional text of 1.1 was changed on December 30, 2026 (タイム in
  place of ソルブ), as Apple lets this field alone change without a review; the
  draft of 1.2 has the same
- Version 1.2 is there as a draft since then: a copy of 1.1, What's New
  included, with the new names. Build 12 is the one for review: what is new for What's New,
  what the script changes and all steps are in [submit-1.2.md](submit-1.2.md)
- Builds 9, 10 and 11, uploaded on December 31, 2026, have the timer with the round
  button, which was taken back. They are not for review
- Apple app ID: `6814041928`
- Bundle ID: `com.gactocat.cfoptrainer`
- SKU: `cfop-trainer-ios`
- Primary language: English (US); additional localization: Japanese. From 1.1
  the app and the listing are in nine languages (`metadata/`, checked by
  `scripts/verify-store-listing.mts`): German `de-DE`, Spanish `es-MX` (all of
  Latin America and the US; `es-ES` is for Spain alone), French `fr-FR`
  (`fr-CA` is for Canada alone), `vi`, `th`, `zh-Hans` and `zh-Hant`.
- Version: 1.1 (build 8, released), iOS 18+, iPhone and iPad
- Categories: Education, Utilities
- Price: free; all 175 available territories selected, including future territories
- Calculated age rating: 4+; not enrolled in the Kids category
- Release option: automatically after approval
- Owner reports completing the EU declaration as a non-trader

[App Store Connect](https://appstoreconnect.apple.com/apps/6814041928/distribution)

## Uploaded material

Version 1.0 (build 4) was uploaded on September 20, 2026 and processed as VALID.
It replaces build 3 on the initial App Store version. English and Japanese
names, subtitles, descriptions, keywords, promotional text, privacy and support
URLs are registered from `metadata/`. The review contact and dedicated confirmed
review account are registered with Apple; passwords must never be committed.

Each locale has five iPhone screenshots (1320 x 2868) and five iPad screenshots
(2064 x 2752): PLL, OLL, F2L, a timed practice result, and dark appearance.
All 20 screenshots passed Apple's asset processing and were visually checked.

Local generated artifacts, excluded from Git:

- `ios/App/output/1.0-2/CFOPTrainer.xcarchive`
- `ios/App/output/1.0-2/export/App.ipa`
- `ios/App/output/1.0-2/screenshots/{en-US,ja}/{iphone,ipad}/`
- `ios/App/output/1.0-2/private/review-account.json` (owner-readable credentials)

The signing team and English/Japanese bundle localizations are checked in.
Use the App Store Connect API key from a secure local location; never copy it
into the project, an environment variable exposed to the app, or Git.

## Validation

- `npm run check`: lint, TypeScript and production web build passed.
- `npm run ios:sync`: static export and native asset synchronization passed.
- Signed generic-device Release archive and App Store export passed.
- Release simulator build passed.
- Native UI screenshot tests passed on iPhone 17 Pro Max and iPad Pro 13-inch.
- Native signup sent a confirmation email through production Resend SMTP;
  the verification endpoint accepted it. A delayed callback expired while the
  iOS open-app prompt was unattended and correctly displayed an error.
- A new password-reset email cold-launched the originating app, completed PKCE
  recovery, changed the password, and deleted the temporary account in the UI.
  The backend confirmed deletion; the owner's account was unaffected.
- The dedicated review account successfully authenticated against production.
- The owner previously confirmed basic operation on their selected iOS device
  and successful delivery/opening of a web password-reset email.

The automated email-link tests used a simulator, not a physical iPhone.
Physical-device testing of email links, rotation, background transitions and
offline operation is still useful before wider distribution.

## First submission (build 4)

History: this submission was replaced by builds 6 and 7 below.

Version 1.0 (build 4) was submitted on September 20, 2026 at 12:11 JST
(03:11 UTC). Apple returned and readback confirmed `WAITING_FOR_REVIEW` for both
the submission and app version. The selected build is
`cb8156a1-3052-4b04-b154-25f624d14075`.

The published App Privacy answers passed submission validation. The review
submission is `0aadab72-7578-4303-9132-aa5a31f940eb`. Release remains
`AFTER_APPROVAL`, with free pricing and all 175 available territories selected.

Build 3 replaces the small, unevenly spaced icon with a larger regular grid.
The 21 tiles retain their original colors and arrangement. At 1024px, each tile
is 160px square with 24px gaps and 64px outer margins. Native icons use the full
artwork; the separate Android maskable asset retains its circular safe zone.
Web icons, favicon and launch artwork use the same geometry. The service worker
cache version is incremented so existing web installations receive new assets.

Build 4 changes only the perimeter colors: top blue, right orange, bottom green,
left red, with the central nine tiles yellow. Geometry is unchanged. All web and
native icon variants are regenerated; the service worker cache is version 4.
Build 4 passed web checks, signed archive/export and Apple processing, and is
selected for the initial release.

Build 4 archive and exported IPA are under `ios/App/output/1.0-4/`.
The icon was visually checked on the iPhone simulator Home Screen. The web
checks, native Release build, signed archive, export and Apple processing passed.
The production web icon matches the updated asset.
Build 2 screenshots and the dedicated review account remain unchanged.

## Builds 5 to 7

- Build 5 (`213c671`, September 23, 2026) carried the flat twisted cube icon.
  It was archived with a beta Xcode and could not be submitted.
- Build 6 (`18ed5c2`, September 23) is the same app rebuilt with the release
  Xcode. It was submitted on September 27, 2026 at 7:39 JST (submission
  `5b638acb-b569-4c99-a213-6a209d1fe662`) and rejected on October 3, 2026
  under Guideline 2.3 Performance: Accurate Metadata, reviewed on an iPad Air
  11-inch (M3): "we are unable to create an account".
- No account was created on the production server between September 25 and
  October 6, so the sign-up most likely failed on the server side during the
  review. The cause is not confirmed: no Supabase pause notice was found.
  Build 6 showed one generic "check your connection" message for every
  failure, so the reviewer could not tell what happened.
- `daf3901` shows a "Confirm your email address" screen after sign-up, with
  "Resend email", and names each failure (server unreachable, server error,
  sign-up disabled, invalid or already registered address). `b461c9f` and
  `vercel.json` call `/api/supabase-keepalive` three times a day so the Free
  project does not pause. Production sign-up and confirmation worked again on
  November 30, 2026.
- Version 1.0 had not been released, so it was resubmitted as 1.0 with build 7.
  Build 7 also carries the app as it is now: solves (CFOP, cross, F2L, LL)
  with scrambles, inspection, records synced to the account and Stages, GAN
  Gen4 smart cubes, the reworked practice, 3D playback on case pages, the
  20% larger icon (`0e3ecc7`), and in the app swipe back, reopening on the
  last screen and haptics.
- Build 7, 1.0 as released, still has the Haptics switch in the top page's
  settings; build 8 (1.1) has none (haptics always on).
  `review-notes.txt` was 1.0's then (`git show d9544922:docs/app-store/review-notes.txt`);
  1.1's is at `f0ed30e8`, and now it is 1.2's.

## Resubmission of 1.0 (build 7)

Prepared in the repository on December 1, 2026; App Store Connect is not
changed by this preparation. The owner's steps are in
[resubmit-1.0-build7.md](resubmit-1.0-build7.md).

- `CURRENT_PROJECT_VERSION` is 7 for Debug and Release; `MARKETING_VERSION`
  stays 1.0. The simulator build reports `CFBundleVersion` 7.
- `metadata/`: descriptions rewritten for the current app in English and
  Japanese, with new subtitles, keywords and promotional text. Privacy and
  support URLs now use `https://cfop.app/privacy` and
  `https://cfop.app/support` (both return 200). The first version of an app
  has no "What's New" field, so none is written.
- `review-notes.txt`: the App Review notes in Japanese, with the button names
  checked in the current app (sign in, create account, confirm email, delete
  account) and a paragraph on the optional smart cube. The review account's
  password is entered only in App Store Connect.
- `review-reply-1.0-build7.md`: the reply to the rejection, in Japanese. It
  does not claim a confirmed cause.
- `promo-text/`: the headlines and explanations of the promotional images, a
  file per locale ([promo.md](promo.md)).
- `screenshots/`: the plain screenshots under them, en-US and ja, taken on iOS
  27.2 simulators with fictional data by `scripts/store-screenshots.mts` (see
  below).

### Screenshots

App Store Connect now shows four screenshot slots for this app: "iPhone with
Dynamic Island (medium display)", "iPhone Duo", "iPad 13-inch" and Apple
Watch (unused). There is no 6.9-inch slot, so the large iPhone size is no
longer prepared. The iPhone Duo slot accepts 1398 x 2034 or 2034 x 1398 (the
outer display) and 2007 x 2853 or 2853 x 2007 (the inner display), up to 10
images; Apple's screenshot specifications list both displays without saying
which is preferred, and they become required in April 2027 for apps built
with the iOS 27.1 SDK or later. The inner display's set is kept, which shows
the app larger; 1.0 had one of the outer display too.

From 1.1 the store gets promotional images: a headline and an explanation over
the app's screen in a frame, in the dark appearance, in nine languages, 162
images. They are not in Git (their size is in [promo.md](promo.md)); on the owner's Mac they are in
`~/Library/Caches/cfop-trainer-private/store-promo/final/` (an earlier set, with
the light appearance, is beside it in `light/`):

| Folder | Slot in App Store Connect | Pixels |
| --- | --- | --- |
| `final/<locale>/iphone-63/` | iPhone with Dynamic Island (medium display), required | 1206 x 2622 |
| `final/<locale>/iphone-duo-inner/` | iPhone Duo | 2007 x 2853 |
| `final/<locale>/ipad-13/` | iPad 13-inch, required | 2064 x 2752 |

`<locale>` is the folder's name in `metadata/`: `en-US` English (U.S.), `ja`
Japanese, `de-DE` German, `es-MX` Spanish (Mexico), `fr-FR` French, `vi`
Vietnamese, `th` Thai, `zh-Hans` Chinese (Simplified), `zh-Hant` Chinese
(Traditional). Each folder has `01.png` to `06.png`, in the store's order (a
search shows the first three):

| Image | Plain screenshot | Screen | Why |
| --- | --- | --- | --- |
| `01` | `07-home` | the top page: the algorithm lists, the timers, the settings | says first what the app is for, practising the CFOP method |
| `02` | `04-case` | T Perm, its algorithm stopped halfway on the 3D cube | the algorithms, and the 3D cube's new look |
| `03` | `05-list` | the PLL list, with labels, best times and Random | random practice of the cases chosen there; labels are new in 1.1 |
| `04` | `08-timing` | Full Solve just after the timer was stopped by hand: scramble, the 3D cube, the time with its flag for +2 and DNF, ao5 and ao12, inspection | timing as in competitions, without a smart cube |
| `05` | `02-stages` | a solve timed by a smart cube where OLL begins, with the time, moves and pace of every stage; on iPad Stats' Stages: the mean solve stage by stage, and how it changed over time | new in 1.1: the replay follows the stages, fewer moves are pointed out; new in 1.2: the stages over time |
| `06` | `03-stats` | Stats: the personal best and the practice by day, on iPad the charts too | new in 1.1 |

The first three, which a search shows, need no smart cube: many people have
none. The plain screenshots `01-result` and `06-practice` are in no promotional
image; they stay among those in Git.

Image `01` in Japanese was made again on December 30, 2026 with タイム計測 in
place of ソルブの計測, from the screen pictures of 1.1; the store has the old one
until the next version. On the iPad the picture itself still shows the top
page's old introduction (ソルブの時間), so before the next version take the
Japanese iPad screens again (`store-screenshots.mts`) and make it once more. The
old three are beside `final/` in `ja-01-before-2026-12-30/`.

No smart cube can be connected in the simulator, so the cubes 1.1 adds are
not shown by name: image `05` is of a solve one timed.

To make all of them again (after a change to the look, or for a new version),
on a Mac with Xcode, `ffmpeg` and `axe`, with the settings of `.env.local` a
store build has:

```bash
npm run store:images -- --out ~/Library/Caches/cfop-trainer-private/store-promo
```

`scripts/store-images.mts` runs the three steps: `store-screenshots.mts` builds
the app, invents the records, and for each device makes a simulator, installs
the app once and takes the screens in every language; `store-promo.mts` sets
them under their words; `verify-store-images.mts` checks that all 162 are
there in the exact size without an alpha channel (which App Store Connect
rejects), that no line of words runs out of its place and no headline has over
two lines. It also makes contact sheets (`sheets/`). `--app` takes a build made
before, and `--keep-shots` the screenshots, when only words or layout changed.
The steps in the app are found by the parts' `data-ui` names and the page is
scrolled so that no line of words is cut at the bottom, so new spacing needs
no change there; look at every image at full size all the same.

`store-screenshots.mts` alone, without options, takes the plain ones of
`screenshots/` again (en-US and ja). Those in Git are older than the store's
set: in the light appearance, and before the app's last change of spacing.

The store's set is in the dark appearance, the owner's choice, by the app's own
setting (`--theme light` for the light one). What stands behind the frames goes
with it ([promo.md](promo.md)). The screens show guest use with developer mode off, 9:41 and a full battery. The solves and
practice times are fictional, with no real person's records or names: half a
year of solves made with the app's own scramble and CFOP solver code
(`scripts/invented-solves.mts`), from about 17 to 12 seconds, always the same
ones, their dates counted back from the day they are taken.

### App Privacy and encryption review

The App Privacy answers below stay as they are for 1.0; 1.1 changes them
([1.1-privacy.md](1.1-privacy.md)).

- Solve records synced to an account (including a smart cube's turns) are
  user content already declared as "Other User Content", linked to the user,
  for app functionality.
- Smart cube MAC addresses, the last cube and cube-timed case practice stay on
  the device and are not collected. For case practice this holds for 1.0
  (build 7) only: since `d21362d`, in 1.1, a signed-in person's cube-timed
  attempts are saved to the account with their turns, as solves are.
- Developer mode is available only to accounts in `dev_users` (the developer);
  no data is collected from other users through it.
- The contact form (docs/support.md, off until `NEXT_PUBLIC_INQUIRY_FORM` is
  on) keeps the message, its topic, the reply address, the account ID when
  signed in and the device details shown on the form, used only to reply and
  fix problems: "Customer Support", "Email Address", "User ID" and "Other
  Diagnostic Data" as already declared (App Functionality, linked, no
  tracking).
- Vercel Web Analytics and PostHog (docs/analytics.md) are left out of the
  iOS export; the app has no analytics or advertising SDK.
- Haptics send nothing.

The privacy manifest needs no change. `@capacitor/haptics`,
`@capacitor/network`, `@capacitor/app` and `@capacitor-community/bluetooth-le`
use no required-reason API in their iOS sources. `@capacitor/preferences` and
the app's own code use `UserDefaults` for the app's own data, already declared
with `CA92.1`; file timestamps remain declared with `C617.1`.

`ITSAppUsesNonExemptEncryption` stays `false`. Network traffic uses the
operating system's HTTPS. The smart cube support decrypts the GAN Gen4
protocol with AES-128 implemented in the app, but its only purpose is to read
a consumer puzzle's turns; the app's primary function is not information
security, computing, communications or networking, and the cryptography only
supports that function, which places it outside Category 5 Part 2 control.
This is a reading of the rules, not legal advice; the owner answers Apple's
questions.

### Resubmitted on December 1, 2026

- Build 7 (main `88e2cba`) was archived and uploaded with `xcodebuild archive`
  and `xcodebuild -exportArchive` (App Store Connect upload, automatic
  signing).
- The owner pasted the reviewed listing (`metadata/`, the wording settled in
  review: speedcubing, CFOP メソッド, アルゴリズム, 接続), the new screenshots
  (iPhone 6.3 inch, iPhone Duo inner display, iPad 13 inch), the review notes,
  and the privacy policy URL (now on the App Privacy page).
- China mainland was removed from availability: App Store Connect now asks
  apps sold there for a security assessment report and an AI generated content
  filing.
- The reply to the rejection was sent and the submission resubmitted.

### Approved on December 28, 2026

- 1.0 (build 7) was resubmitted on December 13, 2026 with a demo video of the
  smart cube.
- Approved on December 28, 2026 at 12:54 JST (Ready for Distribution), and
  released automatically. At 13:03 JST its pages for Japan and the US opened.

## Version 1.1 (build 8)

| Step | JST |
| --- | --- |
| Uploaded | December 29, 2026, 09:51 |
| Submitted for review | December 29, 2026, 11:14 |
| Approved | December 30, 2026, 03:11 |
| Live | December 30, 2026, 03:17 |

The website follows the release since the same day: `latestVersion` 1.1 in
`app-config.json` ([updates](updates.md)), Safari's banner, the App Store badge
and the smart cube texts ([website](website.md)).

To see which version the store has, add a parameter that changes to the lookup
(`https://itunes.apple.com/lookup?id=6814041928&country=jp&t=<now>`): Apple's
cache still answered 1.0 to the plain address an hour after 1.1 was live.

## App Privacy answers

These are the answers for 1.0; those for 1.1 are in
[1.1-privacy.md](1.1-privacy.md).

Choose that data is collected. Guest practice records stay on-device, but
optional account use sends data to Supabase and service providers retain logs.

| Data type | Information | Purpose | Linked to identity | Tracking |
| --- | --- | --- | --- | --- |
| Email Address | Authentication and account emails | App Functionality | Yes | No |
| User ID | Supabase account identifier | App Functionality | Yes | No |
| Other User Content | Algorithms, settings, selected cases, solve records | App Functionality | Yes | No |
| Customer Support | Support correspondence | App Functionality | Yes | No |
| Other Diagnostic Data | Provider request/error logs | App Functionality | Yes | No |
| Other Data Types | Security data, including retained IP addresses | App Functionality | Yes | No |

These declarations include provider processing; no advertising or analytics SDK
is embedded. The website's Vercel Web Analytics and PostHog are left out of the iOS export. Account-linked authentication logs are not represented as anonymous.
Update the answers if provider settings or application data practices change.
Save each data type, then publish the complete privacy answers in App Store Connect.

References: [App Privacy](https://developer.apple.com/app-store/app-privacy-details/),
[Privacy editing](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy),
[Age ratings](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/).
