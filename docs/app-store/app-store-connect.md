# Filling in App Store Connect

`scripts/app-store-connect.mts` fills in a version's page through the App
Store Connect API, for any release. It compares what is there with the files
here and changes what differs, so what a release needs falls out by itself:
1.1's seven new languages, or one new text.

```bash
npm run store:connect               # what would change, a line for each; nothing is changed
npm run store:connect -- --apply    # change it, then read it all back: a table for each language
```

| On the page | From |
| --- | --- |
| Version and build | `ios/App/App.xcodeproj`, or `--version` and `--build` |
| Languages | the folders of `metadata/` |
| Description, keywords, promotional text, What's New, support URL | `metadata/<locale>/` |
| Name, subtitle, privacy policy URL | `metadata/<locale>/` |
| Screenshots of the three devices, in the order of their names | `~/Library/Caches/cfop-trainer-private/store-promo/final/<locale>/<device>/01.png`, or `--images <folder>` ([promo.md](promo.md)) |
| Age rating: Shared Location, and Dating and Relationships | No to both, in the script (`AGE_ANSWERS`) |
| Review notes | [review-notes.txt](review-notes.txt), with the smart cube video's link put in line 1 |
| Release | automatically after approval, not phased |

`--no-images` and `--no-notes` leave those as they are. With `--apply` it exits
with 1 until everything is as in the files.

## A later release

