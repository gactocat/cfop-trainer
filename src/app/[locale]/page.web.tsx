import type { Metadata } from 'next';
import { LandingPage } from '@/components/LandingPage';
import { PAGE_WORDS } from '@/i18n/page-words';
import { segmentLocale, type PathSegment } from '@/i18n/path-locales';
import { appJsonLd, siteJsonLd } from '@/lib/app-json-ld';
import { localePath } from '@/lib/locale-path';
import { homeMetadata } from '@/lib/page-metadata';

// The layout lets no other language through.
type PageProps = { params: Promise<{ locale: PathSegment }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  return homeMetadata(segmentLocale((await params).locale));
}

export default async function LocaleHomePage({ params }: PageProps) {
  const locale = segmentLocale((await params).locale);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: appJsonLd(PAGE_WORDS[locale].home, localePath('/', locale), locale) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteJsonLd() }} />
      <LandingPage />
    </>
  );
}
