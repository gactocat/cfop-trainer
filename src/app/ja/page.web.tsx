import { LandingPage } from '@/components/LandingPage';
import { JA_HOME_DESCRIPTION } from '@/i18n/ja-pages';
import { appJsonLd, siteJsonLd } from '@/lib/app-json-ld';
import { pageMetadata } from '@/lib/page-metadata';
import { SITE_NAME } from '@/lib/site-metadata';

export const metadata = pageMetadata({ title: SITE_NAME, description: JA_HOME_DESCRIPTION, path: '/', locale: 'ja' });

export default function JaHomePage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: appJsonLd(JA_HOME_DESCRIPTION, '/ja', 'ja') }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteJsonLd() }} />
      <LandingPage />
    </>
  );
}
