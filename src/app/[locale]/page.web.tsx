import type { Metadata } from 'next';
import { LandingPage } from '@/components/LandingPage';
import { PAGE_WORDS } from '@/i18n/page-words';
import type { PathLocale } from '@/i18n/path-locales';
import { appJsonLd, siteJsonLd } from '@/lib/app-json-ld';
import { homeMetadata } from '@/lib/page-metadata';

// The layout lets no other language through.
type PageProps = { params: Promise<{ locale: PathLocale }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  return homeMetadata((await params).locale);
}

export default async function LocaleHomePage({ params }: PageProps) {
  const { locale } = await params;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: appJsonLd(PAGE_WORDS[locale].home, `/${locale}`, locale) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteJsonLd() }} />
      <LandingPage />
    </>
  );
}
