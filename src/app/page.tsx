import { LandingPage } from '@/components/LandingPage';
import { appJsonLd, siteJsonLd } from '@/lib/app-json-ld';
import { pageMetadata } from '@/lib/page-metadata';
import { SITE_NAME } from '@/lib/site-metadata';

const DESCRIPTION = "Practice the CFOP method on the Rubik's Cube for free: every F2L, OLL and PLL algorithm, random case drills, and a speedcubing timer that splits Cross, F2L, OLL and PLL.";

export const metadata = pageMetadata({
  title: SITE_NAME,
  description: DESCRIPTION,
  path: '/',
});

export default function HomePage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: appJsonLd(DESCRIPTION) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteJsonLd() }} />
      <LandingPage />
    </>
  );
}
