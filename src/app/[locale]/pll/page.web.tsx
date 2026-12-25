import type { Metadata } from 'next';
import { Home } from '@/components/Home';
import { segmentLocale, type PathSegment } from '@/i18n/path-locales';
import { listMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathSegment }> }): Promise<Metadata> {
  return listMetadata('pll', segmentLocale((await params).locale));
}

export default function LocalePllListPage() {
  return <Home />;
}
