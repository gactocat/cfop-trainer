import type { Metadata } from 'next';
import { OLLHome } from '@/components/OLLHome';
import { segmentLocale, type PathSegment } from '@/i18n/path-locales';
import { listMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathSegment }> }): Promise<Metadata> {
  return listMetadata('oll', segmentLocale((await params).locale));
}

export default function LocaleOLLListPage() {
  return <OLLHome />;
}
