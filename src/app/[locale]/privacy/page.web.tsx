import type { Metadata } from 'next';
import { PublicPage } from '@/components/PublicPage';
import type { PathLocale } from '@/i18n/path-locales';
import { publicMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathLocale }> }): Promise<Metadata> {
  return publicMetadata('privacy', (await params).locale);
}

export default function LocalePrivacyPage() { return <PublicPage kind="privacy" />; }
