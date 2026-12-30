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
- **A Capacitor plugin**: `swift` and `packages`. A Swift file in it with a licence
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

The Android app's native parts (Capacitor's Android library, the plugins' Kotlin and
Java, AndroidX and what else Gradle brings) are to be listed when its branch
comes to main: a group `android`, and a look at Gradle's packages in
`verify-licenses.mts`, which fails on an `android/` folder until the group is there.

## Without a licence

`src/lib/smart-cube/moyu32.ts` is written from a description
(github.com/lukeburong/weilong-v10-ai-protocol) that names no licence, so there
is none to show. It is in the check's `NO_ENTRY` by name.
