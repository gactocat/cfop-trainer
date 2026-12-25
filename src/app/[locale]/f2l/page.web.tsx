import type { Metadata } from 'next';
import { F2LHome } from '@/components/F2LHome';
import { segmentLocale, type PathSegment } from '@/i18n/path-locales';
import { listMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathSegment }> }): Promise<Metadata> {
  return listMetadata('f2l', segmentLocale((await params).locale));
}

export default function LocaleF2LListPage() {
  return <F2LHome />;
}
