import type { Metadata } from 'next';

// What a shared link shows (Open Graph and X cards). The image is
// app/opengraph-image.png and app/twitter-image.png. A page's own openGraph
// replaces the layout's whole object, so a page that sets one spreads
// OPEN_GRAPH into it.

export const SITE_URL = 'https://cfop.app';
export const SITE_NAME = 'CFOP Trainer';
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
