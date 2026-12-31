# App Store promotional images

A headline, an explanation and the app's screen, in its dark appearance, in a
drawn frame. Behind it is the dark share image's colour, read from
`src/lib/share-image/backdrop.ts` by both, and the cube's colours as a light
round the frame, which draws the outline of a dark device; behind the words only
a trace of them is left. Two images that meet have the same colour at their
common edge, so side by side the six are one picture. Six images, three devices, nine languages: 162. Which
folder goes where in App Store Connect is in
[README.md](README.md#screenshots); `npm run store:connect` puts them there
([app-store-connect.md](app-store-connect.md)).

```bash
npm run store:images -- --out <folder>                # all of it: screenshots, images, check, contact sheets
npm run store:images -- --out <folder> --keep-shots   # only words or layout changed
node --import ./scripts/register-src-alias.mjs scripts/verify-store-images.mts <folder>/final   # the check alone
```

All of it took 45 minutes on a Mac mini (M4) on December 28, 2026: 1 to build
the app, 42 for the 162 screens, 2 for the images and the check. The app is
installed once for each device, which with the first language takes 1 to 2
minutes; each language after it starts in 4 seconds, on the iPad in 14. With
`--keep-shots` it is 2 minutes. While the Mac has other work all of this is
slower: the dark set of December 29 took an hour. A run that ended halfway goes
on with `store-screenshots.mts --device <d> --locale all --out <folder>/shots`
for the devices left, then `--keep-shots`.

- Words: `promo-text/<locale>.json`, a string a line. Lines are broken by hand
  and never by the browser. All headlines of a language have one size, the
  largest its longest line fits in, so shorten a long line rather than make all
  six smaller; the check fails below 93 % of the full size. Label names are the
  app's (`labels.learning`, `labels.learned`), the rest follows `metadata/`.
  What stays English is in [i18n.md](../i18n.md).
- Not in the words: the cube's trademark, the makers of smart cubes, ranks,
  prices, other platforms. CI runs `verify-store-images.mts --words`.
- Order: `IMAGES` in `scripts/store-promo-layout.mts`, which also names the
  screen each image shows, and the same in every `promo-text/<locale>.json`.
  The first says what the app is for, and the first three, all a search shows,
  need no smart cube, as many people have none. The colours at the
  edges go by the place (`UPPER` and `LOWER`): after a change of order draw the
  images again with `--keep-shots`, as renamed files may not meet.
- Layout: `scripts/store-promo-layout.mts`. The app's screen is made smaller
  once, to the exact size, so its text stays sharp. Its width in the frame also
  says where the bottom edge cuts it. When the app's spacing changed and the
  check finds a line of words cut there, change that width a little.
- Theme and backdrop: without options the screens are dark, by the app's own
  setting, and the backdrop is `halo`, which the owner chose. `--theme light`
  and `--backdrop <name>` give others (`LOOKS` in the layout): `glow`, the share
  image's washes 2.5 times as strong, or `bright`, a light one with dark words.
  Each says how the frame's edge is drawn round a light and a dark screen. Give
  the check the same options; it measures the words' contrast.
- Google Play's pictures use the same words, order, layout and invented records
  (`scripts/play-pictures.mts`, [google-play](../google-play/README.md)): look at them
  after a change to any of these.
- The images are not in Git: they are 201 MB, and en-US and ja alone 44 MB.

## Fonts

Geist, and Noto Sans JP, SC, TC and Thai, from google/fonts at one commit with
their hashes checked. They are downloaded once to
`node_modules/.cache/store-promo-fonts`. Each language has the Noto of its own
country, and the check asks Chromium which font drew each letter, so no
Japanese form gets into a Chinese image and no letter comes from the Mac's
fonts. All are under the
[SIL Open Font License 1.1](https://openfontlicense.org/open-font-license-official-text/),
which allows commercial use and says that it does not apply to documents made
with the fonts, so the images need no notice.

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
their names is the safer one, and the owner chose it. No rule forbids naming
compatible hardware, and the store description already does.
