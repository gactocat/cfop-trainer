# Licenses

The Licenses page (`/licenses`, from the foot of the support page, website and
app) shows the open source code and fonts we ship: each one's name, licence and
copyright lines, and each licence's text once, closed until pressed. MIT, BSD,
Apache and the others ask for these in every copy. Names, lines and texts stay
in English as their authors wrote them; the headings are translated
(`licenses.*`). It has one URL, noindex and in no sitemap, like `/contact`. The
texts are in that page's HTML alone, and the link to it does not fetch it ahead.

## Where it comes from

`src/data/licenses/entries.ts` has the entries and `src/data/licenses/texts/`
the texts. The page reads them when it is prerendered
(`src/lib/licenses/licenses.ts`), and `THIRD_PARTY_NOTICES.md` is written from
them:

```sh
node --import ./scripts/register-src-alias.mjs scripts/make-notices.mts
```

Not on it: tools used only to build or test, and code that runs on our server
alone. The fonts the server draws the share image with are.

## When something is added

`scripts/verify-licenses.mts` and `scripts/verify-licenses-bundles.mts` fail in CI
until it has an entry.

- **An npm package**: add it to an entry's `packages`, with its licence file in
  `licenseFiles`, from which the check compares the text and the copyright
  lines (also after an update). The bundles' source maps tell what is really in the
  browser's files, so what a package brings along needs an entry too, and a
  package used for the build alone does not.
- **A ported or adapted file**: name its source and licence in the comment at its
  top (a file that does not say so is not found), keep the licence beside it as
  `LICENSE-<name>.txt`, and add both to an entry (`files`, `licenseFiles`).
  Never GPL code, nor code without a licence.
- **A font**: `webFonts` for one from `next/font/google`, `files` for a file.
- **A Capacitor plugin**: `swift`, `gradle` and `packages`. A Swift, Java or Kotlin file in it with a licence
  of its own needs an entry with its path in `files`.
- **A new kind of licence**: its text in `texts/` and its name in `LICENSE_TEXTS`.
- **An icon** taken from a set: nothing finds this by itself. Lucide and Feather
  have entries.

A package that comes with others' code already packed into one file does not say so
in its source map (rrweb in PostHog, `buffer` and the polyfills in Next.js). Look
through it when it is added or gets a new major version.

MPL-2.0 asks to say where the source is: `source`, the exact version's tag. A new
version of `cubing` needs it changed, which the check asks for.

To run the second check here, build with source maps, which no release has:

```sh
SOURCE_MAPS=1 npm run build:ios:web
node --import ./scripts/register-src-alias.mjs scripts/verify-licenses-bundles.mts --app out
```

## Android

The Android app's native parts are the group `android`:

- What Gradle takes for a release stands in `android/app/gradle.lockfile`, which
  Gradle writes and holds every build to. `verify-licenses.mts` asks for an entry
  for each of its packages (`gradle`: `group:name`, or `group:*`). After a change
  of a version, or a new package, a build stops until the list is written anew (this
  needs an Android SDK, so a CI run whose artifact is taken over, or another machine):

  ```sh
  cd android && ./gradlew :app:dependencies --configuration releaseRuntimeClasspath --write-locks
  ```

- The plugins built from npm's packages (`android/capacitor.settings.gradle`), by
  their npm names in `gradle`. A Java or Kotlin file in one with a licence of its
  own needs an entry with its path in `files`.
- Google Play services' client libraries and Google's sign-in are under Google's
  own terms (the Android SDK's), no open source, so they are in the check's
  `NOT_OPEN` and not on the page. The open code they hold is: each `.aar` lists it
  in `third_party_licenses.txt`. Nothing finds a change there by itself, so look
  through those files when one of them gets a new version. Their J2ObjC and Kotlin
  parts also carry the licences of a compiler and of a Java library for iOS, which
  are in no Android app and left out.

## Without a licence

`src/lib/smart-cube/moyu32.ts` is written from a description
(github.com/lukeburong/weilong-v10-ai-protocol) that names no licence, so there
is none to show. It is in the check's `NO_ENTRY` by name.
