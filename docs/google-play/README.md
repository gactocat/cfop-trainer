# Google Play listing

The store's words and pictures for the Android app. Nothing here is sent anywhere
by a script yet: a person takes the files over into Play Console (Grow users, Store
presence, Store listings). The folders and names are those of fastlane's `supply`,
so a script can take them later.

## Words

`metadata/<language>/`, in Play Console's codes: `en-US` (the default), `ja-JP`,
`de-DE`, `es-419`, `fr-FR`, `th`, `vi`, `zh-CN`, `zh-TW`.

| File | Limit | What it is |
| --- | --- | --- |
| `title.txt` | 30 | "CFOP Trainer App" in every language, as in the App Store |
| `short_description.txt` | 80 | One line, shown before the full text is opened |
| `full_description.txt` | 4000 | The full text |

The owner chose the name on December 31, 2026. As on iOS the store alone says "App": the name
under the icon and the logo in the app are "CFOP Trainer".

The texts come from `docs/app-store/metadata`, changed where the Android app or
Google's rules differ:

- An account is made with Google or an email address; Apple's sign-in is not in the
  Android app. No other platform is named.
- "Free" is not said, as Google takes it for a promotion.
- Headings are in plain case. Google allows capitals for a name alone.

When the App Store's text changes, look at this one too.
`node scripts/verify-play-listing.mts` (in CI) checks lengths, the words Google and
we rule out ([i18n.md](../i18n.md)), and that every language makes the same points.

## Pictures

| Picture | Google asks | Ours |
| --- | --- | --- |
| Icon | 512x512, 32-bit PNG, at most 1 MB | The app's icon, square: Google rounds it |
| Feature graphic | 1024x500, JPEG or 24-bit PNG without alpha | The app's logo, as its top page draws it |
| Phone | 2 to 8, 9:16 or 16:9, 320 to 3840 px a side, at most 8 MB | 6, 1440x2560, the App Store's words and order |
| 7-inch tablet | Up to 8, 9:16 or 16:9 | 6 screens alone, 1368x2432 |
| 10-inch tablet | Up to 8, at least 4 to be shown to large screens, 1080 to 7680 px a side | 6 screens alone, 2560x1440 |

```bash
npm run build:ios:web        # the same web files serve both apps
node --import ./scripts/register-src-alias.mjs scripts/play-pictures.mts --out <folder outside the repository>
```

`--language ja-JP` and `--only phone,graphic` make some of them; the rest of the options
stand at the top of the script. It makes the screens in Chromium, with the App
Store's invented records and its ways to each screen (`store-screenshots.mts --web`),
and lays them out with `store-promo-layout.mts`. It needs no Android SDK and no
emulator, and like the App Store's ([promo.md](../app-store/promo.md)) the pictures
are not in Git. On GitHub's machines, a job for each language, the pictures as artifacts:

```bash
gh workflow run android-play-pictures.yml --ref gactocat/android   # -f languages=ja-JP for some
```

The script fails on a picture of another size, with words cut at a side, or whose end
goes through words or a drawing. So each window is as tall as what its picture shows, and
some screens have a window of their own (`PHONE` and `TABLETS` at the top of it). Where the App
Store's way to a screen does not do here, the shot has one for Google Play (`play` in
`store-screenshots.mts`): a solve's page with its time whole and the replay at its end, and
on tablets a case before its algorithm begins. The 3D cubes are lit as on a phone, not
flat as a machine without a GPU draws them.

They differ from the App Store's in this: the phone's words take a fifth of the
picture at most, no device is drawn round the screen, and the tablets' pictures have
no words added.

## Google's rules, read on December 31, 2026

The pages bear no date of their own.

- [Metadata](https://support.google.com/googleplay/android-developer/answer/9898842):
  a title of 30 characters at most; no emoji, no repeated signs, no capitals but a
  brand's; nothing on ranks, prices or promotions; no testimonials without a
  name; no lists of words; no other brand's logo without permission.
- [Best practices for the listing](https://support.google.com/googleplay/android-developer/answer/13393723):
  the short text without line breaks, emoji, or "free", "best" and the like; it is
  not repeated in the full text; pictures in the listing's language.
- [Preview assets](https://support.google.com/googleplay/android-developer/answer/9866151):
  the sizes above; "Taglines should not take up more than 20% of the image"; no
  drawn devices, no calls to action, no "Best", "#1", "Top" or "New"; on large
  screens no text that is not the app's; a feature graphic that is not plain white, black
  or dark grey, with nothing important at its edges.
- [Creating an app](https://support.google.com/googleplay/android-developer/answer/9859152):
  the lengths, a wide character counted as one, and an email address for support.
