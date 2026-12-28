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
| Review notes | [review-notes.txt](review-notes.txt), with the smart cube video's link put in line 1 |
| Release | automatically after approval, not phased |

`--no-images` and `--no-notes` leave those as they are. With `--apply` it exits
with 1 until everything is as in the files.

## A later release

1. Raise `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in Xcode.
2. Write What's New in every `metadata/<locale>/release_notes.txt`, and what
   else changed; `node scripts/verify-store-listing.mts` checks it.
3. Upload the build ([submit-1.1.md](submit-1.1.md) has the steps in Xcode).
4. `npm run store:connect`, read the plan, then `-- --apply`. Before the build
   is there it does all the rest and says so; run it again afterwards.
5. The parts by hand, below.

Texts that stay in English and Japanese are compared too, so a change made by
hand in App Store Connect is put back: change the files.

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
- App Store Connect starts a new version as a copy of the last one, without
  What's New. Until it is made, the plan compares with the last one.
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
  others. The table then says `DIFFERS`; German, say, can keep the English
  name in its `name.txt`.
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
