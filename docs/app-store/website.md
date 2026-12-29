# The ways from the website to the app

On the website only; the app's own files have none of it (`NEXT_PUBLIC_NATIVE_APP`,
`scripts/build-ios-web.mjs`). `scripts/verify-app-store-ways.mts` checks all of it.

## Safari's banner

`<meta name="apple-itunes-app" content="app-id=…">` on the top page, the case
lists and the case pages, in every language (`appBanner` in
`lib/page-metadata.ts`). Safari on iPhone and iPad then draws Apple's Smart App
Banner over the page: View, or Open where the app is installed. On no other
page: it takes some 80 px of the window, which a timer needs, and could be
pressed by mistake.

- It is in the `<head>` of the HTML the server sends. A move inside the site
  loads no page, so Next.js takes the tag out and puts it in. Apple does not
  say what Safari does then; on an iPhone the banner stays (seen on 2026-12-29).
  So a timer opened from the top page has the banner over it until somebody
  closes it. That is accepted: no reload to be rid of it. The timer's screens
  are sized by `dvh`, so they fit the window that is left.
- No `app-argument`: the app opens where it was left. It takes one kind of URL,
  its own sign-in's (`NATIVE_AUTH_REDIRECT`), and drops any other
  (`receiveUrl` in `lib/native-runtime.ts`).
- Safari does not show it in the simulator, in a frame, where the app is not
  sold, or for some time after it was closed.

## The data for search engines

The top page's JSON-LD (`appJsonLd` in `lib/app-json-ld.ts`) names the App Store
page as `sameAs`, in every language: the site and the iOS app are one product.
Google's [software app page](https://developers.google.com/search/docs/appearance/structured-data/software-app)
asks for a rating or a review before it shows a rich result; there is none
here, and none is made up.

## The badge

`AppStoreBadge`, at the end of the top page's last panel. The files in
`public/app-store-badge` are Apple's, unchanged, one per language, from
`https://toolbox.marketingtools.apple.com/api/v2/badges/download-on-the-app-store/black/<tag>`
(`en-us`, `de-de`, `es-es`, `fr-fr`, `vi-vn`, `th-th`, `ja-jp`, `zh-cn`, `zh-tw`),
fetched on 2026-12-29. Only the shown language's is fetched, once it is near
the window.

[Apple's rules](https://developer.apple.com/app-store/marketing/guidelines/), as
they bear on it:

- The black badge, also on dark: its grey border is part of it.
- At least 40 px high, with a quarter of that (10 px) clear on every side:
  `part` (12 px) from the words above, as the `item` between paragraphs is
  too little.
- Not changed, tilted or animated, one per page, and not the page's main
  picture. Pressed it fades as a whole (`press-dim`), and it does not shrink.
- The words are Apple's; "App Store" is never translated.
- A credit line once on the site: the last words of the support page
  (`support.trademarks`, `PublicPage`), not in the app. It names what the badge
  shows: Apple, the Apple logo and App Store, a service mark. The sentence is
  Apple's own in English, Japanese and Simplified Chinese (the foot of the
  rules' pages, spaced as the site's words are), and in German, French, Spanish and
  Traditional Chinese (the copyright pages of its user guides). Vietnamese and
  Thai are translations, which the rules allow; the names stay as they are.
