import { SITE_NAME, SITE_URL } from '@/lib/site-metadata';

/**
 * The app, described for search engines (schema.org): free, on the web and
 * on iOS (as an installed web app; the App Store link joins once the app is
 * out). The top page's, in English or, at /ja and the others, in that language.
 */
export function appJsonLd(description: string, path = '/', inLanguage?: string): string {
  const application = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: SITE_NAME,
    url: `${SITE_URL}${path}`,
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
