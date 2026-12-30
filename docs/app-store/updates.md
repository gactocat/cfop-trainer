# Updates of the apps

This is written for the iOS app; the Android app does the same with its own
part of the file and Google Play in place of the App Store.

The iOS app carries its own screens, so an installed version keeps running
its own code until it is updated. From 1.1 on (and in any build made from
`main` after this was added), the app asks cfop.app which versions it wants
and can close off a version too old to keep working, or tell of a newer one.

## The file

`public/app-config.json`, served at https://cfop.app/app-config.json:

```json
{
  "ios": {
    "minimumVersion": "1.0",
    "latestVersion": "1.1"
  },
  "android": {
    "minimumVersion": "1.0",
    "latestVersion": "1.0"
  }
}
```

Each app reads its own part only: their versions are counted apart. An app
whose part is missing asks for nothing.

- `minimumVersion`: an app older than this shows a full screen, "Update
  required", with a button to the App Store, and nothing else can be used.
  Nothing saved on the device is deleted.
- `latestVersion`: an app older than this (and not older than the minimum)
  shows a dialog once for that version: Open App Store, or Later. Closed,
  it does not come back until `latestVersion` names another version.

Versions are compared as numbers (`1.10` is newer than `1.9`, `1.0` is
`1.0.0`). The file is served with `Cache-Control: max-age=300` and
`Access-Control-Allow-Origin: *` (`next.config.ts`), so a change reaches
apps within about five minutes of the deploy. It is not in the app's own
bundle (`scripts/build-ios-web.mjs` removes it from the export).

## Changing the values

The values change with a push to `main` (Vercel deploys it).

1. After a new version is out on the App Store in every country, raise
   `latestVersion` to it. Raising it earlier sends people to a page that
   still offers the old version.
2. Raise `minimumVersion` only when a version must stop being used (a broken
   save, a server change it cannot follow), and only after the version it
   asks for is out on the App Store in every country. Raised before that,
   nobody can use the app: the update it asks for is not there yet.
3. Never set `minimumVersion` above `latestVersion`.

`scripts/verify-app-update.mts` (in CI) checks the file closes 1.0 off
nowhere and tells the latest version nothing; change that check when the
minimum is meant to rise.

The website goes by the released version too: since 1.1 it offers copying a
cube's MAC address from the app (`IOS_APP_RELEASED` in
`src/lib/smart-cube/mac-guide.ts`; 1.0 does not show it) and names no cubes
beside the app (1.0 connects GAN Gen4 cubes only, 1.1 every cube the website
does).

## When the app checks

- At launch, and when the app comes back to the front, at most once every
  30 minutes after a check that got an answer (`lib/app-update-store.ts`).
- Offline, a failed or slow read (10 s), or a file not as written: nothing
  is shown, and the app works as before. It never stops the app by itself.
- While a solve or a practice is timed or inspected, or a record is still
  being saved, nothing is shown; it comes up when that is over.
- The App Store page is `https://apps.apple.com/app/id6814041928`
  (`NativeBridge.openAppStore`, the app ID in [README](README.md)); on Android
  the app's page in Google Play.

Builds 1.0 (build 7 and earlier) have no check: they can never be closed off.

## Trying it on the simulator

A debug build reads the file from elsewhere when launched with
`-CFOPConfigURL <url>`, and can take itself for another version with
`-CFOPVersion <version>` (`NativeBridge.appInfo`; never in a release build):

```sh
xcrun simctl launch booted com.gactocat.cfoptrainer -CFOPConfigURL http://localhost:8787/app-config.json -CFOPVersion 1.0
```
