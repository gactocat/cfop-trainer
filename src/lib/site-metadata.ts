import type { Metadata } from 'next';

// What a shared link shows (Open Graph and X cards). The image is
// app/opengraph-image.png and app/twitter-image.png. A page's own openGraph
// or twitter replaces the layout's whole object, its image too, so a page
// that sets one spreads OPEN_GRAPH into it and names its image.

export const SITE_URL = 'https://cfop.app';
export const SITE_NAME = 'CFOP Trainer';
/** The iOS app's ID in the App Store. */
export const APP_STORE_ID = '6814041928';
/** The iOS app's App Store page; with no country in the path, each visitor gets their own store. */
export const APP_STORE_URL = `https://apps.apple.com/app/id${APP_STORE_ID}`;
export const SHARE_TITLE = 'CFOP Trainer — F2L, OLL and PLL algorithm practice';
export const SHARE_DESCRIPTION =
  'Speedcubing practice for the CFOP method: learn F2L, OLL and PLL algorithms, drill random cases, time your solves, and connect a smart cube.';

export const OPEN_GRAPH = {
  type: 'website',
  siteName: SITE_NAME,
  title: SHARE_TITLE,
  description: SHARE_DESCRIPTION,
  locale: 'en_US',
} satisfies Metadata['openGraph'];

/** The app's card image, by its file in app/, at the URL Next.js serves it from. */
const appImage = (file: string) => ({
  url: `/${file}?${process.env.CARD_IMAGE_VERSION}`,
  type: 'image/png',
  width: 1200,
  height: 630,
  // As in the .alt.txt beside each file.
  alt: 'The CFOP Trainer logo: a cube above the words CFOP Trainer.',
});
export const OPEN_GRAPH_IMAGE = appImage('opengraph-image.png');
export const TWITTER_IMAGE = appImage('twitter-image.png');
