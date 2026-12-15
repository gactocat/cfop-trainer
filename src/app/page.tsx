import { LandingPage } from '@/components/LandingPage';
import { pageMetadata } from '@/lib/page-metadata';
import { SITE_NAME, SITE_URL } from '@/lib/site-metadata';

const DESCRIPTION = "Practice the CFOP method on the Rubik's Cube for free: every F2L, OLL and PLL algorithm, random case drills, and a speedcubing timer that splits Cross, F2L, OLL and PLL.";

export const metadata = pageMetadata({
  title: `${SITE_NAME} – Practice the CFOP Method: F2L, OLL, PLL, Timer`,
  description: DESCRIPTION,
  path: '/',
});

// The app, described for search engines (schema.org): free, on the web and
// on iOS (as an installed web app; the App Store link joins once the app is
// out).
const APPLICATION = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: SITE_NAME,
  url: `${SITE_URL}/`,
  description: DESCRIPTION,
  applicationCategory: 'EducationalApplication',
  operatingSystem: 'Web, iOS',
  browserRequirements: 'Requires JavaScript.',
  isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
};

export default function HomePage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(APPLICATION).replace(/</g, '\\u003c') }} />
      <LandingPage />
    </>
  );
}