1. Raise `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in Xcode.
2. Write What's New in every `metadata/<locale>/release_notes.txt`, and what
   else changed; `node scripts/verify-store-listing.mts` checks it.
3. Upload the build ([submit-1.1.md](submit-1.1.md) has the steps in Xcode,
   the next section those without its window).
4. `npm run store:connect`, read the plan, then `-- --apply`. Before the build
   is there it does all the rest and says so; run it again afterwards.
5. The parts by hand, below.

Texts that stay in English and Japanese are compared too, so a change made by
hand in App Store Connect is put back: change the files.

## The build from the command line

1. A clean `npm run ios:sync`, then `scripts/verify-ios-release.mts`.
2. `xcodebuild … archive`, **without** `-allowProvisioningUpdates`. The archive
   is signed with the development certificate and profile on this Mac: that of
   1.1 (8) was made although the account could not be read (below).
3. `xcodebuild -exportArchive … -allowProvisioningUpdates` with `method`
   `app-store-connect` and `destination` `export`. This one needs the account
   in Xcode's settings (Accounts), for Apple's cloud-managed distribution
   certificate. The API key above cannot stand in for it: as App Manager it
   gets "Cloud signing permission error".
4. `xcrun altool --validate-app`, then `--upload-package`, with the API key.
   These need no account in Xcode.

Why step 2 goes without the flag: with it `xcodebuild` reads the account's
credentials, and when it cannot ("Invalid credentials in keychain … missing
Xcode-Username" in the log), the account is gone from Xcode's settings. The
export then fails with "No Accounts" until the owner has signed in again.

It cannot while the screen is locked:

- Seen in this Mac's logs: in the export of build 11 on December 31, 2026,
  at 21:12, the keychain answered "Access to item attempted while keychain is
  locked", and at once `xcodebuild` gave the error above and the account was
  gone. The screen had been locked since 20:41. The export at 20:44 worked,
  within the five minutes this Mac waits before it asks for the password.
- Likely, not seen: the same on December 29, 2026, in an archive with the
  flag. The error is the same, but the logs of that time are gone.

So use the account for the export alone, with the screen unlocked, and keep it
awake meanwhile (about 35 s; `caffeinate -d -u -t 120`). `No` in the first
line says that it is unlocked, and an identifier in the second that the account
is there. The first turned to `Yes` 300 s after the screen had gone to its lock
(seen on December 31, 2026), so `No` may also mean that those five minutes are
running: wake the screen before the export.

```bash
ioreg -n Root -d1 | grep -o '"IOConsoleLocked" = [A-Za-z]*'
defaults read com.apple.dt.Xcode DVTDeveloperAccountManagerAppleIDLists
```

### Without the account, by an API key

`xcodebuild -exportArchive` can sign with an App Store Connect API key
(`-authenticationKeyPath`, an absolute path, `-authenticationKeyID`,
`-authenticationKeyIssuerID`, with `-allowProvisioningUpdates`). This Mac has no
Apple Distribution certificate of its own: Apple signs in the cloud, which people
report to need a key with the role Admin (an App Manager key is said to end in
"Cloud signing permission error"; not tried here). With an Admin key it worked on
January 2, 2027, with the screen locked, in half a minute. Its values are in
`~/.appstoreconnect/cfop-trainer-signing.env` (`chmod 600`) as `ASC_ADMIN_KEY_ID`,
`ASC_ADMIN_ISSUER_ID` and `ASC_ADMIN_KEY_PATH`.

A key does not keep Xcode off its account: in that export it was dropped all the
same. Read in the code of Xcode 27.2:

- The list of who can sign (`IDEProvisioningTeamAccountPairManager`) asks for the
  accounts first, and only then takes the key in their place.
- The accounts are read from Xcode's settings, each with its credentials from the
  keychain. One whose credentials cannot be read is left out, and the shorter
  list is written back at once. That is how the account was lost on December 31.
- The credentials themselves are not deleted there, so putting the list back
  should bring the account back once the keychain is unlocked (not seen yet).

So an export by a key with the screen locked keeps
`DVTDeveloperAccountManagerAppleIDLists` first and puts it back afterwards. An
open Xcode may write its own list over it, so it is looked at again a minute later.

## The key

A team key with the role App Manager, made by an Admin in App Store Connect
under Users and Access, Integrations, App Store Connect API. Its .p8 file can
be downloaded once. It is for every app of the account, and it stays for later
releases. Its values are in `~/.appstoreconnect/cfop-trainer.env`, readable by
the user alone (`chmod 600`), which the npm script reads:

```sh
ASC_KEY_ID=
ASC_ISSUER_ID=
ASC_KEY_PATH=
APP_REVIEW_VIDEO_URL=
```

Without `ASC_KEY_PATH` it is `~/.appstoreconnect/private_keys/AuthKey_<ID>.p8`.
`APP_REVIEW_VIDEO_URL` is the unlisted video of the smart cube, which App
Review asked for; this repository is public, so the link is nowhere in it.
None of the four is ever printed. Revoke the key on the same page if the file
is lost.

## By hand

- App Privacy's answers: the API has nothing for them (none in Apple's
  specification 4.6.1). What to answer is in [1.1-privacy.md](1.1-privacy.md).
- An age rating question Apple adds. The other answers stay as they were given
  by hand; one that is empty is shown as `DIFFERS`, as App Store Connect wants
  it before an update is submitted. Answer it on the page (App Information, Age
  Rating); to keep the answer for later versions, add it to `AGE_ANSWERS`.
- Submitting for review. The API could; the script has no option for it, so
  the owner looks at the page and presses the button.
- The review account and the contact. The script asks for the notes alone and
  never reads or writes these.
- Taking away a language, prices and availability (China mainland stays
  excluded): never touched.

## How it works

- Every write passes one list of allowed calls (`WRITES`), and names only the
  version asked for, once it is seen to be editable, and what belongs to it.
  A released version is only read. A dry run cannot write at all.
- App Store Connect starts a new version as a copy of the last one. The draft of
  1.2 had 1.1's What's New in it too on December 31, 2026, so every release has to
  replace it. Until the version is made, the plan compares with the last one.
- Images go to the App Asset Library and are placed from there, as Apple asks
  since API 4.5.1; the older screenshot sets are deprecated and have no iPhone
  Duo. An image's file name in the library carries its checksum
  (`ja-iphone-63-01-<sha256, 20 digits>.png`), so it is sent once however often
  the script runs. Which slot takes which size is read from Apple's reference
  data. A slot's old images go only after all new ones are processed. Images
  no longer placed stay in the library.
- A run that stopped is run again. One half-sent image is started over. An
  answer that never came is not guessed: the next run reads what is there.
- A language that Apple refuses (a name another app has) does not stop the
  others. The table then says `DIFFERS`. Which names were tried, the refusal's
  code and the name to fall back on are in [README.md](README.md#registration).
- App Store Connect takes one unreleased version at a time. The draft of 1.2 is
  there since December 30, 2026, so a release of another number stops until the
  draft is renumbered by hand.
- The key may ask 3,600 times an hour, and for some calls 150 times a minute;
  162 new images take about 800 requests.

`scripts/verify-app-store-connect.mts` (CI) runs it against a stand-in: a dry
run, 13 stops in the middle, one new text, images out of order, a refused image
and a taken name, a version in review, and that nothing secret is printed.

## What Apple's documents do not say

Seen in the answers on December 29, 2026: a placement's state is `ACTIVE`,
which the specification does not list, so states are never matched against a
full list; `appAssetLibraryRefData` refuses `limit`; and Apple adds a number to
an image's `referenceName`, so the checksum is in `fileName`.
