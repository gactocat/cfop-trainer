import { SITE_NAME, SITE_URL } from '@/lib/site-metadata';

/**
 * The app, described for search engines (schema.org): free, on the web and
 * on iOS (as an installed web app; the App Store link joins once the app is
 * out). The top page's, in English or at /ja in Japanese.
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
