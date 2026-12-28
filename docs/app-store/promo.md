# App Store promotional images

`scripts/store-promo.mts` sets the plain screenshots (`screenshots/`, made by
`scripts/store-screenshots.mts`) in a drawn frame under a headline and an
explanation. Status: three looks to choose from; the chosen one is not
decided, and nothing is uploaded.

```bash
node scripts/store-promo.mts --look a            # every language and device that has words
node scripts/store-promo.mts --look a,b,c --locale ja --device iphone-63 --out <folder>
```

It writes `promo/<locale>/<device>/` in the exact sizes, RGB without alpha.
Run it again after new screenshots. Needs Playwright's Chromium and ffmpeg.

- Words: `promo-text/<locale>.json`, a string a line. Lines are broken by hand
  and never by the browser; the script fails on one that does not fit. A new
  language needs its words here and its plain screenshots (`LOCALES` in
  `store-screenshots.mts` has English and Japanese so far).
- Looks: `a` dark, the icon's cube behind the phone, seen from the next side in
  each image; `b` light, the practice calendar's squares and green words; `c`
  one colour an image.
- Fonts: Geist and Noto Sans JP, SC, TC and Thai, from google/fonts at one
  commit with their hashes checked, all under the SIL OFL 1.1. They are kept in
  `node_modules/.cache/store-promo-fonts`, not in Git.

## Apple's rules, read on December 28, 2026

- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
  (updated October 16, 2026). 2.3.3: screenshots show the app in use, and may
  include text and image overlays. 2.3.7: no packing of metadata with
  trademarked terms, no prices. 2.3.10: no other mobile platforms. 5.2.1: no
  protected third-party material, such as trademarks, without permission.
- [Screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/):
  1206 x 2622, 2007 x 2853 (iPhone Duo's inner display) and 2064 x 2752 are
  accepted; no alpha channel; one to ten images.
- [Creating your product page](https://developer.apple.com/app-store/product-page/):
  the first one to three images show in search results.
- [Marketing guidelines](https://developer.apple.com/app-store/marketing/guidelines/):
  asks for Apple's own product bezels, unmodified and uncropped, in marketing
  material. It does not mention drawn frames. Ours is a plain rounded one with
  no buttons, camera or Dynamic Island, so it is no picture of an Apple product.

The makers of smart cubes are trademarks of others, so the explanation without
their names (`explain`) is the safer one and the default; `--names` uses
`explainNames`. No rule forbids naming compatible hardware, and the store
description already does.
