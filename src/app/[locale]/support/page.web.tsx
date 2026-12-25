import type { Metadata } from 'next';
import { PublicPage } from '@/components/PublicPage';
import { segmentLocale, type PathSegment } from '@/i18n/path-locales';
import { publicMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathSegment }> }): Promise<Metadata> {
  return publicMetadata('support', segmentLocale((await params).locale));
}

export default function LocaleSupportPage() { return <PublicPage kind="support" />; }
