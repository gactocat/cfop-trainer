import { LandingPage } from '@/components/LandingPage';
import { PAGE_WORDS } from '@/i18n/page-words';
import { appJsonLd, siteJsonLd } from '@/lib/app-json-ld';
import { homeMetadata } from '@/lib/page-metadata';

export const metadata = homeMetadata();

export default function HomePage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: appJsonLd(PAGE_WORDS.en.home) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteJsonLd() }} />
      <LandingPage />
    </>
  );
}
