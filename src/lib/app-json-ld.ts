import { APP_STORE_URL, SITE_NAME, SITE_URL } from '@/lib/site-metadata';

/**
 * The App Store page is the same product's, which is what sameAs says ("a
 * reference Web page that unambiguously indicates the item's identity").
 * installUrl would only say where to install it, downloadUrl is for the binary
 * itself, and a second entry would make two apps of one. Not in the app itself.
 */
const SAME_APP = process.env.NEXT_PUBLIC_NATIVE_APP === '1' ? {} : { sameAs: APP_STORE_URL };

/**
 * The app, described for search engines (schema.org): free, on the web and,
 * from the App Store, on iOS. The top page's, in English or, at /ja and the
 * others, in that language.
 */
export function appJsonLd(description: string, path = '/', inLanguage?: string): string {
  const application = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: SITE_NAME,
    url: `${SITE_URL}${path}`,
    ...SAME_APP,
    description,
    ...(inLanguage ? { inLanguage } : {}),
    applicationCategory: 'EducationalApplication',
    operatingSystem: 'Web, iOS',
    browserRequirements: 'Requires JavaScript.',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  };
  return JSON.stringify(application).replace(/</g, '\\u003c');
}

/**
 * The site itself (schema.org WebSite), on the top page in every language: the name
 * Google shows for the site in its results in place of the domain
 * (https://developers.google.com/search/docs/appearance/site-names).
 * The url is the domain's home on all of them.
 */
export function siteJsonLd(): string {
  const site = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: `${SITE_URL}/`,
  };
  return JSON.stringify(site).replace(/</g, '\\u003c');
}
